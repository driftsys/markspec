/**
 * @module compiler/mod_test
 *
 * Unit tests for the compiler pipeline. Exercises multi-file parsing,
 * entry-graph construction, link extraction, and diagnostic propagation.
 */

import {
  assert,
  assertArrayIncludes,
  assertEquals,
  assertExists,
} from "@std/assert";
import { compile, serializeCompileResult } from "./mod.ts";
import { applyCorpusPostPass, runPipeline } from "../validator/mod.ts";
import { makeDisplayId } from "../model/mod.ts";
import type {
  AttrDecl,
  EffectiveProfile,
  EffectiveTypeDef,
  Entry,
  ProvenancedMapEntry,
} from "../model/mod.ts";
import { parseFile } from "../parser/mod.ts";

const ULID_A = "01HGW2Q8MNP3RSTVWXYZABCDEF";
const ULID_B = "01HGW2Q8MNP3RSTVWXYZABCDEG";
const ULID_C = "01HGW2Q8MNP3RSTVWXYZABCDEH";

/** In-memory file reader builder. */
function reader(files: Record<string, string>): (p: string) => Promise<string> {
  return (path) => {
    const content = files[path];
    if (content === undefined) {
      return Promise.reject(new Error(`file not found: ${path}`));
    }
    return Promise.resolve(content);
  };
}

// ---------------------------------------------------------------------------
// Parsing + entry graph
// ---------------------------------------------------------------------------

