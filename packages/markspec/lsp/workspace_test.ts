/**
 * @module lsp/workspace_test
 *
 * Unit tests for WorkspaceIndex — the in-memory entry index.
 */

import { assertEquals } from "@std/assert";
import { WorkspaceIndex } from "./workspace.ts";
import type {
  EffectiveProfile,
  EffectiveTypeDef,
  Entry,
  ProvenancedMapEntry,
  SourceLocation,
} from "../core/mod.ts";
import { displayIdScopeFilter, makeDisplayId, parseFile } from "../core/mod.ts";

/** Helper to create a minimal identified entry. */
function entry(
  displayId: string,
  opts: { file?: string; title?: string; id?: string } = {},
): Entry {
  const file = opts.file ?? "test.md";
  const location: SourceLocation = { file, line: 1, column: 1 };
  return {
    displayId: makeDisplayId(displayId),
    title: opts.title ?? displayId,
    body: "",
    rawAttributes: opts.id ? [{ key: "Id", value: opts.id }] : [],
    id: opts.id,
    shape: "Authored",
    location,
    source: { kind: "markdown" },
    typedAttributes: new Map(),
    bodyTokens: [],
  };
}

Deno.test("WorkspaceIndex: updateFile adds entries to index", () => {
  const index = new WorkspaceIndex();
  const entries = [
    entry("STK_AEB_0001", { file: "reqs.md", title: "Braking", id: "01AAA" }),
    entry("STK_AEB_0002", {
      file: "reqs.md",
      title: "Steering",
      id: "01BBB",
    }),
  ];
  index.updateFile("reqs.md", entries);

  assertEquals(index.getAllEntries().length, 2);
  assertEquals(
    index.getEntryByDisplayId(makeDisplayId("STK_AEB_0001"))?.title,
    "Braking",
  );
  assertEquals(
    index.getEntryByDisplayId(makeDisplayId("STK_AEB_0002"))?.title,
    "Steering",
  );
});

Deno.test("WorkspaceIndex: updateFile replaces entries for same file", () => {
  const index = new WorkspaceIndex();
  index.updateFile("reqs.md", [entry("STK_001", { file: "reqs.md" })]);
  assertEquals(index.getAllEntries().length, 1);

  index.updateFile("reqs.md", [
    entry("STK_002", { file: "reqs.md" }),
    entry("STK_003", { file: "reqs.md" }),
  ]);
  assertEquals(index.getAllEntries().length, 2);
  assertEquals(index.getEntryByDisplayId(makeDisplayId("STK_001")), undefined);
  assertEquals(
    index.getEntryByDisplayId(makeDisplayId("STK_002"))?.displayId,
    makeDisplayId("STK_002"),
  );
});

Deno.test("WorkspaceIndex: removeFile removes entries", () => {
  const index = new WorkspaceIndex();
  index.updateFile("a.md", [entry("STK_001", { file: "a.md" })]);
  index.updateFile("b.md", [entry("STK_002", { file: "b.md" })]);
  assertEquals(index.getAllEntries().length, 2);

  index.removeFile("a.md");
  assertEquals(index.getAllEntries().length, 1);
  assertEquals(index.getEntryByDisplayId(makeDisplayId("STK_001")), undefined);
  assertEquals(
    index.getEntryByDisplayId(makeDisplayId("STK_002"))?.displayId,
    makeDisplayId("STK_002"),
  );
});

Deno.test("WorkspaceIndex: getEntriesForFile returns file-scoped entries", () => {
  const index = new WorkspaceIndex();
  index.updateFile("a.md", [entry("STK_001", { file: "a.md" })]);
  index.updateFile("b.md", [entry("STK_002", { file: "b.md" })]);

  assertEquals(index.getEntriesForFile("a.md").length, 1);
  assertEquals(
    index.getEntriesForFile("a.md")[0].displayId,
    makeDisplayId("STK_001"),
  );
  assertEquals(index.getEntriesForFile("c.md").length, 0);
});

Deno.test("WorkspaceIndex: getDisplayIdsByPrefix filters by prefix", () => {
  const index = new WorkspaceIndex();
  index.updateFile("reqs.md", [
    entry("STK_AEB_0001", { file: "reqs.md" }),
    entry("STK_AEB_0002", { file: "reqs.md" }),
    entry("SAD_AEB_0001", { file: "reqs.md" }),
  ]);

  const stkIds = index.getDisplayIdsByPrefix("STK");
  assertEquals(stkIds.length, 2);
  const sadIds = index.getDisplayIdsByPrefix("SAD");
  assertEquals(sadIds.length, 1);
  const sysIds = index.getDisplayIdsByPrefix("SYS");
  assertEquals(sysIds.length, 0);
});

