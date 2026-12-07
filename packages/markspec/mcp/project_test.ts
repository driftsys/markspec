/**
 * @module mcp/project_test
 *
 * Unit tests for the MCP project-context cache.
 *
 * Uses an in-memory ProjectEnv shim so no filesystem access is required.
 */

import {
  assert,
  assertEquals,
  assertExists,
  assertRejects,
  assertStrictEquals,
  assertStringIncludes,
} from "@std/assert";
import { dirname, join, resolve } from "@std/path";
import { type CompileResult, makeDisplayId } from "../core/mod.ts";
import {
  buildRootOverrides,
  checkFileStaleness,
  createProject,
  createWalkScopeCache,
  defaultEnv,
  detectMarkspecProject,
  openProject,
  type ProjectEnv,
  SOFT_GATE_MESSAGE,
} from "./project.ts";
import { listResourceDescriptors, readResource } from "./resources/mod.ts";
import { dispatchTool } from "./tools/mod.ts";
import { listChildren, workspaceOf } from "./tools/testing.ts";
import { deliveredUri, PROFILE_URI } from "./uri.ts";

/** Platform-native project root used by `makeEnv`'s cwd. */
const PROJ = resolve("/proj");
const PROJECT_YAML_PATH = join(PROJ, "project.yaml");
const REQ_MD_PATH = join(PROJ, "req.md");
const EXTRA_MD_PATH = join(PROJ, "extra.md");

/** Build a ProjectEnv that serves a fixed file map. */
function makeEnv(
  files: Record<string, { content: string; mtime: number }>,
  rootOverrides: string[] = [],
): {
  env: ProjectEnv;
  bumpMtime: (path: string, content: string, mtime: number) => void;
  removeFile: (path: string) => void;
} {
  const store = new Map(Object.entries(files));
  return {
    env: {
      cwd: () => PROJ,
      rootOverrides: () => rootOverrides,
      readFile: (path) => {
        const f = store.get(path);
        return Promise.resolve(f?.content);
      },
      readDir: (dir) => listChildren(store.keys(), dir),
      homeDir: () => undefined,
      realPath: (path) => Promise.resolve(path),
      stat: (path) => {
        const f = store.get(path);
        if (!f) return Promise.reject(new Error(`ENOENT: ${path}`));
        return Promise.resolve({ mtime: f.mtime });
      },
      walk: async function* () {
        for (const path of store.keys()) yield path;
      },
    },
    bumpMtime(path, content, mtime) {
      store.set(path, { content, mtime });
    },
    removeFile(path) {
      store.delete(path);
    },
  };
}

const PROJECT_YAML = `name: test\nversion: 0.0.1\n`;

const REQ_DOC = `- [STK_TEST_0001] Test entry

  Body.

  Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;

Deno.test("createProject: discovers root from project.yaml", async () => {
  const { env } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  assertEquals(proj.projectRoot, PROJ);
});

Deno.test("createProject: returns null when no project.yaml", async () => {
  const { env } = makeEnv({
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  assertEquals(proj.projectRoot, undefined);
});

// ---------------------------------------------------------------------------
// .markspec.yaml-only fallback (#647) — a project activated per ADR-008
// without a project.yaml must still resolve a projectRoot so compile-backed
// tools work instead of throwing.
// ---------------------------------------------------------------------------

Deno.test("createProject: falls back to .markspec.yaml directory when no project.yaml exists", async () => {
  const { env } = makeEnv({
    [join(PROJ, ".markspec.yaml")]: { content: "profiles: []\n", mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  assertEquals(proj.markspecDetected, true);
  assertEquals(proj.projectRoot, PROJ);
});

Deno.test("getCompiled: succeeds for a .markspec.yaml-only project", async () => {
  const { env } = makeEnv({
    [join(PROJ, ".markspec.yaml")]: { content: "profiles: []\n", mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  const result = await proj.getCompiled();
  assertExists(result.entries.get(makeDisplayId("STK_TEST_0001")));
});

// #701: a RELATIVE override candidate (`--root ./typo`,
// `MARKSPEC_PROJECT_ROOT=../foo`) that does not resolve to a real project must
// not send the upward walk into an infinite loop. The `parent === dir`
// termination only holds once `dir` is absolute, so the walk must resolve the
// candidate first. Deterministic guard: cap the read count so a
// non-terminating walk fails loudly instead of hanging the suite.
Deno.test("detectMarkspecProject terminates for a relative non-resolving candidate (#701)", async () => {
  let reads = 0;
  const readFile = (_path: string): Promise<string | undefined> => {
    if (++reads > 1000) {
      throw new Error(
        `did not terminate: walked ${reads} reads (infinite loop)`,
      );
    }
    return Promise.resolve(undefined);
  };
  const found = await detectMarkspecProject("../does-not-exist-xyz", readFile);
  assertEquals(found, false);
});

Deno.test("getCompiled: compiles and caches result", async () => {
  const { env } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  const r1 = await proj.getCompiled();
  assertExists(r1);
  assertEquals(r1.entries.size, 1);

  // Second call must return the same object (cached).
  const r2 = await proj.getCompiled();
  assertEquals(r1, r2);
});

Deno.test("getCompiled: recompiles when file mtime changes", async () => {
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  const r1 = await proj.getCompiled();
  assertEquals(r1.entries.size, 1);

  // Mutate the file and bump mtime above the compiledAt timestamp.
  const updatedDoc = REQ_DOC + `\n- [STK_TEST_0002] Another

  Body.

  Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
`;
  bumpMtime(REQ_MD_PATH, updatedDoc, Date.now() + 1000);

  const r2 = await proj.getCompiled();
  assertEquals(r2.entries.size, 2);
});

Deno.test("getCompiled: recompiles after a file changes during compile", async () => {
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const updated = REQ_DOC.replace("Test entry", "Edited entry");
  const id = makeDisplayId("STK_TEST_0001");
  let firstRead = true;
  const project = await openProject(PROJ, {
    ...env,
    readFile: async (path) => {
      const content = await env.readFile(path);
      if (path === REQ_MD_PATH && firstRead) {
        firstRead = false;
        bumpMtime(path, updated, 2);
      }
      return content;
    },
  }, { eager: false });

  assertEquals(
    (await project.getCompiled()).entries.get(id)?.title,
    "Test entry",
  );
  assertEquals(
    (await project.getCompiled()).entries.get(id)?.title,
    "Edited entry",
  );
});

for (const failure of ["throws", "returns undefined"] as const) {
  Deno.test(`getCompiled: retries when the compile read ${failure}`, async () => {
    const { env } = makeEnv({
      [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
      [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
    });
    let reads = 0;
    const project = await openProject(PROJ, {
      ...env,
      readFile: async (path) => {
        if (path === REQ_MD_PATH && ++reads === 1) {
          if (failure === "throws") throw new Error("temporary read failure");
          return undefined;
        }
        return await env.readFile(path);
      },
    }, { eager: false });

    const first = await project.getCompiled();
    assertEquals(first.entries.size, 0);
    assert(first.diagnostics.some((d) => d.code === "MSL-E000"));
    const second = await project.getCompiled();
    assertEquals(
      second.entries.get(makeDisplayId("STK_TEST_0001"))?.title,
      "Test entry",
    );
    assertEquals(reads, 2);
  });
}

Deno.test("getCompiled: checks the hash after a failed pre-read stat", async () => {
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  let firstStat = true;
  let reads = 0;
  const project = await openProject(PROJ, {
    ...env,
    stat: async (path) => {
      if (path === REQ_MD_PATH && firstStat) {
        firstStat = false;
        throw new Error("temporary stat failure");
      }
      return await env.stat(path);
    },
    readFile: (path) => {
      if (path === REQ_MD_PATH) reads++;
      return env.readFile(path);
    },
  }, { eager: false });
  const id = makeDisplayId("STK_TEST_0001");

  assertEquals(
    (await project.getCompiled()).entries.get(id)?.title,
    "Test entry",
  );
  assertEquals(reads, 1);
  bumpMtime(REQ_MD_PATH, REQ_DOC.replace("Test entry", "Edited entry"), 1);
  assertEquals(
    (await project.getCompiled()).entries.get(id)?.title,
    "Edited entry",
  );
  assertEquals(reads, 3); // One read for the hash check and one for the recompile.
});

Deno.test("getCompiled: checks staleness after joining an in-flight compile", async () => {
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const fileRead = Promise.withResolvers<void>();
  const resumeRead = Promise.withResolvers<void>();
  const id = makeDisplayId("STK_TEST_0001");
  const project = await openProject(PROJ, {
    ...env,
    readFile: async (path) => {
      const content = await env.readFile(path);
      if (path === REQ_MD_PATH && content === REQ_DOC) {
        fileRead.resolve();
        await resumeRead.promise;
      }
      return content;
    },
  }, { eager: false });

  const first = project.getCompiled();
  await fileRead.promise;
  bumpMtime(REQ_MD_PATH, REQ_DOC.replace("Test entry", "Edited entry"), 2);
  const second = project.getCompiled();
  resumeRead.resolve();

  assertEquals((await first).entries.get(id)?.title, "Test entry");
  assertEquals((await second).entries.get(id)?.title, "Edited entry");
});

Deno.test("getCompiled: recompiles when a new file appears", async () => {
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  await proj.getCompiled();

  bumpMtime(
    EXTRA_MD_PATH,
    `- [STK_TEST_0002] Another

  Body.

  Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
