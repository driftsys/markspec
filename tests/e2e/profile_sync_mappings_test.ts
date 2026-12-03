import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { parse } from "@std/toml";
import { markspec, markspecInDir, markspecPersist } from "./helpers.ts";
import { setupGitFixture } from "./helpers_git.ts";

const PROFILE_MANIFEST_PATH = "profiles/base/markspec.yaml";
const PROFILE_MAPPING_PATH = "profiles/base/sync/issues.yaml";
const PROJECT_MAPPING_PATH = ".markspec/sync/project-issues.yaml";
const PROJECT_LAYER = "schema: 1\nsystem: jira\n";
const PROFILE_MAPPING = PROJECT_LAYER + `direction: bidirectional
identity: {external-id-scheme: jira}
attributes:
  - {markspec: Title, external: summary, locked: true}
  - {markspec: Status, external: status, locked: true}
  - {markspec: Labels, external: labels, locked: true}
`;

const PROJECT_FILES = {
  "project.yaml": "name: sync-demo\nversion: 0.1.0\n",
  ".markspec.yaml": "profiles:\n  - ./profiles/base\n",
  [PROFILE_MANIFEST_PATH]: `id: "@test/sync-base"
version: 1.0.0
markspec-schema: "1"
profile:
  attributes:
    - name: Status
      type: text
  sync:
    - path: sync/issues.yaml
`,
  [PROFILE_MAPPING_PATH]: PROFILE_MAPPING,
};

const BOUND_ENTRY = `- [STK_0001] A requirement

  The system shall respond within 200 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEA
      External-id: jira:ABC-1
      Status: approved
      Labels: safety
`;

/** Read the only binding's locked attribute names from the CLI output file. */
async function lockedAttributes(dir: string): Promise<string[]> {
  const lock = parse(await Deno.readTextFile(join(dir, "markspec.lock"))) as {
    "bound-entry": {
      binding: { "locked-attributes": Record<string, string> }[];
    }[];
  };
  return Object.keys(
    lock["bound-entry"][0].binding[0]["locked-attributes"],
  ).sort();
}

