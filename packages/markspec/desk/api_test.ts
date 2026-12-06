import {
  assert,
  assertEquals,
  assertExists,
  assertMatch,
  assertNotEquals,
  assertStringIncludes,
} from "@std/assert";
import { dirname, fromFileUrl, join } from "@std/path";
import { Ajv } from "ajv";
import {
  compile,
  type CompileResult,
  type EffectiveProfile,
  loadProfileForCommand,
  makeDisplayId,
  type ProfileChain,
  type ProseFormatter,
} from "../core/mod.ts";
import {
  buildProductTree,
  coreKindOf,
  createDeskHandler,
  DESK_API_VERSION,
  type DeskSource,
  type EntryView,
  type ProductTree,
  TAURI_ORIGINS,
  toApiPath,
} from "./api.ts";
import { MAX_PROPOSAL_CHARS } from "./proposals.ts";
import {
  buildEntryHtmlView,
  documentEtag,
  knownDisplayIds,
  projectEntriesOf,
} from "./render.ts";

const FIXTURE_ROOT = fromFileUrl(
  new URL("../../../tests/fixtures/desk-project", import.meta.url),
);
const SCHEMA_URL = new URL("../../../schemas/desk-api.json", import.meta.url);
const TOKEN = "test-token-0123456789";
const BASE = "http://127.0.0.1:4100";

async function readFile(path: string): Promise<string | undefined> {
  try {
    return await Deno.readTextFile(path);
  } catch {
    return undefined;
  }
}

async function realPath(path: string): Promise<string | undefined> {
  try {
    return await Deno.realPath(path);
  } catch {
    return undefined;
  }
}

/** A `readFileBytes` that encodes what the text reader `read` returns. */
function bytesOf(
  read: DeskSource["readFile"],
): DeskSource["readFileBytes"] {
  return async (path) => {
    const text = await read(path);
    return text === undefined ? undefined : new TextEncoder().encode(text);
  };
}

/** `readFileBytes` for handlers whose tests never send a proposal. */
function refuseRead(path: string): Promise<Uint8Array | undefined> {
  return Promise.reject(new Error(`unexpected byte read of ${path}`));
}

/** `writeFile` for handlers whose tests never write: fails the write. */
function refuseWrite(path: string): Promise<void> {
  return Promise.reject(new Error(`unexpected write to ${path}`));
}

/** Compile the fixture project with its own profile, once per test file. */
const fixture: Promise<{
  compiled: CompileResult;
  profile: EffectiveProfile;
  profileChain: ProfileChain;
}> = (async () => {
  const chain = (await loadProfileForCommand(FIXTURE_ROOT, readFile)).chain;
  assertExists(chain, "fixture profile should load");
  const files = ["hazards", "software", "stakeholder", "system"].map((f) =>
    join(FIXTURE_ROOT, "docs", `${f}.md`)
  );
  const compiled = await compile(files, {
    readFile: (p) => Deno.readTextFile(p),
    profile: chain.effective,
  });
  return { compiled, profile: chain.effective, profileChain: chain };
})();

async function handler(allowedOrigins?: readonly string[]) {
  const { compiled, profileChain } = await fixture;
  const source: DeskSource = {
    projectRoot: FIXTURE_ROOT,
    projectName: "io.example.braking",
    profileChain,
    getCompiled: () => Promise.resolve(compiled),
    readFile,
    readFileBytes: bytesOf(readFile),
    realPath,
    writeFile: refuseWrite,
  };
  return createDeskHandler({ source, token: TOKEN, allowedOrigins });
}

function get(path: string, init: RequestInit = {}): Request {
  return new Request(`${BASE}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${TOKEN}`, ...init.headers },
  });
}

/** Validate a response body against a component schema of desk-api.json. */
async function assertMatchesSchema(component: string, body: unknown) {
  const doc = JSON.parse(await Deno.readTextFile(SCHEMA_URL));
  const ajv = new Ajv({ strict: false, allErrors: true });
  ajv.addSchema(doc, "desk-api.json");
  const validate = ajv.getSchema(
    `desk-api.json#/components/schemas/${component}`,
  );
  assertExists(validate, `schema component ${component}`);
  const ok = validate(body);
  assert(ok, JSON.stringify(validate.errors, null, 2));
}

/** Entry blocks for the link cycle REQ_0001 <-> REQ_0002. */
function cycleBlocks(): string {
  return `- [REQ_0001] First

  Body.

      Satisfies: REQ_0002

- [REQ_0002] Second

  Body.

      Satisfies: REQ_0001
`;
}

/** Compile one in-memory Markdown document without a profile. */
function compileDocs(markdown: string): Promise<CompileResult> {
  const path = "/graph/doc.md";
  return compile([path], { readFile: () => Promise.resolve(markdown) });
}

Deno.test("desk api: rejects a request without a token", async () => {
  const res = await (await handler())(
    new Request(`${BASE}/api/v1/tree`),
  );
  assertEquals(res.status, 401);
  await assertMatchesSchema("Error", await res.json());
});

Deno.test("desk api: rejects a wrong token of the same length", async () => {
  const wrong = TOKEN.replace(/.$/, "X");
  const res = await (await handler())(
    new Request(`${BASE}/api/v1/tree`, {
      headers: { authorization: `Bearer ${wrong}` },
    }),
  );
  assertEquals(res.status, 401);
  await res.body?.cancel();
});

Deno.test("desk api: rejects a non-loopback Host (DNS rebinding)", async () => {
  const res = await (await handler())(
    get("/api/v1/tree", { headers: { host: "evil.example:4100" } }),
  );
  assertEquals(res.status, 403);
  await res.body?.cancel();
});

Deno.test("desk api: only GET is allowed", async () => {
  const res = await (await handler())(get("/api/v1/tree", { method: "POST" }));
  assertEquals(res.status, 405);
  await res.body?.cancel();
});

Deno.test("desk api: unknown route is 404", async () => {
  const res = await (await handler())(get("/api/v1/nope"));
  assertEquals(res.status, 404);
  assertEquals((await res.json()).error.code, "not-found");
});

Deno.test("desk api: tree reads the product as nodes and edges", async () => {
  const res = await (await handler())(get("/api/v1/tree"));
  assertEquals(res.status, 200);
  const tree = await res.json() as ProductTree;
  await assertMatchesSchema("ProductTree", tree);

  assertEquals(tree.apiVersion, 4);
  assertEquals(tree.project.name, "io.example.braking");
  // Nodes are sorted by display ID even though the fixture compiles in file
  // order.
  const { compiled } = await fixture;
  const compileOrder = [...compiled.entries.keys()] as string[];
  const sortedIds = [...compileOrder].sort();
  assertNotEquals(compileOrder, sortedIds);
  assertEquals(tree.nodes.map((n) => n.displayId), sortedIds);
  // Roots: the hazard and the stakeholder need — nothing above them.
  assertEquals(tree.roots, ["HAZ_BRK_0001", "STK_BRK_0001"]);
  const stk = tree.nodes.find((n) => n.displayId === "STK_BRK_0001")!;
  assertEquals(stk.kind, "Requirement");
  assertEquals(stk.type, "stakeholder-requirement");
  assertEquals(
    tree.nodes.find((n) => n.displayId === "SWT_BRK_0001")?.kind,
    "Test",
  );

  // Edges point from child to parent; refinement sorts before verification.
  const under = (parent: string) =>
    tree.edges.filter((e) => e.to === parent).map((e) => [
      e.from,
      e.relation,
    ]);
  assertEquals(under("SYS_BRK_0001"), [
    ["SRS_BRK_0001", "satisfies"],
    ["SRS_BRK_0002", "satisfies"],
    ["SIT_BRK_0001", "verifies"],
  ]);
  // A DAG node has one edge per parent, with that parent's relation.
  assertEquals(
    tree.edges.filter((e) => e.from === "SYS_BRK_0002").map((e) => [
      e.to,
      e.relation,
    ]),
    [["HAZ_BRK_0001", "derived-from"], ["STK_BRK_0001", "satisfies"]],
  );
  assertEquals(
    tree.nodes.filter((n) => n.displayId === "SYS_BRK_0002").length,
    1,
  );
});

Deno.test("desk api: entry by display ID carries body, attributes, links", async () => {
  const res = await (await handler())(get("/api/v1/entries/SYS_BRK_0001"));
  assertEquals(res.status, 200);
  const entry = await res.json() as EntryView;
  await assertMatchesSchema("EntryView", entry);

  assertEquals(entry.displayId, "SYS_BRK_0001");
  assertEquals(entry.id, "01JBRK00000000000000000003");
  assertEquals(entry.kind, "Requirement");
  assertEquals(entry.location.file, "docs/system.md");
  assertEquals(entry.links.outgoing, [
    {
      kind: "satisfies",
      displayId: "STK_BRK_0001",
      title: "Stop before a detected obstacle",
    },
  ]);
  assertEquals(
    entry.links.incoming.map((l) => `${l.kind}:${l.displayId}`),
    [
      "satisfies:SRS_BRK_0001",
      "satisfies:SRS_BRK_0002",
      "verifies:SIT_BRK_0001",
    ],
  );
  assert(entry.body.includes("200 ms"));
});

Deno.test("desk api: entry is also addressable by its Id", async () => {
  const res = await (await handler())(
    get("/api/v1/entries/01JBRK00000000000000000002"),
  );
  assertEquals(res.status, 200);
  assertEquals((await res.json()).displayId, "HAZ_BRK_0001");
});

Deno.test("desk api: entry attributes include inherited sources and Discipline", async () => {
  const { h, state } = await editableHandler();
  const path = join(FIXTURE_ROOT, "docs", "system.md");
  const markdown = `---
default-attributes:
  Rationale: Review note
---

${state.text}`;
  state.compiled = await compile([path], {
    readFile: () => Promise.resolve(markdown),
    profile: (await fixture).profile,
    defaults: {
      projectRoot: FIXTURE_ROOT,
      project: {
        file: join(FIXTURE_ROOT, ".markspec.yaml"),
        values: new Map([["Discipline", "software"]]),
      },
    },
  });
  const res = await h(get("/api/v1/entries/SYS_BRK_0001"));
  assertEquals(res.status, 200);
  const entry = await res.json();
  assertEquals(entry.attributes, [
    { key: "Id", value: "01JBRK00000000000000000003" },
    { key: "Satisfies", value: "STK_BRK_0001" },
    {
      key: "Rationale",
      value: "Review note",
      inherited: {
        kind: "front-matter",
        file: "docs/system.md",
        label: "docs/system.md",
      },
    },
    {
      key: "Discipline",
      value: "software",
      inherited: {
        kind: "config",
        file: ".markspec.yaml",
        label: ".markspec.yaml",
      },
    },
  ]);
  assertEquals(entry.apiVersion, 4);
  await assertMatchesSchema("EntryView", entry);
});

Deno.test("desk api: unknown entry is 404 entry-not-found", async () => {
  const res = await (await handler())(get("/api/v1/entries/STK_BRK_9999"));
  assertEquals(res.status, 404);
  const body = await res.json();
  await assertMatchesSchema("Error", body);
  assertEquals(body.error.code, "entry-not-found");
});

Deno.test("coreKindOf: walks profile extends to the core type", async () => {
  const { profile } = await fixture;
  assertEquals(coreKindOf("software-test", profile), "Test");
  assertEquals(coreKindOf("hazard", profile), "Risk");
  assertEquals(coreKindOf("Requirement", profile), "Requirement");
  assertEquals(coreKindOf(undefined, profile), undefined);
  assertEquals(coreKindOf("Requirement", undefined), "Requirement");
});

Deno.test("buildProductTree: output is deterministic", async () => {
  const { compiled, profile } = await fixture;
  assertEquals(
    JSON.stringify(buildProductTree(compiled, profile)),
    JSON.stringify(buildProductTree(compiled, profile)),
  );
});

Deno.test("buildProductTree: output does not depend on file order", async () => {
  const { profile } = await fixture;
  const files = ["hazards", "software", "stakeholder", "system"].map((f) =>
    join(FIXTURE_ROOT, "docs", `${f}.md`)
  );
  const build = async (paths: string[]) =>
    JSON.stringify(
      buildProductTree(
        await compile(paths, {
          readFile: (p) => Deno.readTextFile(p),
          profile,
        }),
        profile,
      ),
    );
  assertEquals(await build(files), await build([...files].reverse()));
});

Deno.test("desk api: malformed percent-encoding is 400 bad-request", async () => {
  const res = await (await handler())(get("/api/v1/entries/%E0%A4%A"));
  assertEquals(res.status, 400);
  const body = await res.json();
  await assertMatchesSchema("Error", body);
  assertEquals(body.error.code, "bad-request");
});