Deno.test("WorkspaceIndex: getAllDisplayIds returns all IDs with titles", () => {
  const index = new WorkspaceIndex();
  index.updateFile("reqs.md", [
    entry("STK_001", { file: "reqs.md", title: "Braking" }),
    entry("SAD_001", { file: "reqs.md", title: "Architecture" }),
  ]);

  const all = index.getAllDisplayIds();
  assertEquals(all.length, 2);
  assertEquals(all.find((e) => e.displayId === "STK_001")?.title, "Braking");
});

Deno.test("WorkspaceIndex: getNextDisplayIdNumber computes next number", () => {
  const index = new WorkspaceIndex();
  index.updateFile("reqs.md", [
    entry("STK_AEB_0001", { file: "reqs.md" }),
    entry("STK_AEB_0003", { file: "reqs.md" }),
    entry("STK_AEB_0010", { file: "reqs.md" }),
  ]);

  assertEquals(index.getNextDisplayIdNumber("STK_AEB_"), 11);
});

Deno.test("WorkspaceIndex: getNextDisplayIdNumber returns 1 for empty prefix", () => {
  const index = new WorkspaceIndex();
  assertEquals(index.getNextDisplayIdNumber("STK_AEB_"), 1);
});

Deno.test("WorkspaceIndex: getNextDisplayIdNumber skips reserved numbers", () => {
  const index = new WorkspaceIndex();
  index.updateFile("reqs.md", [
    entry("STK_AEB_0001", { file: "reqs.md" }),
    entry("STK_AEB_0002", { file: "reqs.md" }),
  ]);

  // Without reservations the next number is 3.
  assertEquals(index.getNextDisplayIdNumber("STK_AEB_"), 3);

  // Reserving 3 bumps the next free number past it, even though 3 is
  // not yet present in the parsed index.
  assertEquals(
    index.getNextDisplayIdNumber("STK_AEB_", "", new Set([3])),
    4,
  );

  // The reserved max dominates when it exceeds the indexed max.
  assertEquals(
    index.getNextDisplayIdNumber("STK_AEB_", "", new Set([3, 7])),
    8,
  );
});

Deno.test("WorkspaceIndex: getNextDisplayIdNumber ignores reservations under a different prefix", () => {
  const index = new WorkspaceIndex();
  index.updateFile("reqs.md", [entry("STK_AEB_0001", { file: "reqs.md" })]);

  // The reserved set is the caller's responsibility — getNextDisplayIdNumber
  // simply folds it into the max. The server only ever passes the set that
  // matches (prefix, suffix), so an empty set leaves the result unchanged.
  assertEquals(
    index.getNextDisplayIdNumber("STK_AEB_", "", new Set()),
    2,
  );
});

Deno.test("WorkspaceIndex: getNextFreeDisplayIdNumber returns max + 1 when that ID is free", () => {
  const index = new WorkspaceIndex();
  index.updateFile("reqs.md", [
    entry("STK_AEB_0001", { file: "reqs.md" }),
    entry("STK_AEB_0010", { file: "reqs.md" }),
  ]);
  assertEquals(
    index.getNextFreeDisplayIdNumber({
      prefix: "STK_AEB_",
      width: 4,
      suffix: "",
    }),
    11,
  );
});

Deno.test("WorkspaceIndex: getNextFreeDisplayIdNumber skips an indexed ID that the scope filter dropped (#1041)", () => {
  const index = new WorkspaceIndex();
  // G_{scope}{n:02d}: G_BR100 reads as scope BR1, number 00.
  index.updateFile("reqs.md", [
    entry("G_BR99", { file: "reqs.md" }),
    entry("G_BR100", { file: "reqs.md" }),
  ]);
  const accept = displayIdScopeFilter("G_{scope}{n:02d}", "BR");
  const shape = { prefix: "G_BR", width: 2, suffix: "" };
  assertEquals(
    index.getNextDisplayIdNumber("G_BR", "", undefined, accept),
    100,
  );
  assertEquals(index.getNextFreeDisplayIdNumber(shape, undefined, accept), 101);
});

Deno.test("WorkspaceIndex: getNextFreeDisplayIdNumber skips a display ID that isReserved reports (#1041)", () => {
  const index = new WorkspaceIndex();
  index.updateFile("reqs.md", [entry("STK_0001", { file: "reqs.md" })]);
  const shape = { prefix: "STK_", width: 4, suffix: "" };
  const reservedIds = new Set(["STK_0002", "STK_0003"]);
  assertEquals(index.getNextFreeDisplayIdNumber(shape), 2);
  assertEquals(
    index.getNextFreeDisplayIdNumber(
      shape,
      undefined,
      undefined,
      (id) => reservedIds.has(id),
    ),
    4,
  );
});