`,
    Date.now() + 1000,
  );

  const r2 = await proj.getCompiled();
  assertEquals(r2.entries.size, 2);
});

Deno.test("forceRefresh: recompiles even with no changes", async () => {
  const { env } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  const r1 = await proj.getCompiled();
  const r2 = await proj.forceRefresh();
  // Different object — recompile happened.
  assertEquals(r1 !== r2, true);
});

Deno.test("getCompiled: recovers from a transient compile error", async () => {
  // Build an env where the first compile fails (walk throws), then the
  // underlying problem clears and a subsequent getCompiled() succeeds.
  // This verifies that runCompile()'s finally resets `inFlight`, so the
  // cache doesn't get jammed into a permanent error state.
  const { env } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  let failNextWalk = true;
  const wrappedEnv: ProjectEnv = {
    ...env,
    walk: function (root: string) {
      if (failNextWalk) {
        failNextWalk = false;
        return (async function* () {
          throw new Error("simulated walk failure");
          // deno-lint-ignore no-unreachable
          yield "";
        })();
      }
      return env.walk(root);
    },
  };

  const proj = await createProject(wrappedEnv);

  // First call: the background compile failed, so this should reject with
  // the simulated error.
  await assertRejects(
    () => proj.getCompiled(),
    Error,
    "simulated walk failure",
  );

  // Second call: the in-flight slot must have been reset, so this should
  // start a fresh compile and succeed.
  const result = await proj.getCompiled();
  assertExists(result);
  assertEquals(result.entries.size, 1);
});

Deno.test("subscribeInvalidation: fires handlers after recompile", async () => {
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  await proj.getCompiled();

  let fired = 0;
  proj.subscribeInvalidation(() => {
    fired++;
  });

  await proj.forceRefresh();
  bumpMtime(REQ_MD_PATH, REQ_DOC + "\n", Date.now() + 2000);
  await proj.getCompiled();

  assertEquals(fired, 2);
});

// ---------------------------------------------------------------------------
// SHA256 content-hash gate tests
// ---------------------------------------------------------------------------

/** Compute SHA-256 hex using the same Web Crypto global the production code uses. */
async function testSha256(content: string): Promise<string> {
  const data = new TextEncoder().encode(content);
  const buf = await globalThis.crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.test("checkFileStaleness: same content, mtime bumped → NOT stale", async () => {
  const storedHash = await testSha256(REQ_DOC);

  const result = await checkFileStaleness(
    1,
    storedHash,
    2, // mtime changed
    () => Promise.resolve(REQ_DOC), // same content
  );
  assertEquals(result, false);
});

Deno.test("checkFileStaleness: different content, mtime bumped → stale", async () => {
  const storedHash = await testSha256(REQ_DOC);

  const result = await checkFileStaleness(
    1,
    storedHash,
    2, // mtime changed
    () => Promise.resolve(REQ_DOC + "\n# extra content"), // different
  );
  assertEquals(result, true);
});

Deno.test("checkFileStaleness: same mtime → NOT stale (fast path, no read)", async () => {
  let readCalled = false;
  const result = await checkFileStaleness(
    1,
    "somehash",
    1, // mtime unchanged
    () => {
      readCalled = true;
      return Promise.resolve(REQ_DOC);
    },
  );
  assertEquals(result, false);
  assertEquals(
    readCalled,
    false,
    "readContent must not be called on mtime fast path",
  );
});

Deno.test("checkFileStaleness: no stored hash → stale", async () => {
  const result = await checkFileStaleness(
    1,
    undefined, // no stored hash (first run / legacy cache)
    2, // mtime changed
    () => Promise.resolve(REQ_DOC),
  );
  assertEquals(result, true);
});

Deno.test("getCompiled: same content, mtime bumped → NOT stale (SHA256 gate)", async () => {
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  const r1 = await proj.getCompiled();
  assertEquals(r1.entries.size, 1);

  // Bump mtime but keep same content (simulates `git checkout` touching mtime).
  bumpMtime(REQ_MD_PATH, REQ_DOC, Date.now() + 1000);

  const r2 = await proj.getCompiled();
  assertEquals(r2.entries.size, 1);
  assertEquals(r2, r1, "cached result returned — no recompile triggered");
});

// ---------------------------------------------------------------------------
// buildRootOverrides tests
// ---------------------------------------------------------------------------

Deno.test("buildRootOverrides: orders flags, MARKSPEC_PROJECT_ROOT, CLAUDE_PROJECT_DIR", () => {
  const out = buildRootOverrides(
    ["/flag/a", "/flag/b"],
    "/env/one:/env/two",
    "/claude/dir",
  );
  assertEquals(out, [
    "/flag/a",
    "/flag/b",
    "/env/one",
    "/env/two",
    "/claude/dir",
  ]);
});

Deno.test("buildRootOverrides: drops blank/empty segments and missing env", () => {
  assertEquals(buildRootOverrides([" ", "/keep"], undefined, undefined), [
    "/keep",
  ]);
  assertEquals(buildRootOverrides([], "::/only:", ""), ["/only"]);
});

Deno.test("buildRootOverrides: trims surrounding whitespace on kept candidates", () => {
  // A padded candidate must not survive with its spaces — a leading space
  // would make discoverProjectRoot's resolve() treat the path as relative.
  assertEquals(
    buildRootOverrides([" /flag "], " /env ", " /claude "),
    ["/flag", "/env", "/claude"],
  );
  assertEquals(buildRootOverrides([], " /a : /b ", undefined), ["/a", "/b"]);
});

// ---------------------------------------------------------------------------
// detectMarkspecProject tests
// ---------------------------------------------------------------------------

// detectMarkspecProject fixtures use `join()` to build Map keys because the
// helper itself constructs lookup paths via `join(dir, "project.yaml")` —
// on Windows this returns backslash paths (`\proj\project.yaml`), so a
// hard-coded POSIX literal like `/proj/project.yaml` would miss the map
// lookup. Pre-computing the constants with `join()` keeps the tests
// cross-platform.
const FIXTURE_ROOT = join("/", "proj");
const FIXTURE_PROJECT_YAML = join(FIXTURE_ROOT, "project.yaml");
const FIXTURE_MARKSPEC_YAML = join(FIXTURE_ROOT, ".markspec.yaml");
const FIXTURE_NESTED_CWD = join(FIXTURE_ROOT, "sub", "nested");
const FIXTURE_UNRELATED_CWD = join("/", "some", "other", "cwd");

Deno.test("detectMarkspecProject: returns true when project.yaml exists", async () => {
  const files = new Map<string, string>([
    [FIXTURE_PROJECT_YAML, "name: x\n"],
  ]);
  const readFile = (path: string) => Promise.resolve(files.get(path));
  const detected = await detectMarkspecProject(FIXTURE_ROOT, readFile);
  assertEquals(detected, true);
});

Deno.test("detectMarkspecProject: returns true when .markspec.yaml exists", async () => {
  const files = new Map<string, string>([
    [FIXTURE_MARKSPEC_YAML, "extends: default\n"],
  ]);
  const readFile = (path: string) => Promise.resolve(files.get(path));
  const detected = await detectMarkspecProject(FIXTURE_ROOT, readFile);
  assertEquals(detected, true);
});

Deno.test("detectMarkspecProject: walks up parent directories", async () => {
  const files = new Map<string, string>([
    [FIXTURE_PROJECT_YAML, "name: x\n"],
  ]);
  const readFile = (path: string) => Promise.resolve(files.get(path));
  const detected = await detectMarkspecProject(FIXTURE_NESTED_CWD, readFile);
  assertEquals(detected, true);
});

Deno.test("detectMarkspecProject: returns false when neither file exists", async () => {
  const files = new Map<string, string>();
  const readFile = (path: string) => Promise.resolve(files.get(path));
  const detected = await detectMarkspecProject(FIXTURE_UNRELATED_CWD, readFile);
  assertEquals(detected, false);
});

Deno.test("SOFT_GATE_MESSAGE: contains the exact load-bearing phrase", () => {
  // The trigger language in tool descriptions keys on this phrase verbatim.
  // Do not paraphrase across handlers.
  assertEquals(
    SOFT_GATE_MESSAGE.startsWith("No MarkSpec project found"),
    true,
  );
});

// ---------------------------------------------------------------------------
// Ordered candidate resolution tests (Task 2)
// ---------------------------------------------------------------------------

Deno.test("createProject: an override beats a non-project cwd", async () => {
  // cwd (PROJ_EMPTY) has no project files; the override dir does.
  const OVERRIDE = resolve("/override");
  const { env } = makeEnv({
    [join(OVERRIDE, "project.yaml")]: { content: PROJECT_YAML, mtime: 1 },
    [join(OVERRIDE, "req.md")]: { content: REQ_DOC, mtime: 1 },
  }, [OVERRIDE]);
  // makeEnv's cwd is PROJ (which has no files in this store) → only the
  // override resolves.
  const proj = await createProject(env);
  assertEquals(proj.markspecDetected, true);
  assertEquals(proj.projectRoot, OVERRIDE);
});

Deno.test("createProject: precedence — first resolvable override wins", async () => {
  const FIRST = resolve("/first");
  const SECOND = resolve("/second");
  const { env } = makeEnv({
    [join(FIRST, "project.yaml")]: { content: PROJECT_YAML, mtime: 1 },
    [join(SECOND, "project.yaml")]: { content: PROJECT_YAML, mtime: 1 },
  }, [FIRST, SECOND]);
  const proj = await createProject(env);
  assertEquals(proj.projectRoot, FIRST);
});

Deno.test("createProject: no candidate resolves → gated + message names dirs", async () => {
  const OTHER = resolve("/elsewhere");
  const { env } = makeEnv({}, [OTHER]); // no project files anywhere
  const proj = await createProject(env);
  assertEquals(proj.markspecDetected, false);
  assertEquals(proj.projectRoot, undefined);
  // Message starts with the load-bearing phrase and names both candidates.
  assertStringIncludes(proj.softGateMessage, "No MarkSpec project found");
  assertStringIncludes(proj.softGateMessage, OTHER);
  assertStringIncludes(proj.softGateMessage, PROJ); // cwd is always a candidate
  assertStringIncludes(proj.softGateMessage, "--root");
  // createProject searches upward only, so the message does not claim a
  // downward search.
  assertEquals(proj.softGateMessage.includes("Also searched below"), false);
});

// ---------------------------------------------------------------------------
// defaultEnv env-read wiring test (Task 4)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Delivered corpus injection (ADR-030, Task 8)
// ---------------------------------------------------------------------------

/** A local profile that delivers one corpus document (`platform.md`). */
const PROFILE_MANIFEST = `id: platform-arch
version: 1.2.0
markspec-schema: "1"
profile:
  types:
    platform-component:
      extends: Requirement
      display-id-pattern: "PLT_{n:04d}"
  delivers:
    - path: reference/platform.md
      corpus: true
      description: Reference platform architecture