Deno.test("buildProductTree: entries in a link cycle still appear", async () => {
  const compiled = await compileDocs(`- [REQ_0001] First

  Body.

      Satisfies: REQ_0002

- [REQ_0002] Second

  Body.

      Satisfies: REQ_0001

- [REQ_0003] Child of first

  Body.

      Satisfies: REQ_0001
`);
  const tree = buildProductTree(compiled, undefined);
  // No entry is a natural root; the cycle surfaces at its lowest ID.
  assertEquals(tree.roots, ["REQ_0001"]);
  assertEquals(tree.nodes.map((n) => n.displayId), [
    "REQ_0001",
    "REQ_0002",
    "REQ_0003",
  ]);
  // Both cycle edges are kept; a client must track visited entries.
  assertEquals(tree.edges, [
    { from: "REQ_0002", to: "REQ_0001", relation: "satisfies" },
    { from: "REQ_0003", to: "REQ_0001", relation: "satisfies" },
    { from: "REQ_0001", to: "REQ_0002", relation: "satisfies" },
  ]);
});

Deno.test("buildProductTree: an entry with two parents appears once", async () => {
  const compiled = await compileDocs(`- [REQ_0001] Parent one

  Body.

- [REQ_0002] Parent two

  Body.

- [REQ_0003] Child

  Body.

      Satisfies: REQ_0001
      Satisfies: REQ_0002
`);
  const tree = buildProductTree(compiled, undefined);
  assertEquals(tree.nodes.filter((n) => n.displayId === "REQ_0003").length, 1);
  assertEquals(tree.edges, [
    { from: "REQ_0003", to: "REQ_0001", relation: "satisfies" },
    { from: "REQ_0003", to: "REQ_0002", relation: "satisfies" },
  ]);
  assertEquals(tree.roots, ["REQ_0001", "REQ_0002"]);
});

Deno.test("buildProductTree: duplicate links keep the refinement edge", async () => {
  const compiled = await compileDocs(`- [REQ_0001] Parent

  Body.

- [TST_0001] Child

  Body.

      Verifies: REQ_0001
      Satisfies: REQ_0001
`);
  const tree = buildProductTree(compiled, undefined);
  assertEquals(tree.edges, [
    { from: "TST_0001", to: "REQ_0001", relation: "satisfies" },
  ]);
});

Deno.test("buildProductTree: Satisfies and Derived-from keep the first kind name", async () => {
  const compiled = await compileDocs(`- [REQ_0001] Parent

  Body.

- [REQ_0002] Child

  Body.

      Satisfies: REQ_0001
      Derived-from: REQ_0001
`);
  const tree = buildProductTree(compiled, undefined);
  assertEquals(tree.edges, [
    { from: "REQ_0002", to: "REQ_0001", relation: "derived-from" },
  ]);
});

Deno.test("buildProductTree: a deep diamond stays linear in size", async () => {
  const levels = 40;
  const blocks: string[] = [];
  for (let level = 0; level < levels; level++) {
    for (const side of ["A", "B"]) {
      const trailer = level === 0
        ? ""
        : `\n      Satisfies: REQ_L${level - 1}A\n      Satisfies: REQ_L${
          level - 1
        }B\n`;
      blocks.push(
        `- [REQ_L${level}${side}] Level ${level}${side}\n\n  Body.\n${trailer}`,
      );
    }
  }
  const compiled = await compileDocs(blocks.join("\n"));
  const tree = buildProductTree(compiled, undefined);
  assertEquals(tree.nodes.length, 80);
  assertEquals(tree.edges.length, 156);
  assertEquals(tree.roots, ["REQ_L0A", "REQ_L0B"]);
});

Deno.test("buildProductTree: dangling and self links produce no edge", async () => {
  const compiled = await compileDocs(`- [REQ_0001] Linked to nothing real

  Body.

      Satisfies: REQ_9999
      Satisfies: REQ_0001

- [REQ_0002] Plain

  Body.
`);
  const tree = buildProductTree(compiled, undefined);
  assertEquals(tree.edges, []);
  assertEquals(tree.roots, ["REQ_0001", "REQ_0002"]);
});

Deno.test("buildProductTree: only refinement and verification links are edges", async () => {
  const compiled = await compileDocs(`- [REQ_0001] Parent

  Body.

- [REQ_0002] Other

  Body.

- [REQ_0003] Child

  Body.

      Satisfies: REQ_0001
      Depends-on: REQ_0002

- [REQ_0004] Depends only

  Body.

      Depends-on: REQ_0001
`);
  const tree = buildProductTree(compiled, undefined);
  assertEquals(tree.edges, [
    { from: "REQ_0003", to: "REQ_0001", relation: "satisfies" },
  ]);
  assertEquals(tree.roots, ["REQ_0001", "REQ_0002", "REQ_0004"]);
  await assertMatchesSchema("ProductTree", tree);
});

Deno.test("buildProductTree: cycle root follows the parentless roots", async () => {
  const compiled = await compileDocs(`${cycleBlocks()}
- [REQ_0003] Parentless

  Body.
`);
  const tree = buildProductTree(compiled, undefined);
  assertEquals(tree.roots, ["REQ_0003", "REQ_0001"]);
});

Deno.test("buildProductTree: a descendant of a cycle is not promoted as a root", async () => {
  const compiled = await compileDocs(`${cycleBlocks()}
- [REQ_0000] Child of the cycle

  Body.

      Satisfies: REQ_0001
`);
  const tree = buildProductTree(compiled, undefined);
  assertEquals(tree.roots, ["REQ_0001"]);
});

Deno.test("buildProductTree: each unreached cycle gets one root", async () => {
  const compiled = await compileDocs(`${cycleBlocks()}
- [REQ_0003] Third

  Body.

      Satisfies: REQ_0004

- [REQ_0004] Fourth

  Body.

      Satisfies: REQ_0003
`);
  const tree = buildProductTree(compiled, undefined);
  assertEquals(tree.roots, ["REQ_0001", "REQ_0003"]);
});

Deno.test("buildProductTree: Satisfies before Verifies keeps satisfies", async () => {
  const compiled = await compileDocs(`- [REQ_0001] Parent

  Body.

- [TST_0001] Child

  Body.

      Satisfies: REQ_0001
      Verifies: REQ_0001
`);
  assertEquals(buildProductTree(compiled, undefined).edges, [
    { from: "TST_0001", to: "REQ_0001", relation: "satisfies" },
  ]);
});

Deno.test("buildProductTree: Derived-from before Satisfies keeps derived-from", async () => {
  const compiled = await compileDocs(`- [REQ_0001] Parent

  Body.

- [REQ_0002] Child

  Body.

      Derived-from: REQ_0001
      Satisfies: REQ_0001
`);
  assertEquals(buildProductTree(compiled, undefined).edges, [
    { from: "REQ_0002", to: "REQ_0001", relation: "derived-from" },
  ]);
});

Deno.test("buildProductTree: a cycle with a parent in another cycle is not a root", async () => {
  const compiled = await compileDocs(`- [REQ_0001] One

  Body.

      Satisfies: REQ_0002
      Satisfies: REQ_0003

- [REQ_0002] Two

  Body.

      Satisfies: REQ_0001

- [REQ_0003] Three

  Body.

      Satisfies: REQ_0004

- [REQ_0004] Four

  Body.

      Satisfies: REQ_0003
`);
  assertEquals(buildProductTree(compiled, undefined).roots, ["REQ_0003"]);
});

Deno.test("buildProductTree: a cycle entered elsewhere is rooted at its lowest ID", async () => {
  const compiled = await compileDocs(`- [REQ_0001] Entered child

  Body.

      Satisfies: REQ_0003

- [REQ_0002] Two

  Body.

      Satisfies: REQ_0003

- [REQ_0003] Three

  Body.

      Satisfies: REQ_0002
`);
  assertEquals(buildProductTree(compiled, undefined).roots, ["REQ_0002"]);
});

Deno.test("buildProductTree: parentless entries precede source cycle roots", async () => {
  const compiled = await compileDocs(`- [REQ_0001] A

  Body.

      Satisfies: REQ_0002

- [REQ_0002] B

  Body.

      Satisfies: REQ_0001

- [REQ_0003] C

  Body.

      Satisfies: REQ_0004

- [REQ_0004] D

  Body.

      Satisfies: REQ_0003

- [REQ_0009] Parentless

  Body.
`);
  assertEquals(buildProductTree(compiled, undefined).roots, [
    "REQ_0009",
    "REQ_0001",
    "REQ_0003",
  ]);
});

Deno.test("buildProductTree: edges with the same parent sort by child", async () => {
  const compiled = await compileDocs(`- [REQ_0001] Parent

  Body.

- [REQ_0003] Later child

  Body.

      Satisfies: REQ_0001

- [REQ_0002] Earlier child

  Body.

      Satisfies: REQ_0001
`);
  const tree = buildProductTree(compiled, undefined);
  assertEquals(tree.edges, [
    { from: "REQ_0002", to: "REQ_0001", relation: "satisfies" },
    { from: "REQ_0003", to: "REQ_0001", relation: "satisfies" },
  ]);
});

Deno.test("buildProductTree: origin is formatted on delivered entries only", async () => {
  const compiled = await compileDocs(`- [REQ_0001] Delivered

  Body.

- [REQ_0002] Local

  Body.
`);
  const delivered = compiled.entries.get(makeDisplayId("REQ_0001"))!;
  const entries = new Map(compiled.entries);
  entries.set(delivered.displayId, {
    ...delivered,
    origin: { kind: "profile", profileId: "acme", profileVersion: "1.2.0" },
  });
  const tree = buildProductTree({ ...compiled, entries }, undefined);
  assertEquals(tree.nodes[0].origin, "acme@1.2.0");
  assertEquals("origin" in tree.nodes[1], false);
});

// ---------------------------------------------------------------------------
// Origin policy and CORS preflight (#824)
// ---------------------------------------------------------------------------

Deno.test("desk api: TAURI_ORIGINS lists the three Tauri webview origins", () => {
  assertEquals([...TAURI_ORIGINS], [
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
  ]);
});

Deno.test("desk api: preflight from a Tauri origin is 204 with CORS headers", async () => {
  const res = await (await handler())(
    new Request(`${BASE}/api/v1/tree`, {
      method: "OPTIONS",
      headers: { origin: "tauri://localhost" },
    }),
  );
  assertEquals(res.status, 204);
  assertEquals(await res.text(), "");
  assertEquals(
    res.headers.get("access-control-allow-origin"),
    "tauri://localhost",
  );
  assertEquals(
    res.headers.get("access-control-allow-methods"),
    "GET, POST, OPTIONS",
  );
  assertEquals(
    res.headers.get("access-control-allow-headers"),
    "Authorization, Content-Type, If-Match, If-None-Match",
  );
  assertEquals(res.headers.get("access-control-max-age"), "600");
  assertEquals(res.headers.get("vary"), "Origin");
  assertEquals(res.headers.get("cache-control"), "no-store");
});

Deno.test("desk api: preflight from an unknown origin is 403 forbidden-origin", async () => {
  const res = await (await handler())(
    new Request(`${BASE}/api/v1/tree`, {
      method: "OPTIONS",
      headers: { origin: "http://evil.example" },
    }),
  );
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error.code, "forbidden-origin");
});

Deno.test("desk api: GET from an unknown origin is 403 forbidden-origin", async () => {
  const res = await (await handler())(
    get("/api/v1/tree", { headers: { origin: "http://evil.example" } }),
  );
  assertEquals(res.status, 403);
  const body = await res.json();
  assertEquals(body.error.code, "forbidden-origin");
  assertEquals(body.error.message, "Origin is not allowed");
});

Deno.test("desk api: GET from an allowed origin carries CORS headers", async () => {
  const res = await (await handler())(
    get("/api/v1/tree", { headers: { origin: "http://tauri.localhost" } }),
  );
  assertEquals(res.status, 200);
  assertEquals(
    res.headers.get("access-control-allow-origin"),
    "http://tauri.localhost",
  );
  assertEquals(res.headers.get("vary"), "Origin");
  await res.body?.cancel();
});

Deno.test("desk api: 401 from an allowed origin is readable by the UI", async () => {
  const res = await (await handler())(
    new Request(`${BASE}/api/v1/tree`, {
      headers: { origin: "tauri://localhost" },
    }),
  );
  assertEquals(res.status, 401);
  assertEquals(
    res.headers.get("access-control-allow-origin"),
    "tauri://localhost",
  );
  assertEquals(res.headers.get("vary"), "Origin");
  await res.body?.cancel();
});

Deno.test("desk api: Origin null is 403 forbidden-origin", async () => {
  const res = await (await handler())(
    get("/api/v1/tree", { headers: { origin: "null" } }),
  );
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error.code, "forbidden-origin");
});

Deno.test("desk api: allowedOrigins adds an origin to the allowlist", async () => {
  const preflight = () =>
    new Request(`${BASE}/api/v1/tree`, {
      method: "OPTIONS",
      headers: { origin: "http://localhost:5173" },
    });
  const allowed = await (await handler(["http://localhost:5173"]))(preflight());
  assertEquals(allowed.status, 204);
  assertEquals(
    allowed.headers.get("access-control-allow-origin"),
    "http://localhost:5173",
  );
  const denied = await (await handler())(preflight());
  assertEquals(denied.status, 403);
  await denied.body?.cancel();
});