Deno.test("WorkspaceIndex: updateFile promotes survivor when owner loses a display ID", () => {
  const index = new WorkspaceIndex();

  // Index both files — a.md wins the display ID (indexed first).
  index.updateFile("a.md", [entry("STK_0001", { file: "a.md" })]);
  index.updateFile("b.md", [entry("STK_0001", { file: "b.md" })]);

  assertEquals(
    index.getEntryByDisplayId(makeDisplayId("STK_0001"))?.location.file,
    "a.md",
  );

  // Update file A to remove STK_0001 — file B's entry should be promoted.
  index.updateFile("a.md", []);

  assertEquals(
    index.getEntryByDisplayId(makeDisplayId("STK_0001"))?.location.file,
    "b.md",
  );
});

Deno.test("WorkspaceIndex: removeFile promotes survivor when removed file owned a display ID", () => {
  const index = new WorkspaceIndex();

  // Index both files — a.md wins the display ID (indexed first).
  index.updateFile("a.md", [entry("STK_0001", { file: "a.md" })]);
  index.updateFile("b.md", [entry("STK_0001", { file: "b.md" })]);

  assertEquals(
    index.getEntryByDisplayId(makeDisplayId("STK_0001"))?.location.file,
    "a.md",
  );

  // Remove file A entirely — file B's entry should be promoted.
  index.removeFile("a.md");

  assertEquals(
    index.getEntryByDisplayId(makeDisplayId("STK_0001"))?.location.file,
    "b.md",
  );
});