`;

const CORPUS_MD = `- [PLT_0001] Platform core service

  The platform core service shall expose the vehicle state bus within 50 ms of a state change.

      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV
      Type: platform-component
`;

const MARKSPEC_YAML_PATH = join(PROJ, ".markspec.yaml");
const PROFILE_MANIFEST_PATH = join(PROJ, "profile", "markspec.yaml");
const PROFILE_DIR = join(PROJ, "profile");
const CORPUS_MD_PATH = join(PROFILE_DIR, "reference", "platform.md");

/** Local profile with an attribute default applied to the project entry. */
function revisionProfile(revision: string): string {
  return `id: revision-profile
version: 1.0.0
markspec-schema: "1"
profile:
  attributes:
    - name: Revision
      type: enum
      values: ["1", "2"]
      default: "${revision}"
`;
}

/** Project with a local profile whose manifest and mtimes can be edited. */
function makeProfileEnv() {
  return makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [MARKSPEC_YAML_PATH]: { content: "profiles: [./profile]\n", mtime: 1 },
    [PROFILE_MANIFEST_PATH]: { content: revisionProfile("1"), mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
}

/** The effective Revision default of the project entry. */
function inheritedRevision(
  result: CompileResult,
): readonly string[] | undefined {
  return result.entries.get(makeDisplayId("STK_TEST_0001"))
    ?.inheritedAttributes?.find((attr) => attr.key === "Revision")?.values;
}

Deno.test("forceRefresh: reloads the profile and project config with unchanged mtimes", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  const project = await createProject(env);
  assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);
  assertEquals(project.config?.name, "test");

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 1);
  bumpMtime(PROJECT_YAML_PATH, PROJECT_YAML.replace("test", "updated"), 1);

  assertEquals(inheritedRevision(await project.forceRefresh()), ["2"]);
  assertEquals(project.profile?.attributes.get("Revision")?.value.default, [
    "2",
  ]);
  assertEquals(project.config?.name, "updated");
});

Deno.test("getCompiled: reloads a profile manifest when its mtime changes", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  const project = await createProject(env);
  assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 2);

  assertEquals(inheritedRevision(await project.getCompiled()), ["2"]);
});

Deno.test("getCompiled: detects a manifest edit made during its previous load", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  let editDuringRead = false;
  const project = await createProject({
    ...env,
    async readFile(path) {
      const content = await env.readFile(path);
      if (path === PROFILE_MANIFEST_PATH && editDuringRead) {
        editDuringRead = false;
        bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 3);
      }
      return content;
    },
  });
  assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("1"), 2);
  editDuringRead = true;
  assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);
  assertEquals(editDuringRead, false);
  assertEquals(inheritedRevision(await project.getCompiled()), ["2"]);
});

Deno.test("forceRefresh: waits for an in-flight compile before reloading the profile", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  const walkStarted = Promise.withResolvers<void>();
  const resumeWalk = Promise.withResolvers<void>();
  let blockNextWalk = true;
  const project = await openProject(PROJ, {
    ...env,
    async *walk(root) {
      if (blockNextWalk) {
        blockNextWalk = false;
        walkStarted.resolve();
        await resumeWalk.promise;
      }
      yield* env.walk(root);
    },
  }, { eager: false });

  const compiling = project.getCompiled();
  await walkStarted.promise;
  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 1);
  const refreshing = project.forceRefresh();
  resumeWalk.resolve();

  assertEquals(inheritedRevision(await compiling), ["1"]);
  assertEquals(inheritedRevision(await refreshing), ["2"]);
});

Deno.test("forceRefresh: waits again when getCompiled takes the free slot", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  const intervening = Promise.withResolvers<CompileResult>();
  let failFirstWalk = true;
  const project = await openProject(PROJ, {
    ...env,
    walk(root) {
      if (failFirstWalk) {
        failFirstWalk = false;
        // The throw rejects discovery. Queue the caller after runCompile's
        // cleanup and before the forced waiter's rejection continuation.
        queueMicrotask(() => {
          queueMicrotask(() => {
            project.getCompiled().then(intervening.resolve, intervening.reject);
          });
        });
        throw new Error("first walk failed");
      }
      return env.walk(root);
    },
  }, { eager: false });

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 1);
  const compiling = project.getCompiled();
  const refreshing = project.forceRefresh();
  await assertRejects(() => compiling, Error, "first walk failed");
  assertEquals(inheritedRevision(await intervening.promise), ["1"]);
  assertEquals(inheritedRevision(await refreshing), ["2"]);
});

Deno.test("getCompiled: reloads the activated profile and tracks its new manifest", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  const project = await createProject(env);
  assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);
  const otherManifest = join(PROJ, "other", "markspec.yaml");
  bumpMtime(otherManifest, revisionProfile("2"), 1);
  bumpMtime(MARKSPEC_YAML_PATH, "profiles: [./other]\n", 2);

  assertEquals(inheritedRevision(await project.getCompiled()), ["2"]);
  assertEquals(project.profileChain?.tiers.at(-1)?.sourcePath, otherManifest);

  bumpMtime(otherManifest, revisionProfile("1"), 2);
  assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);
});

Deno.test("getCompiled: retries a malformed profile manifest when it is fixed", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  bumpMtime(PROFILE_MANIFEST_PATH, "id: [unclosed\n", 1);
  const project = await createProject(env);
  assertEquals(inheritedRevision(await project.getCompiled()), undefined);

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 2);

  assertEquals(inheritedRevision(await project.getCompiled()), ["2"]);
});

Deno.test("getCompiled: retries a failed extends chain when the leaf is repaired", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  bumpMtime(
    PROFILE_MANIFEST_PATH,
    `${revisionProfile("1")}extends: ./missing\n`,
    1,
  );
  const project = await createProject(env);
  assertEquals(inheritedRevision(await project.getCompiled()), undefined);

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 2);

  assertEquals(inheritedRevision(await project.getCompiled()), ["2"]);
});

Deno.test("getCompiled: detects profile manifest deletion and recreation", async () => {
  const { env, bumpMtime, removeFile } = makeProfileEnv();
  const project = await createProject(env);
  assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);

  removeFile(PROFILE_MANIFEST_PATH);
  assertEquals(inheritedRevision(await project.getCompiled()), undefined);
  assertEquals(project.profileChain, null);

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 1);
  assertEquals(inheritedRevision(await project.getCompiled()), ["2"]);
});

Deno.test("forceRefresh: a thrown reload keeps the previous profile and retries", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  let failNextManifestRead = false;
  const project = await createProject({
    ...env,
    readFile(path) {
      if (path === PROFILE_MANIFEST_PATH && failNextManifestRead) {
        failNextManifestRead = false;
        return Promise.reject(new Error("simulated manifest read failure"));
      }
      return env.readFile(path);
    },
  });
  assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);
  const profileChain = project.profileChain;

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 1);
  failNextManifestRead = true;
  await assertRejects(
    () => project.forceRefresh(),
    Error,
    "manifest read failure",
  );
  assertStrictEquals(project.profileChain, profileChain);

  assertEquals(inheritedRevision(await project.getCompiled()), ["2"]);
});

Deno.test("forceRefresh: a project config read failure keeps the previous config and profile", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  let failProjectRead = false;
  const project = await openProject(PROJ, {
    ...env,
    readFile(path) {
      if (path === PROJECT_YAML_PATH && failProjectRead) {
        return Promise.reject(
          new Error("simulated project config read failure"),
        );
      }
      return env.readFile(path);
    },
  });
  assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);
  const config = project.config;
  const profileChain = project.profileChain;

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 1);
  bumpMtime(PROJECT_YAML_PATH, PROJECT_YAML.replace("test", "updated"), 1);
  failProjectRead = true;
  await assertRejects(
    () => project.forceRefresh(),
    Error,
    "project config read failure",
  );
  assertStrictEquals(project.config, config);
  assertStrictEquals(project.profileChain, profileChain);

  failProjectRead = false;
  assertEquals(inheritedRevision(await project.getCompiled()), ["2"]);
  assertEquals(project.config?.name, "updated");
});

Deno.test("forceRefresh: retries a failed compile with the profile it already loaded", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  let failNextWalk = false;
  const project = await openProject(PROJ, {
    ...env,
    walk(root) {
      if (failNextWalk) {
        failNextWalk = false;
        throw new Error("project walk failed");
      }
      return env.walk(root);
    },
  });
  assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("2"), 1);
  bumpMtime(PROJECT_YAML_PATH, PROJECT_YAML.replace("test", "updated"), 1);
  failNextWalk = true;
  await assertRejects(
    () => project.forceRefresh(),
    Error,
    "project walk failed",
  );
  assertEquals(project.config?.name, "updated");
  assertEquals(project.profile?.attributes.get("Revision")?.value.default, [
    "2",
  ]);

  // This same-mtime edit is invisible to the retry. It must compile with
  // revision 2, the profile already loaded by the failed attempt.
  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("1"), 1);
  assertEquals(inheritedRevision(await project.getCompiled()), ["2"]);
});

Deno.test("defaultEnv: a manifest read error preserves the previous profile", async () => {
  const root = await Deno.makeTempDir({ prefix: "markspec-mcp-profile-" });
  try {
    const manifest = join(root, "profile", "markspec.yaml");
    const mtime = new Date("2026-01-01T00:00:00Z");
    await Deno.mkdir(dirname(manifest));
    await Deno.writeTextFile(manifest, revisionProfile("1"));
    await Deno.utime(manifest, mtime, mtime);
    await Deno.writeTextFile(
      join(root, ".markspec.yaml"),
      "profiles: [./profile]\n",
    );
    await Deno.writeTextFile(join(root, "req.md"), REQ_DOC);
    const project = await openProject(root, defaultEnv());
    assertEquals(inheritedRevision(await project.getCompiled()), ["1"]);

    await Deno.remove(manifest);
    await Deno.mkdir(manifest);
    await assertRejects(() => project.forceRefresh());
    assertEquals(project.profile?.attributes.get("Revision")?.value.default, [
      "1",
    ]);

    await Deno.remove(manifest);
    await Deno.writeTextFile(manifest, revisionProfile("2"));
    await Deno.utime(manifest, mtime, mtime);
    assertEquals(inheritedRevision(await project.getCompiled()), ["2"]);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

for (const name of [".markspec.yaml", "project.yaml"]) {
  Deno.test(`defaultEnv: an I/O read error on ${name} rejects the compile`, async () => {
    const root = await Deno.makeTempDir();
    try {
      const config = join(root, name);
      const mtime = new Date("2026-01-01T00:00:00Z");
      await Deno.writeTextFile(
        config,
        name === "project.yaml" ? PROJECT_YAML : "profiles: []\n",
      );
      await Deno.utime(config, mtime, mtime);
      const project = await openProject(root, defaultEnv());
      await project.getCompiled();

      // Keep the profile key unchanged so the failing read happens when the
      // compiler loads its validator inputs.
      await Deno.remove(config);
      await Deno.mkdir(config);
      await Deno.utime(config, mtime, mtime);
      const ioError = await assertRejects(
        () => Deno.readTextFile(config),
        Error,
      );
      await Deno.writeTextFile(join(root, "req.md"), REQ_DOC);

      const error = await assertRejects(() => project.getCompiled(), Error);
      assertEquals(error.name, ioError.name);
      assertEquals(error.message, ioError.message);
    } finally {
      await Deno.remove(root, { recursive: true });
    }
  });
}

Deno.test("getCompiled: does not read the profile again when its inputs are unchanged", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  let manifestReads = 0;
  const project = await createProject({
    ...env,
    readFile(path) {
      if (path === PROFILE_MANIFEST_PATH) manifestReads++;
      return env.readFile(path);
    },
  });
  const compiled = await project.getCompiled();
  assertEquals(manifestReads, 1);
  assertStrictEquals(await project.getCompiled(), compiled);

  bumpMtime(REQ_MD_PATH, REQ_DOC.replace("Test entry", "Edited entry"), 2);
  const updated = await project.getCompiled();
  assertEquals(
    updated.entries.get(makeDisplayId("STK_TEST_0001"))?.title,
    "Edited entry",
  );
  assertEquals(manifestReads, 1);
});

Deno.test("resources/list: includes documents from the profile loaded by its compile", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  const project = await createProject(env);
  await project.getCompiled();
  const workspace = workspaceOf(project);
  bumpMtime(PROFILE_MANIFEST_PATH, PROFILE_MANIFEST, 2);
  bumpMtime(CORPUS_MD_PATH, CORPUS_MD, 1);

  const resources = await listResourceDescriptors(workspace);
  const uri = deliveredUri("platform-arch", "reference/platform.md");
  assertEquals(resources.some((resource) => resource.uri === uri), true);
  assertEquals(
    resources.some(({ uri }) =>
      uri === "markspec://profile/type/platform-component"
    ),
    true,
  );
  assertStringIncludes(
    (await readResource(PROFILE_URI, workspace)).text,
    "platform-arch",
  );
  assertEquals((await readResource(uri, workspace)).text, CORPUS_MD);
  assertStringIncludes(
    await dispatchTool("profile_describe", {
      kind: "type",
      name: "platform-component",
    }, workspace),
    "PLT_{n:04d}",
  );
});

Deno.test("resources/read: delivered documents use the reloaded profile even when compilation rejects", async () => {
  const { env, bumpMtime } = makeProfileEnv();
  let failWalk = false;
  const project = await openProject(PROJ, {
    ...env,
    walk(root) {
      if (failWalk) throw new Error("project walk failed");
      return env.walk(root);
    },
  });
  await project.getCompiled();
  const workspace = workspaceOf(project);
  const uri = deliveredUri("platform-arch", "reference/platform.md");
  bumpMtime(PROFILE_MANIFEST_PATH, PROFILE_MANIFEST, 2);
  bumpMtime(CORPUS_MD_PATH, CORPUS_MD, 1);
  failWalk = true;

  assertEquals((await readResource(uri, workspace)).text, CORPUS_MD);

  bumpMtime(PROFILE_MANIFEST_PATH, revisionProfile("1"), 3);
  await assertRejects(
    () => readResource(uri, workspace),
    Error,
    "delivered document not found",
  );
});

/**
 * Build a ProjectEnv wired for a project whose profile (activated via a
 * local `./profile` specifier, mirroring `tests/e2e/delivered_test.ts`)
 * delivers a corpus document. `walk()` deliberately skips everything under
 * `profile/` — mirroring the e2e fixture's `project.yaml` `exclude:
 * profile/` — so the corpus file reaches the graph exactly once, via
 * `loadDeliveredCorpus`, not also as an ordinary project-walked file.
 *
 * @param corpusMissing - When `true`, the delivered corpus file is absent
 *   from the file map, so `loadDeliveredCorpus` emits PROFILE-DELIVERS-001.
 */
function makeCorpusEnv(corpusMissing = false): ProjectEnv {
  const files = new Map<string, string>([
    [PROJECT_YAML_PATH, PROJECT_YAML],
    [MARKSPEC_YAML_PATH, "profiles:\n  - ./profile\n"],
    [PROFILE_MANIFEST_PATH, PROFILE_MANIFEST],
    [CORPUS_MD_PATH, CORPUS_MD],
    [REQ_MD_PATH, REQ_DOC],
  ]);
  if (corpusMissing) files.delete(CORPUS_MD_PATH);
  return {
    cwd: () => PROJ,
    rootOverrides: () => [],
    readFile: (path) => Promise.resolve(files.get(path)),
    readDir: (dir) => listChildren(files.keys(), dir),
    homeDir: () => undefined,
    realPath: (path) => Promise.resolve(path),
    stat: (path) => {
      if (!files.has(path)) return Promise.reject(new Error(`ENOENT: ${path}`));
      return Promise.resolve({ mtime: 1 });
    },
    walk: async function* () {
      for (const path of files.keys()) {
        if (path.startsWith(PROFILE_DIR)) continue;
        yield path;
      }
    },
  };
}

Deno.test("createProject: delivers reflects the active profile chain", async () => {
  const proj = await createProject(makeCorpusEnv());
  assertEquals(proj.delivers.length, 1);
  assertEquals(proj.delivers[0].profileId, "platform-arch");
  assertEquals(proj.delivers[0].path, "reference/platform.md");
});

Deno.test("readDeliveredDocument: returns the file text for a known document", async () => {
  const proj = await createProject(makeCorpusEnv());
  const text = await proj.readDeliveredDocument(
    "platform-arch",
    "reference/platform.md",
  );
  assertStringIncludes(text ?? "", "Platform core service");
});

Deno.test("readDeliveredDocument: returns undefined for an unknown path", async () => {
  const proj = await createProject(makeCorpusEnv());
  const text = await proj.readDeliveredDocument(
    "platform-arch",
    "reference/nope.md",
  );
  assertEquals(text, undefined);
});

Deno.test("getCompiled: injects the delivered corpus alongside project entries", async () => {
  const proj = await createProject(makeCorpusEnv());
  const result = await proj.getCompiled();
  // 1 project entry (STK_TEST_0001) + 1 corpus entry (PLT_0001).
  assertEquals(result.entries.size, 2);
  assertExists(result.entries.get(makeDisplayId("PLT_0001")));
});

Deno.test("getCompiled: delivered corpus accepts project and profile front matter keys", async () => {
  const { env } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [MARKSPEC_YAML_PATH]: {
      content: "profiles: [./profile]\nexclude: [profile/]\n" +
        "frontMatter: {allowedKeys: [layout]}\n",
      mtime: 1,
    },
    [PROFILE_MANIFEST_PATH]: {
      content: PROFILE_MANIFEST +
        "  documents:\n    frontMatter: [{name: permalink, type: text}]\n",
      mtime: 1,
    },
    [CORPUS_MD_PATH]: {
      content: "---\nlayout: page\npermalink: /platform\n---\n\n" + CORPUS_MD,
      mtime: 1,
    },
  });
  const proj = await createProject(env);
  const result = await proj.getCompiled();
  assertEquals(
    result.entries.get(makeDisplayId("PLT_0001"))?.origin?.kind,
    "profile",
  );
  assertEquals(
    result.diagnostics.filter(({ code }) => code === "MSL-D001"),
    [],
  );
});

Deno.test("forceRefresh: still injects the delivered corpus after a forced recompile", async () => {
  const proj = await createProject(makeCorpusEnv());
  await proj.getCompiled();
  const result = await proj.forceRefresh();
  assertExists(result.entries.get(makeDisplayId("PLT_0001")));
});

Deno.test("getCompiled: surfaces PROFILE-DELIVERS-001 when a corpus file is missing", async () => {
  const proj = await createProject(makeCorpusEnv(true));
  const result = await proj.getCompiled();
  // The corpus file never reached the graph…
  assertEquals(result.entries.get(makeDisplayId("PLT_0001")), undefined);
  // …and the loader's missing-file error is surfaced in the compiled
  // context, so the MCP validate tool reports what `markspec check` would.
  assertEquals(
    result.diagnostics.some((d) => d.code === "PROFILE-DELIVERS-001"),
    true,
    `diagnostics: ${JSON.stringify(result.diagnostics.map((d) => d.code))}`,
  );
});

Deno.test("getCompiled: cache hit returns the merged corpus diagnostics (two-call)", async () => {
  // The corpus-load diagnostics are merged into the cached CompileResult on
  // the first compile. A second getCompiled() must serve that same cached
  // object (no tracked file changed), so the merged corpus diagnostics never
  // vanish on a cache hit — #674 pins this with a two-call assertion rather
  // than by inspection.
  const proj = await createProject(makeCorpusEnv(true));
  const first = await proj.getCompiled();
  const second = await proj.getCompiled();
  // Cache hit → the very same object, no recompile.
  assertStrictEquals(first, second);
  const hasDelivers = (r: typeof first) =>
    r.diagnostics.some((d) => d.code === "PROFILE-DELIVERS-001");
  assertEquals(hasDelivers(first), true);
  assertEquals(hasDelivers(second), true);
});

Deno.test("defaultEnv: rootOverrides reads flags then env vars in order", () => {
  const prevMs = Deno.env.get("MARKSPEC_PROJECT_ROOT");
  const prevCc = Deno.env.get("CLAUDE_PROJECT_DIR");
  try {
    Deno.env.set("MARKSPEC_PROJECT_ROOT", "/env/ms");
    Deno.env.set("CLAUDE_PROJECT_DIR", "/env/cc");
    const env = defaultEnv(["/flag/x"]);
    assertEquals(env.rootOverrides(), ["/flag/x", "/env/ms", "/env/cc"]);
  } finally {
    if (prevMs === undefined) Deno.env.delete("MARKSPEC_PROJECT_ROOT");
    else Deno.env.set("MARKSPEC_PROJECT_ROOT", prevMs);
    if (prevCc === undefined) Deno.env.delete("CLAUDE_PROJECT_DIR");
    else Deno.env.set("CLAUDE_PROJECT_DIR", prevCc);
  }
});

Deno.test("defaultEnv: homeDir falls back to USERPROFILE when HOME is unset", () => {
  const prevHome = Deno.env.get("HOME");
  const prevProfile = Deno.env.get("USERPROFILE");
  try {
    Deno.env.delete("HOME");
    Deno.env.set("USERPROFILE", "/profile/user");
    assertEquals(defaultEnv().homeDir(), "/profile/user");
  } finally {
    if (prevHome === undefined) Deno.env.delete("HOME");
    else Deno.env.set("HOME", prevHome);
    if (prevProfile === undefined) Deno.env.delete("USERPROFILE");
    else Deno.env.set("USERPROFILE", prevProfile);
  }
});

// ---------------------------------------------------------------------------
// Locked upstream corpus injection (federated upstream, slice 4, Task 9)
// ---------------------------------------------------------------------------

/** Cache dir `markspec lock` writes for the `product` upstream. */
const UPSTREAM_CACHE_DIR = join(
  PROJ,
  ".markspec",
  "cache",
  "upstreams",
  "product",
);
const LOCKFILE_PATH = join(PROJ, "markspec.lock");

/** A `markspec.lock` with one snapshot-carrying `[[upstream.registry]]` row. */
const LOCKFILE_TOML = `schema = 1