Deno.test("desk api: a request without Origin gets no CORS headers", async () => {
  const res = await (await handler())(get("/api/v1/tree"));
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("access-control-allow-origin"), null);
  await res.body?.cancel();
});

Deno.test("desk api: OPTIONS without Origin is not a preflight", async () => {
  const res = await (await handler())(
    new Request(`${BASE}/api/v1/tree`, { method: "OPTIONS" }),
  );
  assertEquals(res.status, 401);
  await res.body?.cancel();
});

Deno.test("desk api: 404 from an allowed origin carries CORS headers", async () => {
  const res = await (await handler())(
    get("/api/v1/nope", { headers: { origin: "tauri://localhost" } }),
  );
  assertEquals(res.status, 404);
  assertEquals(
    res.headers.get("access-control-allow-origin"),
    "tauri://localhost",
  );
  assertEquals(res.headers.get("vary"), "Origin");
  await res.body?.cancel();
});

function preflight(origin: string, headers: HeadersInit = {}): Request {
  return new Request(`${BASE}/api/v1/tree`, {
    method: "OPTIONS",
    headers: { origin, ...headers },
  });
}

Deno.test("desk api: allowedOrigins adds to the Tauri origins, not replaces", async () => {
  const res = await (await handler(["http://localhost:5173"]))(
    preflight("tauri://localhost"),
  );
  assertEquals(res.status, 204);
  await res.body?.cancel();
});

Deno.test("desk api: preflight from https://tauri.localhost is 204", async () => {
  const res = await (await handler())(preflight("https://tauri.localhost"));
  assertEquals(res.status, 204);
  assertEquals(
    res.headers.get("access-control-allow-origin"),
    "https://tauri.localhost",
  );
  await res.body?.cancel();
});

Deno.test("desk api: near-miss Tauri origins are 403 forbidden-origin", async () => {
  const nearMisses = [
    "tauri://localhost/",
    "TAURI://localhost",
    "http://tauri.localhost.evil.example",
    "tauri://localhost:1",
  ];
  for (const origin of nearMisses) {
    const res = await (await handler())(preflight(origin));
    assertEquals(res.status, 403, origin);
    assertEquals((await res.json()).error.code, "forbidden-origin", origin);
  }
});

Deno.test("desk api: Host guard runs before the preflight answer", async () => {
  const res = await (await handler())(
    preflight("tauri://localhost", { host: "evil.example" }),
  );
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error.code, "forbidden-host");
});

Deno.test("desk api: 405 from an allowed origin carries CORS headers", async () => {
  const res = await (await handler())(
    get("/api/v1/tree", {
      method: "POST",
      headers: { origin: "tauri://localhost" },
    }),
  );
  assertEquals(res.status, 405);
  assertEquals(
    res.headers.get("access-control-allow-origin"),
    "tauri://localhost",
  );
  assertEquals(res.headers.get("vary"), "Origin");
  await res.body?.cancel();
});

Deno.test("desk api: forbidden-origin 403 carries no CORS headers", async () => {
  const res = await (await handler())(
    get("/api/v1/tree", { headers: { origin: "http://evil.example" } }),
  );
  assertEquals(res.status, 403);
  assertEquals(res.headers.get("access-control-allow-origin"), null);
  await res.body?.cancel();
});

Deno.test("desk api: Origin check runs before the bearer check", async () => {
  const res = await (await handler())(
    new Request(`${BASE}/api/v1/tree`, {
      headers: { origin: "http://evil.example" },
    }),
  );
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error.code, "forbidden-origin");
});

Deno.test("desk api: OPTIONS without Origin and with a valid token is 405", async () => {
  const res = await (await handler())(
    get("/api/v1/tree", { method: "OPTIONS" }),
  );
  assertEquals(res.status, 405);
  await res.body?.cancel();
});

// ---------------------------------------------------------------------------
// API v3: documents, rendered entry, source text
// ---------------------------------------------------------------------------

/** Handler over an arbitrary compiled graph, reading files from the fixture. */
async function handlerFor(
  compiled: CompileResult,
  readFileFn: DeskSource["readFile"] = readFile,
) {
  const { profileChain } = await fixture;
  return createDeskHandler({
    token: TOKEN,
    source: {
      projectRoot: FIXTURE_ROOT,
      profileChain,
      getCompiled: () => Promise.resolve(compiled),
      readFile: readFileFn,
      readFileBytes: bytesOf(readFileFn),
      realPath: (p) => Promise.resolve(p),
      writeFile: refuseWrite,
    },
  });
}

/** The fixture graph with every entry of `fileSuffix` marked as upstream. */
async function withUpstreamFile(fileSuffix: string): Promise<CompileResult> {
  const { compiled } = await fixture;
  const entries = new Map(compiled.entries);
  for (const [id, entry] of compiled.entries) {
    if (entry.location.file.endsWith(fileSuffix)) {
      entries.set(id, {
        ...entry,
        origin: { kind: "upstream", upstreamId: "up", version: "1.0.0" },
      });
    }
  }
  return { ...compiled, entries };
}

Deno.test("desk api: documents renders a project Markdown file", async () => {
  const res = await (await handler())(
    get("/api/v1/documents?path=docs/system.md"),
  );
  assertEquals(res.status, 200);
  const body = await res.json();
  await assertMatchesSchema("DocumentView", body);
  assertEquals(body.path, "docs/system.md");
  assertStringIncludes(body.html, "data-display-id");
  assertEquals(
    body.entries.map((e: { displayId: string }) => e.displayId),
    ["SYS_BRK_0001", "SYS_BRK_0002", "SIT_BRK_0001"],
  );
  assertEquals(body.entries[0].anchor, "entry-SYS_BRK_0001");
});

Deno.test("desk api: documents renders cross-references for known targets", async () => {
  const res = await (await handler())(
    get("/api/v1/documents?path=docs/system.md"),
  );
  const body = await res.json();
  assertStringIncludes(
    body.html,
    '<span class="cross-ref" data-display-id="STK_BRK_0001">STK_BRK_0001</span>',
  );
});

/**
 * A handler over the fixture whose `docs/system.md` text and compiled graph
 * the test can change between requests, as an edit on disk would.
 */
async function editableHandler() {
  const { compiled, profileChain } = await fixture;
  const systemPath = join(FIXTURE_ROOT, "docs", "system.md");
  const state = {
    text: await Deno.readTextFile(systemPath),
    compiled,
    profileChain: {
      tiers: profileChain.tiers,
      get effective() {
        state.profileReads++;
        return profileChain.effective;
      },
    },
    // On `/documents`, only the render reads the chain's effective profile.
    profileReads: 0,
  };
  const readState: DeskSource["readFile"] = (p) =>
    p === systemPath ? Promise.resolve(state.text) : readFile(p);
  const h = createDeskHandler({
    token: TOKEN,
    allowedOrigins: ["http://localhost:5173"],
    source: {
      projectRoot: FIXTURE_ROOT,
      get profileChain() {
        return state.profileChain;
      },
      getCompiled: () => Promise.resolve(state.compiled),
      readFile: readState,
      readFileBytes: bytesOf(readState),
      realPath,
      writeFile: refuseWrite,
    },
  });
  return { h, state };
}

/** The graph with the title of `displayId` replaced by `title`. */
function withTitle(
  compiled: CompileResult,
  displayId: string,
  title: string,
): CompileResult {
  const entries = new Map(compiled.entries);
  const id = makeDisplayId(displayId);
  entries.set(id, { ...entries.get(id)!, title });
  return { ...compiled, entries };
}

/** The graph without the entry `displayId`. */
function withoutEntry(
  compiled: CompileResult,
  displayId: string,
): CompileResult {
  const entries = new Map(compiled.entries);
  entries.delete(makeDisplayId(displayId));
  return { ...compiled, entries };
}

const SYSTEM_DOC = "/api/v1/documents?path=docs/system.md";

async function compileSystemWithRationale(text: string, rationale: string) {
  return await compile([join(FIXTURE_ROOT, "docs", "system.md")], {
    readFile: () => Promise.resolve(text),
    profile: (await fixture).profile,
    defaults: {
      projectRoot: FIXTURE_ROOT,
      project: {
        file: join(FIXTURE_ROOT, ".markspec.yaml"),
        values: new Map([["Rationale", rationale]]),
      },
    },
  });
}

/** Script the reads and graph lookups of one request. */
async function snapshotHandler(
  reads: readonly (string | Uint8Array | undefined)[],
  graphs: readonly CompileResult[],
  profileChainAt?: (compiles: number) => ProfileChain | undefined,
) {
  const { compiled, profileChain } = await fixture;
  const calls: string[] = [];
  const writes: string[] = [];
  let readCount = 0;
  let compiles = 0;
  // The first lookup checks which file the request is allowed to read.
  const results = [compiled, ...graphs];
  const readSnapshot = () => {
    calls.push("read");
    return reads[readCount++];
  };
  const readBytes = bytesOf(readFile);
  const h = createDeskHandler({
    token: TOKEN,
    source: {
      projectRoot: FIXTURE_ROOT,
      get profileChain() {
        return profileChainAt ? profileChainAt(compiles) : profileChain;
      },
      getCompiled: () => {
        calls.push("compile");
        return Promise.resolve(results[compiles++]);
      },
      readFile: (path) => {
        if (path !== SYSTEM_PATH) return readFile(path);
        const content = readSnapshot();
        return Promise.resolve(
          typeof content === "string" ? content : undefined,
        );
      },
      readFileBytes: (path) => {
        if (path !== SYSTEM_PATH) return readBytes(path);
        const content = readSnapshot();
        return Promise.resolve(
          typeof content === "string"
            ? new TextEncoder().encode(content)
            : content,
        );
      },
      realPath: (path) => Promise.resolve(path),
      writeFile: (_path, text) => {
        writes.push(text);
        return Promise.resolve();
      },
    },
  });
  return { h, calls, writes };
}

/** Expected tag for a specific graph and text pair. */
async function snapshotEtag(graph: CompileResult, text: string) {
  const path = "docs/system.md";
  return await documentEtag(
    DESK_API_VERSION,
    graph,
    (await fixture).profileChain,
    path,
    projectEntriesOf(graph, FIXTURE_ROOT, path),
    text,
  );
}

Deno.test("desk api: document snapshot reads around the graph used to render", async () => {
  const text = await Deno.readTextFile(SYSTEM_PATH);
  const graph = await compileSystemWithRationale(text, "Snapshot rationale");
  const { h, calls } = await snapshotHandler([text, text], [graph]);
  const res = await h(get(SYSTEM_DOC));
  assertEquals(res.status, 200);
  assertEquals(calls, ["compile", "read", "compile", "read"]);
  assertEquals(res.headers.get("etag"), await snapshotEtag(graph, text));
  const { html } = await res.json();
  assertStringIncludes(html, "confirmed obstacle.");
  assertStringIncludes(html, "Snapshot rationale");
});

Deno.test("desk api: document snapshot retries with the edited text and graph", async () => {
  const before = await Deno.readTextFile(SYSTEM_PATH);
  const after = before.replace("confirmed obstacle.", "confirmed object.");
  const first = await compileSystemWithRationale(before, "Original rationale");
  const second = await compileSystemWithRationale(after, "Updated rationale");
  const { h, calls } = await snapshotHandler(
    [before, after, after, after],
    [first, second],
  );
  const res = await h(get(SYSTEM_DOC));
  assertEquals(res.status, 200);
  assertEquals(calls, [
    "compile",
    "read",
    "compile",
    "read",
    "read",
    "compile",
    "read",
  ]);
  assertEquals(res.headers.get("etag"), await snapshotEtag(second, after));
  const { html } = await res.json();
  assertStringIncludes(html, "confirmed object.");
  assertStringIncludes(html, "Updated rationale");
});

Deno.test("desk api: document snapshot returns 503 after three changing attempts", async () => {
  const { compiled } = await fixture;
  const { h, calls } = await snapshotHandler(
    ["A", "B", "C", "D", "E", "F"],
    [compiled, compiled, compiled],
  );
  const res = await h(get(SYSTEM_DOC));
  await assertError(res, 503, "file-changing");
  assertEquals(res.headers.get("retry-after"), "1");
  const attempt = ["read", "compile", "read"];
  assertEquals(calls, ["compile", ...attempt, ...attempt, ...attempt]);
});

Deno.test("desk api: document snapshot returns 404 when the file disappears on the second read", async () => {
  const text = await Deno.readTextFile(SYSTEM_PATH);
  const { compiled } = await fixture;
  const { h, calls } = await snapshotHandler([text, undefined], [compiled]);
  await assertError(await h(get(SYSTEM_DOC)), 404, "not-found");
  assertEquals(calls, ["compile", "read", "compile", "read"]);
});