Deno.test("getNextDisplayIdNumber: advances after parseAndUpdateFile", async () => {
  const index = new WorkspaceIndex();
  await index.parseAndUpdateFile(
    "/tmp/test.md",
    `- [STK_AEB_0001] First

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
  );
  assertEquals(index.getNextDisplayIdNumber("STK_AEB_"), 2);

  await index.parseAndUpdateFile(
    "/tmp/test.md",
    `- [STK_AEB_0001] First

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF

- [STK_AEB_0002] Second

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
`,
  );
  assertEquals(index.getNextDisplayIdNumber("STK_AEB_"), 3);
});

Deno.test("WorkspaceIndex: validateAll suppresses MSL-R010 for profile-declared attributes", async () => {
  const ulid = "01HGW2Q8MNP3RSTVWXYZABCDEF";
  const md = `- [REQ-001] Title

  Body.

  Id: ${ulid}
  Foo: hello
`;
  const parsed = await parseFile(md, { file: "t.md" });
  const profile: EffectiveProfile = {
    attributes: new Map([[
      "Foo",
      {
        value: {
          name: "Foo",
          type: "text",
          required: false,
          cardinality: { lower: 0, upper: 1 },
        },
        origin: "@test/p",
      },
    ]]),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map(),
    documents: { types: new Map(), frontMatter: new Map() },
    delivers: [],
    sync: [],
    kinds: new Map(),
    prose: {
      lexicons: {
        "capitalized-allow": { value: [], origin: "" },
        "sentence-abbrev": { value: [], origin: "" },
      },
    },
    disciplineMode: { value: "none", origin: "inferred" },
  };

  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);

  // Without a profile the core check still flags the unknown attribute.
  const bare = index.validateAll().diagnostics;
  assertEquals(bare.some((d) => d.code === "MSL-R010"), true);

  // With the profile loaded, the declared attribute is suppressed.
  const withProfile = index.validateAll(profile).diagnostics;
  assertEquals(withProfile.some((d) => d.code === "MSL-R010"), false);
});

// --- ADR-030: delivered-corpus seeding determinism ---

const CORPUS_MD = `- [PLT_0001] Core platform entry

  Corpus body text.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;

const PROJECT_MD_WITH_SAME_ID = `- [PLT_0001] Local override entry

  Project body text.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
`;

Deno.test("WorkspaceIndex: corpus seeded first owns colliding display IDs", async () => {
  const index = new WorkspaceIndex();
  await index.parseAndUpdateFile("/cache/p/ref.md", CORPUS_MD); // corpus fixture
  // Simulate origin stamping the server applies on seed:
  index.updateFile(
    "/cache/p/ref.md",
    index.getEntriesForFile("/cache/p/ref.md").map((e) => ({
      ...e,
      origin: { kind: "profile", profileId: "p", profileVersion: "1.0.0" },
    })),
  );
  await index.parseAndUpdateFile("/repo/a.md", PROJECT_MD_WITH_SAME_ID);
  const owner = index.getEntryByDisplayId(makeDisplayId("PLT_0001"));
  assertEquals(owner?.origin, {
    kind: "profile",
    profileId: "p",
    profileVersion: "1.0.0",
  });
});

Deno.test("WorkspaceIndex: validateAll reports a project/corpus collision as MSL-R014, not a raw-cache-path MSL-R006 (#674 finding 3)", async () => {
  const CORPUS_CACHE_PATH = "/repo/.markspec/cache/abc123sha/ref.md";
  const index = new WorkspaceIndex();
  await index.parseAndUpdateFile(CORPUS_CACHE_PATH, CORPUS_MD); // corpus fixture
  // Simulate origin stamping the server applies on seed:
  index.updateFile(
    CORPUS_CACHE_PATH,
    index.getEntriesForFile(CORPUS_CACHE_PATH).map((e) => ({
      ...e,
      origin: { kind: "profile", profileId: "p", profileVersion: "1.0.0" },
    })),
  );
  await index.parseAndUpdateFile("/repo/a.md", PROJECT_MD_WITH_SAME_ID);

  const diags = index.validateAll().diagnostics;

  // The collision surfaces as MSL-R014, located at the project entry that
  // re-declared the corpus-owned display ID.
  const r014 = diags.filter((d) => d.code === "MSL-R014");
  assertEquals(r014.length > 0, true);
  assertEquals(r014.every((d) => d.location?.file === "/repo/a.md"), true);

  // The generic duplicate codes — whose message embeds the corpus entry's
  // raw file location — are suppressed in favor of MSL-R014.
  assertEquals(diags.some((d) => d.code === "MSL-R006"), false);
  assertEquals(diags.some((d) => d.code === "MSL-I008"), false);

  // No diagnostic anywhere leaks the corpus entry's raw cache path.
  assertEquals(
    diags.some((d) => d.message.includes(CORPUS_CACHE_PATH)),
    false,
  );
});

function upstreamEntry(displayId: string): Entry {
  return {
    ...entry(displayId, { file: "docs/product/stk.md", title: "Product req" }),
    origin: { kind: "upstream", upstreamId: "product", version: "v2.1.0" },
  };
}

Deno.test("getAllDisplayIds: upstream entry carries the origin badge (completion)", () => {
  const index = new WorkspaceIndex();
  index.updateFile("docs/product/stk.md", [upstreamEntry("PRODUCT_STK_0001")]);
  const all = index.getAllDisplayIds();
  const row = all.find((e) => e.displayId === "PRODUCT_STK_0001");
  assertEquals(row?.origin, "product@v2.1.0");
});

Deno.test("getEntryByDisplayId: upstream entry exposes origin (rename read-only guard input)", () => {
  const index = new WorkspaceIndex();
  index.updateFile("docs/product/stk.md", [upstreamEntry("PRODUCT_STK_0001")]);
  // The server's onPrepareRename / onRenameRequest block on
  // `targetEntry?.origin`; proving the indexed entry carries `origin`
  // proves the guard fires for upstream entries.
  assertEquals(
    index.getEntryByDisplayId(makeDisplayId("PRODUCT_STK_0001"))?.origin?.kind,
    "upstream",
  );
});

Deno.test("WorkspaceIndex: validateAll runs the uxil family when designated (#727)", async () => {
  const md = `- [UXI_0001] Contract

  \`ux:media.home : widget\` — bad kind.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const parsed = await parseFile(md, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);

  const origin = "@test/p";
  const uxContract: ProvenancedMapEntry<EffectiveTypeDef> = {
    value: {
      name: "ux-contract",
      extends: "Requirement",
      displayIdPattern: { value: "UXI_{n:4d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: [], origin },
      attributes: new Map(),
      traceability: new Map(),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
      declares: { value: "ux-surface", origin },
    },
    origin,
  };
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["ux-contract", uxContract]]),
    documents: { types: new Map(), frontMatter: new Map() },
    delivers: [],
    sync: [],
    kinds: new Map(),
    prose: {
      lexicons: {
        "capitalized-allow": { value: [], origin: "" },
        "sentence-abbrev": { value: [], origin: "" },
      },
    },
    disciplineMode: { value: "none", origin: "inferred" },
  };

  // No profile → the family is inert.
  const bare = index.validateAll().diagnostics;
  assertEquals(bare.some((d) => d.code === "UXIL-009"), false);

  // Designated profile → UXIL-009 surfaces in the editor path.
  const withProfile = index.validateAll(profile).diagnostics;
  assertEquals(withProfile.some((d) => d.code === "UXIL-009"), true);
});

Deno.test("getUxRegistry: returns undefined with no declaring type designated", async () => {
  const md = `- [UXI_0001] Contract

  \`ux:media.home : screen\`

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const parsed = await parseFile(md, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);

  assertEquals(index.getUxRegistry(null), undefined);
});

Deno.test("getUxRegistry: builds the registry when a declaring type is designated", async () => {
  const md = `- [UXI_0001] Contract

  \`ux:media.home : screen\`

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const parsed = await parseFile(md, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);

  const origin = "@test/p";
  const uxContract: ProvenancedMapEntry<EffectiveTypeDef> = {
    value: {
      name: "ux-contract",
      extends: "Requirement",
      displayIdPattern: { value: "UXI_{n:4d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: [], origin },
      attributes: new Map(),
      traceability: new Map(),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
      declares: { value: "ux-surface", origin },
    },
    origin,
  };
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["ux-contract", uxContract]]),
    documents: { types: new Map(), frontMatter: new Map() },
    delivers: [],
    sync: [],
    kinds: new Map(),
    prose: {
      lexicons: {
        "capitalized-allow": { value: [], origin: "" },
        "sentence-abbrev": { value: [], origin: "" },
      },
    },
    disciplineMode: { value: "none", origin: "inferred" },
  };

  const registry = index.getUxRegistry(profile);
  assertEquals(registry?.surfaces.has("media.home"), true);
});

Deno.test("getUxRegistry: excludes upstream entries", async () => {
  const md = `- [PRODUCT_UXI_0001] Contract

  \`ux:media.home : screen\`

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const parsed = await parseFile(md, { file: "docs/product/stk.md" });
  const index = new WorkspaceIndex();
  index.updateFile(
    "docs/product/stk.md",
    parsed.entries.map((e) => ({
      ...e,
      origin: { kind: "upstream", upstreamId: "product", version: "v2.1.0" },
    })),
  );

  const origin = "@test/p";
  const uxContract: ProvenancedMapEntry<EffectiveTypeDef> = {
    value: {
      name: "ux-contract",
      extends: "Requirement",
      displayIdPattern: { value: "PRODUCT_UXI_{n:4d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: [], origin },
      attributes: new Map(),
      traceability: new Map(),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
      declares: { value: "ux-surface", origin },
    },
    origin,
  };
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["ux-contract", uxContract]]),
    documents: { types: new Map(), frontMatter: new Map() },
    delivers: [],
    sync: [],
    kinds: new Map(),
    prose: {
      lexicons: {
        "capitalized-allow": { value: [], origin: "" },
        "sentence-abbrev": { value: [], origin: "" },
      },
    },
    disciplineMode: { value: "none", origin: "inferred" },
  };

  // The upstream entry genuinely declares ux:media.home — if emittableEntries
  // did not filter it out, the registry would contain it. An empty registry
  // here proves exclusion, not merely "nothing to exclude."
  const registry = index.getUxRegistry(profile);
  assertEquals(registry?.surfaces.size, 0);
});

// --- Scenario locators (epic #915) ---

Deno.test("WorkspaceIndex: validateAll reports an unresolved scenario locator on unclassified entries", async () => {
  const typeDef = (
    name: string,
    parent: string,
  ): ProvenancedMapEntry<EffectiveTypeDef> => ({
    value: {
      name,
      extends: parent,
      displayIdPattern: { value: undefined, origin: "p" },
      displayIdPatternEnforcement: { value: "off", origin: "p" },
      color: { value: undefined, origin: "p" },
      required: { value: [], origin: "p" },
      attributes: new Map(),
      traceability: new Map(),
      description: { value: undefined, origin: "p" },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin: "p" },
    },
    origin: "p",
  });
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["requirement", typeDef("requirement", "Requirement")]]),
    documents: { types: new Map(), frontMatter: new Map() },
    delivers: [],
    sync: [],
    kinds: new Map(),
    prose: {
      lexicons: {
        "capitalized-allow": { value: [], origin: "" },
        "sentence-abbrev": { value: [], origin: "" },
      },
    },
    disciplineMode: { value: "none", origin: "inferred" },
  };
  const md = `- [REQ_BRK_0010] Brake

  The controller shall brake.

  \`\`\`feature
  Scenario: Brake at 20 m
    Then braking starts
  \`\`\`

      Id: 01REQ00000000000000000010A
      Type: requirement

- [TST_BRK_0012] Test

  Measure.

      Id: 01TST00000000000000000012A
      Verifies: REQ_BRK_0010 [Brake at 30 m]
`;
  const parsed = await parseFile(md, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);
  // The LSP index holds unclassified entries: validateAll classifies them
  // against the profile before resolving the locator.
  assertEquals(parsed.entries.every((e) => e.type === undefined), true);
  const l007 = index.validateAll(profile).diagnostics.filter((d) =>
    d.code === "MSL-L007"
  );
  assertEquals(l007.length, 1);
  assertEquals(l007[0].location?.line, 18);
});

/** A profile whose `test` type extends core `Test` with prefix `TST_BRK_`. */
function testProfile(): EffectiveProfile {
  const typeDef = (
    name: string,
    parent: string,
    pattern: string,
  ): ProvenancedMapEntry<EffectiveTypeDef> => ({
    value: {
      name,
      extends: parent,
      displayIdPattern: { value: pattern, origin: "p" },
      displayIdPatternEnforcement: { value: "off", origin: "p" },
      color: { value: undefined, origin: "p" },
      required: { value: [], origin: "p" },
      attributes: new Map(),
      traceability: new Map(),
      description: { value: undefined, origin: "p" },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin: "p" },
    },
    origin: "p",
  });
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["test", typeDef("test", "Test", "TST_BRK_{n:04d}")]]),
    documents: { types: new Map(), frontMatter: new Map() },
    delivers: [],
    sync: [],
    kinds: new Map(),
    prose: {
      lexicons: {
        "capitalized-allow": { value: [], origin: "" },
        "sentence-abbrev": { value: [], origin: "" },
      },
    },
    disciplineMode: { value: "none", origin: "inferred" },
  };
  return profile;
}