Deno.test("lock: a profile mapping binds an entry without a project mapping", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    "req.md": BOUND_ENTRY,
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    assertEquals(await lockedAttributes(run.dir), [
      "Labels",
      "Status",
      "Title",
    ]);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("lock: a project overlay replaces, adds and drops profile rows", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    "req.md": BOUND_ENTRY,
    [PROJECT_MAPPING_PATH]: PROJECT_LAYER + `attributes:
  - {markspec: Title, external: title}
  - {markspec: Priority, external: priority, locked: true}
  - {markspec: Status, drop: true}
`,
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    assertEquals(await lockedAttributes(run.dir), ["Labels", "Priority"]);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("lock: local write conflicts are checked on effective profile and folder rows", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    ".markspec/sync/doors.yaml": PROFILE_MAPPING.replaceAll("jira", "doors"),
  });
  try {
    assertEquals(run.code, 1, run.stderr);
    assertStringIncludes(run.stderr, "MSL-S020");
    const overlay = PROJECT_LAYER + `attributes:
  - {markspec: Title, drop: true}
  - {markspec: Status, drop: true}
  - {markspec: Labels, drop: true}
`;
    await Deno.writeTextFile(join(run.dir, PROJECT_MAPPING_PATH), overlay);
    const result = await markspecInDir(run.dir, ["lock"]);
    assertEquals(result.code, 0, result.stderr);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

for (
  const [mapping, code, message] of [
    ["schema: [\n", "MSL-S001", ""],
    [
      PROFILE_MAPPING.replace("markspec: Status", "markspec: Undeclared"),
      "MSL-S006",
      "undeclared MarkSpec attribute 'Undeclared'",
    ],
  ]
) {
  Deno.test(`lock: reports ${code} once for an invalid profile mapping before writing`, async () => {
    const run = await markspecPersist(["lock"], {
      ...PROJECT_FILES,
      [PROFILE_MAPPING_PATH]: mapping,
      "req.md": BOUND_ENTRY,
    });
    try {
      for (
        const result of [
          run,
          await markspecInDir(run.dir, ["lock", "--check"]),
        ]
      ) {
        assertEquals(result.code, 1, result.stderr);
        const diagnostics = result.stderr.split("\n").filter((line) =>
          line.startsWith(`error: ${code}:`)
        );
        assertEquals(diagnostics.length, 1, result.stderr);
        assertStringIncludes(
          diagnostics[0],
          join(run.dir, PROFILE_MAPPING_PATH),
        );
        if (message) assertStringIncludes(diagnostics[0], message);
      }
      await assertRejects(
        () => Deno.stat(join(run.dir, "markspec.lock")),
        Deno.errors.NotFound,
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

Deno.test({
  name: "lock: rejects a profile sync mapping symlink outside its package",
  ignore: Deno.build.os === "windows",
  async fn() {
    const run = await markspecPersist(["--version"], {
      ...PROJECT_FILES,
      "outside.yaml": PROFILE_MAPPING,
    });
    try {
      const path = join(run.dir, PROFILE_MAPPING_PATH);
      await Deno.remove(path);
      await Deno.symlink(join(run.dir, "outside.yaml"), path);
      const result = await markspecInDir(run.dir, ["lock"]);
      assertEquals(result.code, 1, result.stderr);
      const source = join(await Deno.realPath(run.dir), PROFILE_MAPPING_PATH);
      assertStringIncludes(
        result.stderr,
        `error: PROFILE-SYNC-005: ${source}:`,
      );
      await assertRejects(
        () => Deno.stat(join(run.dir, "markspec.lock")),
        Deno.errors.NotFound,
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  },
});

Deno.test("sync status: lists a profile-only system by its declared name without a lockfile", async () => {
  const text = await markspec(["sync", "status"], PROJECT_FILES);
  assertEquals(text.code, 0, text.stderr);
  assertStringIncludes(text.stdout, "Systems: jira");
  const json = await markspec(
    ["sync", "status", "--format", "json"],
    PROJECT_FILES,
  );
  assertEquals(json.code, 0, json.stderr);
  assertEquals(JSON.parse(json.stdout).systems, ["jira"]);
});

Deno.test("sync status: exits 1 and reports an invalid effective mapping", async () => {
  const result = await markspec(["sync", "status"], {
    ...PROJECT_FILES,
    [PROJECT_MAPPING_PATH]: PROJECT_LAYER + "direction: outbound\n",
  });
  assertEquals(result.code, 1, result.stderr);
  assertStringIncludes(result.stderr, "error: MSL-S002:");
  assertStringIncludes(result.stderr, "project-issues.yaml: Attribute 'Title'");
  assertEquals(result.stdout, "");
});

Deno.test("sync status: falls back to folder systems when npm cache lookup cannot read the environment", async () => {
  const result = await markspec(["sync", "status", "--format", "json"], {
    "project.yaml": PROJECT_FILES["project.yaml"],
    ".markspec.yaml": 'profiles:\n  - "npm:@test/sync-base@1.0.0"\n',
    [PROJECT_MAPPING_PATH]: PROJECT_LAYER,
  });
  assertEquals(result.code, 0, result.stderr);
  assertEquals(JSON.parse(result.stdout).systems, ["jira"]);
  assertEquals(
    result.stderr.trim(),
    "note: profile mappings were not read (profile cache miss)",
  );
});

Deno.test("sync status: rejects duplicate folder systems while a Git profile cache is cold", async () => {
  const result = await markspec(["sync", "status"], {
    "project.yaml": PROJECT_FILES["project.yaml"],
    ".markspec.yaml":
      'profiles:\n  - "git+https://example.invalid/sync-profile.git#v1.0.0"\n',
    [PROJECT_MAPPING_PATH]: PROJECT_LAYER,
    ".markspec/sync/duplicate.yaml": PROJECT_LAYER,
  });
  assertEquals(result.code, 1, result.stderr);
  assertStringIncludes(result.stderr, "profile mappings were not read");
  assertEquals(result.stderr.match(/error: MSL-S001:/g)?.length, 1);
  assertStringIncludes(
    result.stderr,
    "project-issues.yaml: System 'jira' has more than one mapping",
  );
  assertEquals(result.stdout, "");
});

Deno.test("sync status: reads only folder systems while a Git profile cache is cold", async () => {
  const permissions = ["--allow-run=git", "--allow-env"];
  const fixtureDir = await Deno.makeTempDir();
  try {
    const fixture = await setupGitFixture({
      workspaceDir: fixtureDir,
      name: "profile",
      files: {
        [PROFILE_MANIFEST_PATH]: PROJECT_FILES[PROFILE_MANIFEST_PATH],
        [PROFILE_MAPPING_PATH]: PROFILE_MAPPING,
      },
      tag: "v1.0.0",
    });
    const args = ["sync", "status", "--format", "json"];
    const run = await markspecPersist(args, {
      files: {
        "project.yaml": PROJECT_FILES["project.yaml"],
        ".markspec.yaml":
          `profiles:\n  - "git+${fixture.url}/profiles/base#${fixture.tag}"\n`,
        ".gitignore": "build/\n",
        ".markspec/sync/local.yaml": `schema: 1
system: doors
direction: outbound
identity: {external-id-scheme: doors}
`,
      },
      permissions,
    });
    try {
      assertEquals(run.code, 0, run.stderr);
      await assertRejects(
        () => Deno.stat(join(run.dir, ".markspec/cache")),
        Deno.errors.NotFound,
      );
      assertEquals(
        await Deno.readTextFile(join(run.dir, ".gitignore")),
        "build/\n",
      );
      assertEquals(JSON.parse(run.stdout).systems, ["doors"]);
      assertEquals(run.stderr.trim().split("\n").length, 1, run.stderr);
      assertStringIncludes(run.stderr, "profile mappings were not read");

      const lock = await markspecInDir(run.dir, ["lock"], permissions);
      assertEquals(lock.code, 0, lock.stderr);
      const before = await Deno.readTextFile(join(run.dir, ".gitignore"));
      const warm = await markspecInDir(run.dir, args);
      assertEquals(warm.code, 0, warm.stderr);
      assertEquals(JSON.parse(warm.stdout).systems, ["jira", "doors"]);
      assertEquals(warm.stderr, "");
      assertEquals(
        await Deno.readTextFile(join(run.dir, ".gitignore")),
        before,
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  } finally {
    await Deno.remove(fixtureDir, { recursive: true });
  }
});

Deno.test("sync log: discovers logs by folder mapping filename", async () => {
  const entry = {
    ts: "2026-11-01T10:00:00Z",
    op: "push",
    entryId: "01HGW2Q8MNP3RSTVWXYZABCDEA",
    displayId: "STK_0001",
    externalId: "ABC-1",
    direction: "outbound",
    attrsChanged: ["Title"],
    remoteStateBefore: "ahead",
    remoteStateAfter: "ok",
    actor: "test",
  };
  const result = await markspec(["sync", "log", "--format", "json"], {
    ...PROJECT_FILES,
    ".markspec/sync/jira.yaml": "schema: [\n",
    ".markspec/sync/jira/log.ndjson": JSON.stringify(entry) + "\n",
  });
  assertEquals(result.code, 0, result.stderr);
  assertEquals(JSON.parse(result.stdout).entries, [entry]);
});

Deno.test("compile --frozen: resolves an external ID using a profile-only mapping", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    "req.md": BOUND_ENTRY,
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    const result = await markspecInDir(run.dir, [
      "compile",
      "--frozen",
      "req.md",
    ]);
    assertEquals(result.code, 0, result.stderr);
    assertEquals(result.stderr.includes("MSL-S021"), false, result.stderr);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("lock --check and compile --frozen accept a partial project overlay on a profile mapping", async () => {
  const run = await markspecPersist(["lock"], {
    ...PROJECT_FILES,
    "req.md": BOUND_ENTRY,
    [PROJECT_MAPPING_PATH]: PROJECT_LAYER + `attributes:
  - {markspec: Labels, drop: true}
  - {markspec: Missing, drop: true}
`,
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    for (
      const result of [
        run,
        await markspecInDir(run.dir, ["lock", "--check"]),
        await markspecInDir(run.dir, ["compile", "--frozen", "req.md"]),
      ]
    ) {
      assertEquals(result.code, 0, result.stderr);
      assertEquals(result.stderr.match(/warning: MSL-S007:/g)?.length, 1);
      assertEquals(result.stderr.includes("error:"), false, result.stderr);
    }
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});