Deno.test("desk api: document snapshot returns 404 when the graph has no entries for the file", async () => {
  const text = "No entries.";
  const graph = await compileSystemWithRationale(text, "Snapshot rationale");
  const { h, calls } = await snapshotHandler([text, text], [graph]);
  await assertError(await h(get(SYSTEM_DOC)), 404, "not-found");
  assertEquals(calls, ["compile", "read", "compile", "read"]);
});

Deno.test("desk api: document snapshot uses the profile chain after fetching the graph", async () => {
  const text = await Deno.readTextFile(SYSTEM_PATH);
  const { compiled, profileChain } = await fixture;
  const profileReads: number[] = [];
  const { h } = await snapshotHandler(
    ["Earlier text.", text, text, text],
    [compiled, compiled],
    (compiles) => {
      profileReads.push(compiles);
      return compiles === 3 ? profileChain : undefined;
    },
  );
  const res = await h(get(SYSTEM_DOC));
  assertEquals(res.status, 200);
  await res.body?.cancel();
  assertEquals(res.headers.get("etag"), await snapshotEtag(compiled, text));
  assertEquals(profileReads, [2, 3]);
});

Deno.test("desk api: documents renders a default and its source", async () => {
  const { h, state } = await editableHandler();
  state.compiled = await compileSystemWithRationale(state.text, "Review note");
  const res = await h(get(SYSTEM_DOC));
  assertEquals(res.status, 200);
  assertStringIncludes(
    (await res.json()).html,
    '<span class="inherited">Rationale: <code>Review note</code>' +
      " (inherited from .markspec.yaml)</span>",
  );
});

Deno.test("desk api: documents matches effective rows by both line and display ID", async () => {
  const { h, state } = await editableHandler();
  state.text = `- [SYS_BRK_0001] First requirement

      Id: 01JBRK00000000000000000003

- [SYS_BRK_0002] Second requirement

      Id: 01JBRK00000000000000000004
`;
  state.compiled = await compileSystemWithRationale(state.text, "Review note");
  state.text = state.text.replace("SYS_BRK_0001", "SYS_BRK_0003") +
    `
- [SYS_BRK_0001] Moved requirement

      Id: 01JBRK00000000000000000003
`;

  const res = await h(get(SYSTEM_DOC));
  assertEquals(res.status, 200);
  const { html } = await res.json();
  assertStringIncludes(html, 'id="entry-SYS_BRK_0003"');
  assertStringIncludes(html, 'id="entry-SYS_BRK_0001"');
  assertEquals(html.match(/Rationale: <code>Review note<\/code>/g)?.length, 1);
});

Deno.test("desk api: documents revalidates when a default changes with the same file text", async () => {
  const { h, state } = await editableHandler();
  state.compiled = await compileSystemWithRationale(state.text, "Old note");
  const first = await h(get(SYSTEM_DOC));
  assertEquals(first.status, 200);
  await first.body?.cancel();
  const etag = first.headers.get("etag");
  assertExists(etag);

  state.compiled = await compileSystemWithRationale(state.text, "New note");
  const second = await h(
    get(SYSTEM_DOC, { headers: { "if-none-match": etag } }),
  );
  assertEquals(second.status, 200);
  assertNotEquals(second.headers.get("etag"), etag);
  assertStringIncludes(
    (await second.json()).html,
    "Rationale: <code>New note</code>",
  );
});

Deno.test("desk api: documents revalidates when the compiled authored rows catch up to the file text", async () => {
  const { h, state } = await editableHandler();
  const oldText = state.text.replace(
    "      Satisfies: STK_BRK_0001",
    "      Satisfies: STK_BRK_0001\n      Rationale: Old note",
  );
  state.text = oldText.replace("Old note", "New note");
  state.compiled = await compileSystemWithRationale(oldText, "Default note");
  const first = await h(get(SYSTEM_DOC));
  assertEquals(first.status, 200);
  assertStringIncludes(
    (await first.json()).html,
    "Rationale: <code>Old note</code>",
  );
  const etag = first.headers.get("etag");
  assertExists(etag);

  state.compiled = await compileSystemWithRationale(state.text, "Default note");
  const second = await h(
    get(SYSTEM_DOC, { headers: { "if-none-match": etag } }),
  );
  assertEquals(second.status, 200);
  assertNotEquals(second.headers.get("etag"), etag);
  assertStringIncludes(
    (await second.json()).html,
    "Rationale: <code>New note</code>",
  );
});

Deno.test("desk api: documents revalidates when only a default's source changes", async () => {
  const { h, state } = await editableHandler();
  const projectDefault = "# The project supplies the rationale.";
  const oldText =
    `---\ntitle: Braking\n${projectDefault}\n---\n\n${state.text}`;
  state.text = oldText.replace(
    projectDefault,
    "default-attributes: { Rationale: Review note }",
  );
  state.compiled = await compileSystemWithRationale(oldText, "Review note");
  const first = await h(get(SYSTEM_DOC));
  assertEquals(first.status, 200);
  assertStringIncludes(
    (await first.json()).html,
    "Rationale: <code>Review note</code> (inherited from .markspec.yaml)",
  );
  const etag = first.headers.get("etag");
  assertExists(etag);

  state.compiled = await compileSystemWithRationale(state.text, "Review note");
  const second = await h(
    get(SYSTEM_DOC, { headers: { "if-none-match": etag } }),
  );
  assertEquals(second.status, 200);
  assertNotEquals(second.headers.get("etag"), etag);
  assertStringIncludes(
    (await second.json()).html,
    "Rationale: <code>Review note</code> (inherited from docs/system.md)",
  );
});

Deno.test("desk api: documents carries a strong ETag", async () => {
  const { h } = await editableHandler();
  const res = await h(get(SYSTEM_DOC));
  assertEquals(res.status, 200);
  await res.body?.cancel();
  const etag = res.headers.get("etag");
  assertExists(etag);
  assertMatch(etag, /^"[0-9a-f]{64}"$/);
});

Deno.test("desk api: documents answers a matching If-None-Match with 304", async () => {
  const { h, state } = await editableHandler();
  const first = await h(get(SYSTEM_DOC));
  await first.body?.cancel();
  const etag = first.headers.get("etag")!;
  const rendered = state.profileReads;
  assert(rendered > 0, "the 200 response renders the document");
  const second = await h(
    get(SYSTEM_DOC, { headers: { "if-none-match": etag } }),
  );
  assertEquals(second.status, 304);
  assertEquals(await second.text(), "");
  assertEquals(state.profileReads, rendered, "a 304 must not render");
  assertEquals(second.headers.get("etag"), etag);
  assertEquals(second.headers.get("cache-control"), "no-store");
});

Deno.test("desk api: document ETag follows profile-only color changes", async () => {
  const manifestPath = join(FIXTURE_ROOT, "profiles", "brk", "markspec.yaml");
  const manifest = (await Deno.readTextFile(manifestPath))
    .replace("profile:\n", "profile:\n  colors:\n    system: blue\n")
    .replace(
      "system-requirement:\n",
      "system-requirement:\n      color: system\n",
    );
  async function loadProfile(hue: "blue" | "red"): Promise<ProfileChain> {
    const { chain } = await loadProfileForCommand(
      FIXTURE_ROOT,
      (path) =>
        path === manifestPath
          ? Promise.resolve(manifest.replace("system: blue", `system: ${hue}`))
          : readFile(path),
    );
    assertExists(chain);
    return chain;
  }

  const { h, state } = await editableHandler();
  state.profileChain = await loadProfile("blue");
  const first = await h(get(SYSTEM_DOC));
  assertEquals(first.status, 200);
  assertStringIncludes(
    (await first.json()).html,
    'class="req-block hue-blue" id="entry-SYS_BRK_0001"',
  );
  const etag = first.headers.get("etag");
  assertExists(etag);
  const revalidate = () =>
    h(get(SYSTEM_DOC, { headers: { "if-none-match": etag } }));

  state.profileChain = await loadProfile("blue");
  const unchanged = await revalidate();
  assertEquals(unchanged.status, 304);
  assertEquals(unchanged.headers.get("etag"), etag);

  state.profileChain = await loadProfile("red");
  const changed = await revalidate();
  assertEquals(changed.status, 200);
  assertNotEquals(changed.headers.get("etag"), etag);
  assertStringIncludes(
    (await changed.json()).html,
    'class="req-block hue-red" id="entry-SYS_BRK_0001"',
  );
});

Deno.test("desk api: documents matches any listed or weak ETag in If-None-Match", async () => {
  const { h } = await editableHandler();
  const first = await h(get(SYSTEM_DOC));
  await first.body?.cancel();
  const etag = first.headers.get("etag")!;
  for (const header of [`"other", ${etag}`, `W/${etag}`, "*"]) {
    const res = await h(
      get(SYSTEM_DOC, { headers: { "if-none-match": header } }),
    );
    assertEquals(res.status, 304, header);
    await res.body?.cancel();
  }
});

Deno.test("desk api: documents returns the new render after the file is edited", async () => {
  const { h, state } = await editableHandler();
  const first = await h(get(SYSTEM_DOC));
  const before = await first.json();
  const etag = first.headers.get("etag")!;
  assert(!before.html.includes("Edited on disk"));
  state.text = `${state.text}\nEdited on disk.\n`;
  const second = await h(
    get(SYSTEM_DOC, { headers: { "if-none-match": etag } }),
  );
  assertEquals(second.status, 200);
  assertNotEquals(second.headers.get("etag"), etag);
  assertStringIncludes((await second.json()).html, "Edited on disk");
});

Deno.test("desk api: the ETag follows the graph's display IDs, not other files' titles", async () => {
  const { h, state } = await editableHandler();
  const etagOf = async () => {
    const res = await h(get(SYSTEM_DOC));
    await res.body?.cancel();
    return res.headers.get("etag")!;
  };
  const original = await etagOf();
  const full = state.compiled;
  // The renderer never reads titles of entries in other files.
  state.compiled = withTitle(full, "SRS_BRK_0001", "Renamed elsewhere");
  assertEquals(await etagOf(), original);
  // A known display ID can become a link anywhere in the text, escaped or
  // not, so adding or removing any entry changes the tag.
  state.compiled = withoutEntry(full, "SRS_BRK_0001");
  assertNotEquals(await etagOf(), original);
  state.compiled = withoutEntry(full, "STK_BRK_0001");
  assertNotEquals(await etagOf(), original);
});

Deno.test("desk api: an escaped display ID in the text is covered by the ETag", async () => {
  const { h, state } = await editableHandler();
  // A Markdown escape renders as the bare character, so the renderer links
  // STK_BRK_0001 here although the raw text never contains that string.
  state.text = "# Escaped\n\nSee STK\\_BRK\\_0001.\n";
  const res = await h(get(SYSTEM_DOC));
  const etag = res.headers.get("etag")!;
  assertStringIncludes(
    (await res.json()).html,
    'data-display-id="STK_BRK_0001"',
  );
  state.compiled = withoutEntry(state.compiled, "STK_BRK_0001");
  const after = await h(
    get(SYSTEM_DOC, { headers: { "if-none-match": etag } }),
  );
  assertEquals(after.status, 200);
  await after.body?.cancel();
});

Deno.test("desk api: preflight allows If-None-Match and responses expose ETag and Retry-After", async () => {
  const { h } = await editableHandler();
  const origin = "http://localhost:5173";
  const preflight = await h(
    new Request(`${BASE}${SYSTEM_DOC}`, {
      method: "OPTIONS",
      headers: { origin },
    }),
  );
  assertEquals(preflight.status, 204);
  assertEquals(
    preflight.headers.get("access-control-allow-headers"),
    "Authorization, Content-Type, If-Match, If-None-Match",
  );
  const first = await h(get(SYSTEM_DOC, { headers: { origin } }));
  await first.body?.cancel();
  assertEquals(
    first.headers.get("access-control-expose-headers"),
    "ETag, Retry-After",
  );
  const etag = first.headers.get("etag")!;
  const second = await h(
    get(SYSTEM_DOC, { headers: { origin, "if-none-match": etag } }),
  );
  assertEquals(second.status, 304);
  assertEquals(second.headers.get("access-control-allow-origin"), origin);
  assertEquals(
    second.headers.get("access-control-expose-headers"),
    "ETag, Retry-After",
  );
});

Deno.test("desk api: documents rejects missing path with 400", async () => {
  const res = await (await handler())(get("/api/v1/documents"));
  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error.code, "bad-request");
  await assertMatchesSchema("Error", body);
});

Deno.test("desk api: entries html renders one entry", async () => {
  const res = await (await handler())(get("/api/v1/entries/SYS_BRK_0001/html"));
  assertEquals(res.status, 200);
  const body = await res.json();
  await assertMatchesSchema("EntryHtmlView", body);
  assertEquals(body.displayId, "SYS_BRK_0001");
  assertStringIncludes(body.html, 'data-display-id="SYS_BRK_0001"');
  assertEquals(body.origin, undefined);
});