[meta]
markspec-schema = 1
locked-at = "2026-07-04T00:00:00Z"

[[upstream.registry]]
id = "product"
api = "https://registry.example/product"
resolved-manifest-hash = "sha256:abc"
markspec-schema = 1
version = "v2.1.0"
snapshot = "sha256:deadbeef"

[generated-cache]
edges-hash = "sha256:0"
edges-count = 0
`;

/** Manifest `markspec lock` writes into an upstream's cache dir — shape
 * matches `checkSnapshotSchema`'s expectations (schema/coreSchema = 1,
 * mirroring `core/upstream/mod_test.ts`'s `snapshotFiles` helper). */
const UPSTREAM_MANIFEST = JSON.stringify({
  markspecSchemaVersion: 1,
  generator: { release: "0.0.0-test", coreSchema: 1 },
  project: { name: "product", root: "/upstream-product" },
  counts: { entries: 1, edges: 0, byType: {} },
  entries: { format: "inline", file: "compiled.json" },
  edges: { format: "inline", file: "compiled.json" },
  sqliteMirror: null,
  federation: [],
  reserved: {},
});

/** One hand-built serialized entry — the wire shape `deserializeEntry`
 * consumes (`core/compiler/deserialize.ts`). */
const UPSTREAM_COMPILED = JSON.stringify({
  entries: {
    "SYS_UP_0001": {
      displayId: "SYS_UP_0001",
      title: "Upstream requirement",
      body: "The upstream system shall do X within 10 ms.",
      rawAttributes: [],
      typedAttributes: {},
      shape: "Authored",
      location: { file: "/upstream-product/req.md", line: 1, column: 1 },
      source: { kind: "markdown" },
      bodyTokens: [],
      id: "01HGW2Q8MNP3RSTVWXYZABCDEG",
    },
  },
});

/**
 * Build a ProjectEnv wired for a project with a locked upstream. When
 * `withLockfile` is `false` the lockfile (and its cache) are absent, so
 * `getCompiled()` sees only the project's own entry — used to prove the
 * lockfile's presence, not just the cache dir's, gates upstream injection.
 */
function makeUpstreamEnv(withLockfile = true): {
  env: ProjectEnv;
  bumpMtime: (path: string, content: string, mtime: number) => void;
} {
  const files = new Map<string, { content: string; mtime: number }>([
    [PROJECT_YAML_PATH, { content: PROJECT_YAML, mtime: 1 }],
    [REQ_MD_PATH, { content: REQ_DOC, mtime: 1 }],
  ]);
  if (withLockfile) {
    files.set(LOCKFILE_PATH, { content: LOCKFILE_TOML, mtime: 1 });
    files.set(join(UPSTREAM_CACHE_DIR, "manifest.json"), {
      content: UPSTREAM_MANIFEST,
      mtime: 1,
    });
    files.set(join(UPSTREAM_CACHE_DIR, "compiled.json"), {
      content: UPSTREAM_COMPILED,
      mtime: 1,
    });
  }
  return {
    env: {
      cwd: () => PROJ,
      rootOverrides: () => [],
      readFile: (path) => Promise.resolve(files.get(path)?.content),
      readDir: (dir) => listChildren(files.keys(), dir),
      homeDir: () => undefined,
      realPath: (path) => Promise.resolve(path),
      stat: (path) => {
        const f = files.get(path);
        if (!f) return Promise.reject(new Error(`ENOENT: ${path}`));
        return Promise.resolve({ mtime: f.mtime });
      },
      // Only project.yaml + req.md have tracked extensions; the lockfile
      // and cache JSON files are walked but never picked up as tracked
      // project files (TRACKED_EXTENSIONS excludes .lock/.json) — same
      // "walked but ignored" shape as makeCorpusEnv's profile/ files.
      walk: async function* () {
        for (const path of files.keys()) yield path;
      },
    },
    bumpMtime(path, content, mtime) {
      files.set(path, { content, mtime });
    },
  };
}

Deno.test("getCompiled: injects the locked upstream corpus alongside project entries", async () => {
  const { env } = makeUpstreamEnv();
  const proj = await createProject(env);
  const result = await proj.getCompiled();
  // 1 project entry (STK_TEST_0001) + 1 upstream entry (SYS_UP_0001).
  assertEquals(result.entries.size, 2);
  assertExists(result.entries.get(makeDisplayId("SYS_UP_0001")));
});

Deno.test("getCompiled: no markspec.lock → no upstream entries, no error", async () => {
  const { env } = makeUpstreamEnv(false);
  const proj = await createProject(env);
  const result = await proj.getCompiled();
  assertEquals(result.entries.size, 1);
  assertEquals(result.entries.get(makeDisplayId("SYS_UP_0001")), undefined);
});

Deno.test("forceRefresh: still injects the locked upstream corpus after a forced recompile", async () => {
  const { env } = makeUpstreamEnv();
  const proj = await createProject(env);
  await proj.getCompiled();
  const result = await proj.forceRefresh();
  assertExists(result.entries.get(makeDisplayId("SYS_UP_0001")));
});

Deno.test("getCompiled: a re-lock (new markspec.lock) invalidates the cache", async () => {
  // Start with no lockfile — first compile has no upstream entries.
  const { env, bumpMtime } = makeUpstreamEnv(false);
  const proj = await createProject(env);
  const first = await proj.getCompiled();
  assertEquals(first.entries.get(makeDisplayId("SYS_UP_0001")), undefined);

  // Lock the project — the lockfile + cache now appear on disk, at a new
  // mtime. isStale() must notice the lockfile mtime change even though
  // `markspec.lock` is not itself a TRACKED_EXTENSIONS project file.
  bumpMtime(LOCKFILE_PATH, LOCKFILE_TOML, 2);
  bumpMtime(join(UPSTREAM_CACHE_DIR, "manifest.json"), UPSTREAM_MANIFEST, 2);
  bumpMtime(join(UPSTREAM_CACHE_DIR, "compiled.json"), UPSTREAM_COMPILED, 2);

  const second = await proj.getCompiled();
  assertExists(second.entries.get(makeDisplayId("SYS_UP_0001")));
});

Deno.test("getCompiled: malformed markspec.lock never throws — degrades to no upstream entries", async () => {
  const { env } = makeUpstreamEnv(false);
  const brokenEnv: ProjectEnv = {
    ...env,
    readFile: (path) =>
      path === LOCKFILE_PATH
        ? Promise.resolve("this is not [[[ valid toml")
        : env.readFile(path),
    stat: (path) =>
      path === LOCKFILE_PATH ? Promise.resolve({ mtime: 1 }) : env.stat(path),
  };
  const proj = await createProject(brokenEnv);
  const result = await proj.getCompiled();
  assertEquals(result.entries.size, 1);
  assertEquals(result.entries.get(makeDisplayId("SYS_UP_0001")), undefined);
});

// NOTE on a "lock-change recompile that fails" regression test: `compile()`,
// `loadDeliveredCorpus()`, and `loadLockedUpstreams()` are all deliberately
// defensive — every per-file read failure downgrades to a diagnostic
// (`MSL-E000`, `PROFILE-DELIVERS-00x`) or a soft-fail return, never a thrown
// exception (confirmed by reading `core/compiler/mod.ts`'s per-file try/catch,
// `core/profile/delivered.ts`, and `loadLockedUpstreams()`'s own catch block).
// There is no realistic way to make `runCompile()` throw between
// `loadLockedUpstreams()` returning and the commit-on-success block through
// the public `ProjectEnv` surface without fabricating a malformed in-memory
// `Entry` that defeats the type system — too harness-heavy and disproportionate
// per the plan's own escape hatch. The existing
// "getCompiled: a re-lock (new markspec.lock) invalidates the cache" test above
// already exercises the ordering-sensitive success path unchanged by the fix
// (recompile succeeds → `lockfileMtime`/`tracked`/`cached` commit together);
// it passes unchanged after moving the `lockfileMtime` assignment down to the
// commit-on-success block. The ordering fix itself is a straightforward
// same-block move verified by code reading: `lockfileMtime = upstream.mtime`
// now sits directly beside `tracked = snapshot; cached = merged;`, so any
// future throw between `loadLockedUpstreams()` and that block leaves all
// three fields at their pre-attempt values together.

Deno.test("openProject: compiles entries under the given root", async () => {
  const root = resolve("/proj/a");
  const { env } = makeEnv({
    [join(root, "req.md")]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await openProject(root, env);
  assertEquals(proj.projectRoot, root);
  assertEquals(proj.markspecDetected, true);
  assertEquals(proj.softGateMessage, "");
  const result = await proj.getCompiled();
  assertExists(result.entries.get(makeDisplayId("STK_TEST_0001")));
});

Deno.test("openProject: ownsFile skips nested subtree", async () => {
  const subDir = join(PROJ, "sub");
  const subDoc = REQ_DOC.replace("STK_TEST_0001", "STK_TEST_0002").replace(
    "01HGW2Q8MNP3RSTVWXYZABCDEF",
    "01HGW2Q8MNP3RSTVWXYZABCDEG",
  );
  const { env, bumpMtime } = makeEnv({
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
    [join(subDir, "req.md")]: { content: subDoc, mtime: 1 },
  });
  const proj = await openProject(PROJ, env, {
    ownsFile: (path) => !path.startsWith(subDir),
  });
  const result = await proj.getCompiled();
  assertExists(result.entries.get(makeDisplayId("STK_TEST_0001")));
  assertEquals(result.entries.get(makeDisplayId("STK_TEST_0002")), undefined);
  // A new file in the nested project must not make this project stale.
  bumpMtime(join(subDir, "new.md"), subDoc, 5);
  assertStrictEquals(await proj.getCompiled(), result);
});

Deno.test("getCompiled: recompiles when a .feature file changes", async () => {
  const featurePath = EXTRA_MD_PATH.replace(/\.md$/, ".feature");
  const header = (title: string) =>
    `# [STK_TEST_0002] ${title}\n# Id: 01HGW2Q8MNP3RSTVWXYZABCDEG\nFeature: F\n  Scenario: S\n    Given a\n    Then b\n`;
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
    [featurePath]: { content: header("First"), mtime: 1 },
  });
  const proj = await createProject(env);
  const r1 = await proj.getCompiled();
  assertEquals(r1.entries.size, 2);

  bumpMtime(featurePath, header("Second"), Date.now() + 1000);
  const r2 = await proj.getCompiled();
  assertEquals(
    [...r2.entries.values()].some((e) => e.title.startsWith("Second")),
    true,
  );
});