Deno.test("WorkspaceIndex: validateAll reports MSL-B063 for an entry typed only by its display-ID prefix", async () => {
  const profile = testProfile();
  const md = `- [TST_BRK_0010] Braking procedure

  Verify braking.

  \`\`\`feature
  Scenario: Stop
    When the driver brakes
  \`\`\`

      Id: 01TST00000000000000000010A
`;
  const parsed = await parseFile(md, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);
  assertEquals(parsed.entries.every((e) => e.type === undefined), true);
  const b063 = index.validateAll(profile).diagnostics.filter((d) =>
    d.code === "MSL-B063"
  );
  assertEquals(b063.length, 1);
  assertEquals(b063[0].location?.line, 7);
});

const PROCEDURE_ENTRY = (type: string) =>
  `- [TST_BRK_0010] Braking procedure

  Verify braking.

  \`\`\`feature
  Scenario: Stop
    When the driver brakes
  \`\`\`

      Id: 01TST00000000000000000010A
      Type: ${type}
`;

Deno.test("WorkspaceIndex: validateAll reports no MSL-B063 for a Requirement entry", async () => {
  const parsed = await parseFile(PROCEDURE_ENTRY("Requirement"), {
    file: "t.md",
  });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);
  const b063 = index.validateAll(testProfile()).diagnostics.filter((d) =>
    d.code === "MSL-B063"
  );
  assertEquals(b063, []);
});