Deno.test("compile: extracts entries from a single file", async () => {
  const files = {
    "req.md": `- [REQ-001] Title

  Body.

  Id: ${ULID_A}
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  assertEquals(result.entries.size, 1);
  const entry = result.entries.get(makeDisplayId("REQ-001"));
  assertExists(entry);
  assertEquals(entry.shape, "Authored");
  assertEquals(entry.id, ULID_A);
});

Deno.test("compile: merges entries across multiple files", async () => {
  const files = {
    "a.md": `- [REQ-001] First

  Body.

  Id: ${ULID_A}
`,
    "b.md": `- [REQ-002] Second

  Body.

  Id: ${ULID_B}
`,
  };
  const result = await compile(["a.md", "b.md"], { readFile: reader(files) });
  assertEquals(result.entries.size, 2);
  assertExists(result.entries.get(makeDisplayId("REQ-001")));
  assertExists(result.entries.get(makeDisplayId("REQ-002")));
});

Deno.test("compile: mixed identified + referenced entries", async () => {
  const files = {
    "requirements.md": `- [REQ-001] Title

  Body.

  Id: ${ULID_A}
`,
    "references.md": `- [ISO-26262-6] Standard

  Id: urn:iso:std:iso:26262:-6:ed-2
`,
  };
  const result = await compile(["requirements.md", "references.md"], {
    readFile: reader(files),
  });
  assertEquals(result.entries.get(makeDisplayId("REQ-001"))?.shape, "Authored");
  assertEquals(
    result.entries.get(makeDisplayId("ISO-26262-6"))?.shape,
    "Reference",
  );
});

Deno.test("compile: missing file emits MSL-E000 error", async () => {
  const result = await compile(["missing.md"], { readFile: reader({}) });
  const err = result.diagnostics.find((d) => d.code === "MSL-E000");
  assertEquals(err?.severity, "error");
});

// ---------------------------------------------------------------------------
// Link extraction
// ---------------------------------------------------------------------------

Deno.test("compile: Supersedes produces a link", async () => {
  const files = {
    "req.md": `- [REQ-001] Original

  Body.

  Id: ${ULID_A}

- [REQ-002] Replacement

  Body.

      Id: ${ULID_B}
      Supersedes: REQ-001
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  const supersedesLinks = result.links.filter((l) => l.kind === "supersedes");
  assertEquals(supersedesLinks.length, 1);
  assertEquals(supersedesLinks[0].from, "REQ-002");
  assertEquals(supersedesLinks[0].to, "REQ-001");
});

Deno.test("compile: References citation produces a link", async () => {
  const files = {
    "refs.md": `- [ISO-26262-6] Standard

  Id: urn:iso:std:iso:26262:-6:ed-2
`,
    "req.md": `- [REQ-001] Title

  Body.

      Id: ${ULID_A}
      References: ISO-26262-6 §9.4
`,
  };
  const result = await compile(["refs.md", "req.md"], {
    readFile: reader(files),
  });
  const refLinks = result.links.filter((l) => l.kind === "references");
  assertEquals(refLinks.length, 1);
  assertEquals(refLinks[0].from, "REQ-001");
  assertEquals(refLinks[0].to, "ISO-26262-6");
});

Deno.test("compile: id-list attr value splits into multiple links", async () => {
  // Any id-list attribute the compiler recognizes — Satisfies is on the
  // legacy link-kind list, so it still produces links even though it is
  // profile-declared in the new model.
  const files = {
    "req.md": `- [REQ-PARENT-A] A

  Body.

  Id: ${ULID_A}

- [REQ-PARENT-B] B

  Body.

  Id: ${ULID_B}

- [REQ-CHILD] Child

  Body.

      Id: ${ULID_C}
      Satisfies: REQ-PARENT-A, REQ-PARENT-B
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  const sat = result.links.filter((l) => l.kind === "satisfies");
  assertEquals(sat.length, 2);
  assertEquals(sat.map((l) => l.to).sort(), ["REQ-PARENT-A", "REQ-PARENT-B"]);
});

Deno.test("compile: multi-value Derived-from splits into one link per target", async () => {
  // Derived-from is locator-bearing ("ID §section") AND 0..N: a comma-separated
  // list must yield one clean link per target, with no trailing comma and the
  // per-value locator dropped.
  const files = {
    "req.md": `- [REQ-PARENT-A] A

  Id: ${ULID_A}

- [REQ-PARENT-B] B

  Id: ${ULID_B}

- [REQ-CHILD] Child

      Id: ${ULID_C}
      Derived-from: REQ-PARENT-A §1.1, REQ-PARENT-B §2.3
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  const df = result.links.filter((l) => l.kind === "derived-from");
  assertEquals(df.length, 2);
  assertEquals(df.map((l) => l.to).sort(), ["REQ-PARENT-A", "REQ-PARENT-B"]);
  // No target retains the comma separator.
  assertEquals(df.every((l) => !l.to.includes(",")), true);
});

Deno.test("compile: Provides/Requires produce provides/requires links", async () => {
  const files = {
    "components.md": `- [SWC_0001] Order service

      Id: ${ULID_A}
      Type: SoftwareComponent
      Provides: API_0001

- [SWC_0002] Cart service

      Id: ${ULID_B}
      Type: SoftwareComponent
      Requires: API_0001

- [API_0001] Order API

      Id: ${ULID_C}
      Type: SoftwareInterface
`,
  };
  const result = await compile(["components.md"], { readFile: reader(files) });
  const kinds = result.links.map((l) => l.kind);
  assertArrayIncludes(kinds, ["provides", "requires"]);
  const providesLinks = result.links.filter((l) => l.kind === "provides");
  assertEquals(providesLinks.length, 1);
  assertEquals(providesLinks[0].from, "SWC_0001");
  assertEquals(providesLinks[0].to, "API_0001");
  const requiresLinks = result.links.filter((l) => l.kind === "requires");
  assertEquals(requiresLinks.length, 1);
  assertEquals(requiresLinks[0].from, "SWC_0002");
  assertEquals(requiresLinks[0].to, "API_0001");
});

// ---------------------------------------------------------------------------
// Forward / reverse adjacency maps
// ---------------------------------------------------------------------------

Deno.test("compile: forward map carries outgoing links per entry", async () => {
  const files = {
    "req.md": `- [REQ-001] First

  Body.

  Id: ${ULID_A}

- [REQ-002] Second

  Body.

      Id: ${ULID_B}
      Supersedes: REQ-001
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  const out = result.forward.get(makeDisplayId("REQ-002")) ?? [];
  assertEquals(out.length, 1);
  assertEquals(out[0].kind, "supersedes");
});

Deno.test("compile: reverse map carries incoming links per target", async () => {
  const files = {
    "req.md": `- [REQ-001] First

  Body.

  Id: ${ULID_A}

- [REQ-002] Second

  Body.

      Id: ${ULID_B}
      Supersedes: REQ-001
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  const incoming = result.reverse.get(makeDisplayId("REQ-001")) ?? [];
  assertEquals(incoming.length, 1);
  assertEquals(incoming[0].from, "REQ-002");
});

// ---------------------------------------------------------------------------
// Diagnostic propagation
// ---------------------------------------------------------------------------

Deno.test("compile: validator diagnostics surface in result", async () => {
  const files = {
    "req.md": `- [REQ-001] Title

  Body.
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  // Missing Id: → MSL-R003.
  const missing = result.diagnostics.find((d) => d.code === "MSL-R003");
  assertEquals(missing?.severity, "error");
});

Deno.test("compile: duplicate Id surfaces MSL-R005", async () => {
  const files = {
    "a.md": `- [REQ-001] First

  Body.

  Id: ${ULID_A}
`,
    "b.md": `- [REQ-002] Second

  Body.

  Id: ${ULID_A}
`,
  };
  const result = await compile(["a.md", "b.md"], { readFile: reader(files) });
  const dup = result.diagnostics.find((d) => d.code === "MSL-R005");
  assertEquals(dup?.severity, "error");
});

// ---------------------------------------------------------------------------
// Documents (front matter)
// ---------------------------------------------------------------------------

Deno.test("compile: captures front-matter document when present", async () => {
  const files = {
    "req.md": `---
document-id: 01HGW2D0DOCPQ4FGHIJKLMNOPQR
document-type: requirements
---

- [REQ-001] Title

  Body.

  Id: ${ULID_A}
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  const doc = result.documents.get("req.md");
  assertExists(doc);
  assertEquals(
    doc.attributes["document-id"],
    "01HGW2D0DOCPQ4FGHIJKLMNOPQR",
  );
  assertEquals(doc.attributes["document-type"], "requirements");
});

Deno.test("compile: no front matter → document absent", async () => {
  const files = {
    "req.md": `- [REQ-001] Title

  Body.

  Id: ${ULID_A}
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  assertEquals(result.documents.has("req.md"), false);
});

// ---------------------------------------------------------------------------
// file.* properties population
// ---------------------------------------------------------------------------

const FIXTURE_MD = `- [REQ-001] Title

  Body.

      Id: ${ULID_A}
`;

Deno.test("compile: properties.file.path set when statFile provided", async () => {
  const files = { "req.md": FIXTURE_MD };
  const fakeMtime = new Date("2026-05-19T10:23:00.000Z");
  const result = await compile(["req.md"], {
    readFile: reader(files),
    statFile: () => Promise.resolve({ mtime: fakeMtime }),
  });
  const entry = result.entries.get(makeDisplayId("REQ-001"));
  assertExists(entry);
  assertEquals(entry.properties?.file?.path, "req.md");
  assertEquals(entry.properties?.file?.mtime, "2026-05-19T10:23:00.000Z");
});

Deno.test("compile: properties.file.path set without statFile; mtime absent", async () => {
  const files = { "req.md": FIXTURE_MD };
  const result = await compile(["req.md"], { readFile: reader(files) });
  const entry = result.entries.get(makeDisplayId("REQ-001"));
  assertExists(entry);
  assertEquals(entry.properties?.file?.path, "req.md");
  assertEquals(entry.properties?.file?.mtime, undefined);
});

Deno.test("compile: statFile returning undefined → mtime absent, no crash", async () => {
  const files = { "req.md": FIXTURE_MD };
  const result = await compile(["req.md"], {
    readFile: reader(files),
    statFile: () => Promise.resolve(undefined),
  });
  const entry = result.entries.get(makeDisplayId("REQ-001"));
  assertExists(entry);
  assertEquals(entry.properties?.file?.path, "req.md");
  assertEquals(entry.properties?.file?.mtime, undefined);
});

// ---------------------------------------------------------------------------
// git.* properties population
// ---------------------------------------------------------------------------

const GIT_FIXTURE_MD = `- [REQ-001] Title

  Body.

      Id: ${ULID_A}
`;

Deno.test("compile: properties.git populated from gitFile callback", async () => {
  const files = { "req.md": GIT_FIXTURE_MD };
  const result = await compile(["req.md"], {
    readFile: reader(files),
    gitFile: () =>
      Promise.resolve({
        createdAt: "2026-01-02T08:00:00.000Z",
        modifiedAt: "2026-05-19T10:23:00.000Z",
        revision: "abc1234",
      }),
  });
  const entry = result.entries.get(makeDisplayId("REQ-001"));
  assertExists(entry);
  assertEquals(entry.properties?.git?.createdAt, "2026-01-02T08:00:00.000Z");
  assertEquals(entry.properties?.git?.modifiedAt, "2026-05-19T10:23:00.000Z");
  assertEquals(entry.properties?.git?.revision, "abc1234");
  // contributors are off by default — PII-adjacent (ADR-006).
  assertEquals(entry.properties?.git?.contributors, undefined);
});

Deno.test("compile: properties.git absent when no gitFile provided", async () => {
  const files = { "req.md": GIT_FIXTURE_MD };
  const result = await compile(["req.md"], { readFile: reader(files) });
  const entry = result.entries.get(makeDisplayId("REQ-001"));
  assertExists(entry);
  assertEquals(entry.properties?.git, undefined);
});

Deno.test("compile: gitFile returning undefined → git absent, no crash", async () => {
  const files = { "req.md": GIT_FIXTURE_MD };
  const result = await compile(["req.md"], {
    readFile: reader(files),
    gitFile: () => Promise.resolve(undefined),
  });
  const entry = result.entries.get(makeDisplayId("REQ-001"));
  assertExists(entry);
  assertEquals(entry.properties?.git, undefined);
  // file.* still populated — git absence must not disturb other properties.
  assertEquals(entry.properties?.file?.path, "req.md");
});

Deno.test("compile: withContributors true → contributors deduped and sorted", async () => {
  const files = { "req.md": GIT_FIXTURE_MD };
  const result = await compile(["req.md"], {
    readFile: reader(files),
    withContributors: true,
    gitFile: () =>
      Promise.resolve({
        createdAt: "2026-01-02T08:00:00.000Z",
        modifiedAt: "2026-05-19T10:23:00.000Z",
        revision: "abc1234",
        contributors: ["Zoe", "Ada", "Zoe", "Ada", "Bo"],
      }),
  });
  const entry = result.entries.get(makeDisplayId("REQ-001"));
  assertExists(entry);
  assertEquals(entry.properties?.git?.contributors, ["Ada", "Bo", "Zoe"]);
});

Deno.test("compile: withContributors false strips contributors from callback", async () => {
  const files = { "req.md": GIT_FIXTURE_MD };
  const result = await compile(["req.md"], {
    readFile: reader(files),
    gitFile: () =>
      Promise.resolve({
        createdAt: "2026-01-02T08:00:00.000Z",
        modifiedAt: "2026-05-19T10:23:00.000Z",
        revision: "abc1234",
        contributors: ["Ada", "Bo"],
      }),
  });
  const entry = result.entries.get(makeDisplayId("REQ-001"));
  assertExists(entry);
  assertEquals(entry.properties?.git?.contributors, undefined);
  // Non-PII git fields are still populated.
  assertEquals(entry.properties?.git?.revision, "abc1234");
});

// ---------------------------------------------------------------------------
// Profile-aware diagnostics (MSL-R010 suppression)
// ---------------------------------------------------------------------------

/** Minimal profile declaring a single custom `Foo` text attribute. */
function profileWithFoo(): EffectiveProfile {
  return {
    attributes: new Map([[
      "Foo",
      {
        value: {
          name: "Foo",
          type: "text" as const,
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
}

Deno.test("compile: suppresses MSL-R010 for profile-declared attributes", async () => {
  const files = {
    "req.md": `- [REQ-001] Title

  Body.

  Id: ${ULID_A}
  Foo: hello
`,
  };
  const result = await compile(["req.md"], {
    readFile: reader(files),
    profile: profileWithFoo(),
  });
  const r010 = result.diagnostics.find((d) => d.code === "MSL-R010");
  assertEquals(
    r010,
    undefined,
    `expected no MSL-R010 for profile-declared 'Foo', got: ${r010?.message}`,
  );
});

Deno.test("compile: still flags MSL-R010 for undeclared attributes", async () => {
  const files = {
    "req.md": `- [REQ-001] Title

  Body.

  Id: ${ULID_A}
  Bogus: nope
`,
  };
  const result = await compile(["req.md"], {
    readFile: reader(files),
    profile: profileWithFoo(),
  });
  const r010 = result.diagnostics.find((d) => d.code === "MSL-R010");
  assertExists(r010, "expected MSL-R010 for undeclared 'Bogus'");
});

// ---------------------------------------------------------------------------
// source.* properties population
// ---------------------------------------------------------------------------

Deno.test(
  "compile: properties.source.type set to 'markdown' for md entries",
  async () => {
    const files = { "req.md": FIXTURE_MD };
    const result = await compile(["req.md"], { readFile: reader(files) });
    const entry = result.entries.get(makeDisplayId("REQ-001"));
    assertExists(entry);
    assertEquals(entry.properties?.source?.type, "markdown");
    assertEquals(entry.properties?.source?.adapter, undefined);
  },
);

// ---------------------------------------------------------------------------
// Phase 4: Discipline classification
// ---------------------------------------------------------------------------

Deno.test("compile: every returned entry has derivedDiscipline set", async () => {
  const files: Record<string, string> = {
    "/r.md": `
- [REQ_0001] Test

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF

- [SWC_0001] SW

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
      Type: SoftwareComponent
`,
  };
  const result = await compile(["/r.md"], { readFile: reader(files) });
  // Every entry has a well-formed derivedDiscipline.
  const ALLOWED = new Set(["system", "software", "hardware", "mixed"]);
  for (const entry of result.entries.values()) {
    if (!ALLOWED.has(entry.derivedDiscipline ?? "")) {
      throw new Error(
        `entry ${entry.displayId} has unexpected derivedDiscipline=${entry.derivedDiscipline}`,
      );
    }
  }
  // SWC_0001 has Type: SoftwareComponent → channel 3 → 'software'.
  const swc = result.entries.get(makeDisplayId("SWC_0001"));
  if (!swc) throw new Error("SWC_0001 missing from compile output");
  if (swc.derivedDiscipline !== "software") {
    throw new Error(
      `expected SWC_0001 derivedDiscipline=software, got ${swc.derivedDiscipline}`,
    );
  }
});

Deno.test(
  "compile: properties.source determinism — two runs over identical input produce byte-identical output",
  async () => {
    const md =
      `- [STK_0001] Title\n\n  The system shall do something.\n\n      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n`;
    const files = { "t.md": md };
    const result1 = await compile(["t.md"], { readFile: reader(files) });
    const result2 = await compile(["t.md"], { readFile: reader(files) });
    const entry1 = result1.entries.get(makeDisplayId("STK_0001"));
    const entry2 = result2.entries.get(makeDisplayId("STK_0001"));
    assertExists(entry1);
    assertExists(entry2);
    // Stable JSON projection — if any field contains a wall-clock timestamp
    // or run-specific token, this assertion fails.
    assertEquals(
      JSON.stringify(entry1.properties?.source),
      JSON.stringify(entry2.properties?.source),
    );
  },
);

// ---------------------------------------------------------------------------
// typeRegistry
// ---------------------------------------------------------------------------

Deno.test("compile: typeRegistry is present and empty for entries without typl", async () => {
  const files = {
    "req.md": `- [REQ-001] Title

  Body.

      Id: ${ULID_A}
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  // Registry must be present (no undefined)
  assertEquals(typeof result.typeRegistry, "object");
  assertEquals(result.typeRegistry.bindings instanceof Map, true);
  assertEquals(result.typeRegistry.typedefs instanceof Map, true);
  assertEquals(result.typeRegistry.bindings.size, 0);
  assertEquals(result.typeRegistry.typedefs.size, 0);
});

Deno.test("compile: typeRegistry collects $Name bindings from typl fences", async () => {
  const files = {
    "req.md": `- [REQ-001] Speed signal

  Body.

  \`\`\`typl
  $Speed : signal float[0..300]
  \`\`\`

      Id: ${ULID_A}
`,
  };
  const result = await compile(["req.md"], { readFile: reader(files) });
  assertEquals(result.typeRegistry.bindings.size, 1);
  const speedDecls = result.typeRegistry.bindings.get("$Speed");
  assertEquals(Array.isArray(speedDecls), true);
  assertEquals(speedDecls?.length, 1);
  assertEquals(speedDecls?.[0].binding.kind, "signal");
});

// ---------------------------------------------------------------------------
// Phase 4: Profile-extended registry classification
// ---------------------------------------------------------------------------

function syntheticProfile(): EffectiveProfile {
  const td: EffectiveTypeDef = {
    name: "SoftwareRequirement",
    extends: "Requirement",
    displayIdPattern: { value: "SWR_{NNNN}", origin: "p" },
    displayIdPatternEnforcement: { value: "off", origin: "p" },
    color: { value: undefined, origin: "p" },
    required: { value: [], origin: "p" },
    attributes: new Map(),
    traceability: new Map(),
    description: { value: undefined, origin: "p" },
    attrDescriptions: new Map(),
    relationDescriptions: new Map(),
    discipline: { value: "software", origin: "p" },
  };
  // deno-lint-ignore no-explicit-any
  const types = new Map() as any;
  types.set("SoftwareRequirement", { value: td, origin: "p" });
  return {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types,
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
}

Deno.test("compile: profile-extended registry classifies SoftwareRequirement entries", async () => {
  const files: Record<string, string> = {
    "/r.md": `
- [SWR_0001] SW requirement

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: SoftwareRequirement
`,
  };
  const result = await compile(["/r.md"], {
    readFile: reader(files),
    profile: syntheticProfile(),
  });
  const swr = result.entries.get(makeDisplayId("SWR_0001"));
  if (!swr) throw new Error("SWR_0001 missing from compile output");
  assertEquals(swr.derivedDiscipline, "software");
});

// ---------------------------------------------------------------------------
// Corpus injection (ADR-030): CompileOptions.corpusEntries
// ---------------------------------------------------------------------------

const CORPUS_ULID = "01ARZ3NDEKTSV4RRFFQ69G5FAV";

/** Build one origin-stamped corpus entry the way `loadDeliveredCorpus`
 * does: parse a delivered-document fixture, then stamp `origin`. */
async function corpusEntries(): Promise<Entry[]> {
  const md = `- [PLT_0001] Platform core service

  The platform core service shall expose the vehicle state bus.

      Id: ${CORPUS_ULID}
`;
  const { entries } = await parseFile(md, {
    file: "/cache/platform-arch/reference/platform.md",
  });
  return entries.map((e) => ({
    ...e,
    origin: {
      kind: "profile" as const,
      profileId: "platform-arch",
      profileVersion: "1.2.0",
    },
  }));
}

Deno.test("compile: corpusEntries resolves a project Satisfies: target with no MSL-L006", async () => {
  const files = {
    "/repo/reqs.md": `- [STK_0001] Vehicle state access

  The system shall read the vehicle state from the platform core service.

      Id: ${ULID_A}
      Satisfies: PLT_0001
`,
  };
  const result = await compile(["/repo/reqs.md"], {
    readFile: reader(files),
    corpusEntries: await corpusEntries(),
  });

  const corpusEntry = result.entries.get(makeDisplayId("PLT_0001"));
  assertExists(corpusEntry);
  assertEquals(corpusEntry.origin, {
    kind: "profile",
    profileId: "platform-arch",
    profileVersion: "1.2.0",
  });

  const forward = result.forward.get(makeDisplayId("STK_0001")) ?? [];
  assertEquals(
    forward.some((l) => l.to === makeDisplayId("PLT_0001")),
    true,
  );

  assertEquals(result.diagnostics.filter((d) => d.code === "MSL-L006"), []);
});

Deno.test("compile: project entry colliding with a corpus display ID → exactly one MSL-R014, no MSL-R006", async () => {
  const files = {
    "/repo/collide.md": `- [PLT_0001] My own platform entry

  Colliding body.

      Id: 01ARZ3NDEKTSV4RRFFQ69G5FC0
`,
  };
  const result = await compile(["/repo/collide.md"], {
    readFile: reader(files),
    corpusEntries: await corpusEntries(),
  });

  const r014 = result.diagnostics.filter((d) => d.code === "MSL-R014");
  assertEquals(r014.length, 1);
  assertEquals(r014[0].location?.file, "/repo/collide.md");

  assertEquals(result.diagnostics.filter((d) => d.code === "MSL-R006"), []);
});

// ---------------------------------------------------------------------------
// Federated upstream (slice 4): upstream-origin entries injected via the
// same corpusEntries bucket as delivered-profile corpus (ADR-030)
// ---------------------------------------------------------------------------

const UPSTREAM_ULID = "01ARZ3NDEKTSV4RRFFQ69G5FBW";

/** Build one origin-stamped upstream entry the way `loadUpstreamCorpus`
 * does: parse a hydrated-snapshot fixture, then stamp `origin: {kind:
 * "upstream", ...}`. */
async function upstreamEntries(): Promise<Entry[]> {
  const md = `- [SYS_0001] Braking system interface

  The braking system shall expose a deceleration command channel.

      Id: ${UPSTREAM_ULID}
`;
  const { entries } = await parseFile(md, {
    file: "/cache/upstream/brk-platform/reference/system.md",
  });
  return entries.map((e) => ({
    ...e,
    origin: {
      kind: "upstream" as const,
      upstreamId: "brk-platform",
      version: "2.4.0",
    },
  }));
}

Deno.test("compile: upstream-origin corpusEntries resolves a project Satisfies: target with no broken-ref diagnostic", async () => {
  const files = {
    "/repo/reqs.md": `- [STK_0001] Deceleration request

  The system shall issue a deceleration command via the braking system interface.

      Id: ${ULID_A}
      Satisfies: SYS_0001
`,
  };
  const result = await compile(["/repo/reqs.md"], {
    readFile: reader(files),
    corpusEntries: await upstreamEntries(),
  });

  const upstreamEntry = result.entries.get(makeDisplayId("SYS_0001"));
  assertExists(upstreamEntry);
  assertEquals(upstreamEntry.origin, {
    kind: "upstream",
    upstreamId: "brk-platform",
    version: "2.4.0",
  });

  const forward = result.forward.get(makeDisplayId("STK_0001")) ?? [];
  assertEquals(
    forward.some((l) => l.to === makeDisplayId("SYS_0001")),
    true,
  );

  // No broken-ref / unresolved-target diagnostic for the resolved Satisfies:.
  assertEquals(result.diagnostics.filter((d) => d.code === "MSL-L006"), []);
  assertEquals(
    result.diagnostics.some((d) =>
      d.location?.file === "/repo/reqs.md" &&
      /SYS_0001/.test(d.message) &&
      d.severity === "error"
    ),
    false,
  );
});

// ---------------------------------------------------------------------------
// Phase 2.6: uxil diagnostics family (S9 #727) — compile-backed surfaces
// (CLI compile/export/show, MCP) must agree with `check`/LSP on a
// designated corpus rather than silently passing it.
// ---------------------------------------------------------------------------

/** Minimal profile builder mirroring `uxil_family_test.ts`'s `makeProfile` —
 * a 5th copy of this compact helper (accepted; dedup is a tracked
 * follow-up). Each entry maps a type name to its display-ID pattern and
 * optional `declares:` designation. */
function makeUxilProfile(
  types: Record<string, { pattern: string; declares?: string }>,
): EffectiveProfile {
  const origin = "@test/p";
  const map = new Map<string, ProvenancedMapEntry<EffectiveTypeDef>>();
  for (const [name, t] of Object.entries(types)) {
    map.set(name, {
      value: {
        name,
        extends: "Requirement",
        displayIdPattern: { value: t.pattern, origin },
        displayIdPatternEnforcement: { value: "off", origin },
        color: { value: undefined, origin },
        required: { value: [], origin },
        attributes: new Map(),
        traceability: new Map(),
        description: { value: undefined, origin },
        attrDescriptions: new Map(),
        relationDescriptions: new Map(),
        discipline: { value: undefined, origin },
        declares: { value: t.declares, origin },
      },
      origin,
    });
  }
  return {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: map,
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
}

/** A uxil contract entry whose root span has a bad kind (`widget` is not a
 * valid ux-surface kind) — same fixture as uxil_family_test's
 * CONTRACT_BAD_KIND, which trips UXIL-009. */
const UXIL_CONTRACT_BAD_KIND = `- [UXI_0001] Contract

  \`ux:media.home : widget\` — bad kind.

      Id: 01JZZZZZZZZZZZZZZZZZZZZZZA
`;

Deno.test("compile: designated corpus surfaces UXIL-009 for a bad root-span kind", async () => {
  const files = { "/repo/contract.md": UXIL_CONTRACT_BAD_KIND };
  const profile = makeUxilProfile({
    "ux-contract": { pattern: "UXI_{n:4d}", declares: "ux-surface" },
  });
  const result = await compile(["/repo/contract.md"], {
    readFile: reader(files),
    profile,
  });
  assert(
    result.diagnostics.some((d) => d.code === "UXIL-009"),
    `expected UXIL-009 among: ${
      result.diagnostics.map((d) => d.code).join(", ")
    }`,
  );
});

Deno.test("compile: no declaring type in the profile → uxil family stays inert", async () => {
  const files = { "/repo/contract.md": UXIL_CONTRACT_BAD_KIND };
  const profile = makeUxilProfile({
    "ux-contract": { pattern: "UXI_{n:4d}" }, // no `declares:`
  });
  const result = await compile(["/repo/contract.md"], {
    readFile: reader(files),
    profile,
  });
  assertEquals(
    result.diagnostics.some((d) => d.code.startsWith("UXIL")),
    false,
  );
});

// ---------------------------------------------------------------------------
// Scenario locators (epic #915) — links keep locators, criteria attach
// ---------------------------------------------------------------------------

/** A profile type `name` extending core type `parent`. */
function locatorType(
  name: string,
  parent: string,
  attributes: Map<string, ProvenancedMapEntry<AttrDecl>> = new Map(),
): ProvenancedMapEntry<EffectiveTypeDef> {
  return {
    value: {
      name,
      extends: parent,
      displayIdPattern: { value: undefined, origin: "p" },
      displayIdPatternEnforcement: { value: "off", origin: "p" },
      color: { value: undefined, origin: "p" },
      required: { value: [], origin: "p" },
      attributes,
      traceability: new Map(),
      description: { value: undefined, origin: "p" },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin: "p" },
    },
    origin: "p",
  };
}

/** Profile with `requirement` (Requirement), `test` (Test, `Verifies` with
 * a generated `Verified-by` inverse) and `component` (Component). */
function locatorProfile(): EffectiveProfile {
  const verifies: AttrDecl = {
    name: "Verifies",
    type: "id-list",
    required: false,
    cardinality: { lower: 0, upper: Infinity },
    inverse: { name: "Verified-by", category: "requirement" },
  };
  const types = new Map<string, ProvenancedMapEntry<EffectiveTypeDef>>([
    ["requirement", locatorType("requirement", "Requirement")],
    [
      "test",
      locatorType(
        "test",
        "Test",
        new Map([["Verifies", { value: verifies, origin: "p" }]]),
      ),
    ],
    ["component", locatorType("component", "Component")],
    ["contract", locatorType("contract", "Contract")],
  ]);
  return {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types,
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
}

const LOCATOR_REQ = `
- [REQ_BRK_0010] Emergency braking

  The controller shall brake.

  \`\`\`feature
  Scenario: Brake at 20 m
    When an obstacle appears at 20 m
    Then braking starts
  \`\`\`

      Id: 01REQ00000000000000000010A
      Type: requirement
`;

async function compileLocators(body: string) {
  return await compile(["/r.md", "/t.md"], {
    readFile: reader({ "/r.md": LOCATOR_REQ, "/t.md": body }),
    profile: locatorProfile(),
  });
}

function linkFrom(
  result: Awaited<ReturnType<typeof compile>>,
  from: string,
  to: string,
) {
  return result.links.filter((l) => l.from === from && l.to === to);
}

Deno.test("compile: Verifies locator naming a scenario resolves", async () => {
  const result = await compileLocators(`
- [TST_BRK_0012] Brake at 20 m

  Measure.

      Id: 01TST00000000000000000012A
      Type: test
      Verifies: REQ_BRK_0010 [Brake at 20 m]
`);
  const [link] = linkFrom(result, "TST_BRK_0012", "REQ_BRK_0010");
  assertEquals(link.locator, "Brake at 20 m");
  assertEquals(link.locatorResolved, true);
});

Deno.test("compile: unknown scenario name keeps the edge, unresolved", async () => {
  const result = await compileLocators(`
- [TST_BRK_0013] Brake at 30 m

  Measure.

      Id: 01TST00000000000000000013A
      Type: test
      Verifies: REQ_BRK_0010 [Brake at 30 m]
`);
  const links = linkFrom(result, "TST_BRK_0013", "REQ_BRK_0010");
  assertEquals(links.length, 1);
  assertEquals(links[0].locator, "Brake at 30 m");
  assertEquals(links[0].locatorResolved, false);
});

Deno.test("compile: References locator is free text without locatorResolved", async () => {
  const result = await compileLocators(`
- [TST_BRK_0014] Cites a standard

  Measure.

      Id: 01TST00000000000000000014A
      References: REQ_BRK_0010 [Brake at 20 m]
`);
  // The target exists and has the named scenario: only the free locator
  // mode of References keeps locatorResolved off the link.
  const [link] = linkFrom(result, "TST_BRK_0014", "REQ_BRK_0010");
  assertEquals(link.locator, "Brake at 20 m");
  assertEquals("locatorResolved" in link, false);
});

Deno.test("compile: comma inside a locator does not split the value", async () => {
  const result = await compileLocators(`
- [TST_BRK_0015] Two targets

  Measure.

      Id: 01TST00000000000000000015A
      Satisfies: A [x, y], B
`);
  const links = result.links.filter((l) => l.from === "TST_BRK_0015");
  assertEquals(links.map((l) => l.to), ["A", "B"]);
  assertEquals(links[0].locator, "x, y");
  assertEquals("locator" in links[1], false);
});

Deno.test("compile: locator on a relation without a locator mode is kept", async () => {
  const result = await compileLocators(`
- [TST_BRK_0016] Allocated

  Measure.

      Id: 01TST00000000000000000016A
      Allocated-to: REQ_BRK_0010 [Brake at 20 m]
`);
  const [link] = linkFrom(result, "TST_BRK_0016", "REQ_BRK_0010");
  assertEquals(link.locator, "Brake at 20 m");
  assertEquals("locatorResolved" in link, false);
});

Deno.test("compile: id-list value without a locator keeps the whole value", async () => {
  const result = await compileLocators(`
- [TST_BRK_0017] Plain

  Measure.

      Id: 01TST00000000000000000017A
      Allocated-to: SWC_A, SWC_B
`);
  const links = result.links.filter((l) => l.from === "TST_BRK_0017");
  assertEquals(links.map((l) => l.to), ["SWC_A", "SWC_B"]);
  assertEquals(links.some((l) => "locator" in l), false);
});

Deno.test("compile: generated inverse copies the locator fields", async () => {
  const result = await compileLocators(`
- [TST_BRK_0012] Brake at 20 m

  Measure.

      Id: 01TST00000000000000000012A
      Type: test
      Verifies: 01REQ00000000000000000010A [Brake at 20 m]
`);
  const generated = result.links.find((l) =>
    l.origin === "generated" && l.from === "REQ_BRK_0010"
  );
  assertExists(generated);
  assertEquals(generated.to, "TST_BRK_0012");
  assertEquals(generated.locator, "Brake at 20 m");
  assertEquals(generated.locatorResolved, true);
});

Deno.test("compile: criteria attach to Requirement entries only", async () => {
  const result = await compileLocators(`
- [TST_BRK_0018] Test with a feature block

  \`\`\`feature
  Scenario: Not a criterion
    When something
  \`\`\`

      Id: 01TST00000000000000000018A
      Type: test
`);
  const req = result.entries.get(makeDisplayId("REQ_BRK_0010"));
  assertEquals(req?.criteria?.map((c) => c.name), ["Brake at 20 m"]);
  const tst = result.entries.get(makeDisplayId("TST_BRK_0018"));
  assertEquals(tst?.criteria, undefined);
});

Deno.test("compile: a locator on a target that carries no criteria has no locatorResolved", async () => {
  const result = await compileLocators(`
- [CMP_X] Controller

  The controller.

      Id: 01CMP0000000000000000000XA
      Type: component

- [TST_BRK_0030] Verifies a component

  Measure.

      Id: 01TST00000000000000000030A
      Type: test
      Verifies: CMP_X [anything]
`);
  const [link] = linkFrom(result, "TST_BRK_0030", "CMP_X");
  assertEquals(link.locator, "anything");
  assertEquals("locatorResolved" in link, false);
});

Deno.test("compile: values without a locator are read as before locators", async () => {
  const result = await compileLocators(`
- [TST_BRK_0031] Legacy values

  Measure.

      Id: 01TST00000000000000000031A
      Satisfies: SYS_1 note
      Verifies: REQ_BRK_0010 [Missing, REQ_BRK_0011
      References: ISO-26262-6 §4.3, ISO-2 §1
`);
  const links = result.links.filter((l) =>
    l.from === "TST_BRK_0031" && l.origin !== "generated"
  );
  assertEquals(links.map((l) => [l.kind, l.to]), [
    ["satisfies", "SYS_1 note"],
    ["verifies", "REQ_BRK_0010 [Missing"],
    ["verifies", "REQ_BRK_0011"],
    ["references", "ISO-26262-6"],
    ["references", "ISO-2"],
  ]);
  assertEquals(links.some((l) => "locator" in l), false);
});

Deno.test("compile: two locators from one test give two generated inverses", async () => {
  const req = LOCATOR_REQ.replace(
    "  \`\`\`\n\n      Id:",
    "  Scenario: Brake at 30 m\n    Then braking starts\n  \`\`\`\n\n      Id:",
  );
  const result = await compile(["/r.md", "/t.md"], {
    readFile: reader({
      "/r.md": req,
      "/t.md": `
- [TST_BRK_0032] Two scenarios

  Measure.

      Id: 01TST00000000000000000032A
      Type: test
      Verifies: 01REQ00000000000000000010A [Brake at 20 m]
      Verifies: 01REQ00000000000000000010A [Brake at 30 m]
`,
    }),
    profile: locatorProfile(),
  });
  const generated = result.links.filter((l) =>
    l.origin === "generated" && l.from === "REQ_BRK_0010"
  );
  assertEquals(generated.map((l) => l.locator).sort(), [
    "Brake at 20 m",
    "Brake at 30 m",
  ]);
});

Deno.test("compile: a locator on a ULID-form target is resolved", async () => {
  const result = await compileLocators(`
- [TST_BRK_0033] By ULID

  Measure.

      Id: 01TST00000000000000000033A
      Verifies: 01REQ00000000000000000010A [Brake at 20 m]
`);
  const [link] = result.links.filter((l) =>
    l.from === "TST_BRK_0033" && l.origin !== "generated"
  );
  assertEquals(link.to, "01REQ00000000000000000010A");
  assertEquals(link.locatorResolved, true);
});

Deno.test("compile: a Requirement without scenarios has no criteria key in JSON", async () => {
  const result = await compile(["/r.md"], {
    readFile: reader({
      "/r.md": `
- [REQ_BRK_0040] No scenarios

  The controller shall brake.

      Id: 01REQ00000000000000000040A
      Type: requirement
`,
    }),
    profile: locatorProfile(),
  });
  const json = JSON.stringify(serializeCompileResult(result));
  assertEquals(json.includes('"criteria"'), false);
});

Deno.test("compile: criteria attach to Contract entries", async () => {
  const contract = `
- [ICD_BRK_0001] Brake interface

  \`\`\`feature
  Scenario: Accept a request
    When a request arrives
  \`\`\`

      Id: 01ICD00000000000000000001A
      Type: contract
`;
  const result = await compile(["/c.md"], {
    readFile: reader({ "/c.md": contract }),
    profile: locatorProfile(),
  });
  const icd = result.entries.get(makeDisplayId("ICD_BRK_0001"));
  assertEquals(icd?.criteria?.map((c) => c.name), ["Accept a request"]);
});

Deno.test("compile: upstream entries get no criteria", async () => {
  const [upstream] = (await parseFile(LOCATOR_REQ, { file: "/up.md" }))
    .entries;
  const result = await compile([], {
    readFile: reader({}),
    profile: locatorProfile(),
    corpusEntries: [{
      ...upstream,
      type: "requirement",
      origin: { kind: "upstream", upstreamId: "up", version: "1.0.0" },
    }],
  });
  const up = result.entries.get(makeDisplayId("REQ_BRK_0010"));
  assertExists(up);
  assertEquals(up.criteria, undefined);
});

Deno.test("compile: a locator naming a duplicated scenario is not resolved", async () => {
  const req = LOCATOR_REQ.replace(
    "  \`\`\`\n\n      Id:",
    "  Scenario: Brake at 20 m\n    Then braking starts\n  \`\`\`\n\n      Id:",
  );
  const result = await compile(["/r.md", "/t.md"], {
    readFile: reader({
      "/r.md": req,
      "/t.md": `
- [TST_BRK_0034] Duplicate

  Measure.

      Id: 01TST00000000000000000034A
      Type: test
      Verifies: REQ_BRK_0010 [Brake at 20 m]
`,
    }),
    profile: locatorProfile(),
  });
  const [link] = linkFrom(result, "TST_BRK_0034", "REQ_BRK_0010");
  assertEquals(link.locatorResolved, false);
});

Deno.test("compile: an unclosed '[' after a closed locator keeps the next link", async () => {
  const result = await compileLocators(`
- [TST_BRK_0035] Mixed

  Measure.

      Id: 01TST00000000000000000035A
      Satisfies: A [x], B [z, C
`);
  const links = result.links.filter((l) => l.from === "TST_BRK_0035");
  assertEquals(links.map((l) => l.to), ["A", "B [z", "C"]);
});

Deno.test("compile: an empty locator is kept and does not resolve", async () => {
  for (const loc of ["[]", "[ ]"]) {
    const result = await compileLocators(`
- [TST_BRK_0036] Empty

  Measure.

      Id: 01TST00000000000000000036A
      Type: test
      Verifies: REQ_BRK_0010 ${loc}
`);
    const [link] = linkFrom(result, "TST_BRK_0036", "REQ_BRK_0010");
    assertEquals(link.locator, "", loc);
    assertEquals(link.locatorResolved, false, loc);
  }
});

Deno.test("compile: a repeated Verifies to one target gives one generated link", async () => {
  const result = await compileLocators(`
- [TST_BRK_0037] Twice

  Measure.

      Id: 01TST00000000000000000037A
      Type: test
      Verifies: 01REQ00000000000000000010A
      Verifies: 01REQ00000000000000000010A
`);
  const generated = result.links.filter((l) =>
    l.origin === "generated" && l.from === "REQ_BRK_0010"
  );
  assertEquals(generated.length, 1);
});

// ---------------------------------------------------------------------------
// Validator pipeline in compile (#950): MSL-L006 and parity with `check`
// ---------------------------------------------------------------------------

/** Profile with `requirement` and `system-requirement`; the latter may
 * `Satisfies:` a requirement. */
function traceProfile(): EffectiveProfile {
  const origin = "@test/trace";
  const typeDef = (
    name: string,
    pattern: string,
    traceability: EffectiveTypeDef["traceability"],
  ): ProvenancedMapEntry<EffectiveTypeDef> => ({
    origin,
    value: {
      name,
      extends: "Requirement",
      displayIdPattern: { value: pattern, origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: [], origin },
      attributes: new Map(),
      traceability,
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
    },
  });
  const satisfies = {
    target: ["requirement"] as const,
    cardinality: { lower: 0, upper: 3 },
    required: false,
  };
  return {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([
      ["requirement", typeDef("requirement", "REQ-{n:04d}", new Map())],
      [
        "system-requirement",
        typeDef(
          "system-requirement",
          "SREQ-{n:04d}",
          new Map([["Satisfies", { value: satisfies, origin }]]),
        ),
      ],
    ]),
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
}

const TRACE_FILES: Record<string, string> = {
  "/r/req.md": `- [REQ-0001] Response time

  The system shall respond within 200 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: requirement
`,
  "/r/sreq.md": `- [SREQ-0001] Derived response time

  The system shall forward responses within 100 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
      Type: system-requirement
      Satisfies: REQ-9999
      Frobnicate: yes
`,
  // An unknown `Type:` raises a classification diagnostic (MSL-T001). A
  // second Stage-2 push in compile() would report it twice.
  "/r/bad.md": `- [REQ-0002] Unclassifiable

  The system shall do something.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEH
      Type: no-such-type
`,
};

Deno.test("compile: a missing Satisfies target with a profile yields MSL-L006", async () => {
  const result = await compile(["/r/req.md", "/r/sreq.md"], {
    readFile: reader(TRACE_FILES),
    profile: traceProfile(),
  });
  const l006 = result.diagnostics.filter((d) => d.code === "MSL-L006");
  assertEquals(l006.length, 1);
  assertEquals(l006[0].location?.file, "/r/sreq.md");
});

Deno.test("compile: reports default diagnostics separately by origin", async () => {
  const paths = ["/r/req.md", "/r/sreq.md"];
  const active = traceProfile();
  const requirement = active.types.get("requirement")!;
  const { origin } = requirement;
  const options = {
    readFile: reader({
      ...TRACE_FILES,
      "/r/req.md": `---
labels: [document]
default-attributes:
  Labels: [base]
  Undeclared: value
---

${TRACE_FILES["/r/req.md"]}`,
    }),
    profile: {
      ...active,
      types: new Map(active.types)
        .set("requirement", {
          origin,
          value: {
            ...requirement.value,
            traceability: new Map([["Allocated-to", {
              origin,
              value: { target: ["software-component"], required: false },
            }]]),
          },
        })
        .set("software-component", {
          origin,
          value: {
            ...requirement.value,
            name: "software-component",
            extends: "SoftwareComponent",
            displayIdPattern: { value: "SWC-{n:04d}", origin },
          },
        }),
    },
  };
  const result = await compile(paths, {
    ...options,
    defaults: {
      project: {
        file: "/r/.markspec.yaml",
        values: new Map([
          ["Undeclared", "value"],
          ["Allocated-to", "SWC-9999"],
        ]),
      },
    },
  });

  assertExists(result.defaultDiagnostics);
  assertEquals(
    result.defaultDiagnostics.map((d) => [d.code, d.location?.file]).sort(),
    [
      ["MSL-A061", "/r/.markspec.yaml"],
      ["MSL-A061", "/r/req.md"],
      ["MSL-A065", "/r/req.md"],
      ["MSL-L006", "/r/.markspec.yaml"],
    ],
  );
  assertArrayIncludes(result.diagnostics, result.defaultDiagnostics);
  const authored = result.diagnostics.find((d) =>
    d.code === "MSL-L006" && d.location?.file === "/r/sreq.md"
  );
  assertExists(authored);
  assert(!result.defaultDiagnostics.includes(authored));

  const disabled = await compile(paths, { ...options, defaults: false });
  assertEquals(disabled.defaultDiagnostics, []);
  assert(!disabled.diagnostics.some((d) => d.code === "MSL-A061"));
});

Deno.test("compile: declaredUpstreamIds turns the unresolved target into MSL-T014", async () => {
  const result = await compile(["/r/req.md", "/r/sreq.md"], {
    readFile: reader(TRACE_FILES),
    profile: traceProfile(),
    declaredUpstreamIds: ["acme/reqs"],
  });
  assertEquals(result.diagnostics.filter((d) => d.code === "MSL-L006"), []);
  assertEquals(
    result.diagnostics.filter((d) => d.code === "MSL-T014").length,
    1,
  );
});

Deno.test("compile: diagnostics equal the pipeline part of bare check, and none is reported twice", async () => {
  const profile = traceProfile();
  const paths = ["/r/req.md", "/r/sreq.md", "/r/bad.md"];
  const result = await compile(paths, {
    readFile: reader(TRACE_FILES),
    profile,
  });

  // The pipeline part of bare `check`: parse all files, then runPipeline
  // (project-wide) and the corpus post-pass.
  const entries: Entry[] = [];
  const parseDiags = [];
  for (const path of paths) {
    const parsed = await parseFile(TRACE_FILES[path], { file: path });
    entries.push(...parsed.entries);
    parseDiags.push(...parsed.diagnostics);
  }
  const expected = [
    ...parseDiags,
    ...applyCorpusPostPass(
      runPipeline(entries, profile, {}, {
        projectWide: true,
        declaredUpstreamIds: [],
      }).diagnostics,
      entries,
    ),
  ];
  const key = (
    d: {
      code: string;
      location?: { file: string; line: number; column: number };
    },
  ) =>
    `${d.code}@${d.location?.file}:${d.location?.line}:${d.location?.column}`;
  // This fixture has no inverse or MSL-T013 findings, so the two sets are
  // equal.
  const actualKeys = result.diagnostics.map(key);
  assertEquals([...actualKeys].sort(), expected.map(key).sort());
  assertEquals(
    actualKeys.length,
    new Set(actualKeys).size,
    `duplicate diagnostics: ${actualKeys.join(", ")}`,
  );
  assertEquals(
    result.diagnostics.filter((d) => d.code === "MSL-R010").length,
    1,
  );
  // The classification diagnostic is present exactly once.
  assertEquals(
    result.diagnostics.filter((d) => d.code === "MSL-T001").length,
    1,
  );
});

Deno.test("compile: projectWide false suppresses MSL-L006", async () => {
  const result = await compile(["/r/sreq.md"], {
    readFile: reader(TRACE_FILES),
    profile: traceProfile(),
    projectWide: false,
  });
  assertEquals(result.diagnostics.filter((d) => d.code === "MSL-L006"), []);
});

// ---------------------------------------------------------------------------
// Review pins (#950): corpus and upstream targets, uxil once, DSL scope
// ---------------------------------------------------------------------------

const SREQ_TO_PLATFORM = {
  "/r/sreq.md": `- [SREQ-0001] Derived response time

  The system shall forward responses within 100 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
      Type: system-requirement
      Satisfies: REQ-0500
`,
};

/** A requirement-typed entry that stands in for corpus or upstream content. */
async function readOnlyTarget(
  origin: NonNullable<Entry["origin"]>,
): Promise<Entry[]> {
  const { entries } = await parseFile(
    `- [REQ-0500] Platform requirement

  The platform shall provide a vehicle state bus.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEJ
      Type: requirement
`,
    { file: "/cache/platform.md" },
  );
  return entries.map((e) => ({ ...e, type: "requirement", origin }));
}

for (
  const [label, origin] of [
    [
      "delivered-corpus",
      { kind: "profile", profileId: "p", profileVersion: "1" },
    ],
    ["upstream", { kind: "upstream", upstreamId: "plat", version: "v1" }],
  ] as const
) {
  Deno.test(`compile: a ${label} entry is a pipeline trace target when a profile is loaded (no MSL-L006)`, async () => {
    const result = await compile(["/r/sreq.md"], {
      readFile: reader(SREQ_TO_PLATFORM),
      profile: traceProfile(),
      corpusEntries: await readOnlyTarget(origin),
    });
    assertEquals(result.diagnostics.filter((d) => d.code === "MSL-L006"), []);
    // Without the target the same project does report MSL-L006.
    const missing = await compile(["/r/sreq.md"], {
      readFile: reader(SREQ_TO_PLATFORM),
      profile: traceProfile(),
    });
    assertEquals(
      missing.diagnostics.filter((d) => d.code === "MSL-L006").length,
      1,
    );
  });
}

Deno.test("compile: a uxil diagnostic is reported exactly once", async () => {
  const result = await compile(["/repo/contract.md"], {
    readFile: reader({ "/repo/contract.md": UXIL_CONTRACT_BAD_KIND }),
    profile: makeUxilProfile({
      "ux-contract": { pattern: "UXI_{n:4d}", declares: "ux-surface" },
    }),
  });
  assertEquals(
    result.diagnostics.filter((d) => d.code === "UXIL-009").length,
    1,
  );
});

Deno.test("compile: projectWide false suppresses the cross-entry TYPL codes", async () => {
  const files: Record<string, string> = {
    "/r/a.md": `- [REQ_0001] First declaration

  The system shall provide \`$brake.pedal : signal float\`.

      Id: 01HZZZ0000000000000000001A
`,
    "/r/b.md": `- [REQ_0002] Duplicate declaration

  The system shall provide \`$brake.pedal : signal float\`.

      Id: 01HZZZ0000000000000000001B
`,
    "/r/c.md": `- [REQ_0003] Citations

  The system shall read \`$.pedal\` and \`$brake.missing\`.

      Id: 01HZZZ0000000000000000002A
`,
  };
  // A code the file-local scope keeps: an unknown attribute (MSL-R010).
  files["/r/d.md"] = `- [REQ_0004] Unknown attribute

  The system shall exist.

      Id: 01HZZZ0000000000000000003A
      Frobnicate: yes
`;
  const paths = Object.keys(files);
  const whole = await compile(paths, { readFile: reader(files) });
  assertEquals(
    whole.diagnostics.filter((d) => d.code === "TYPL-009").length,
    1,
  );
  const local = await compile(paths, {
    readFile: reader(files),
    projectWide: false,
  });
  assertEquals(
    local.diagnostics.filter((d) =>
      ["TYPL-009", "TYPL-010", "TYPL-011"].includes(d.code)
    ),
    [],
  );
  // A file-local code survives.
  assertEquals(
    local.diagnostics.filter((d) => d.code === "MSL-R010").length,
    1,
  );
});

Deno.test("compile: inherited allocations derive discipline and retain link provenance", async (t) => {
  const active = traceProfile();
  const requirement = active.types.get("requirement")!;
  const component = (
    name: string,
    pattern: string,
    base: string,
  ): ProvenancedMapEntry<EffectiveTypeDef> => ({
    ...requirement,
    value: {
      ...requirement.value,
      name,
      extends: base,
      displayIdPattern: { value: pattern, origin: requirement.origin },
    },
  });
  const profile: EffectiveProfile = {
    ...active,
    types: new Map([
      ["requirement", {
        ...requirement,
        value: {
          ...requirement.value,
          traceability: new Map([["Allocated-to", {
            origin: requirement.origin,
            value: { target: ["swc", "hwc"], required: false },
          }]]),
        },
      }],
      ["swc", component("swc", "TST_{n:04d}", "SoftwareComponent")],
      ["hwc", component("hwc", "HWC-{n:04d}", "HardwareComponent")],
    ]),
  };
  const files = {
    "req.md": `---
labels: [document]
default-attributes:
  Discipline: hardware
---

- [REQ-0001] Inherited allocation

      Id: ${ULID_A}
`,
    "hw.md": `---
default-attributes:
  Discipline: software
---

- [REQ-0002] Authored allocation

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEJ
      Allocated-to: HWC-0001
`,
    "components.md": `- [TST_0001] Software

      Id: ${ULID_B}

- [HWC-0001] Hardware

      Id: ${ULID_C}
`,
  };
  await t.step(
    "an unrelated default preserves authored ULID discipline",
    async () => {
      const authoredUlidFiles = {
        ...files,
        "hw.md": files["hw.md"].replace(
          "Allocated-to: HWC-0001",
          `Allocated-to: ${ULID_C}`,
        ),
      };
      const withoutDefaults = await compile(Object.keys(files), {
        readFile: reader(authoredUlidFiles),
        profile,
      });
      const unrelatedDefault = await compile(Object.keys(files), {
        readFile: reader(authoredUlidFiles),
        profile,
        defaults: {
          project: {
            file: ".markspec.yaml",
            values: new Map([["Allocated-to", ["TST_0001"]]]),
          },
        },
      });
      const authoredId = makeDisplayId("REQ-0002");
      assertEquals(
        withoutDefaults.entries.get(authoredId)?.derivedDiscipline,
        "software",
      );
      assertEquals(
        unrelatedDefault.entries.get(authoredId)?.derivedDiscipline,
        "software",
      );
      assertEquals(
        unrelatedDefault.entries.get(makeDisplayId("REQ-0001"))
          ?.derivedDiscipline,
        "software",
      );
    },
  );
  for (const target of ["TST_0001", ULID_B]) {
    const result = await compile(["req.md", "hw.md", "components.md"], {
      readFile: reader(files),
      profile,
      defaults: {
        project: {
          file: ".markspec.yaml",
          values: new Map<string, string | readonly string[]>([
            ["Allocated-to", [target]],
            ["Labels", ["project"]],
            ["Discipline", "software"],
          ]),
        },
      },
    });
    const inherited = result.entries.get(makeDisplayId("REQ-0001"));
    const authored = result.entries.get(makeDisplayId("REQ-0002"));
    assertEquals(inherited?.typedAttributes.get("Labels"), [
      "project",
      "document",
    ]);
    assertEquals(inherited?.derivedDiscipline, "software");
    assertEquals(authored?.derivedDiscipline, "hardware");
    await t.step(
      `only the selected discipline fallback has provenance (${target})`,
      () => {
        for (
          const entry of [
            inherited,
            authored,
            result.entries.get(makeDisplayId("HWC-0001")),
          ]
        ) {
          assertEquals(
            entry?.inheritedAttributes?.some(({ key }) =>
              key === "Discipline"
            ) ?? false,
            false,
          );
        }
      },
    );
    await t.step(`the profiled TST target passes R083 (${target})`, () => {
      assertEquals(
        result.diagnostics.filter((d) =>
          /MSL-(T02[89]|L004|R083|A06[0-4])/.test(d.code)
        ),
        [],
      );
    });
    assertEquals(
      result.entries.get(makeDisplayId("HWC-0001"))?.derivedDiscipline,
      "hardware",
    );
    assertEquals(authored?.typedAttributes.get("Allocated-to"), ["HWC-0001"]);
    assertEquals(
      result.links.map(({ from, to, kind, inherited }) => ({
        from: String(from),
        to: String(to),
        kind,
        inherited,
      })),
      [
        {
          from: "REQ-0001",
          to: "TST_0001",
          kind: "allocated-to",
          inherited: { kind: "config", file: ".markspec.yaml" },
        },
        {
          from: "REQ-0002",
          to: "HWC-0001",
          kind: "allocated-to",
          inherited: undefined,
        },
      ],
    );
    const serialized = serializeCompileResult(result);
    assertEquals(
      serialized.entries["REQ-0001"].inheritedAttributes?.find(
        (attribute) => attribute.key === "Allocated-to",
      ),
      {
        key: "Allocated-to",
        values: [target],
        source: { kind: "config", file: ".markspec.yaml" },
      },
    );
    assertEquals(serialized.links[0].inherited, {
      kind: "config",
      file: ".markspec.yaml",
    });
  }
});

Deno.test("compile: front-matter Discipline is a last fallback", async () => {
  const result = await compile(["req.md"], {
    readFile: reader({
      "req.md": `---
default-attributes:
  Discipline: software
---

- [REQ-0001] Fallback

      Id: ${ULID_A}

- [REQ-0002] Frozen

      Id: ${ULID_B}
      Discipline-frozen: hardware @ 2026-01-01

- [REQ-0003] Authored override

      Id: ${ULID_C}
      Discipline: system
`,
    }),
  });
  const entries = [...result.entries.values()];
  assertEquals(entries.map((e) => e.derivedDiscipline), [
    "software",
    "hardware",
    "system",
  ]);
  assertEquals(entries.slice(1).map((e) => e.inheritedAttributes), [
    undefined,
    undefined,
  ]);
  assertEquals(entries[0].typedAttributes.has("Discipline"), false);
  assertEquals(
    entries[0].rawAttributes.some((attr) => attr.key === "Discipline"),
    false,
  );
  assertEquals(entries[0].inheritedAttributes, [{
    key: "Discipline",
    values: ["software"],
    source: { kind: "front-matter", file: "req.md" },
  }]);
  assertEquals(
    result.diagnostics.filter((d) => d.code === "MSL-T030").map((d) =>
      d.message.includes("software")
    ),
    [true],
  );
});

Deno.test("compile: applies a profile allocation without project defaults", async () => {
  const active = traceProfile();
  const origin = "@test/profile";
  const requirement = active.types.get("requirement")!;
  const profile: EffectiveProfile = {
    ...active,
    attributes: new Map([["Allocated-to", {
      origin,
      value: {
        name: "Allocated-to",
        type: "id-list",
        required: false,
        cardinality: { lower: 0, upper: Infinity },
        default: [ULID_B],
      },
    }]]),
    types: new Map([
      ["requirement", {
        ...requirement,
        value: {
          ...requirement.value,
          traceability: new Map([["Allocated-to", {
            origin,
            value: { target: ["swc"], required: false },
          }]]),
        },
      }],
      ["swc", {
        origin,
        value: {
          ...requirement.value,
          name: "swc",
          extends: "SoftwareComponent",
          displayIdPattern: { value: "SWC-{n:04d}", origin },
        },
      }],
    ]),
  };
  const result = await compile(["req.md"], {
    profile,
    readFile: reader({
      "req.md": `- [REQ-0001] Requirement

  The software shall control braking.

      Id: ${ULID_A}

- [SWC-0001] Software component

  This component controls braking.

      Id: ${ULID_B}
`,
    }),
  });
  const req = result.entries.get(makeDisplayId("REQ-0001"));
  assertEquals(result.diagnostics, []);
  assertEquals(req?.typedAttributes.get("Allocated-to"), [ULID_B]);
  assertEquals(req?.derivedDiscipline, "software");
  assertEquals(
    result.links.map(({ to, inherited }) => [String(to), inherited?.kind]),
    [["SWC-0001", "profile"]],
  );
});

Deno.test("compile: an inherited Discipline satisfies a profile requirement", async () => {
  const active = traceProfile();
  const requirement = active.types.get("requirement")!;
  const profile: EffectiveProfile = {
    ...active,
    types: new Map([["requirement", {
      ...requirement,
      value: {
        ...requirement.value,
        required: { value: ["Discipline"], origin: requirement.origin },
      },
    }]]),
  };
  const markdown = `- [REQ-0001] Requirement

      Id: ${ULID_A}
`;
  const run = (frontMatter: string) =>
    compile(["req.md"], {
      profile,
      readFile: reader({ "req.md": frontMatter + markdown }),
    });
  const missing = await run("");
  assertEquals(
    missing.diagnostics.filter((d) => d.code === "MSL-A001").length,
    1,
  );
  const effective = await run(
    "---\ndefault-attributes:\n  Discipline: software\n---\n\n",
  );
  assertEquals(
    effective.diagnostics.filter((d) => /MSL-(A001|T02[589])/.test(d.code)),
    [],
  );
  assertEquals(
    effective.entries.get(makeDisplayId("REQ-0001"))?.derivedDiscipline,
    "software",
  );
  assertEquals(
    effective.entries.get(makeDisplayId("REQ-0001"))?.typedAttributes.has(
      "Discipline",
    ),
    false,
  );
});