Deno.test("getCompiled: a project.yaml dependencies edit invalidates the cache (#950)", async () => {
  const markspecYaml = join(PROJ, ".markspec.yaml");
  const profileYaml = join(PROJ, "profiles", "p", "markspec.yaml");
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [markspecYaml]: { content: "profiles:\n  - ./profiles/p\n", mtime: 1 },
    [profileYaml]: {
      content: `id: "@acme/trace"
version: 0.1.0
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      traceability:
        Satisfies:
          target: [requirement]
          cardinality: 0..3
          required: false
`,
      mtime: 1,
    },
    [REQ_MD_PATH]: {
      content: `- [REQ-0001] Response time

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: requirement
      Satisfies: ICD-0001
`,
      mtime: 1,
    },
  });
  const proj = await createProject(env);
  const first = await proj.getCompiled();
  assertEquals(first.diagnostics.some((d) => d.code === "MSL-L006"), true);
  bumpMtime(
    PROJECT_YAML_PATH,
    `${PROJECT_YAML}dependencies:\n  - url: https://example.invalid/icd.git\n    name: icd\n    version: v1.0.0\n`,
    2,
  );
  const second = await proj.getCompiled();
  assertEquals(second.diagnostics.some((d) => d.code === "MSL-T014"), true);
  assertEquals(second.diagnostics.some((d) => d.code === "MSL-L006"), false);
});

