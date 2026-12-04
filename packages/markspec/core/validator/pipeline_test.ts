/**
 * @module core/validator/pipeline_test
 *
 * Integration tests for the pipeline runner composing Stages 1 + 2.
 */

import { assertEquals } from "@std/assert";
import { applyDefaultAttributes } from "../defaults/mod.ts";
import { runPipeline } from "./pipeline.ts";
import { resolvedCoreTypeWithProvenance } from "./type_resolution.ts";
import type {
  EffectiveProfile,
  EffectiveTypeDef,
  Entry,
  EntryShape,
  LabelConcern,
  ProvenancedMapEntry,
} from "../model/mod.ts";
import { makeDisplayId } from "../model/mod.ts";
import { parseMarkdown } from "../parser/markdown.ts";
import { parseFile } from "../parser/mod.ts";

/** Parse each `file → markdown` pair and flatten into one Entry[] (#727). */
function entriesOf(files: Record<string, string>): Entry[] {
  const out: Entry[] = [];
  for (const [file, md] of Object.entries(files)) {
    const { entries } = parseMarkdown(md, { file });
    out.push(...entries);
  }
  return out;
}

/** Build an EffectiveProfile from a compact type-shorthand map (#727). */
function makeProfile(
  types: Record<
    string,
    { pattern: string; declares?: string; extends?: string }
  >,
): EffectiveProfile {
  const origin = "@test/p";
  const map = new Map<string, ProvenancedMapEntry<EffectiveTypeDef>>();
  for (const [name, t] of Object.entries(types)) {
    map.set(name, {
      value: {
        name,
        extends: t.extends ?? "Requirement",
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

function buildEntry(opts: {
  displayId: string;
  id?: string;
  shape: EntryShape;
  idKey?: string;
  typeAttribute?: string;
}): Entry {
  const attributes = [
    { key: opts.idKey ?? "Id", value: opts.id ?? "01HGW2Q8MNP3RSTVWXYZABCDEF" },
  ];
  if (opts.typeAttribute) {
    attributes.push({ key: "Type", value: opts.typeAttribute });
  }
  return {
    displayId: makeDisplayId(opts.displayId),
    title: opts.displayId,
    body: "",
    id: opts.id ?? "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: opts.shape,
    source: { kind: "markdown" },
    rawAttributes: attributes,
    location: { file: "t.md", line: 1, column: 1 },
    typedAttributes: new Map(),
    bodyTokens: [],
  };
}

function buildProfileWithRequirement(): EffectiveProfile {
  const origin = "@test/p";
  const reqType: ProvenancedMapEntry<EffectiveTypeDef> = {
    value: {
      name: "requirement",
      extends: "Requirement",
      displayIdPattern: { value: "REQ-{n:04d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: [], origin },
      attributes: new Map(),
      traceability: new Map(),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
    },
    origin,
  };
  return {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["requirement", reqType]]),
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

Deno.test("runPipeline: null profile runs Stage 1 only, entries pass through unchanged", () => {
  const entries = [
    buildEntry({ displayId: "REQ-0001", shape: "Authored" }),
  ];
  const result = runPipeline(entries, null);
  assertEquals(result.entries[0].type, undefined);
  assertEquals(result.valid, true);
});

Deno.test("runPipeline: profile present runs Stage 2, entries classified", () => {
  const profile = buildProfileWithRequirement();
  const entries = [
    buildEntry({ displayId: "REQ-0001", shape: "Authored" }),
  ];
  const result = runPipeline(entries, profile);
  assertEquals(result.entries[0].type, "requirement");
  assertEquals(result.valid, true);
});

Deno.test("runPipeline: Stage 1 error contributes to diagnostics + valid=false", () => {
  const entry: Entry = {
    displayId: makeDisplayId("REQ-0001"),
    title: "",
    body: "",
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    rawAttributes: [],
    location: { file: "t.md", line: 1, column: 1 },
    typedAttributes: new Map(),
    bodyTokens: [],
  };
  const result = runPipeline([entry], null);
  const msl_r003 = result.diagnostics.find((d) => d.code === "MSL-R003");
  if (!msl_r003) {
    throw new Error(
      `expected MSL-R003, got: ${result.diagnostics.map((d) => d.code)}`,
    );
  }
  assertEquals(result.valid, false);
});

Deno.test("runPipeline: both stages contribute diagnostics independently", () => {
  const profile = buildProfileWithRequirement();
  const entry: Entry = {
    displayId: makeDisplayId("FOO-001"),
    title: "",
    body: "",
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    rawAttributes: [],
    location: { file: "t.md", line: 1, column: 1 },
    typedAttributes: new Map(),
    bodyTokens: [],
  };
  const result = runPipeline([entry], profile);
  const codes = new Set(result.diagnostics.map((d) => d.code));
  if (!codes.has("MSL-R003")) throw new Error("expected MSL-R003");
  if (!codes.has("MSL-T003")) throw new Error("expected MSL-T003");
  assertEquals(result.valid, false);
});

Deno.test("runPipeline: Stage 3 checks attributes of classified entries", () => {
  const origin = "@test/p";
  const rationaleAttr = {
    name: "Rationale",
    type: "text" as const,
    required: true,
    cardinality: { lower: 1, upper: 1 },
  };
  const reqType: ProvenancedMapEntry<EffectiveTypeDef> = {
    origin,
    value: {
      name: "requirement",
      extends: "Requirement",
      displayIdPattern: { value: "REQ-{n:04d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: ["Rationale"], origin },
      attributes: new Map([
        ["Rationale", { value: rationaleAttr, origin }],
      ]),
      traceability: new Map(),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
    },
  };
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["requirement", reqType]]),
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

  // Entry classified as requirement but missing Rationale.
  const e: Entry = {
    displayId: makeDisplayId("REQ-0001"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
    ]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
  };

  const result = runPipeline([e], profile);
  const a001 = result.diagnostics.find((d) => d.code === "MSL-A001");
  if (!a001) {
    throw new Error(
      `expected MSL-A001, got: ${result.diagnostics.map((d) => d.code)}`,
    );
  }
  assertEquals(result.valid, false);
});

Deno.test("runPipeline: MSL-R010 suppressed for profile-declared attributes", () => {
  const origin = "@test/p";
  const rationaleAttr = {
    name: "Rationale",
    type: "text" as const,
    required: false,
    cardinality: { lower: 0, upper: 1 },
  };
  const profile: EffectiveProfile = {
    attributes: new Map([["Rationale", { value: rationaleAttr, origin }]]),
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

  const e: Entry = {
    displayId: makeDisplayId("X-001"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Rationale", value: "because" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Rationale", ["because"]],
    ]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
  };

  const result = runPipeline([e], profile);
  const r010 = result.diagnostics.find((d) => d.code === "MSL-R010");
  if (r010) {
    throw new Error(
      `expected MSL-R010 suppressed, got: ${r010.message}`,
    );
  }
});

Deno.test("runPipeline: Title trailer still warns with MSL-R010 when a profile is loaded", () => {
  const entries = entriesOf({
    "t.md": `- [X-001] Heading

  Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
  Title: Trailer value
`,
  });
  const { diagnostics } = runPipeline(entries, makeProfile({}));
  assertEquals(
    diagnostics.filter((d) => d.code === "MSL-R010").map((d) => [
      d.severity,
      d.message.includes("attribute 'Title'"),
    ]),
    [["warning", true]],
  );
});

Deno.test("runPipeline: profile with zero types runs Stage 2 permissively", () => {
  const profile: EffectiveProfile = {
    attributes: new Map(),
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
  const entries = [
    buildEntry({ displayId: "FOO-001", shape: "Authored" }),
  ];
  const result = runPipeline(entries, profile);
  const t003 = result.diagnostics.filter((d) => d.code === "MSL-T003");
  assertEquals(t003.length, 0);
  assertEquals(result.valid, true);
});

Deno.test("runPipeline: Stage 4 catches required link missing", () => {
  const origin = "@test/p";
  const requiredRule = {
    target: ["requirement"] as const,
    cardinality: { lower: 1, upper: Infinity },
    required: true,
  };
  const reqType: ProvenancedMapEntry<EffectiveTypeDef> = {
    origin,
    value: {
      name: "test",
      extends: "Requirement",
      displayIdPattern: { value: "TEST-{n:04d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: [], origin },
      attributes: new Map(),
      traceability: new Map([
        ["Verifies", { value: requiredRule, origin }],
      ]),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
    },
  };
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["test", reqType]]),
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

  const e: Entry = {
    displayId: makeDisplayId("TEST-0001"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
    ]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
  };

  const result = runPipeline([e], profile);
  const l001 = result.diagnostics.find((d) => d.code === "MSL-L001");
  if (!l001) {
    throw new Error(
      `expected MSL-L001, got: ${result.diagnostics.map((d) => d.code)}`,
    );
  }
  assertEquals(result.valid, false);
});

Deno.test("Slice 3 pipeline: validateDiscipline runs and emits MSL-T025 on unknown override", () => {
  const entry: Entry = {
    shape: "Authored",
    displayId: makeDisplayId("REQ_001"),
    title: "x",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Discipline", value: "nonsense" },
    ],
    typedAttributes: new Map(),
    type: undefined,
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    location: { file: "x.md", line: 1, column: 1 },
    bodyTokens: [],
    source: { kind: "markdown" as const },
    derivedDiscipline: "system",
  };

  const { diagnostics } = runPipeline([entry], null);
  assertEquals(diagnostics.some((d) => d.code === "MSL-T025"), true);
});

for (
  const { source, displayId, typeTrailer } of [
    { source: "display-ID pattern", displayId: "SWC-0001", typeTrailer: "" },
    {
      source: "explicit Type trailer",
      displayId: "COMPONENT-0001",
      typeTrailer: "      Type: software-component\n",
    },
  ]
) {
  Deno.test(`runPipeline: MSL-T028 for a software type resolved by ${source}`, () => {
    const profile = makeProfile({
      "software-component": {
        pattern: "SWC-{n:04d}",
        extends: "SoftwareComponent",
      },
    });
    const entries = entriesOf({
      "component.md": `- [${displayId}] Software component

  This component processes commands.

      Id: 01HGW2Q8MNP3RSTVWXYZABCD01
${typeTrailer}      Discipline: hardware
`,
    });
    const { diagnostics } = runPipeline(entries, profile);
    assertEquals(
      diagnostics.filter((d) => d.code === "MSL-T028").map((d) => d.severity),
      ["warning"],
    );
  });
}

Deno.test("runPipeline: MSL-T029 for an allocation to hardware typed by display-ID pattern", () => {
  const profile = makeProfile({
    requirement: { pattern: "REQ-{n:04d}" },
    "hardware-component": {
      pattern: "HWC-{n:04d}",
      extends: "HardwareComponent",
    },
  });
  const entries = entriesOf({
    "req.md": `- [REQ-0001] Actuate

  The system shall actuate the brakes.

      Id: 01HGW2Q8MNP3RSTVWXYZABCD01
      Discipline: software
      Allocated-to: HWC-0001
`,
    "component.md": `- [HWC-0001] Hardware component

  This component moves the actuator.

      Id: 01HGW2Q8MNP3RSTVWXYZABCD02
`,
  });
  const { diagnostics } = runPipeline(entries, profile);
  assertEquals(
    diagnostics.filter((d) => d.code === "MSL-T029").map((d) => [
      d.severity,
      d.location?.file,
    ]),
    [["warning", "req.md"]],
  );
});

// ---------------------------------------------------------------------------
// Upstream entries (federated-upstream epic, slice 4) — validation-exempt
// graph citizens. Stage 3 (typed attributes) and Stage 4 (traceability)
// per-entry emit loops must skip `kind:"upstream"` entries, while the
// Stage 4 resolution maps (`graph`/`byDisplayId`) must still include them
// so project refs targeting an upstream entry resolve cleanly.
// ---------------------------------------------------------------------------

Deno.test("runPipeline: Stage 3 — upstream entry missing a required attribute emits no MSL-A001", () => {
  const origin = "@test/p";
  const rationaleAttr = {
    name: "Rationale",
    type: "text" as const,
    required: true,
    cardinality: { lower: 1, upper: 1 },
  };
  const reqType: ProvenancedMapEntry<EffectiveTypeDef> = {
    origin,
    value: {
      name: "requirement",
      extends: "Requirement",
      displayIdPattern: { value: "REQ-{n:04d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: ["Rationale"], origin },
      attributes: new Map([
        ["Rationale", { value: rationaleAttr, origin }],
      ]),
      traceability: new Map(),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
    },
  };
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["requirement", reqType]]),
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

  // Upstream entry classified as requirement but missing Rationale. A real
  // hydrated snapshot entry would never be malformed like this, but the
  // test proves the emit loop skips upstream entries unconditionally.
  const e: Entry = {
    displayId: makeDisplayId("REQ-0001"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
    ]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
    origin: { kind: "upstream", upstreamId: "acme/reqs", version: "v1.0" },
  };

  const result = runPipeline([e], profile);
  const a001 = result.diagnostics.filter((d) => d.code === "MSL-A001");
  assertEquals(a001, []);
});

Deno.test("runPipeline: Stage 3 — kind:profile corpus entry missing a required attribute STILL emits MSL-A001 (corpus unchanged)", () => {
  const origin = "@test/p";
  const rationaleAttr = {
    name: "Rationale",
    type: "text" as const,
    required: true,
    cardinality: { lower: 1, upper: 1 },
  };
  const reqType: ProvenancedMapEntry<EffectiveTypeDef> = {
    origin,
    value: {
      name: "requirement",
      extends: "Requirement",
      displayIdPattern: { value: "REQ-{n:04d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: ["Rationale"], origin },
      attributes: new Map([
        ["Rationale", { value: rationaleAttr, origin }],
      ]),
      traceability: new Map(),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
    },
  };
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["requirement", reqType]]),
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

  const e: Entry = {
    displayId: makeDisplayId("REQ-0001"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
    ]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
    origin: {
      kind: "profile",
      profileId: "acme/profile",
      profileVersion: "1.0.0",
    },
  };

  const result = runPipeline([e], profile);
  const a001 = result.diagnostics.find((d) => d.code === "MSL-A001");
  if (!a001) {
    throw new Error(
      `expected MSL-A001, got: ${result.diagnostics.map((d) => d.code)}`,
    );
  }
});

Deno.test("runPipeline: Stage 4 — upstream entry's own missing required link emits no MSL-L001", () => {
  const origin = "@test/p";
  const requiredRule = {
    target: ["requirement"] as const,
    cardinality: { lower: 1, upper: Infinity },
    required: true,
  };
  const testType: ProvenancedMapEntry<EffectiveTypeDef> = {
    origin,
    value: {
      name: "test",
      extends: "Requirement",
      displayIdPattern: { value: "TEST-{n:04d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: [], origin },
      attributes: new Map(),
      traceability: new Map([
        ["Verifies", { value: requiredRule, origin }],
      ]),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
    },
  };
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["test", testType]]),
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

  const e: Entry = {
    displayId: makeDisplayId("TEST-0001"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
    ]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
    origin: { kind: "upstream", upstreamId: "acme/reqs", version: "v1.0" },
  };

  const result = runPipeline([e], profile);
  const l001 = result.diagnostics.filter((d) => d.code === "MSL-L001");
  assertEquals(l001, []);
});

Deno.test("runPipeline: Stage 4 — PROJECT entry's required link resolves to an UPSTREAM entry (resolution map preserved, no MSL-L006/L004)", () => {
  const origin = "@test/p";
  const requiredRule = {
    target: ["requirement"] as const,
    cardinality: { lower: 1, upper: Infinity },
    required: true,
  };
  const reqType: ProvenancedMapEntry<EffectiveTypeDef> = {
    origin,
    value: {
      name: "requirement",
      extends: "Requirement",
      displayIdPattern: { value: "REQ-{n:04d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: [], origin },
      attributes: new Map(),
      traceability: new Map(),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
    },
  };
  const testType: ProvenancedMapEntry<EffectiveTypeDef> = {
    origin,
    value: {
      name: "test",
      extends: "Requirement",
      displayIdPattern: { value: "TEST-{n:04d}", origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: [], origin },
      attributes: new Map(),
      traceability: new Map([
        ["Verifies", { value: requiredRule, origin }],
      ]),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
    },
  };
  const profile: EffectiveProfile = {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([["requirement", reqType], ["test", testType]]),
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

  // Upstream target — must still be a resolution target for the project
  // entry's `Verifies:` link, even though it is itself validation-exempt.
  // Its `type` is pre-set here to "requirement", simulating what real
  // hydration produces: an upstream entry's type comes from its OWN
  // compile (design §4.5/D6) — the consumer's Stage 2 never classifies
  // it, so a hydrated snapshot always arrives with `type` already set.
  const upstreamTarget: Entry = {
    displayId: makeDisplayId("REQ-0001"),
    id: "01UPSTREAMTARGET0000000001",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    type: "requirement",
    rawAttributes: [
      { key: "Id", value: "01UPSTREAMTARGET0000000001" },
    ],
    typedAttributes: new Map([
      ["Id", ["01UPSTREAMTARGET0000000001"]],
    ]),
    location: { file: "upstream.md", line: 1, column: 1 },
    bodyTokens: [],
    origin: { kind: "upstream", upstreamId: "acme/reqs", version: "v1.0" },
  };

  const project: Entry = {
    displayId: makeDisplayId("TEST-0001"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Verifies", value: "REQ-0001" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Verifies", ["REQ-0001"]],
    ]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
  };

  const result = runPipeline([project, upstreamTarget], profile);
  const l001 = result.diagnostics.filter((d) => d.code === "MSL-L001");
  const l004 = result.diagnostics.filter((d) => d.code === "MSL-L004");
  const l006 = result.diagnostics.filter((d) => d.code === "MSL-L006");
  assertEquals(l001, []);
  assertEquals(l004, []);
  assertEquals(l006, []);
});

Deno.test("runPipeline: Stage 2 — upstream entry matching no profile type pattern emits no MSL-T001/T002/T003/T004", () => {
  const profile = buildProfileWithRequirement();

  // Upstream entry whose display ID matches the "requirement" type's
  // pattern (REQ-{n:04d}) for none of the profile's declared types —
  // a strict (types.size > 0) consumer profile would classify this as
  // MSL-T003 for a project entry. Upstream entries are validation-exempt
  // graph citizens (design §4.7): Stage 2 must not classify or emit for
  // them at all.
  const e: Entry = {
    displayId: makeDisplayId("ZZZ-9999"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
    ]),
    location: { file: "upstream.md", line: 1, column: 1 },
    bodyTokens: [],
    origin: { kind: "upstream", upstreamId: "acme/reqs", version: "v1.0" },
  };

  const result = runPipeline([e], profile);
  const classifyCodes = result.diagnostics.filter((d) =>
    ["MSL-T001", "MSL-T002", "MSL-T003", "MSL-T004"].includes(d.code)
  );
  assertEquals(classifyCodes, []);
});

Deno.test("runPipeline: Stage 2 — upstream entry's pre-set type is preserved, not overwritten by classification", () => {
  const profile = buildProfileWithRequirement();

  // Display ID matches the "requirement" type's pattern (REQ-{n:04d}) —
  // if Stage 2 classified this entry, it would overwrite `type` to
  // "requirement". Per design §4.5/D6 an upstream entry's type comes
  // from its OWN compile; the consumer must never re-classify it.
  const e: Entry = {
    displayId: makeDisplayId("REQ-0001"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    type: "foreign-req",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
    ]),
    location: { file: "upstream.md", line: 1, column: 1 },
    bodyTokens: [],
    origin: { kind: "upstream", upstreamId: "acme/reqs", version: "v1.0" },
  };

  const result = runPipeline([e], profile);
  assertEquals(result.entries[0].type, "foreign-req");
});