Deno.test("desk api: entries html renders an inherited value and its source", async () => {
  const { h, state } = await editableHandler();
  state.compiled = await compileSystemWithRationale(state.text, "Review note");
  const res = await h(get("/api/v1/entries/SYS_BRK_0001/html"));
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.apiVersion, DESK_API_VERSION);
  assertStringIncludes(
    body.html,
    '<span class="inherited">Rationale: <code>Review note</code>' +
      " (inherited from .markspec.yaml)</span>",
  );
});

Deno.test("desk api: entries html resolves a percent-encoded id with a slash", async () => {
  const compiled = await compileDocs(`- [REQ/SUB_0001] Slashed

  Body.
`);
  assert(compiled.entries.has(makeDisplayId("REQ/SUB_0001")));
  const res = await (await handlerFor(compiled))(
    get(`/api/v1/entries/${encodeURIComponent("REQ/SUB_0001")}/html`),
  );
  assertEquals(res.status, 200);
  assertEquals((await res.json()).displayId, "REQ/SUB_0001");
});

Deno.test("desk api: entries html answers 404 for an unknown entry", async () => {
  const res = await (await handler())(get("/api/v1/entries/NOPE_0001/html"));
  assertEquals(res.status, 404);
  assertEquals((await res.json()).error.code, "entry-not-found");
});

Deno.test("desk api: entries html carries origin for an upstream entry", async () => {
  const compiled = await withUpstreamFile("hazards.md");
  const res = await (await handlerFor(compiled))(
    get("/api/v1/entries/HAZ_BRK_0001/html"),
  );
  assertEquals(res.status, 200);
  const body = await res.json();
  await assertMatchesSchema("EntryHtmlView", body);
  assertEquals(body.origin, "up@1.0.0");
});

Deno.test("desk api: files returns the exact bytes of a project file", async () => {
  const res = await (await handler())(get("/api/v1/files?path=docs/system.md"));
  assertEquals(res.status, 200);
  const body = await res.json();
  await assertMatchesSchema("SourceText", body);
  assertEquals(body.path, "docs/system.md");
  assertEquals(
    body.text,
    await Deno.readTextFile(join(FIXTURE_ROOT, "docs", "system.md")),
  );
});

Deno.test("desk api: documents and files answer 404 for paths outside the allowlist", async () => {
  const noEntries = await compileDocs("# Just prose\n");
  const upstream = await withUpstreamFile("hazards.md");
  const cases: [string, CompileResult | undefined, string][] = [
    ["/api/v1/files", undefined, "../project.yaml"],
    ["/api/v1/files", undefined, join(FIXTURE_ROOT, "docs/system.md")],
    ["/api/v1/files", undefined, "%2e%2e%2fproject.yaml"],
    ["/api/v1/files", undefined, "project.yaml"],
    ["/api/v1/documents", undefined, "../project.yaml"],
    ["/api/v1/documents", undefined, "project.yaml"],
    ["/api/v1/files", noEntries, "docs/system.md"],
    ["/api/v1/files", upstream, "docs/hazards.md"],
    ["/api/v1/documents", upstream, "docs/hazards.md"],
  ];
  for (const [route, graph, path] of cases) {
    const h = graph ? await handlerFor(graph) : await handler();
    const res = await h(get(`${route}?path=${encodeURIComponent(path)}`));
    assertEquals(res.status, 404, `${route} ${path}`);
    const body = await res.json();
    assertEquals(body.error.code, "not-found", `${route} ${path}`);
  }
  // A double-encoded value decodes once by the URL parser: still not allowed.
  const res = await (await handler())(
    get("/api/v1/files?path=%2e%2e%2fproject.yaml"),
  );
  assertEquals(res.status, 404);
  await res.body?.cancel();
});

Deno.test("desk api: documents requires a Markdown path, files accepts source files", async () => {
  const compiled = await fixture.then((f) => f.compiled);
  const [first] = [...compiled.entries.values()];
  const rust = {
    ...first,
    location: { ...first.location, file: join(FIXTURE_ROOT, "src/a.rs") },
  };
  const graph = {
    ...compiled,
    entries: new Map([...compiled.entries, [makeDisplayId("RS_0001"), {
      ...rust,
      displayId: makeDisplayId("RS_0001"),
    }]]),
  };
  const h = await handlerFor(graph, () => Promise.resolve("fn main() {}\n"));
  const files = await h(get("/api/v1/files?path=src/a.rs"));
  assertEquals(files.status, 200);
  assertEquals((await files.json()).text, "fn main() {}\n");
  const docs = await h(get("/api/v1/documents?path=src/a.rs"));
  assertEquals(docs.status, 404);
  await docs.body?.cancel();
});

/** The fixture graph plus one entry located at the absolute path `file`. */
async function withEntryAt(file: string): Promise<CompileResult> {
  const { compiled } = await fixture;
  const [first] = [...compiled.entries.values()];
  const id = makeDisplayId("EXTRA_0001");
  return {
    ...compiled,
    entries: new Map([...compiled.entries, [id, {
      ...first,
      displayId: id,
      location: { ...first.location, file },
    }]]),
  };
}

Deno.test("desk api: an absolute path is never joined to the project root", async () => {
  for (const file of ["/elsewhere/notes.md", "C:/elsewhere/notes.md"]) {
    const graph = await withEntryAt(file);
    const read: string[] = [];
    const h = await handlerFor(graph, (p) => {
      read.push(p);
      return Promise.resolve("# Notes\n");
    });
    for (const route of ["/api/v1/files", "/api/v1/documents"]) {
      const res = await h(get(`${route}?path=${encodeURIComponent(file)}`));
      assertEquals(res.status, 404, `${route} ${file}`);
      assertEquals((await res.json()).error.code, "not-found");
    }
    assertEquals(read, [], file);
  }
});

Deno.test("desk api: files and documents read the resolved real path", async () => {
  const { compiled, profileChain } = await fixture;
  const resolved = join(FIXTURE_ROOT, "docs", "resolved.md");
  const read: string[] = [];
  const h = createDeskHandler({
    token: TOKEN,
    source: {
      projectRoot: FIXTURE_ROOT,
      profileChain,
      getCompiled: () => Promise.resolve(compiled),
      readFile: (p) => {
        read.push(p);
        return Promise.resolve("# Resolved\n");
      },
      readFileBytes: refuseRead,
      realPath: (p) =>
        Promise.resolve(
          p === join(FIXTURE_ROOT, "docs", "system.md") ? resolved : p,
        ),
      writeFile: refuseWrite,
    },
  });
  for (const route of ["/api/v1/files", "/api/v1/documents"]) {
    const res = await h(get(`${route}?path=docs/system.md`));
    assertEquals(res.status, 200, route);
    await res.body?.cancel();
  }
  assertEquals(read, [resolved, resolved, resolved]);
});

Deno.test("desk api: a symlink that leaves the project root is 404", async () => {
  const temp = await Deno.makeTempDir();
  try {
    const root = join(temp, "product");
    await Deno.mkdir(join(root, "docs"), { recursive: true });
    await Deno.writeTextFile(join(root, "docs", "inside.md"), "# Inside\n");
    await Deno.writeTextFile(join(temp, "outside.md"), "# Secret\n");
    await Deno.symlink(join(temp, "outside.md"), join(root, "docs", "link.md"));
    const { compiled, profileChain } = await fixture;
    const [first] = [...compiled.entries.values()];
    const entryAt = (name: string, file: string) =>
      [
        makeDisplayId(name),
        {
          ...first,
          displayId: makeDisplayId(name),
          location: { ...first.location, file },
        },
      ] as const;
    const graph: CompileResult = {
      ...compiled,
      entries: new Map([
        entryAt("IN_0001", join(root, "docs", "inside.md")),
        entryAt("LINK_0001", join(root, "docs", "link.md")),
      ]),
    };
    const h = createDeskHandler({
      token: TOKEN,
      source: {
        projectRoot: root,
        profileChain,
        getCompiled: () => Promise.resolve(graph),
        readFile,
        readFileBytes: bytesOf(readFile),
        realPath,
        writeFile: refuseWrite,
      },
    });
    const inside = await h(get("/api/v1/files?path=docs/inside.md"));
    assertEquals(inside.status, 200);
    assertEquals((await inside.json()).text, "# Inside\n");
    for (const route of ["/api/v1/files", "/api/v1/documents"]) {
      const res = await h(get(`${route}?path=docs/link.md`));
      assertEquals(res.status, 404, route);
      assertEquals((await res.json()).error.code, "not-found");
    }
  } finally {
    await Deno.remove(temp, { recursive: true });
  }
});

Deno.test("toApiPath: converts Windows separators", () => {
  assertEquals(toApiPath("C:\\p", "C:\\p\\docs\\a.md"), "docs/a.md");
  assertEquals(toApiPath("/p", "/p/docs/a.md"), "docs/a.md");
  assertEquals(toApiPath("/p/", "docs\\a.md"), "docs/a.md");
});

Deno.test("desk api: entry location uses forward slashes for Windows paths", async () => {
  const { compiled, profileChain } = await fixture;
  const entries = new Map(compiled.entries);
  for (const [id, entry] of compiled.entries) {
    entries.set(id, {
      ...entry,
      location: {
        ...entry.location,
        file: `C:\\proj\\${
          entry.location.file.slice(FIXTURE_ROOT.length + 1)
            .replace(/\//g, "\\")
        }`,
      },
    });
  }
  const handle = createDeskHandler({
    token: TOKEN,
    source: {
      projectRoot: "C:\\proj",
      profileChain,
      getCompiled: () => Promise.resolve({ ...compiled, entries }),
      readFile,
      readFileBytes: bytesOf(readFile),
      realPath,
      writeFile: refuseWrite,
    },
  });
  const res = await handle(get("/api/v1/entries/SYS_BRK_0001"));
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.location.file, "docs/system.md");
});

Deno.test("desk api: tree and entry carry origin for upstream entries", async () => {
  const compiled = await withUpstreamFile("hazards.md");
  const h = await handlerFor(compiled);
  const tree = await (await h(get("/api/v1/tree"))).json();
  const node = tree.nodes.find((n: { displayId: string }) =>
    n.displayId === "HAZ_BRK_0001"
  );
  assertEquals(node.origin, "up@1.0.0");
  const entry = await (await h(get("/api/v1/entries/HAZ_BRK_0001"))).json();
  assertEquals(entry.origin, "up@1.0.0");
});

Deno.test("desk api: ETag fields cannot run into each other", async () => {
  const { compiled } = await fixture;
  assertNotEquals(
    await documentEtag(3, compiled, undefined, "a", [], "bc"),
    await documentEtag(3, compiled, undefined, "ab", [], "c"),
  );
});

// ---------------------------------------------------------------------------
// /tree revalidation (#842)
// ---------------------------------------------------------------------------

Deno.test("desk api: tree carries a strong ETag", async () => {
  const res = await (await handler())(get("/api/v1/tree"));
  assertEquals(res.status, 200);
  await res.body?.cancel();
  const etag = res.headers.get("etag");
  assertExists(etag);
  assertMatch(etag, /^"[0-9a-f]{64}"$/);
});

Deno.test("desk api: tree answers a matching If-None-Match with 304", async () => {
  const h = await handler();
  const first = await h(get("/api/v1/tree"));
  await first.body?.cancel();
  const etag = first.headers.get("etag")!;
  for (const header of [etag, `"other", ${etag}`, `W/${etag}`, "*"]) {
    const res = await h(
      get("/api/v1/tree", { headers: { "if-none-match": header } }),
    );
    assertEquals(res.status, 304, header);
    assertEquals(await res.text(), "");
    assertEquals(res.headers.get("etag"), etag);
    assertEquals(res.headers.get("cache-control"), "no-store");
  }
});

Deno.test("desk api: tree ETag changes when an entry is removed", async () => {
  const { h, state } = await editableHandler();
  const first = await h(get("/api/v1/tree"));
  const before = await first.json() as ProductTree;
  const etag = first.headers.get("etag")!;
  const entries = new Map(state.compiled.entries);
  entries.delete(makeDisplayId("SYS_BRK_0001"));
  state.compiled = { ...state.compiled, entries };
  const second = await h(
    get("/api/v1/tree", { headers: { "if-none-match": etag } }),
  );
  assertEquals(second.status, 200);
  const after = await second.json() as ProductTree;
  assertNotEquals(second.headers.get("etag"), etag);
  assert(before.nodes.some((n) => n.displayId === "SYS_BRK_0001"));
  assert(!after.nodes.some((n) => n.displayId === "SYS_BRK_0001"));
});