Deno.test("getCompiled: a .markspec.yaml caption-conventions edit invalidates the cache (#950)", async () => {
  const markspecYaml = join(PROJ, ".markspec.yaml");
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [markspecYaml]: { content: "profiles: []\n", mtime: 1 },
    [REQ_MD_PATH]: {
      content: `- [REQ-001] Diagram requirement

  See below.

  ![Brake diagram](brake.svg)

  Figure: Brake pressure schematic

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
      mtime: 1,
    },
  });
  const proj = await createProject(env);
  const first = await proj.getCompiled();
  assertEquals(first.diagnostics.some((d) => d.code === "MSL-C072"), false);
  bumpMtime(
    markspecYaml,
    "profiles: []\ncaption-conventions:\n  Figure: above\n",
    2,
  );
  const second = await proj.getCompiled();
  assertEquals(second.diagnostics.some((d) => d.code === "MSL-C072"), true);
});

Deno.test("getCompiled: a malformed project.yaml does not stop the compile (#950)", async () => {
  const { env } = makeEnv({
    [PROJECT_YAML_PATH]: { content: "name: [unclosed\n", mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const proj = await createProject(env);
  const compiled = await proj.getCompiled();
  assertEquals(compiled.entries.size, 1);
});

Deno.test("defaultEnv: empty discovery boundary compiles no descendant entries", async () => {
  const directory = await Deno.makeTempDir({
    prefix: "markspec-mcp-boundary-",
  });
  try {
    await Deno.writeTextFile(
      join(directory, ".markspec.yaml"),
      'profiles: []\nexclude: ["**"]\n',
    );
    await Deno.writeTextFile(join(directory, "req.md"), REQ_DOC);
    const project = await createProject(defaultEnv([directory]));
    assertEquals((await project.getCompiled()).entries.size, 0);
  } finally {
    await Deno.remove(directory, { recursive: true });
  }
});

for (const trigger of ["forced refresh", "manifest edit", "compile retry"]) {
  Deno.test(`discovery exclusions with unchanged mtime update on ${trigger}`, async () => {
    const root = await Deno.makeTempDir({ prefix: "markspec-mcp-scope-" });
    try {
      const config = join(root, ".markspec.yaml");
      const manifest = join(root, "profile", "markspec.yaml");
      const mtime = new Date("2026-01-01T00:00:00Z");
      await Deno.mkdir(dirname(manifest));
      await Deno.writeTextFile(manifest, revisionProfile("1"));
      await Deno.utime(manifest, mtime, mtime);
      await Deno.writeTextFile(config, "profiles: [./profile]\n");
      await Deno.utime(config, mtime, mtime);
      await Deno.writeTextFile(join(root, "req.md"), REQ_DOC);
      const env = defaultEnv();
      let failNextWalk = false;
      const project = await openProject(root, {
        ...env,
        walk(root, refreshScope) {
          if (failNextWalk) {
            failNextWalk = false;
            throw new Error("project walk failed");
          }
          return env.walk(root, refreshScope);
        },
      });
      assertEquals((await project.getCompiled()).entries.size, 1);

      await Deno.writeTextFile(
        config,
        "profiles: [./profile]\nexclude: [req.md]\n",
      );
      await Deno.utime(config, mtime, mtime);
      if (trigger !== "forced refresh") {
        // A manifest edit triggers the reload, but the cached scope has
        // only seen the unchanged .markspec.yaml mtime.
        const later = new Date("2026-01-02T00:00:00Z");
        await Deno.writeTextFile(manifest, revisionProfile("2"));
        await Deno.utime(manifest, later, later);
      }

      if (trigger === "compile retry") {
        failNextWalk = true;
        await assertRejects(
          () => project.getCompiled(),
          Error,
          "project walk failed",
        );
      }
      const result = trigger === "forced refresh"
        ? await project.forceRefresh()
        : await project.getCompiled();
      assertEquals(result.entries.size, 0);
      assertEquals((await project.getCompiled()).entries.size, 0);
    } finally {
      await Deno.remove(root, { recursive: true });
    }
  });
}

Deno.test("defaultEnv: discovery respects ignore rules and nested project boundaries", async () => {
  const directory = await Deno.makeTempDir({
    prefix: "markspec-mcp-discovery-",
  });
  try {
    await Deno.writeTextFile(
      join(directory, ".markspec.yaml"),
      "profiles: []\nexclude: [excluded.md]\n",
    );
    await Deno.writeTextFile(join(directory, ".gitignore"), "ignored.md\n");
    await Deno.writeTextFile(join(directory, "req.md"), REQ_DOC);
    for (const filename of ["ignored.md", "excluded.md"]) {
      await Deno.writeTextFile(join(directory, filename), REQ_DOC);
    }
    await Deno.mkdir(join(directory, "nested"));
    await Deno.writeTextFile(
      join(directory, "nested", ".markspec.yaml"),
      "profiles: []\n",
    );
    await Deno.writeTextFile(join(directory, "nested", "req.md"), REQ_DOC);
    const environment = defaultEnv([directory]);
    const discovered = [];
    for await (const filename of environment.walk(directory)) {
      discovered.push(filename);
    }
    assertEquals(discovered, [join(directory, "req.md")]);
    const project = await createProject(environment);
    assertEquals((await project.getCompiled()).entries.size, 1);
  } finally {
    await Deno.remove(directory, { recursive: true });
  }
});

Deno.test("defaultEnv: a malformed .markspec.yaml does not stop the compile or the staleness check", async () => {
  const directory = await Deno.makeTempDir({
    prefix: "markspec-mcp-malformed-",
  });
  try {
    await Deno.writeTextFile(join(directory, ".markspec.yaml"), "exclude: 5\n");
    await Deno.writeTextFile(join(directory, "req.md"), REQ_DOC);
    const project = await createProject(defaultEnv([directory]));
    assertEquals((await project.getCompiled()).entries.size, 1);
    // A second entry with its own display ID, so the count shows that
    // other.md was compiled.
    await Deno.writeTextFile(
      join(directory, "other.md"),
      "- [STK_TEST_0002] Other entry\n\n  Body.\n",
    );
    await project.forceRefresh();
    assertEquals((await project.getCompiled()).entries.size, 2);
  } finally {
    await Deno.remove(directory, { recursive: true });
  }
});

Deno.test("defaultEnv: a nested project inherits the outermost project's .gitignore", async () => {
  const directory = await Deno.makeTempDir({ prefix: "markspec-mcp-inherit-" });
  try {
    await Deno.writeTextFile(join(directory, ".gitignore"), "*.gen.md\n");
    await Deno.writeTextFile(
      join(directory, ".markspec.yaml"),
      "profiles: []\n",
    );
    const child = join(directory, "child");
    const grand = join(child, "grand");
    await Deno.mkdir(grand, { recursive: true });
    for (const folder of [child, grand]) {
      await Deno.writeTextFile(
        join(folder, "project.yaml"),
        "name: nested\nversion: 0.1.0\n",
      );
      await Deno.writeTextFile(join(folder, "req.md"), REQ_DOC);
      await Deno.writeTextFile(join(folder, "x.gen.md"), REQ_DOC);
    }
    // Started inside child/: the .gitignore above the start folder applies,
    // as `markspec check` run from child/ resolves it.
    const environment = defaultEnv([child]);
    for (const folder of [child, grand]) {
      const found = [];
      for await (const path of environment.walk(folder)) {
        if (path.endsWith(".md")) found.push(path);
      }
      assertEquals(found, [join(folder, "req.md")]);
    }
  } finally {
    await Deno.remove(directory, { recursive: true });
  }
});

Deno.test("defaultEnv: a configuration added above a project later is followed by the next walk", async () => {
  const directory = await Deno.makeTempDir({ prefix: "markspec-mcp-later-" });
  try {
    await Deno.writeTextFile(join(directory, ".gitignore"), "*.gen.md\n");
    const child = join(directory, "child");
    await Deno.mkdir(child);
    await Deno.writeTextFile(
      join(child, "project.yaml"),
      "name: a\nversion: 0.1.0\n",
    );
    await Deno.writeTextFile(join(child, "x.gen.md"), REQ_DOC);
    const environment = defaultEnv([child]);
    const walked = async () => {
      const found = [];
      for await (const path of environment.walk(child)) {
        if (path.endsWith(".md")) found.push(path);
      }
      return found;
    };
    assertEquals(await walked(), [join(child, "x.gen.md")]);
    await Deno.writeTextFile(
      join(directory, ".markspec.yaml"),
      "profiles: []\n",
    );
    assertEquals(await walked(), []);
  } finally {
    await Deno.remove(directory, { recursive: true });
  }
});

Deno.test("createWalkScopeCache: reloads a scope only when a config file changes", async () => {
  // Paths built with the platform separator, as the cache builds them, so
  // the test also holds on Windows.
  const root = resolve("/p");
  const rootConfig = join(root, ".markspec.yaml");
  const mtimes = new Map<string, number>([[rootConfig, 1]]);
  let loads = 0;
  const scopes = createWalkScopeCache(
    (path) => Promise.resolve(mtimes.get(path)),
    () => {
      loads++;
      return Promise.resolve({ exclude: [], inheritGitignoreFrom: undefined });
    },
  );
  await scopes(root);
  await scopes(root);
  assertEquals(loads, 1);
  mtimes.set(rootConfig, 2); // edited
  await scopes(root);
  assertEquals(loads, 2);
  mtimes.set(join(dirname(root), "project.yaml"), 3); // a configuration added above the root
  await scopes(root);
  assertEquals(loads, 3);
  mtimes.delete(rootConfig); // deleted
  await scopes(root);
  assertEquals(loads, 4);
  await scopes(root);
  assertEquals(loads, 4);
});

Deno.test("getCompiled: a changed project default refreshes effective entries", async () => {
  const markspecYaml = join(PROJ, ".markspec.yaml");
  const config = (discipline: string) =>
    `default-profile: false\nprofiles: []\ndefault-attributes:\n  Discipline: ${discipline}\n`;
  const { env, bumpMtime } = makeEnv({
    [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
    [markspecYaml]: { content: config("software"), mtime: 1 },
    [REQ_MD_PATH]: { content: REQ_DOC, mtime: 1 },
  });
  const project = await createProject(env);
  const before = await project.getCompiled();
  assertEquals([...before.entries.values()].map((e) => e.derivedDiscipline), [
    "software",
  ]);

  bumpMtime(markspecYaml, config("hardware"), 2);
  const after = await project.getCompiled();
  assertEquals([...after.entries.values()].map((e) => e.inheritedAttributes), [[
    {
      key: "Discipline",
      values: ["hardware"],
      source: { kind: "config", file: ".markspec.yaml" },
    },
  ]]);
});

for (const source of ["tool config", "manifest"]) {
  Deno.test(`getCompiled: front matter diagnostics follow ${source} edits`, async () => {
    const activation = "profiles: [./profile]\n";
    const manifest = revisionProfile("1");
    const { env, bumpMtime } = makeEnv({
      [PROJECT_YAML_PATH]: { content: PROJECT_YAML, mtime: 1 },
      [MARKSPEC_YAML_PATH]: { content: activation, mtime: 1 },
      [PROFILE_MANIFEST_PATH]: { content: manifest, mtime: 1 },
      [REQ_MD_PATH]: {
        content: "---\nlayout: 1.10\n---\n\n" + REQ_DOC,
        mtime: 1,
      },
    });
    const project = await createProject(env);
    const getDiagnostics = async () =>
      (await project.getCompiled()).diagnostics
        .filter(({ code }) => code === "MSL-D001");
    assertEquals((await getDiagnostics()).length, 1);

    const path = source === "tool config"
      ? MARKSPEC_YAML_PATH
      : PROFILE_MANIFEST_PATH;
    const content = source === "tool config"
      ? activation + "frontMatter: {allowedKeys: [layout]}\n"
      : manifest +
        "  documents:\n    frontMatter: [{name: layout, type: text}]\n";
    bumpMtime(path, content, 2);
    assertEquals(await getDiagnostics(), []);

    bumpMtime(path, source === "tool config" ? activation : manifest, 3);
    assertEquals((await getDiagnostics()).length, 1);
  });
}