Deno.test("runPipeline: Stage 2.4 — upstream entry is exempt from late-stage MSL-T021 inference", () => {
  const profile = buildProfileWithRequirement();

  // A type-less entry whose display ID carries a path-like separator drives
  // late-stage display-ID-shape inference (MSL-T021). As a project entry it
  // fires; as an upstream entry it must be exempt (design §4.7).
  const base: Entry = {
    displayId: makeDisplayId("svc/handler"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [{ key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" }],
    typedAttributes: new Map([["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]]]),
    location: { file: "upstream.md", line: 1, column: 1 },
    bodyTokens: [],
  };

  // Control: as a project entry the fixture genuinely triggers MSL-T021.
  const projectT021 = runPipeline([{ ...base }], profile).diagnostics.filter(
    (d) => d.code === "MSL-T021",
  );
  assertEquals(projectT021.length > 0, true);

  // Upstream: exempt — no MSL-T021.
  const upstreamT021 = runPipeline([{
    ...base,
    origin: { kind: "upstream", upstreamId: "acme/reqs", version: "v1.0" },
  }], profile).diagnostics.filter((d) => d.code === "MSL-T021");
  assertEquals(upstreamT021, []);
});

Deno.test("runPipeline: a .feature entry resolved by step 6a gets no MSL-T021", async () => {
  const text = [
    "# [ZZZ_BRK_0001] Brake feature",
    "Feature: Brake",
    "",
    "  # [ZZZ_BRK_0002] Stop test",
    "  Scenario: Stop",
    "    Given a car",
    "    Then it stops",
    "",
  ].join("\n");
  const { entries } = await parseFile(text, { file: "brake.feature" });
  assertEquals(entries.length, 2);
  // Control: both entries resolve at step 6a, so the check is not vacuous.
  assertEquals(
    entries.map((e) => resolvedCoreTypeWithProvenance(e)?.step),
    ["6a", "6a"],
  );
  const { diagnostics } = runPipeline(entries, null);
  assertEquals(diagnostics.filter((d) => d.code === "MSL-T021"), []);
});

Deno.test("runPipeline: Stage 2.5 normalization splits comma-separated id-list values before Stage 3", () => {
  const origin = "@test/p";
  const verifiesAttr = {
    name: "Verifies",
    type: "id-list" as const,
    required: false,
    cardinality: { lower: 0, upper: Infinity },
  };
  const profile: EffectiveProfile = {
    attributes: new Map([
      ["Verifies", { value: verifiesAttr, origin }],
    ]),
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

  const target1: Entry = {
    displayId: makeDisplayId("REQ-0001"),
    id: "01T1T1T1T1T1T1T1T1T1T1T1T1",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [],
    typedAttributes: new Map([["Id", ["01T1T1T1T1T1T1T1T1T1T1T1T1"]]]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
  };
  const target2: Entry = {
    displayId: makeDisplayId("REQ-0002"),
    id: "01T2T2T2T2T2T2T2T2T2T2T2T2",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [],
    typedAttributes: new Map([["Id", ["01T2T2T2T2T2T2T2T2T2T2T2T2"]]]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
  };
  const e: Entry = {
    displayId: makeDisplayId("TEST-0001"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      {
        key: "Verifies",
        value: "01T1T1T1T1T1T1T1T1T1T1T1T1, 01T2T2T2T2T2T2T2T2T2T2T2T2",
      },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Verifies", ["01T1T1T1T1T1T1T1T1T1T1T1T1, 01T2T2T2T2T2T2T2T2T2T2T2T2"]],
    ]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
  };

  const result = runPipeline([e, target1, target2], profile);
  // Stage 3 should see split values → no MSL-A004.
  assertEquals(result.diagnostics.filter((d) => d.code === "MSL-A004"), []);
});

Deno.test("runPipeline: upstream entry violating every emit stage stays silent but resolves (#771 partition anchor)", () => {
  const profile = buildProfileWithRequirement();

  // One upstream entry engineered to trip a rule in EVERY per-entry emit
  // surface, were it emittable:
  // - Stage 1  checkStructural: missing Id (MSL-R003/I003), empty title
  //   (MSL-P010), unknown attribute (MSL-R010)
  // - Stage 1  checkReferences: unresolvable Supersedes (MSL-T012),
  //   unresolvable References citation (MSL-T005)
  // - Stage 1.5 validateCoreTypeAttribute: unknown Type value (MSL-T020)
  // - Stage 1.6 trace_types: Satisfies target carrying Deprecated
  //   (MSL-R081)
  // - Stage 2.3 discipline: unknown Discipline kind (MSL-T025)
  // This is the #765-class regression net: it pins the partition itself,
  // so a future stage that forgets the emittable list fails here.
  const upstream: Entry = {
    displayId: makeDisplayId("UP-0001"),
    shape: "Authored",
    source: { kind: "markdown" },
    title: "",
    body: "",
    type: "foreign-req",
    rawAttributes: [
      { key: "Frobnicate", value: "x" },
      { key: "Type", value: "not-a-type" },
      { key: "Supersedes", value: "GHOST-0001" },
      { key: "References", value: "ghost-slug" },
      { key: "Discipline", value: "quantum" },
      { key: "Satisfies", value: "REQ-0002" },
    ],
    typedAttributes: new Map(),
    location: { file: "upstream.md", line: 1, column: 1 },
    bodyTokens: [],
    origin: { kind: "upstream", upstreamId: "acme/reqs", version: "v1.0" },
  };

  // Retired project entry — the upstream's Satisfies target (MSL-R081 bait:
  // a project source pointing here would warn "target is retired").
  const retired: Entry = {
    displayId: makeDisplayId("REQ-0002"),
    id: "01T2T2T2T2T2T2T2T2T2T2T2T2",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "Retired requirement",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01T2T2T2T2T2T2T2T2T2T2T2T2" },
      { key: "Deprecated", value: "superseded 2026-01" },
    ],
    typedAttributes: new Map([["Id", ["01T2T2T2T2T2T2T2T2T2T2T2T2"]]]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
  };

  // Project entry whose link targets the upstream entry — resolution must
  // keep working while the upstream stays silent.
  const project: Entry = {
    displayId: makeDisplayId("REQ-0001"),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    shape: "Authored",
    source: { kind: "markdown" },
    title: "Project requirement",
    body: "",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Supersedes", value: "UP-0001" },
    ],
    typedAttributes: new Map([["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]]]),
    location: { file: "t.md", line: 1, column: 1 },
    bodyTokens: [],
  };

  const result = runPipeline([upstream, project, retired], profile);

  // None of the upstream entry's baited codes may fire...
  const baitCodes = [
    "MSL-R003",
    "MSL-I003",
    "MSL-P010",
    "MSL-R010",
    "MSL-T012",
    "MSL-T005",
    "MSL-T020",
    "MSL-T025",
    "MSL-R081",
  ];
  assertEquals(
    result.diagnostics.filter((d) => baitCodes.includes(d.code)),
    [],
  );
  // ...no diagnostic of any code may be attributed to the upstream entry...
  assertEquals(
    result.diagnostics.filter(
      (d) =>
        d.message.includes("UP-0001") ||
        d.location?.file === "upstream.md",
    ),
    [],
  );
  // ...and the upstream entry stayed a live resolution target: the project
  // entry's Supersedes resolved (a missing target would be MSL-T012 at the
  // project entry, already excluded above) and passed through to output.
  assertEquals(
    result.entries.some((e) => e.displayId === "UP-0001"),
    true,
  );
});

for (const profile of [null, makeProfile({})]) {
  Deno.test(`pipeline: file-local scope suppresses TYPL-009/010/011 with ${profile ? "a profile" : "no profile"}`, () => {
    const entries = entriesOf({
      "a.md": `- [REQ_0001] First declaration

  The system shall provide \`$brake.pedal : signal float\`.

      Id: 01HZZZ0000000000000000001A
`,
      "b.md": `- [REQ_0002] Duplicate declaration

  The system shall provide \`$brake.pedal : signal float\`.

      Id: 01HZZZ0000000000000000001B
`,
      "c.md": `- [REQ_0003] Citations

  The system shall read \`$.pedal\` and \`$brake.missing\`.

      Id: 01HZZZ0000000000000000002A
`,
    });
    for (const opts of [{}, { projectWide: true }]) {
      const whole = runPipeline(entries, profile, {}, opts);
      assertEquals(
        whole.diagnostics.filter((d) => d.code.startsWith("TYPL-")).map((d) =>
          d.code
        ),
        ["TYPL-009", "TYPL-010", "TYPL-011"],
      );
      assertEquals(whole.valid, false);
    }
    const subset = runPipeline(entries, profile, {}, { projectWide: false });
    assertEquals(subset.diagnostics, []);
    assertEquals(subset.valid, true);
  });
}

for (
  const { code, markdown } of [
    {
      code: "UXIL-016",
      markdown: `- [UXI_0001] Child with no parent declaration

  Declares \`ux:media.home.child : screen\`.

      Id: 01HZZZ0000000000000000001A
`,
    },
    {
      code: "UXIL-017",
      markdown: `- [UXI_0001] Controls panel

  Declares \`ux:media.controls : panel\`.

      Id: 01HZZZ0000000000000000001A

- [UXI_0002] Home screen

  \`ux:media.home : screen\` offers:

  - \`/go : navigate -> media.controls\`.

      Id: 01HZZZ0000000000000000001B
`,
    },
    {
      code: "UXIL-018",
      markdown: `- [REQ_0001] Unknown surface citation

  The system shall open \`ux:media.ghost/play!activate\`.

      Id: 01HZZZ0000000000000000001A
`,
    },
  ]
) {
  Deno.test(`pipeline: file-local scope suppresses ${code}`, () => {
    const profile = makeProfile({
      "ux-contract": { pattern: "UXI_{n:4d}", declares: "ux-surface" },
      "requirement": { pattern: "REQ_{n:4d}" },
    });
    const entries = entriesOf({ "a.md": markdown });
    // `makeProfile` makes every type extend `Requirement`, so a UXI entry
    // without a modal keyword also gets the info hint MSL-M061 (#1024).
    const notM061 = (d: { code: string }) => d.code !== "MSL-M061";
    for (const opts of [{}, { projectWide: true }]) {
      const whole = runPipeline(entries, profile, {}, opts);
      assertEquals(whole.diagnostics.filter(notM061).map((d) => d.code), [
        code,
      ]);
      assertEquals(whole.valid, false);
    }
    const subset = runPipeline(entries, profile, {}, { projectWide: false });
    assertEquals(subset.diagnostics.filter(notM061), []);
    assertEquals(subset.valid, true);
  });
}

Deno.test("pipeline: file-local scope keeps entry-local TYPL-005", () => {
  const entries = entriesOf({
    "a.md": `- [REQ_0001] Undefined typedef

  The system shall provide \`$pedal : signal MissingType\`.

      Id: 01HZZZ0000000000000000001A
`,
  });
  const result = runPipeline(entries, null, {}, { projectWide: false });
  assertEquals(result.diagnostics.map((d) => d.code), ["TYPL-005"]);
  assertEquals(result.valid, false);
});

Deno.test("pipeline: uxil family fires for a designated profile (#727)", () => {
  const profile = makeProfile({
    "ux-contract": { pattern: "UXI_{n:4d}", declares: "ux-surface" },
  });
  const entries = entriesOf({
    "a.md": `- [UXI_0001] Contract

  \`ux:media.home : widget\` — bad kind.

      Id: 01JZZZZZZZZZZZZZZZZZZZZZZA
`,
  });
  const result = runPipeline(entries, profile);
  assertEquals(result.diagnostics.some((d) => d.code === "UXIL-009"), true);

  // Same corpus, no designation → inert.
  const inertProfile = makeProfile({
    "ux-contract": { pattern: "UXI_{n:4d}" },
  });
  const inert = runPipeline(entries, inertProfile);
  assertEquals(inert.diagnostics.some((d) => d.code.startsWith("UXIL")), false);
});

Deno.test("pipeline: file-local scope suppresses UXIL-018 but not UXIL-009 (#727)", () => {
  const profile = makeProfile({
    "ux-contract": { pattern: "UXI_{n:4d}", declares: "ux-surface" },
    "requirement": { pattern: "REQ_{n:4d}" },
  });
  const entries = entriesOf({
    "contract.md": `- [UXI_0001] Contract

  \`ux:media.home : widget\` — bad kind.

      Id: 01JZZZZZZZZZZZZZZZZZZZZZZB
`,
    "req.md": `- [REQ_0001] Journey step

  Tap \`ux:media.ghost/play!activate\` to start playback.

      Id: 01JZZZZZZZZZZZZZZZZZZZZZZC
`,
  });

  // Project-wide (default) — the dangling citation resolves against the
  // full registry and fires UXIL-018; the bad-kind root declaration fires
  // UXIL-009 regardless of scope.
  const projectWide = runPipeline(entries, profile);
  assertEquals(
    projectWide.diagnostics.some((d) => d.code === "UXIL-018"),
    true,
  );
  assertEquals(
    projectWide.diagnostics.some((d) => d.code === "UXIL-009"),
    true,
  );

  // File-local (`projectWide: false`) — the cross-entry UXIL-018 is
  // suppressed (a subset registry can't distinguish a dangling reference
  // from an unchecked file), but the entry-local UXIL-009 still fires.
  const fileLocal = runPipeline(entries, profile, {}, { projectWide: false });
  assertEquals(fileLocal.diagnostics.some((d) => d.code === "UXIL-018"), false);
  assertEquals(fileLocal.diagnostics.some((d) => d.code === "UXIL-009"), true);
});

Deno.test("runPipeline: per-type attrs (MSL-T024) see the profile-classified type", () => {
  // `SYS_BRK_0001` carries no `Type:` and no inferable signal — only the
  // profile's display-id-pattern classifies it. Before the fix the per-type
  // check ran ahead of Stage 2, so `Satisfies:` fired MSL-T024.
  const profile = makeProfile({
    "stakeholder-requirement": { pattern: "STK_BRK_{n:04d}" },
    "system-requirement": { pattern: "SYS_BRK_{n:04d}" },
  });
  const entries = entriesOf({
    "req.md": `- [STK_BRK_0001] Stop

  The vehicle shall stop.

      Id: 01HGW2Q8MNP3RSTVWXYZABCD01

- [SYS_BRK_0001] Actuate

  The system shall actuate the brakes.

      Id: 01HGW2Q8MNP3RSTVWXYZABCD02
      Satisfies: STK_BRK_0001
`,
  });
  const result = runPipeline(entries, profile);
  const sys = result.entries.find((e) => e.displayId === "SYS_BRK_0001");
  assertEquals(sys?.type, "system-requirement");
  assertEquals(
    result.diagnostics.filter((d) => d.code === "MSL-T024"),
    [],
  );

  // Core-only mode keeps reporting the unresolvable type.
  const coreOnly = runPipeline(entries, null);
  assertEquals(
    coreOnly.diagnostics.filter((d) => d.code === "MSL-T024").length,
    1,
  );
});

Deno.test("runPipeline: reports MSL-B064 for a Requirement criterion with no Then", async () => {
  const md = `- [REQ_X_0001] Braking criterion

  The criterion states braking.

  \`\`\`feature
  Scenario: Stop
    Given a moving vehicle
    When the driver brakes
  \`\`\`

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const profile = makeProfile({ req: { pattern: "REQ_X_{n:04d}" } });
  const { entries } = await parseFile(md, { file: "t.md" });
  // Unclassified input: the pipeline classifies by display-ID prefix.
  assertEquals(entries.every((e) => e.type === undefined), true);
  const result = runPipeline(entries, profile);
  const b064 = result.diagnostics.filter((d) => d.code === "MSL-B064");
  assertEquals(b064.map((d) => d.location?.line), [6]);
  // Classified input gives the same result.
  const again = runPipeline(result.entries, profile);
  assertEquals(
    again.diagnostics.filter((d) => d.code === "MSL-B064").map((d) =>
      d.location?.line
    ),
    [6],
  );
});

Deno.test("runPipeline: a Type trailer with no profile gives none of MSL-B064 to MSL-B068", async () => {
  for (const type of ["Requirement", "Test", "Component"]) {
    const md = `- [REQ_X_0001] Criterion

  Text.

  \`\`\`feature
  Scenario: S
    # Step 0
    And a
    Given b
  \`\`\`

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: ${type}
`;
    const { entries } = await parseFile(md, { file: "t.md" });
    const result = runPipeline(entries, null);
    assertEquals(
      result.diagnostics.filter((d) => /^MSL-B06[4-8]$/.test(d.code)),
      [],
    );
  }
});

Deno.test("runPipeline: an untyped .feature Scenario is a Test without a matching profile", async () => {
  const text = [
    "Feature: Brake",
    "",
    "  # [SC_BRK_0001] Stop test",
    "  Scenario: Stop",
    "    Given a car",
    "    When the driver brakes",
    "",
  ].join("\n");
  const { entries } = await parseFile(text, { file: "brake.feature" });
  assertEquals(entries.length, 1);
  // No profile, and a profile whose pattern does not match the ID: both
  // classify the Scenario as a Test (step 6a), so the procedure check runs.
  for (
    const profile of [null, makeProfile({ req: { pattern: "REQ-{n:04d}" } })]
  ) {
    const { diagnostics } = runPipeline(entries, profile);
    const codes = diagnostics.map((d) => d.code);
    assertEquals(codes.includes("MSL-B063"), true, codes.join(","));
    assertEquals(codes.includes("MSL-T003"), false, codes.join(","));
  }
});

Deno.test("runPipeline: defaults satisfy required attributes before validation", () => {
  const active = buildProfileWithRequirement();
  const requirement = active.types.get("requirement")!;
  const profile: EffectiveProfile = {
    ...active,
    types: new Map([["requirement", {
      ...requirement,
      value: {
        ...requirement.value,
        required: { value: ["Rationale"], origin: requirement.origin },
      },
    }]]),
  };
  const inputs = entriesOf({
    "req.md":
      "- [REQ-0001] Requirement\n\n      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n",
  });
  const defaults = {
    project: {
      file: ".markspec.yaml",
      values: new Map([["Rationale", "Default rationale"]]),
    },
  };
  const withoutDefaults = runPipeline(inputs, profile);
  assertEquals(
    withoutDefaults.diagnostics.some((d) => d.code === "MSL-A001"),
    true,
  );
  const defaulted = applyDefaultAttributes(inputs, profile, defaults);
  assertEquals(defaulted.diagnostics, []);
  const result = runPipeline(defaulted.entries, profile);
  assertEquals(result.diagnostics.some((d) => d.code === "MSL-A001"), false);
});

Deno.test("runPipeline: merged label cardinality is validated on the entry", () => {
  const active = makeProfile({ requirement: { pattern: "REQ-{n:04d}" } });
  const profile: EffectiveProfile = {
    ...active,
    attributes: new Map([["Labels", {
      origin: "@test/p",
      value: {
        name: "Labels",
        type: "tag-list",
        required: false,
        cardinality: { lower: 0, upper: 1 },
      },
    }]]),
  };
  const [entry] = entriesOf({
    "req.md":
      "- [REQ-0001] Requirement\n\n      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n",
  });
  const defaulted = applyDefaultAttributes([entry], profile, {
    project: {
      file: ".markspec.yaml",
      values: new Map([["Labels", "project"]]),
    },
    documents: new Map([["req.md", new Map([["Labels", "document"]])]]),
  });
  assertEquals(defaulted.diagnostics, []);
  const result = runPipeline(defaulted.entries, profile);
  assertEquals(
    result.diagnostics.filter((d) => d.code === "MSL-A002").map((d) =>
      d.location
    ),
    [entry.location],
  );
  assertEquals(result.entries[0].typedAttributes.get("Labels"), [
    "project",
    "document",
  ]);
});

function labelVocabularyProfile(): EffectiveProfile {
  const origin = "@test/p";
  const concerns: LabelConcern[] = [
    { name: "safety", kind: "flag", values: [] },
    { name: "priority", kind: "enum", values: [{ name: "high" }] },
    { name: "topics", kind: "set", values: [{ name: "brakes" }] },
  ];
  return {
    ...buildProfileWithRequirement(),
    labels: new Map(concerns.map((value) => [value.name, { value, origin }])),
  };
}

function entryWithLabels(...values: string[]): Entry {
  const trailers = values.map((value) => `      Labels: ${value}\n`).join("");
  return entriesOf({
    "req.md":
      "- [REQ-0001] Requirement\n\n      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n" +
      trailers,
  })[0];
}

function labelDiagnostics(entry: Entry, profile: EffectiveProfile | null) {
  return runPipeline([entry], profile).diagnostics.filter((diagnostic) =>
    diagnostic.code === "MSL-A063"
  );
}

Deno.test("runPipeline: an unknown authored label warns at its trailer line", () => {
  const entry = entryWithLabels("unknown");
  assertEquals(labelDiagnostics(entry, labelVocabularyProfile()), [{
    code: "MSL-A063",
    severity: "warning",
    message: "label 'unknown' is not declared in the profile",
    location: { file: "req.md", line: 4, column: 1 },
  }]);
});

Deno.test("runPipeline: a repeated unknown label warns once", () => {
  const profile = labelVocabularyProfile();
  for (const values of [["unknown", "unknown"], ["unknown, unknown"]]) {
    assertEquals(labelDiagnostics(entryWithLabels(...values), profile), [{
      code: "MSL-A063",
      severity: "warning",
      message: "label 'unknown' is not declared in the profile",
      location: { file: "req.md", line: 4, column: 1 },
    }]);
  }
});

Deno.test("runPipeline: label warning uses the entry location", () => {
  const entry = {
    ...entryWithLabels("unknown"),
    attributeLines: undefined,
    location: { file: "req.md", line: 10, column: 3 },
  };
  assertEquals(labelDiagnostics(entry, labelVocabularyProfile()), [{
    code: "MSL-A063",
    severity: "warning",
    message: "label 'unknown' is not declared in the profile",
    location: entry.location,
  }]);
});

Deno.test("runPipeline: declared flag, enum, and set labels pass", () => {
  const entry = entryWithLabels("safety, high, brakes");
  assertEquals(labelDiagnostics(entry, labelVocabularyProfile()), []);
});

Deno.test("runPipeline: enum and set concern names warn while their values pass", () => {
  const entry = entryWithLabels("priority, high", "topics, brakes");
  assertEquals(labelDiagnostics(entry, labelVocabularyProfile()), [
    {
      code: "MSL-A063",
      severity: "warning",
      message: "label 'priority' is not declared in the profile",
      location: { file: "req.md", line: 4, column: 1 },
    },
    {
      code: "MSL-A063",
      severity: "warning",
      message: "label 'topics' is not declared in the profile",
      location: { file: "req.md", line: 5, column: 1 },
    },
  ]);
});

Deno.test("runPipeline: an undeclared DRAFT label warns when the vocabulary is non-empty", () => {
  const entry = entryWithLabels("DRAFT");
  assertEquals(labelDiagnostics(entry, labelVocabularyProfile()), [{
    code: "MSL-A063",
    severity: "warning",
    message: "label 'DRAFT' is not declared in the profile",
    location: { file: "req.md", line: 4, column: 1 },
  }]);
});

Deno.test("runPipeline: only the unknown authored label warns when declared labels are authored and inherited", () => {
  const profile = labelVocabularyProfile();
  const defaulted = applyDefaultAttributes(
    [entryWithLabels("safety", "unknown")],
    profile,
    {
      project: {
        file: ".markspec.yaml",
        values: new Map([["Labels", ["high", "brakes"]]]),
      },
    },
  );
  assertEquals(defaulted.diagnostics, []);
  assertEquals(defaulted.entries[0].typedAttributes.get("Labels"), [
    "high",
    "brakes",
    "safety",
    "unknown",
  ]);
  assertEquals(labelDiagnostics(defaulted.entries[0], profile), [{
    code: "MSL-A063",
    severity: "warning",
    message: "label 'unknown' is not declared in the profile",
    location: { file: "req.md", line: 5, column: 1 },
  }]);
});

Deno.test("runPipeline: the same unknown label warns once per entry", () => {
  const entries = entriesOf({
    "req.md": `- [REQ-0001] First requirement

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Labels: unknown

- [REQ-0002] Second requirement

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
      Labels: unknown
`,
  });
  const { diagnostics } = runPipeline(entries, labelVocabularyProfile());
  assertEquals(diagnostics.filter((d) => d.code === "MSL-A063"), [
    {
      code: "MSL-A063",
      severity: "warning",
      message: "label 'unknown' is not declared in the profile",
      location: { file: "req.md", line: 4, column: 1 },
    },
    {
      code: "MSL-A063",
      severity: "warning",
      message: "label 'unknown' is not declared in the profile",
      location: { file: "req.md", line: 9, column: 1 },
    },
  ]);
});

Deno.test("runPipeline: labels are free-form without a profile or vocabulary", () => {
  const entry = entryWithLabels("unknown");
  for (const profile of [null, buildProfileWithRequirement()]) {
    assertEquals(labelDiagnostics(entry, profile), []);
  }
});

Deno.test("runPipeline: inherited labels are skipped even without trailer lines", () => {
  const entry = { ...entryWithLabels("authored"), attributeLines: undefined };
  const defaulted = applyDefaultAttributes([entry], null, {
    project: {
      file: ".markspec.yaml",
      values: new Map([["Labels", "inherited"]]),
    },
  });
  assertEquals(defaulted.diagnostics, []);
  assertEquals(defaulted.entries[0].typedAttributes.get("Labels"), [
    "inherited",
    "authored",
  ]);
  assertEquals(
    labelDiagnostics(defaulted.entries[0], labelVocabularyProfile()),
    [{
      code: "MSL-A063",
      severity: "warning",
      message: "label 'authored' is not declared in the profile",
      location: entry.location,
    }],
  );
});

Deno.test("runPipeline: label checks skip delivered corpus entries", () => {
  const entry: Entry = {
    ...entryWithLabels("unknown"),
    origin: { kind: "profile", profileId: "@test/p", profileVersion: "1.0.0" },
  };
  assertEquals(labelDiagnostics(entry, labelVocabularyProfile()), []);
});

Deno.test("runPipeline: repeated trailers warn once per unknown label at its first line", () => {
  const entry = entryWithLabels("safety, first, second", "first, third");
  assertEquals(
    labelDiagnostics(entry, labelVocabularyProfile()).map((diagnostic) => [
      diagnostic.message,
      diagnostic.location?.line,
    ]),
    [
      ["label 'first' is not declared in the profile", 4],
      ["label 'second' is not declared in the profile", 4],
      ["label 'third' is not declared in the profile", 5],
    ],
  );
});