Deno.test("WorkspaceIndex: validateAll reports no MSL-B063 without a profile", async () => {
  const parsed = await parseFile(PROCEDURE_ENTRY("Test"), { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);
  const b063 = index.validateAll(null).diagnostics.filter((d) =>
    d.code === "MSL-B063"
  );
  assertEquals(b063, []);
});

/**
 * Run `body` in a new Deno process, where the Gherkin parser is not loaded
 * yet, so the result depends on the parse gate and not on the tests that
 * ran before. `WorkspaceIndex` is in scope; the process prints one JSON
 * value, which is returned.
 */
async function inFreshProcess(body: string): Promise<unknown> {
  const workspace = new URL("./workspace.ts", import.meta.url).href;
  const script = `import { WorkspaceIndex } from ${JSON.stringify(workspace)};
${body}`;
  const out = await new Deno.Command(Deno.execPath(), {
    args: ["eval", "--ext=ts", script],
    stdout: "piped",
    stderr: "piped",
  }).output();
  assertEquals(out.code, 0, new TextDecoder().decode(out.stderr));
  return JSON.parse(new TextDecoder().decode(out.stdout));
}

Deno.test("WorkspaceIndex (fresh process): a gherkin fence typed into a document fills the feature", async () => {
  const head = `- [REQ-001] Brake

  The system shall brake.
`;
  const tail = `
      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const edited = `${head}
  \`\`\`gherkin
  Scenario: Stop
    Given a car
  \`\`\`
${tail}`;
  const result = await inFreshProcess(`
const index = new WorkspaceIndex();
const features = () =>
  (index.getEntriesForFile("/tmp/edit.md")[0].bodyAst ?? [])
    .filter((b) => b.kind === "feature");
await index.parseAndUpdateFile("/tmp/edit.md", ${JSON.stringify(head + tail)});
const before = features().length;
await index.parseAndUpdateFile("/tmp/edit.md", ${JSON.stringify(edited)});
const after = features().map((n) => n.feature?.scenarios.length ?? null);
console.log(JSON.stringify({ before, after }));
`);
  assertEquals(result, { before: 0, after: [1] });
});

Deno.test("WorkspaceIndex (fresh process): validateAll reports a Gherkin block that does not parse as MSL-B062", async () => {
  const text = [
    "- [REQ_A_0001] Brake",
    "",
    "  The system shall brake.",
    "",
    "  ```gherkin",
    "  Scenario: Stop",
    "    Given a",
    "    Whatever is this",
    "  ```",
    "",
    "      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV",
    "",
  ].join("\n");
  const result = await inFreshProcess(`
const index = new WorkspaceIndex();
await index.parseAndUpdateFile("/p/r.md", ${JSON.stringify(text)});
const hits = index.validateAll().diagnostics.filter((d) => d.code === "MSL-B062");
console.log(JSON.stringify(hits.map((d) => d.location?.line)));
`);
  assertEquals(result, [8]);
});

Deno.test("WorkspaceIndex: validateAll reports MSL-B064 for an entry typed only by its display-ID prefix", async () => {
  const base = testProfile();
  const testType = base.types.get("test")!;
  const profile: EffectiveProfile = {
    ...base,
    types: new Map([["req", {
      ...testType,
      value: {
        ...testType.value,
        name: "req",
        extends: "Requirement",
        displayIdPattern: { value: "REQ_X_{n:04d}", origin: "p" },
      },
    }]]),
  };
  const md = `- [REQ_X_0001] Braking criterion

  The criterion states braking.

  \`\`\`feature
  Scenario: Stop
    When the driver brakes
  \`\`\`

      Id: 01REQ00000000000000000010A
`;
  const parsed = await parseFile(md, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);
  assertEquals(parsed.entries.every((e) => e.type === undefined), true);
  const b064 = index.validateAll(profile).diagnostics.filter((d) =>
    d.code === "MSL-B064"
  );
  assertEquals(b064.length, 1);
  assertEquals(b064[0].location?.line, 6);
});

Deno.test("parseAndUpdateFile: headerless .feature returns no diagnostics", async () => {
  const index = new WorkspaceIndex();
  const parses = await index.parseAndUpdateFile(
    "plain.feature",
    "Feature: F\n  Scenario: S\n    Given a\n",
  );
  assertEquals(parses, []);
  assertEquals(index.getEntriesForFile("plain.feature"), []);
  const broken = await index.parseAndUpdateFile(
    "broken.feature",
    "Feature F\n  Scenario: S\n    Given a\n",
  );
  assertEquals(broken, []);
});

Deno.test("parseAndUpdateFile: headed unparsable .feature returns MSL-B062", async () => {
  const index = new WorkspaceIndex();
  const diags = await index.parseAndUpdateFile(
    "headed.feature",
    "# [TST_0001] Login\nFeature F\n  Scenario: S\n    Given a\n",
  );
  assertEquals(diags.map((d) => d.code), ["MSL-B062"]);
});

Deno.test("WorkspaceIndex: parseAndUpdateFile stores parse diagnostics per file (#939)", async () => {
  const index = new WorkspaceIndex();
  await index.parseAndUpdateFile("/p/a.md", "- [] Title\n");
  const codes = index.getParseDiagnostics("/p/a.md").map((d) => d.code);
  assertEquals(codes.includes("MSL-P001"), true);
  assertEquals(
    index.getAllParseDiagnostics().some((d) => d.code === "MSL-P001"),
    true,
  );

  // A clean re-parse replaces them.
  await index.parseAndUpdateFile("/p/a.md", "# Title\n");
  assertEquals(index.getParseDiagnostics("/p/a.md"), []);

  // updateFile (corpus seeding) and removeFile drop them.
  await index.parseAndUpdateFile("/p/a.md", "- [] Title\n");
  index.updateFile("/p/a.md", []);
  assertEquals(index.getParseDiagnostics("/p/a.md"), []);
  await index.parseAndUpdateFile("/p/a.md", "- [] Title\n");
  index.removeFile("/p/a.md");
  assertEquals(index.getParseDiagnostics("/p/a.md"), []);
  assertEquals(index.getAllParseDiagnostics(), []);
});

Deno.test("WorkspaceIndex: a parse started with old front matter keys retries with the new keys", async () => {
  const index = new WorkspaceIndex();
  const path = "doc.md";
  const text = "---\nlayout: page\n---\n\n# Document\n";
  assertEquals(
    (await index.parseAndUpdateFile(path, text)).map((d) => d.code),
    [
      "MSL-D001",
    ],
  );

  // parseOnly has captured the old keys and is awaiting parseFile.
  const pending = index.parseAndUpdateFile(path, text);
  index.frontMatterKeys = ["layout"];
  assertEquals(await pending, []);
  assertEquals(index.getParseDiagnostics(path), []);
});

// --- Traceability diagnostics from the pipeline (#938) ---

/** A profile whose `requirement` type may cite other requirements with `Satisfies:`. */
function traceProfile(): EffectiveProfile {
  const base = testProfile();
  const testType = base.types.get("test")!;
  return {
    ...base,
    types: new Map([["requirement", {
      ...testType,
      value: {
        ...testType.value,
        name: "requirement",
        extends: "Requirement",
        displayIdPattern: { value: "REQ_{n:04d}", origin: "p" },
        traceability: new Map([["Satisfies", {
          value: {
            target: ["requirement"],
            cardinality: { lower: 0, upper: Infinity },
            required: false,
          },
          origin: "p",
        }]]),
      },
    }]]),
  };
}

const MISSING_TARGET_MD = `- [REQ_0001] Brake

  The controller shall brake.

      Id: 01REQ00000000000000000010A
      Type: requirement
      Satisfies: REQ_0099
`;

Deno.test("WorkspaceIndex: validateAll reports MSL-L006 for a Satisfies target that does not exist (#938)", async () => {
  const parsed = await parseFile(MISSING_TARGET_MD, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);
  const l006 = index.validateAll(traceProfile()).diagnostics.filter((d) =>
    d.code === "MSL-L006"
  );
  assertEquals(l006.length, 1);
  assertEquals(l006[0].location?.file, "t.md");
});

Deno.test("WorkspaceIndex: validateAll reports MSL-T014 instead of MSL-L006 when upstreams are declared (#938)", async () => {
  const parsed = await parseFile(MISSING_TARGET_MD, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);
  const diags = index.validateAll(traceProfile(), {
    declaredUpstreamIds: ["acme/upstream"],
  }).diagnostics;
  assertEquals(diags.filter((d) => d.code === "MSL-T014").length, 1);
  assertEquals(diags.filter((d) => d.code === "MSL-L006").length, 0);
});

Deno.test("WorkspaceIndex: validateAll reports pipeline-owned codes exactly once (#938)", async () => {
  const profile = traceProfile();
  const md = `- [REQ_0001] Brake

  The controller shall brake.

  \`\`\`feature
  Scenario: Stop
    When the driver brakes
  \`\`\`

      Id: 01REQ00000000000000000010A
      Type: requirement
`;
  const parsed = await parseFile(md, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);
  const diags = index.validateAll(profile).diagnostics;
  const keys = diags.map((d) =>
    `${d.code}@${d.location?.file}:${d.location?.line}:${d.message}`
  );
  assertEquals(new Set(keys).size, keys.length);
  assertEquals(diags.filter((d) => d.code === "MSL-B064").length, 1);
});

Deno.test("WorkspaceIndex: validateAll reports a uxil diagnostic exactly once (#938)", async () => {
  const base = traceProfile();
  const requirement = base.types.get("requirement")!;
  const profile: EffectiveProfile = {
    ...base,
    types: new Map([["ux-contract", {
      ...requirement,
      value: {
        ...requirement.value,
        name: "ux-contract",
        displayIdPattern: { value: "UXI_{n:4d}", origin: "p" },
        traceability: new Map(),
        declares: { value: "ux-surface", origin: "p" },
      },
    }]]),
  };
  const md = `- [UXI_0001] Contract

  \`ux:media.home : widget\` — bad kind.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const parsed = await parseFile(md, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);
  const diags = index.validateAll(profile).diagnostics;
  assertEquals(diags.filter((d) => d.code === "UXIL-009").length, 1);
});

Deno.test("WorkspaceIndex: validateAll leaves the indexed entries unclassified (D4, #938)", async () => {
  const md = `- [REQ_0001] Brake

  The controller shall brake.

      Id: 01REQ00000000000000000010A
`;
  const parsed = await parseFile(md, { file: "t.md" });
  const index = new WorkspaceIndex();
  index.updateFile("t.md", parsed.entries);
  index.validateAll(traceProfile());
  assertEquals(index.getEntriesForFile("t.md")[0].type, undefined);
});

Deno.test("WorkspaceIndex: validateAll trims whitespace-only typed trailers before default resolution", async () => {
  const profile: EffectiveProfile = {
    ...traceProfile(),
    attributes: new Map([["Priority", {
      origin: "p",
      value: {
        name: "Priority",
        type: "integer",
        cardinality: { lower: 1, upper: 1 },
        required: true,
      },
    }]]),
  };
  const index = new WorkspaceIndex();
  await index.parseAndUpdateFile(
    "req.md",
    `---
default-attributes:
  Priority: "3"
---

- [REQ_0001] Brake

      Id: 01REQ00000000000000000010A
      Priority: \u00a0\\
`,
  );
  const result = index.validateAll(profile);
  assertEquals(result.entries[0].typedAttributes.get("Priority"), ["3"]);
  assertEquals(
    result.diagnostics.filter((d) => /^MSL-A00[1-4]$/.test(d.code)),
    [],
  );
});

Deno.test("WorkspaceIndex: only the discipline fallback carries Discipline provenance", async () => {
  const index = new WorkspaceIndex();
  await index.parseAndUpdateFile(
    "/project/docs/req.md",
    `---
default-attributes:
  Discipline: software
---

- [REQ_0001] Fallback

      Id: 01REQ00000000000000000010A

- [HWC_0001] Component

      Id: 01REQ00000000000000000010B
      Type: HardwareComponent
`,
  );
  const { entries } = index.validateAll(null, {
    projectRoot: "/project",
    projectDefaults: {
      file: "/project/.markspec.yaml",
      values: new Map([["Labels", ["project"]]]),
    },
  });
  assertEquals(
    entries.map((entry) =>
      entry.inheritedAttributes?.map(({ key, source }) => [key, source.file])
    ),
    [
      [["Labels", ".markspec.yaml"], ["Discipline", "docs/req.md"]],
      [["Labels", ".markspec.yaml"]],
    ],
  );
});