Deno.test("desk api: tree ETag changes when an entry title changes", async () => {
  const { h, state } = await editableHandler();
  const first = await h(get("/api/v1/tree"));
  await first.body?.cancel();
  const etag = first.headers.get("etag")!;
  state.compiled = withTitle(state.compiled, "SYS_BRK_0001", "Renamed");
  const second = await h(
    get("/api/v1/tree", { headers: { "if-none-match": etag } }),
  );
  assertEquals(second.status, 200);
  const after = await second.json() as ProductTree;
  assertNotEquals(second.headers.get("etag"), etag);
  assertEquals(
    after.nodes.find((n) => n.displayId === "SYS_BRK_0001")?.title,
    "Renamed",
  );
});

Deno.test("desk api: tree ETag changes when a tree link is removed", async () => {
  const { h, state } = await editableHandler();
  const first = await h(get("/api/v1/tree"));
  const before = await first.json() as ProductTree;
  const etag = first.headers.get("etag")!;
  const [removed] = before.edges;
  assertExists(removed);
  state.compiled = {
    ...state.compiled,
    links: state.compiled.links.filter((l) =>
      !(l.from === removed.from && l.to === removed.to)
    ),
  };
  const second = await h(
    get("/api/v1/tree", { headers: { "if-none-match": etag } }),
  );
  assertEquals(second.status, 200);
  const after = await second.json() as ProductTree;
  assertNotEquals(second.headers.get("etag"), etag);
  assert(
    !after.edges.some((e) => e.from === removed.from && e.to === removed.to),
  );
});

Deno.test("desk api: tree ETag keeps the tag when an attribute outside the tree changes", async () => {
  const { h, state } = await editableHandler();
  const first = await h(get("/api/v1/tree"));
  await first.body?.cancel();
  const etag = first.headers.get("etag")!;
  const entries = new Map(state.compiled.entries);
  const id = makeDisplayId("SYS_BRK_0001");
  const entry = entries.get(id)!;
  entries.set(
    id,
    {
      ...entry,
      rawAttributes: [...entry.rawAttributes, { key: "Labels", value: "new" }],
    } as typeof entry,
  );
  state.compiled = { ...state.compiled, entries };
  const second = await h(
    get("/api/v1/tree", { headers: { "if-none-match": etag } }),
  );
  assertEquals(second.status, 304);
  await second.body?.cancel();
});

Deno.test("desk api: tree is built once per compiled graph", async () => {
  const { h, state } = await editableHandler();
  const first = await h(get("/api/v1/tree"));
  await first.body?.cancel();
  const reads = state.profileReads;
  assert(reads > 0, "the first request builds the tree");
  const second = await h(get("/api/v1/tree"));
  assertEquals(second.status, 200);
  await second.body?.cancel();
  assertEquals(state.profileReads, reads, "the tree is not built again");
});

Deno.test("desk api: tree ETag keeps the tag for an unchanged graph", async () => {
  const { h, state } = await editableHandler();
  const first = await h(get("/api/v1/tree"));
  await first.body?.cancel();
  const etag = first.headers.get("etag")!;
  // A new graph object with the same content, as an mtime-refreshed compile
  // of unchanged files produces.
  state.compiled = { ...state.compiled };
  const second = await h(
    get("/api/v1/tree", { headers: { "if-none-match": etag } }),
  );
  assertEquals(second.status, 304);
  await second.body?.cancel();
});

// ---------------------------------------------------------------------------
// Proposals: preview and apply one entry body (#837)
// ---------------------------------------------------------------------------

const PREVIEW = "/api/v1/proposals/preview";
const APPLY = "/api/v1/proposals/apply";
const SYSTEM_PATH = join(FIXTURE_ROOT, "docs", "system.md");
const SYS_0001_BODY =
  "  The braking system shall apply full braking torque within 200 ms of a\n  confirmed obstacle.";
const SYS_0002_BODY =
  "  The braking system shall apply braking torque through a second, independent\n  actuation path when the primary path fails.\n\n";

/** Options for {@linkcode writableHandler}. */
interface WritableOptions {
  readonly compiled?: CompileResult;
  /** The served profile; defaults to the fixture's. */
  readonly profile?: EffectiveProfile;
  readonly loadProseFormatter?: () => Promise<ProseFormatter>;
  readonly failWrite?: boolean;
  /**
   * When set, `docs/system.md` holds these bytes: the byte reader returns
   * them, and the text reader returns their lossy UTF-8 decoding, as
   * `Deno.readTextFile` does.
   */
  readonly bytes?: Uint8Array;
  /**
   * When set, the third byte read of `docs/system.md` first sets the file
   * text to this value, as a save from another application between the
   * check and the write would.
   */
  readonly textBeforeWrite?: string;
  /**
   * When set, `realPath` resolves `docs/system.md` to this path, and the
   * byte reader serves the file text under that path too, as a symbolic
   * link to it would.
   */
  readonly realSystemPath?: string;
  /**
   * With `realSystemPath`: the text served under the link path
   * `docs/system.md` itself, so a read through the link instead of the real
   * path is visible. The real path serves the file text.
   */
  readonly linkText?: string;
  /** When set, each write waits this many milliseconds before it lands. */
  readonly writeDelayMs?: number;
}

/**
 * A handler over the fixture whose `docs/system.md` text lives in `state`:
 * reads return `state.text`, and each write sets `state.text` and is
 * recorded in `state.writes`.
 */
async function writableHandler(options: WritableOptions = {}) {
  const fixed = await fixture;
  const state = {
    text: await Deno.readTextFile(SYSTEM_PATH),
    compiled: options.compiled ?? fixed.compiled,
    writes: [] as { path: string; text: string }[],
    bytes: options.bytes,
    byteReads: 0,
  };
  const h = createDeskHandler({
    token: TOKEN,
    allowedOrigins: ["http://localhost:5173"],
    loadProseFormatter: options.loadProseFormatter,
    source: {
      projectRoot: FIXTURE_ROOT,
      profileChain: options.profile
        ? { ...fixed.profileChain, effective: options.profile }
        : fixed.profileChain,
      getCompiled: () => Promise.resolve(state.compiled),
      readFile: (p) => {
        if (p === SYSTEM_PATH && options.linkText !== undefined) {
          return Promise.resolve(options.linkText);
        }
        if (p !== SYSTEM_PATH && p !== options.realSystemPath) {
          return readFile(p);
        }
        return Promise.resolve(
          state.bytes === undefined
            ? state.text
            : new TextDecoder("utf-8", { ignoreBOM: true }).decode(
              state.bytes,
            ),
        );
      },
      readFileBytes: (p) => {
        if (p === SYSTEM_PATH && options.linkText !== undefined) {
          return Promise.resolve(new TextEncoder().encode(options.linkText));
        }
        if (p !== SYSTEM_PATH && p !== options.realSystemPath) {
          return bytesOf(readFile)(p);
        }
        state.byteReads++;
        if (
          state.byteReads === 3 && options.textBeforeWrite !== undefined
        ) {
          state.text = options.textBeforeWrite;
        }
        return Promise.resolve(
          state.bytes ?? new TextEncoder().encode(state.text),
        );
      },
      realPath: (p) =>
        p === SYSTEM_PATH && options.realSystemPath !== undefined
          ? Promise.resolve(options.realSystemPath)
          : realPath(p),
      writeFile: async (path, text) => {
        if (options.failWrite) throw new Error("disk full");
        if (options.writeDelayMs !== undefined) {
          await new Promise((done) => setTimeout(done, options.writeDelayMs));
        }
        state.text = text;
        state.writes.push({ path, text });
      },
    },
  });
  return { h, state };
}

/** An authenticated POST with a JSON body (a string is sent as is). */
function post(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKEN}`,
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** A proposal request with one body change. */
function bodyChange(displayId: string, body: string) {
  return { changes: [{ displayId, kind: "body", body }] };
}

/** The current document ETag of `docs/system.md`. */
async function systemEtag(h: (r: Request) => Promise<Response>) {
  const res = await h(get(SYSTEM_DOC));
  await res.body?.cancel();
  return res.headers.get("etag")!;
}

/** Assert the error status and code of a response. */
async function assertError(res: Response, status: number, code: string) {
  assertEquals(res.status, status, code);
  const body = await res.json();
  await assertMatchesSchema("Error", body);
  assertEquals(body.error.code, code);
}

Deno.test("desk api: proposal snapshot retries before checking If-Match", async () => {
  const before = await Deno.readTextFile(SYSTEM_PATH);
  const after = before.replace("confirmed obstacle.", "confirmed object.");
  const first = await compileSystemWithRationale(before, "Original rationale");
  const second = await compileSystemWithRationale(after, "Updated rationale");
  const { h, calls } = await snapshotHandler(
    [before, after, after, after],
    [first, second],
  );
  const res = await h(post(PREVIEW, bodyChange("SYS_BRK_0001", "New body."), {
    "if-match": await snapshotEtag(second, after),
  }));
  assertEquals(res.status, 200);
  assertEquals(calls, [
    "compile",
    "read",
    "compile",
    "read",
    "read",
    "compile",
    "read",
  ]);
  assertStringIncludes(
    (await res.json()).changes[0].currentBody,
    "confirmed object.",
  );
});

for (const [action, route] of [["preview", PREVIEW], ["apply", APPLY]]) {
  Deno.test(`desk api: proposal ${action} returns 412 when the entry is absent from the snapshot graph`, async () => {
    const text = await Deno.readTextFile(SYSTEM_PATH);
    const graph = await compileSystemWithRationale(
      text.replace("SYS_BRK_0001", "SYS_BRK_0099"),
      "Snapshot rationale",
    );
    const { h, calls, writes } = await snapshotHandler([text, text, text], [
      graph,
    ]);
    const res = await h(post(route, bodyChange("SYS_BRK_0001", "New body."), {
      "if-match": await snapshotEtag(graph, text),
    }));
    await assertError(res, 412, "precondition-failed");
    assertEquals(calls, ["compile", "read", "compile", "read"]);
    assertEquals(writes, []);
  });

  Deno.test(`desk api: proposal ${action} returns 503 after three changing attempts`, async () => {
    const { compiled } = await fixture;
    const { h, calls, writes } = await snapshotHandler(
      ["A", "B", "C", "D", "E", "F"],
      [compiled, compiled, compiled],
    );
    const res = await h(post(route, bodyChange("SYS_BRK_0001", "New body."), {
      "if-match": await snapshotEtag(compiled, "F"),
    }));
    await assertError(res, 503, "file-changing");
    assertEquals(res.headers.get("retry-after"), "1");
    const attempt = ["read", "compile", "read"];
    assertEquals(calls, ["compile", ...attempt, ...attempt, ...attempt]);
    assertEquals(writes, []);
  });
}

Deno.test("desk api: proposal snapshot returns 409 when the second read is invalid UTF-8", async () => {
  const text = await Deno.readTextFile(SYSTEM_PATH);
  const { compiled } = await fixture;
  const { h, calls, writes } = await snapshotHandler(
    [text, new Uint8Array([0xff])],
    [compiled],
  );
  const res = await h(post(PREVIEW, bodyChange("SYS_BRK_0001", "New body."), {
    "if-match": await snapshotEtag(compiled, text),
  }));
  await assertError(res, 409, "entry-file-not-utf8");
  assertEquals(calls, ["compile", "read", "compile", "read"]);
  assertEquals(writes, []);
});

Deno.test("desk api: proposal apply tags the written text with the snapshot graph", async () => {
  const text = await Deno.readTextFile(SYSTEM_PATH);
  const { compiled, profile } = await fixture;
  const graph = await compile([SYSTEM_PATH], {
    readFile: () => Promise.resolve(text),
    profile,
  });
  assertNotEquals(knownDisplayIds(graph), knownDisplayIds(compiled));
  const { h, writes } = await snapshotHandler([text, text, text], [graph]);
  const res = await h(post(APPLY, bodyChange("SYS_BRK_0001", "New body."), {
    "if-match": await snapshotEtag(graph, text),
  }));
  assertEquals(res.status, 200);
  assertEquals(writes.length, 1);
  assertStringIncludes(writes[0], "  New body.");
  const tag = await snapshotEtag(graph, writes[0]);
  assertEquals(res.headers.get("etag"), tag);
  assertEquals((await res.json()).etag, tag);
});

Deno.test("desk api: preview returns the formatted proposal and writes nothing", async () => {
  const { h, state } = await writableHandler();
  const etag = await systemEtag(h);
  const res = await h(
    post(PREVIEW, bodyChange("SYS_BRK_0001", "New body."), {
      "if-match": etag,
    }),
  );
  assertEquals(res.status, 200);
  const view = await res.json();
  await assertMatchesSchema("ProposalPreview", view);
  assertEquals(view.changes[0].displayId, "SYS_BRK_0001");
  assertEquals(view.changes[0].kind, "body");
  assertEquals(view.changes[0].body, "New body.");
  assertStringIncludes(view.changes[0].currentBody, "within 200 ms");
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: preview and apply keep keyword casing under the profile's casing: preserve", async () => {
  const fixed = await fixture;
  assert(fixed.profile !== undefined);
  const conventions = new Map(fixed.profile.conventions);
  conventions.set("modal-keywords", {
    value: { name: "modal-keywords", settings: { casing: "preserve" } },
    origin: "@test/legacy",
  });
  const { h, state } = await writableHandler({
    profile: { ...fixed.profile, conventions },
  });
  const proposed = "The system SHALL act When requested.";
  const etag = await systemEtag(h);
  const preview = await h(
    post(PREVIEW, bodyChange("SYS_BRK_0001", proposed), { "if-match": etag }),
  );
  assertEquals(preview.status, 200);
  assertEquals((await preview.json()).changes[0].body, proposed);
  const applied = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", proposed), { "if-match": etag }),
  );
  assertEquals(applied.status, 200);
  assertEquals(state.writes.length, 1);
  assertStringIncludes(state.writes[0].text, `  ${proposed}`);
});

Deno.test("desk api: apply writes only the target body and returns the new ETag", async () => {
  const { h, state } = await writableHandler();
  const original = state.text;
  const etag = await systemEtag(h);
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "New body."), { "if-match": etag }),
  );
  assertEquals(res.status, 200);
  const applied = await res.json();
  await assertMatchesSchema("ProposalApplied", applied);
  assertEquals(applied.path, "docs/system.md");
  assertEquals(state.writes.length, 1);
  assertEquals(state.writes[0].path, await Deno.realPath(SYSTEM_PATH));
  assertEquals(state.text, original.replace(SYS_0001_BODY, "  New body."));
  assertEquals(applied.etag, res.headers.get("etag"));
  assertNotEquals(applied.etag, etag);
  assertEquals(await systemEtag(h), applied.etag);
});

Deno.test("desk api: apply keeps unformatted neighbours byte for byte", async () => {
  const { h, state } = await writableHandler();
  state.text = state.text.replace(
    "      Derived-from: HAZ_BRK_0001\n      Satisfies: STK_BRK_0001",
    "      Satisfies: STK_BRK_0001\n      Derived-from:   HAZ_BRK_0001",
  ).replace("independent\n", "independent   \n");
  const before = state.text;
  const etag = await systemEtag(h);
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "New body."), { "if-match": etag }),
  );
  assertEquals(res.status, 200);
  await res.body?.cancel();
  assertEquals(state.text, before.replace(SYS_0001_BODY, "  New body."));
});

Deno.test("desk api: apply keeps CRLF line endings", async () => {
  const { h, state } = await writableHandler();
  // Normalize first, so the test does not depend on how Git checked the
  // fixture out.
  state.text = state.text.replace(/\r\n/g, "\n").replaceAll("\n", "\r\n");
  const etag = await systemEtag(h);
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "New body.\n\nSecond paragraph."), {
      "if-match": etag,
    }),
  );
  assertEquals(res.status, 200);
  await res.body?.cancel();
  assertEquals(state.writes.length, 1);
  assert(!/(?<!\r)\n/.test(state.text), "no bare LF in the written text");
  assertStringIncludes(
    state.text,
    "  New body.\r\n\r\n  Second paragraph.\r\n",
  );
});

Deno.test("desk api: preview and apply answer 428 without If-Match", async () => {
  const { h, state } = await writableHandler();
  for (const route of [PREVIEW, APPLY]) {
    const res = await h(post(route, bodyChange("SYS_BRK_0001", "New body.")));
    await assertError(res, 428, "precondition-required");
  }
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: preview answers 412 after the file text changes", async () => {
  const { h, state } = await writableHandler();
  const etag = await systemEtag(h);
  state.text = `${state.text}\nEdited on disk.\n`;
  const res = await h(
    post(PREVIEW, bodyChange("SYS_BRK_0001", "New body."), {
      "if-match": etag,
    }),
  );
  await assertError(res, 412, "precondition-failed");
});

Deno.test("desk api: apply answers 412 after the file text changes", async () => {
  const { h, state } = await writableHandler();
  const etag = await systemEtag(h);
  state.text = `${state.text}\nEdited on disk.\n`;
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "New body."), { "if-match": etag }),
  );
  await assertError(res, 412, "precondition-failed");
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: a weak or wildcard If-Match is 412", async () => {
  const { h, state } = await writableHandler();
  const etag = await systemEtag(h);
  for (const header of [`W/${etag}`, "*", `"other"`]) {
    for (const route of [PREVIEW, APPLY]) {
      const res = await h(
        post(route, bodyChange("SYS_BRK_0001", "New body."), {
          "if-match": header,
        }),
      );
      await assertError(res, 412, "precondition-failed");
    }
  }
  // A list that names the current tag matches.
  const listed = await h(
    post(PREVIEW, bodyChange("SYS_BRK_0001", "New body."), {
      "if-match": `"other", ${etag}`,
    }),
  );
  assertEquals(listed.status, 200);
  await listed.body?.cancel();
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: refuses an upstream entry", async () => {
  const { h, state } = await writableHandler({
    compiled: await withUpstreamFile("system.md"),
  });
  for (const route of [PREVIEW, APPLY]) {
    const res = await h(
      post(route, bodyChange("SYS_BRK_0001", "New body."), {
        "if-match": `"any"`,
      }),
    );
    await assertError(res, 409, "entry-read-only");
  }
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: refuses an entry in a source file", async () => {
  const { h } = await writableHandler({
    compiled: await withEntryAt(join(FIXTURE_ROOT, "src", "a.rs")),
  });
  const res = await h(
    post(PREVIEW, bodyChange("EXTRA_0001", "New body."), {
      "if-match": `"any"`,
    }),
  );
  await assertError(res, 409, "entry-not-markdown");
});

Deno.test("desk api: refuses an unknown entry", async () => {
  const { h } = await writableHandler();
  const res = await h(
    post(PREVIEW, bodyChange("NOPE_0001", "New body."), {
      "if-match": await systemEtag(h),
    }),
  );
  await assertError(res, 404, "entry-not-found");
});

Deno.test("desk api: refuses a body that adds an entry line", async () => {
  const { h, state } = await writableHandler();
  const etag = await systemEtag(h);
  const sneaky =
    "Text.\n\n- [X_0001] Sneaky\n\n      Id: 01JBRK00000000000000000099";
  for (const route of [PREVIEW, APPLY]) {
    const res = await h(
      post(route, bodyChange("SYS_BRK_0001", sneaky), { "if-match": etag }),
    );
    await assertError(res, 422, "proposal-changes-entries");
  }
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: refuses an empty body and a body over 20 000 characters", async () => {
  const { h, state } = await writableHandler();
  const etag = await systemEtag(h);
  const empty = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "  \n\n"), { "if-match": etag }),
  );
  await assertError(empty, 422, "proposal-empty");
  const large = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "a ".repeat(10_001)), {
      "if-match": etag,
    }),
  );
  await assertError(large, 422, "proposal-too-large");
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: refuses an entry with an empty body", async () => {
  const { h, state } = await writableHandler();
  assertStringIncludes(state.text, SYS_0002_BODY);
  state.text = state.text.replace(SYS_0002_BODY, "");
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0002", "New body."), {
      "if-match": await systemEtag(h),
    }),
  );
  await assertError(res, 409, "entry-body-empty");
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: refuses an entry whose trailer did not parse", async () => {
  const { h, state } = await writableHandler();
  state.text = state.text.replace(
    "      Satisfies: STK_BRK_0001\n\n- [SYS_BRK_0002]",
    "      Satisfies: STK_BRK_0001\n      not a trailer line\n\n- [SYS_BRK_0002]",
  );
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "New body."), {
      "if-match": await systemEtag(h),
    }),
  );
  await assertError(res, 409, "entry-trailer-invalid");
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: refuses an entry with content after its Id: block (MSL-P025, #1052)", async () => {
  const { h, state } = await writableHandler();
  const before = state.text;
  state.text = state.text.replace(
    "      Satisfies: STK_BRK_0001\n\n- [SYS_BRK_0002]",
    "      Satisfies: STK_BRK_0001\n\n  Note: x\n\n- [SYS_BRK_0002]",
  );
  assert(state.text !== before);
  const etag = await systemEtag(h);
  for (const path of [PREVIEW, APPLY]) {
    const res = await h(
      post(path, bodyChange("SYS_BRK_0001", "New body."), {
        "if-match": etag,
      }),
    );
    await assertError(res, 409, "entry-trailer-invalid");
  }
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: refuses a malformed proposal request", async () => {
  const { h } = await writableHandler();
  const etag = await systemEtag(h);
  const one = { displayId: "SYS_BRK_0001", kind: "body", body: "New." };
  const malformed: unknown[] = [
    "{not json",
    "null",
    {},
    { changes: [] },
    { changes: [one, one] },
    { changes: [{ ...one, kind: "title" }] },
    { changes: [{ ...one, body: 3 }] },
    { changes: [{ kind: "body", body: "New." }] },
    { changes: [{ ...one, displayId: "" }] },
  ];
  for (const body of malformed) {
    const res = await h(post(PREVIEW, body, { "if-match": etag }));
    await assertError(res, 400, "bad-request");
  }
});

Deno.test("desk api: a formatter that cannot load is 422 format-failed", async () => {
  const { h, state } = await writableHandler({
    loadProseFormatter: () => Promise.reject(new Error("x")),
  });
  const etag = await systemEtag(h);
  for (const route of [PREVIEW, APPLY]) {
    const res = await h(
      post(route, bodyChange("SYS_BRK_0001", "New body."), {
        "if-match": etag,
      }),
    );
    await assertError(res, 422, "format-failed");
  }
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: a failed write is 500 write-failed", async () => {
  const { h, state } = await writableHandler({ failWrite: true });
  const original = state.text;
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "New body."), {
      "if-match": await systemEtag(h),
    }),
  );
  await assertError(res, 500, "write-failed");
  assertEquals(state.text, original);
});

Deno.test("desk api: a second apply with the same ETag is 412", async () => {
  const { h, state } = await writableHandler();
  const etag = await systemEtag(h);
  const responses = await Promise.all([
    h(post(APPLY, bodyChange("SYS_BRK_0001", "First."), { "if-match": etag })),
    h(post(APPLY, bodyChange("SYS_BRK_0001", "Second."), { "if-match": etag })),
  ]);
  assertEquals(responses.map((r) => r.status), [200, 412]);
  for (const r of responses) await r.body?.cancel();
  assertEquals(state.writes.length, 1);
  assertStringIncludes(state.text, "  First.\n");
});

Deno.test("desk api: proposal routes accept only POST", async () => {
  const { h } = await writableHandler();
  for (const route of [PREVIEW, APPLY]) {
    const res = await h(get(route));
    await assertError(res, 405, "method-not-allowed");
  }
  // The read routes still refuse POST.
  const tree = await h(post("/api/v1/tree", {}));
  await assertError(tree, 405, "method-not-allowed");
});

Deno.test("desk api: preflight allows POST, Content-Type, and If-Match", async () => {
  const res = await (await handler())(
    new Request(`${BASE}${APPLY}`, {
      method: "OPTIONS",
      headers: { origin: "tauri://localhost" },
    }),
  );
  assertEquals(res.status, 204);
  assertEquals(
    res.headers.get("access-control-allow-methods"),
    "GET, POST, OPTIONS",
  );
  assertEquals(
    res.headers.get("access-control-allow-headers"),
    "Authorization, Content-Type, If-Match, If-None-Match",
  );
  await res.body?.cancel();
});

Deno.test("desk api: proposal routes require the token and a loopback Host", async () => {
  const { h, state } = await writableHandler();
  const etag = await systemEtag(h);
  for (const route of [PREVIEW, APPLY]) {
    const noToken = await h(
      new Request(`${BASE}${route}`, {
        method: "POST",
        headers: { "if-match": etag },
        body: JSON.stringify(bodyChange("SYS_BRK_0001", "New body.")),
      }),
    );
    await assertError(noToken, 401, "unauthorized");
    const evilHost = await h(
      post(route, bodyChange("SYS_BRK_0001", "New body."), {
        "if-match": etag,
        host: "evil.example:4100",
      }),
    );
    await assertError(evilHost, 403, "forbidden-host");
  }
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: preview and apply refuse a file that is not valid UTF-8", async () => {
  // A Latin-1 byte in prose far from the target entry. A lossy read would
  // turn it into U+FFFD, and the write would change that byte.
  const text = await Deno.readTextFile(SYSTEM_PATH);
  const encoded = new TextEncoder().encode(text);
  const bytes = new Uint8Array([
    ...encoded,
    ...new TextEncoder().encode("Caf"),
    0xe9,
    0x0a,
  ]);
  const { h, state } = await writableHandler({ bytes });
  const etag = await systemEtag(h);
  for (const route of [PREVIEW, APPLY]) {
    const res = await h(
      post(route, bodyChange("SYS_BRK_0001", "New body."), {
        "if-match": etag,
      }),
    );
    await assertError(res, 409, "entry-file-not-utf8");
  }
  assertEquals(state.writes.length, 0);
});

Deno.test("desk api: apply refuses when the file changes between the check and the write", async () => {
  const original = await Deno.readTextFile(SYSTEM_PATH);
  const edited = original.replace("confirmed obstacle.", "confirmed object.");
  assertNotEquals(edited, original);
  const { h, state } = await writableHandler({ textBeforeWrite: edited });
  const etag = await systemEtag(h);
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "New body."), { "if-match": etag }),
  );
  await assertError(res, 412, "precondition-failed");
  assertEquals(state.writes.length, 0);
  assertEquals(state.text, edited);
});

Deno.test("desk api: preview and apply answer 404 for a file whose real path leaves the root", async () => {
  // `docs/system.md` is a symbolic link to a file outside the project root.
  // The byte reader would serve it, so only the real-path check refuses.
  const outside = join(dirname(FIXTURE_ROOT), "outside", "system.md");
  const { h, state } = await writableHandler({ realSystemPath: outside });
  for (const route of [PREVIEW, APPLY]) {
    const res = await h(
      post(route, bodyChange("SYS_BRK_0001", "New body."), {
        "if-match": '"any"',
      }),
    );
    await assertError(res, 404, "not-found");
  }
  assertEquals(state.byteReads, 0);
  assertEquals(state.writes, []);
});

Deno.test("desk api: apply writes the real path of a symbolic link inside the root", async () => {
  const inside = join(FIXTURE_ROOT, "docs", "real", "system.md");
  const { h, state } = await writableHandler({ realSystemPath: inside });
  const etag = await systemEtag(h);
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "New body."), { "if-match": etag }),
  );
  assertEquals(res.status, 200);
  await res.body?.cancel();
  assertEquals(state.writes.map((w) => w.path), [inside]);
});

Deno.test("desk api: concurrent applies with a slow write run one after another", async () => {
  // The write lands 100 ms after it starts. Run at the same time, both
  // applies would pass every check before either write lands, and both
  // would write. Run one after another, the second sees the new text.
  const { h, state } = await writableHandler({ writeDelayMs: 100 });
  const etag = await systemEtag(h);
  const responses = await Promise.all([
    h(post(APPLY, bodyChange("SYS_BRK_0001", "First."), { "if-match": etag })),
    h(post(APPLY, bodyChange("SYS_BRK_0001", "Second."), { "if-match": etag })),
  ]);
  assertEquals(responses.map((r) => r.status), [200, 412]);
  for (const r of responses) await r.body?.cancel();
  assertEquals(state.writes.length, 1);
  assertStringIncludes(state.text, "  First.\n");
});

Deno.test("desk api: preview and apply keep a UTF-8 BOM", async () => {
  const text = await Deno.readTextFile(SYSTEM_PATH);
  const encoded = new TextEncoder().encode(text);
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...encoded]);
  const { h, state } = await writableHandler({ bytes });
  const etag = await systemEtag(h);
  const preview = await h(
    post(PREVIEW, bodyChange("SYS_BRK_0001", "New body."), {
      "if-match": etag,
    }),
  );
  assertEquals(preview.status, 200);
  await preview.body?.cancel();
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "New body."), { "if-match": etag }),
  );
  assertEquals(res.status, 200);
  await res.body?.cancel();
  assertEquals(state.writes.length, 1);
  assertEquals(
    state.writes[0].text,
    `\uFEFF${text.replace(SYS_0001_BODY, "  New body.")}`,
  );
});

Deno.test("desk api: a proposal request body over the byte cap is 422 before it is parsed", async () => {
  // The JSON is valid and its body is short, but trailing whitespace makes
  // the request larger than any request with a body at the limit.
  const { h, state } = await writableHandler();
  const etag = await systemEtag(h);
  const json = JSON.stringify(bodyChange("SYS_BRK_0001", "New body.")) +
    " ".repeat(200_000);
  for (const route of [PREVIEW, APPLY]) {
    const res = await h(post(route, json, { "if-match": etag }));
    await assertError(res, 422, "proposal-too-large");
  }
  assertEquals(state.writes, []);
});

Deno.test("desk api: preview reads the current body through the real path", async () => {
  // The link path serves other text, so a read through `docs/system.md`
  // instead of its real path would show another current body.
  const inside = join(FIXTURE_ROOT, "docs", "real", "system.md");
  const linkText = (await Deno.readTextFile(SYSTEM_PATH)).replace(
    "within 200 ms",
    "within 999 ms",
  );
  const { h } = await writableHandler({ realSystemPath: inside, linkText });
  const etag = await systemEtag(h);
  const res = await h(
    post(PREVIEW, bodyChange("SYS_BRK_0001", "New body."), {
      "if-match": etag,
    }),
  );
  assertEquals(res.status, 200);
  const view = await res.json();
  assertStringIncludes(view.changes[0].currentBody, "within 200 ms");
});

/**
 * A proposal request for `body` padded with trailing spaces (valid JSON
 * whitespace) to exactly `bytes` UTF-8 bytes.
 */
function paddedRequest(body: string, bytes: number): string {
  const json = JSON.stringify(bodyChange("SYS_BRK_0001", body));
  const size = new TextEncoder().encode(json).length;
  assert(size <= bytes, `${size} > ${bytes}`);
  return json + " ".repeat(bytes - size);
}

Deno.test("desk api: a request of exactly 124 096 bytes is read; one byte more is 422", async () => {
  const { h } = await writableHandler();
  const etag = await systemEtag(h);
  const atCap = await h(
    post(PREVIEW, paddedRequest("New body.", 124_096), { "if-match": etag }),
  );
  assertEquals(atCap.status, 200);
  await atCap.body?.cancel();
  const overCap = await h(
    post(PREVIEW, paddedRequest("New body.", 124_097), { "if-match": etag }),
  );
  await assertError(overCap, 422, "proposal-too-large");
});

Deno.test("desk api: a body at the limit written as JSON escapes is not refused by the byte cap", async () => {
  // 20 000 characters, each as a six-byte `\uXXXX` escape: 120 000 bytes
  // of body, which the cap must allow.
  const { h } = await writableHandler();
  const etag = await systemEtag(h);
  const escaped = "\\u0061".repeat(MAX_PROPOSAL_CHARS);
  const json =
    `{"changes":[{"displayId":"SYS_BRK_0001","kind":"body","body":"${escaped}"}]}`;
  assert(json.length > 120_000 && json.length < 124_096, `${json.length}`);
  const res = await h(post(PREVIEW, json, { "if-match": etag }));
  assertEquals(res.status, 200);
  const view = await res.json();
  assertEquals(view.changes[0].body, "a".repeat(MAX_PROPOSAL_CHARS));
});

Deno.test("desk api: a declared Content-Length over the cap is 422 for a small body", async () => {
  const { h } = await writableHandler();
  const etag = await systemEtag(h);
  const request = post(PREVIEW, bodyChange("SYS_BRK_0001", "New body."), {
    "if-match": etag,
    "content-length": "999999",
  });
  assertEquals(request.headers.get("content-length"), "999999");
  await assertError(await h(request), 422, "proposal-too-large");
});

Deno.test("desk api: an oversized request without If-Match is 428", async () => {
  const { h } = await writableHandler();
  const res = await h(post(PREVIEW, paddedRequest("New body.", 200_000)));
  await assertError(res, 428, "precondition-required");
});

Deno.test("desk api: a declared Content-Length of exactly the cap is read; one more is 422", async () => {
  const { h } = await writableHandler();
  const etag = await systemEtag(h);
  const atCap = await h(
    post(PREVIEW, paddedRequest("New body.", 124_096), {
      "if-match": etag,
      "content-length": "124096",
    }),
  );
  assertEquals(atCap.status, 200);
  await atCap.body?.cancel();
  const overCap = await h(
    post(PREVIEW, paddedRequest("New body.", 124_097), {
      "if-match": etag,
      "content-length": "124097",
    }),
  );
  await assertError(overCap, 422, "proposal-too-large");
});

Deno.test("desk api: apply through a symbolic link reads and writes the real path", async () => {
  // The link path serves other text. Apply must check the bytes of the
  // real path again before the write, and write the real path.
  const inside = join(FIXTURE_ROOT, "docs", "real", "system.md");
  const linkText = (await Deno.readTextFile(SYSTEM_PATH)).replace(
    "within 200 ms",
    "within 999 ms",
  );
  const { h, state } = await writableHandler({
    realSystemPath: inside,
    linkText,
  });
  const etag = await systemEtag(h);
  const res = await h(
    post(APPLY, bodyChange("SYS_BRK_0001", "New body."), { "if-match": etag }),
  );
  assertEquals(res.status, 200);
  await res.body?.cancel();
  assertEquals(state.writes.map((w) => w.path), [inside]);
});

/**
 * A request body stream of `chunks` chunks of `chunkBytes` spaces that
 * records each pull and whether it was cancelled. With a high-water mark
 * of 0 it is pulled only when the reader asks for a chunk.
 */
function recordingStream(chunks: number, chunkBytes: number) {
  const record = { pulls: 0, cancelled: false };
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      record.pulls++;
      if (sent === chunks) {
        controller.close();
        return;
      }
      sent++;
      controller.enqueue(new TextEncoder().encode(" ".repeat(chunkBytes)));
    },
    cancel() {
      record.cancelled = true;
    },
  }, { highWaterMark: 0 });
  return { stream, record };
}

/** A proposal POST whose body is `body`, with extra headers. */
function streamPost(
  body: ReadableStream<Uint8Array>,
  headers: Record<string, string>,
): Request {
  return new Request(`${BASE}${PREVIEW}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKEN}`,
      "content-type": "application/json",
      ...headers,
    },
    body,
  });
}

Deno.test("desk api: reading a request body stops at the chunk that crosses the cap", async () => {
  // Three chunks of 50 000 bytes: the third crosses 124 096 bytes. The
  // handler must cancel the stream then, and never pull a fourth chunk.
  const { h } = await writableHandler();
  const etag = await systemEtag(h);
  const { stream, record } = recordingStream(10, 50_000);
  const res = await h(streamPost(stream, { "if-match": etag }));
  await assertError(res, 422, "proposal-too-large");
  assertEquals(record.pulls, 3);
  assert(record.cancelled);
});

Deno.test("desk api: a declared Content-Length over the cap cancels the body unread", async () => {
  const { h } = await writableHandler();
  const etag = await systemEtag(h);
  const { stream, record } = recordingStream(10, 50_000);
  const res = await h(
    streamPost(stream, { "if-match": etag, "content-length": "999999" }),
  );
  await assertError(res, 422, "proposal-too-large");
  assertEquals(record.pulls, 0);
  assert(record.cancelled);
});

Deno.test("desk render: known display IDs are reused per compiled graph", async () => {
  const compiled = await compileDocs("- [A_0001] First\n\n  Body.\n");
  assertEquals(knownDisplayIds(compiled) === knownDisplayIds(compiled), true);
  assertEquals(
    knownDisplayIds(compiled) === knownDisplayIds({ ...compiled }),
    false,
  );
});

Deno.test("desk render: multi-value Satisfies links each known ID", async () => {
  const compiled = await compileDocs(
    "- [A_0001] One\n\n  One body.\n\n- [A_0002] Two\n\n  Two body.\n\n- [X_0001] Child\n\n      Satisfies: A_0001, A_0002\n",
  );
  const entry = compiled.entries.get(makeDisplayId("X_0001"))!;
  const { html } = buildEntryHtmlView(
    DESK_API_VERSION,
    compiled,
    undefined,
    entry,
  );
  for (const id of ["A_0001", "A_0002"]) {
    assertStringIncludes(
      html,
      `<span class="cross-ref" data-display-id="${id}">${id}</span>`,
    );
  }
});

Deno.test("desk api: document entries follow source lines rather than graph order", async () => {
  const path = join(FIXTURE_ROOT, "docs", "system.md");
  const other = join(FIXTURE_ROOT, "docs", "software.md");
  const markdown =
    "- [X_0001] First\n\n  First body.\n\n- [X_0002] Second\n\n  Second body.\n";
  const compiled = await compile([other, path], {
    readFile: (file) =>
      Promise.resolve(
        file === path ? markdown : "- [Y_0001] Other\n\n  Other body.\n",
      ),
  });
  // Compilation normally preserves source order. Model an index populated by
  // incremental updates, with the later entry inserted before the earlier one.
  const entries = new Map([...compiled.entries].reverse());
  assertEquals([...entries.keys()], ["X_0002", "X_0001", "Y_0001"]);
  const h = await handlerFor(
    { ...compiled, entries },
    () => Promise.resolve(markdown),
  );
  const response = await h(get("/api/v1/documents?path=docs/system.md"));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).entries, [
    { displayId: "X_0001", anchor: "entry-X_0001" },
    { displayId: "X_0002", anchor: "entry-X_0002" },
  ]);
});
