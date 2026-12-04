/**
 * @module core/profile/merge_test
 *
 * Unit tests for profile chain merging.
 */

import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { mergeChain } from "./merge.ts";
import { parseManifest } from "./manifest.ts";
import type { LoadedProfile, ProfileChain } from "../model/mod.ts";

/**
 * Build a one-tier chain from inline YAML for tests. Parsing must succeed.
 */
function singleTierChain(yaml: string): ProfileChain {
  const parsed = parseManifest(yaml);
  if (!parsed.manifest) {
    throw new Error(
      "parseManifest failed in test fixture: " +
        parsed.diagnostics.map((d) => d.message).join("; "),
    );
  }
  const tier: LoadedProfile = {
    id: parsed.manifest.id,
    version: parsed.manifest.version,
    specifier: { kind: "local", path: "./fixture" },
    manifest: parsed.manifest,
    sourcePath: "/fixture/markspec.yaml",
    baseDir: "/fixture",
  };
  // Placeholder effective — mergeChain rebuilds it.
  return {
    tiers: [tier],
    effective: {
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
    },
  };
}

Deno.test("mergeChain: single-tier empty profile produces empty effective profile", () => {
  const chain = singleTierChain(
    `id: "@acme/single"\nversion: 1.0.0\n`,
  );
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const eff = result.effective!;
  assertEquals(eff.labels.size, 0);
  assertEquals(eff.attributes.size, 0);
  assertEquals(eff.types.size, 0);
  assertEquals(eff.documents.types.size, 0);
  assertEquals(eff.documents.frontMatter.size, 0);
});

Deno.test("mergeChain: single-tier with universal attribute", () => {
  const chain = singleTierChain(`
id: "@acme/single"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      values: [draft, approved]
`);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const eff = result.effective!;
  assertEquals(eff.attributes.size, 1);
  const statusEntry = eff.attributes.get("Status")!;
  assertEquals(statusEntry.origin, "@acme/single");
  assertEquals(statusEntry.value.name, "Status");
  assertEquals(statusEntry.value.type, "enum");
});

Deno.test("mergeChain: single-tier with a type definition", () => {
  const chain = singleTierChain(`
id: "@acme/single"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      display-id-pattern-enforcement: warn
      required: [Rationale]
      attributes:
        - name: Rationale
          type: text
`);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const req = result.effective!.types.get("requirement")!;
  assertEquals(req.origin, "@acme/single");
  assertEquals(req.value.extends, "Requirement");
  assertEquals(req.value.displayIdPattern.value, "REQ-{n:04d}");
  assertEquals(req.value.displayIdPattern.origin, "@acme/single");
  assertEquals(req.value.displayIdPatternEnforcement.value, "warn");
  assertEquals(req.value.required.value, ["Rationale"]);
  assertEquals(req.value.attributes.size, 1);
  assertEquals(req.value.attributes.get("Rationale")?.origin, "@acme/single");
});

Deno.test("mergeChain: child defaults replace parent defaults and omitted defaults inherit", () => {
  const chain = multiTierChain([
    `
id: "@acme/base"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      values: [draft, reviewed]
      default: draft
  types:
    requirement:
      extends: Requirement
      attributes:
        - name: Labels
          type: tag-list
          default: [base]
`,
    `
id: "@acme/child"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      values: [reviewed]
      default: reviewed
  types:
    requirement:
      extends: Requirement
      attributes:
        - name: Labels
          type: tag-list
          cardinality: 0..2
`,
  ]);
  const { diagnostics, effective } = mergeChain(chain);
  assertEquals(diagnostics, []);
  assertEquals(effective?.attributes.get("Status")?.value.default, [
    "reviewed",
  ]);
  assertEquals(
    effective?.types.get("requirement")?.value.attributes.get("Labels")?.value
      .default,
    ["base"],
  );
  assertEquals(
    effective?.types.get("requirement")?.value.attributes.get("Labels")?.value
      .defaultOrigin,
    "@acme/base",
  );
});

/**
 * Build a multi-tier chain from an ordered list of YAMLs (root → leaf).
 */
function multiTierChain(yamls: readonly string[]): ProfileChain {
  const tiers: LoadedProfile[] = yamls.map((yaml, i) => {
    const parsed = parseManifest(yaml);
    if (!parsed.manifest) {
      throw new Error(
        `tier ${i} parse failed: ${
          parsed.diagnostics.map((d) => d.message).join("; ")
        }`,
      );
    }
    return {
      id: parsed.manifest.id,
      version: parsed.manifest.version,
      specifier: { kind: "local", path: `./t${i}` },
      manifest: parsed.manifest,
      sourcePath: `/fixture/t${i}/markspec.yaml`,
      baseDir: `/fixture/t${i}`,
    };
  });
  // Stub effective — mergeChain rebuilds it.
  return {
    tiers,
    effective: {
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
    },
  };
}

Deno.test("mergeChain: additive — child adds universal attribute parent didn't have", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      values: [draft, approved]
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  attributes:
    - name: Owner
      type: text
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const eff = result.effective!;
  assertEquals(eff.attributes.size, 2);
  assertEquals(eff.attributes.get("Status")?.origin, "@acme/parent");
  assertEquals(eff.attributes.get("Owner")?.origin, "@acme/child");
});

Deno.test("mergeChain: additive — labels are union, deduplicated", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  labels: [DRAFT, INTERNAL]
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  labels: [INTERNAL, PUBLIC]
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  // Union without duplicates, parent entries first.
  const labelKeys = [...result.effective!.labels.keys()];
  assertEquals(labelKeys, ["DRAFT", "INTERNAL", "PUBLIC"]);
});

Deno.test("mergeChain: additive — child adds a new type", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    test:
      extends: Requirement
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const types = result.effective!.types;
  assertEquals(types.size, 2);
  assertEquals(types.get("requirement")?.origin, "@acme/parent");
  assertEquals(types.get("test")?.origin, "@acme/child");
});

Deno.test("mergeChain: additive — child adds attribute to an existing type", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      attributes:
        - name: Rationale
          type: text
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      attributes:
        - name: Owner
          type: text
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const req = result.effective!.types.get("requirement")!.value;
  assertEquals(req.attributes.size, 2);
  assertEquals(req.attributes.get("Rationale")?.origin, "@acme/parent");
  assertEquals(req.attributes.get("Owner")?.origin, "@acme/child");
});

Deno.test("mergeChain: additive — child adds traceability rule to existing type", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      traceability:
        Derived-from:
          target: [{shape: identified}]
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      traceability:
        Allocates-to:
          target: [{shape: identified}]
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const req = result.effective!.types.get("requirement")!.value;
  assertEquals(req.traceability.size, 2);
  assertEquals(req.traceability.get("Derived-from")?.origin, "@acme/parent");
  assertEquals(req.traceability.get("Allocates-to")?.origin, "@acme/child");
});

Deno.test("mergeChain: tighten — child narrows cardinality 0..N → 1..N", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  attributes:
    - name: Tags
      type: tag-list
      cardinality: 0..N
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  attributes:
    - name: Tags
      type: tag-list
      cardinality: 1..N
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const tags = result.effective!.attributes.get("Tags")!;
  assertEquals(tags.value.cardinality, { lower: 1, upper: Infinity });
  assertEquals(tags.origin, "@acme/child");
});

Deno.test("mergeChain: relax — child widens cardinality emits PROFILE-MERGE-010", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  attributes:
    - name: Tags
      type: tag-list
      cardinality: 1..N
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  attributes:
    - name: Tags
      type: tag-list
      cardinality: 0..N
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-010");
  const msg = result.diagnostics[0].message;
  if (!msg.includes("Tags") || !msg.includes("cardinality")) {
    throw new Error(`diagnostic message missing context: ${msg}`);
  }
});

Deno.test("mergeChain: tighten — child narrows enum values", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      values: [draft, approved, deprecated, withdrawn]
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  attributes:
    - name: Status
      type: enum
      values: [draft, approved]
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const status = result.effective!.attributes.get("Status")!;
  assertEquals(status.value.values, ["draft", "approved"]);
});

Deno.test("mergeChain: attributes middle-tier conflicts to the middle manifest", () => {
  const result = mergeChain(multiTierChain([
    `
id: "@acme/root"
version: 1.0.0
profile:
  labels: [Release]
  attributes:
    - name: Tags
      type: tag-list
      cardinality: 1..N
`,
    `
id: "@acme/middle"
version: 1.0.0
profile:
  labels:
    Release:
      kind: enum
      values:
        draft: {}
  attributes:
    - name: Tags
      type: tag-list
      cardinality: 0..N
`,
    'id: "@acme/leaf"\nversion: 1.0.0\n',
  ]));
  assertEquals(result.effective, null);
  assertEquals(
    result.diagnostics.map(({ code, location }) => [code, location?.file]),
    [
      ["PROFILE-LOAD-003", "/fixture/t1/markspec.yaml"],
      ["PROFILE-MERGE-010", "/fixture/t1/markspec.yaml"],
    ],
  );
});

Deno.test("mergeChain: relax — child adds enum value not in parent emits PROFILE-MERGE-010", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      values: [draft, approved]
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  attributes:
    - name: Status
      type: enum
      values: [draft, approved, new-value]
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-010");
});

Deno.test("mergeChain: tighten — child sets required:true", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  attributes:
    - name: Rationale
      type: text
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  attributes:
    - name: Rationale
      type: text
      required: true
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const rationale = result.effective!.attributes.get("Rationale")!;
  assertEquals(rationale.value.required, true);
});

Deno.test("mergeChain: relax — child sets required:false when parent had true emits PROFILE-MERGE-010", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  attributes:
    - name: Rationale
      type: text
      required: true
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  attributes:
    - name: Rationale
      type: text
      required: false
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-010");
});

Deno.test("mergeChain: type mismatch — child changes attr type emits PROFILE-MERGE-011", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  attributes:
    - name: Count
      type: integer
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  attributes:
    - name: Count
      type: text
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-011");
});

Deno.test("mergeChain: type extends mismatch across tiers emits PROFILE-MERGE-012", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    thing:
      extends: Requirement
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    thing:
      extends: Test
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-012");
  const msg = result.diagnostics[0].message;
  if (!msg.includes("extends")) {
    throw new Error(`expected 'extends' in message, got: ${msg}`);
  }
});

Deno.test("mergeChain: display-id-pattern differs between tiers emits PROFILE-MERGE-010", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:06d}"
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-010");
  const msg = result.diagnostics[0].message;
  if (!msg.includes("display-id-pattern")) {
    throw new Error(`expected 'display-id-pattern' in message, got: ${msg}`);
  }
});

Deno.test("mergeChain: child may set display-id-pattern when parent had none", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const req = result.effective!.types.get("requirement")!.value;
  assertEquals(req.displayIdPattern.value, "REQ-{n:04d}");
  assertEquals(req.displayIdPattern.origin, "@acme/child");
});

Deno.test("mergeChain: enforcement tightens off → warn → error", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      display-id-pattern-enforcement: warn
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      display-id-pattern-enforcement: error
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const req = result.effective!.types.get("requirement")!.value;
  assertEquals(req.displayIdPatternEnforcement.value, "error");
});

Deno.test("mergeChain: enforcement loosening error → warn emits PROFILE-MERGE-010", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      display-id-pattern-enforcement: error
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      display-id-pattern-enforcement: warn
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-010");
});

Deno.test("mergeChain: traceability target narrows valid subset", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      traceability:
        Derived-from:
          target: [stakeholder-req, system-req]
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      traceability:
        Derived-from:
          target: [stakeholder-req]
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const trace = result.effective!.types.get("requirement")!.value
    .traceability.get("Derived-from")!;
  assertEquals(trace.value.target, ["stakeholder-req"]);
  assertEquals(trace.origin, "@acme/child");
});

Deno.test("mergeChain: traceability target adds type not in parent emits PROFILE-MERGE-002", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      traceability:
        Derived-from:
          target: [stakeholder-req]
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      traceability:
        Derived-from:
          target: [stakeholder-req, system-req]
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-002");
});

Deno.test("mergeChain: traceability cardinality tightens like attribute cardinality", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      traceability:
        Derived-from:
          target: [stakeholder-req]
          cardinality: 0..N
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      traceability:
        Derived-from:
          target: [stakeholder-req]
          cardinality: 1..N
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const trace = result.effective!.types.get("requirement")!.value
    .traceability.get("Derived-from")!;
  assertEquals(trace.value.cardinality, { lower: 1, upper: Infinity });
});

// ---------------------------------------------------------------------------
// Profile colors — map merge + per-type color reference validation
// ---------------------------------------------------------------------------

Deno.test("mergeChain: colors map is unioned across tiers, child overrides parent", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  colors:
    primary: blue
    accent: red
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  colors:
    accent: purple
    muted: grey
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const colors = result.effective!.colors;
  assertEquals(colors.get("primary")?.value, "blue");
  assertEquals(colors.get("primary")?.origin, "@acme/parent");
  assertEquals(colors.get("accent")?.value, "purple"); // child wins
  assertEquals(colors.get("accent")?.origin, "@acme/child");
  assertEquals(colors.get("accent")?.overrides, ["@acme/parent"]);
  assertEquals(colors.get("muted")?.value, "grey");
  assertEquals(colors.get("muted")?.origin, "@acme/child");
});

Deno.test("mergeChain: single-tier — type with declared color resolves cleanly", () => {
  const chain = singleTierChain(`
id: "@acme/single"
version: 1.0.0
profile:
  colors:
    primary: blue
  types:
    requirement:
      extends: Requirement
      color: primary
`);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const t = result.effective!.types.get("requirement")!;
  assertEquals(t.value.color.value, "primary");
  assertEquals(t.value.color.origin, "@acme/single");
});

Deno.test("mergeChain: type with unknown color emits MSL-PROFILE-COLOR-003", () => {
  const chain = singleTierChain(`
id: "@acme/leaf"
version: 1.0.0
profile:
  colors:
    primary: blue
  types:
    requirement:
      extends: Requirement
      color: missing
`);
  const result = mergeChain(chain);
  const err = result.diagnostics.find(
    (d) => d.code === "MSL-PROFILE-COLOR-003",
  );
  assertEquals(err?.severity, "error");
  // Effective is null because the diagnostic is an error.
  assertEquals(result.effective, null);
});

Deno.test("mergeChain: child type may reference a color declared in parent's colors map", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  colors:
    primary: blue
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      color: primary
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const t = result.effective!.types.get("requirement")!;
  assertEquals(t.value.color.value, "primary");
  assertEquals(t.value.color.origin, "@acme/child");
});

Deno.test("mergeChain: parent type may reference a color declared by a child tier", () => {
  // Regression test: validation must run after the full chain folds, otherwise
  // a parent that defines a type with color: name where the child supplies
  // name in its colors: map fails spuriously with MSL-PROFILE-COLOR-003.
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      color: primary
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  colors:
    primary: blue
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const t = result.effective!.types.get("requirement")!;
  assertEquals(t.value.color.value, "primary");
  assertEquals(result.effective!.colors.get("primary")?.value, "blue");
});

Deno.test("mergeChain: child overrides parent's type color, only the latest is validated", () => {
  // Parent declares the color "old" but does not bind it; child redefines the
  // type with a valid "new" color and that's what's validated.
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  colors:
    new: blue
  types:
    requirement:
      extends: Requirement
      color: new
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    requirement:
      extends: Requirement
      color: new
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  const t = result.effective!.types.get("requirement")!;
  assertEquals(t.value.color.value, "new");
  assertEquals(t.value.color.origin, "@acme/child");
});

// ─── Tier 2: MERGE code reclassification ─────────────────────────────────────

Deno.test("mergeChain (Tier 2): cardinality relaxation emits PROFILE-MERGE-010", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      required: true
      cardinality: "1..1"
      values: [Open, Closed]
  types:
    req:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  attributes:
    - name: Status
      type: enum
      cardinality: "0..1"
      values: [Open]
  types:
    req:
      extends: Requirement
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics.length, 1);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-010");
});

Deno.test("mergeChain (Tier 2): attribute type mismatch emits PROFILE-MERGE-011", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  attributes:
    - name: Ref
      type: id
  types:
    req:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  attributes:
    - name: Ref
      type: text
  types:
    req:
      extends: Requirement
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics.length, 1);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-011");
});

Deno.test("mergeChain (Tier 2): conflicting extends: targets emits PROFILE-MERGE-012", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    req:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    req:
      extends: Test
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics.length, 1);
  assertEquals(result.diagnostics[0].code, "PROFILE-MERGE-012");
});

// ---------------------------------------------------------------------------
// Label concern map + conventions merging
// ---------------------------------------------------------------------------

Deno.test("mergeChain: label concern flag — child description wins", () => {
  const chain = multiTierChain([
    `
id: "@test/parent"
version: 1.0.0
profile:
  labels:
    deprecated:
      kind: flag
      description: Parent description
`,
    `
id: "@test/child"
version: 1.0.0
extends: "../parent"
profile:
  labels:
    deprecated:
      kind: flag
      description: Child description
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective !== null, true);
  const dep = result.effective!.labels.get("deprecated");
  assertEquals(dep?.value.description, "Child description");
  assertEquals(dep?.origin, "@test/child");
});

Deno.test("mergeChain: label concern kind conflict emits PROFILE-LOAD-003", () => {
  const chain = multiTierChain([
    `
id: "@test/parent"
version: 1.0.0
profile:
  labels:
    asil:
      kind: enum
      values:
        ASIL-A: {}
`,
    `
id: "@test/child"
version: 1.0.0
extends: "../parent"
profile:
  labels:
    asil:
      kind: flag
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(
    result.diagnostics.some((d) => d.code === "PROFILE-LOAD-003"),
    true,
  );
});

Deno.test("mergeChain: convention child overrides parent settings", () => {
  const chain = multiTierChain([
    `
id: "@test/parent"
version: 1.0.0
profile:
  conventions:
    modal-keywords:
      casing: rfc2119
`,
    `
id: "@test/child"
version: 1.0.0
extends: "../parent"
profile:
  conventions:
    modal-keywords:
      casing: iso
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective !== null, true);
  const conv = result.effective!.conventions.get("modal-keywords");
  assertEquals(conv?.value.settings["casing"], "iso");
  assertEquals(conv?.origin, "@test/child");
});

// ---------------------------------------------------------------------------
// prose.lexicons merge tests (Slice 1)
// ---------------------------------------------------------------------------

Deno.test("mergeChain: prose.lexicons.capitalized-allow seeds from root tier", () => {
  const chain = singleTierChain(`
id: "@test/root"
version: 1.0.0
profile:
  prose:
    lexicons:
      capitalized-allow:
        - ASIL
        - IEC
`);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics.filter((d) => d.severity === "error"), []);
  const eff = result.effective!;
  assertEquals(
    eff.prose.lexicons["capitalized-allow"].value,
    ["ASIL", "IEC"],
  );
  assertEquals(eff.prose.lexicons["capitalized-allow"].origin, "@test/root");
});

Deno.test("mergeChain: prose.lexicons.sentence-abbrev seeds from root tier", () => {
  const chain = singleTierChain(`
id: "@test/root"
version: 1.0.0
profile:
  prose:
    lexicons:
      sentence-abbrev:
        - Fig.
        - Sec.
`);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics.filter((d) => d.severity === "error"), []);
  const eff = result.effective!;
  assertEquals(
    eff.prose.lexicons["sentence-abbrev"].value,
    ["Fig.", "Sec."],
  );
});

Deno.test("mergeChain: prose lexicons are list-additive across tiers", () => {
  const chain = multiTierChain([
    `
id: "@test/parent"
version: 1.0.0
profile:
  prose:
    lexicons:
      capitalized-allow:
        - ASIL
        - IEC
      sentence-abbrev:
        - Fig.
`,
    `
id: "@test/child"
version: 1.0.0
extends: "../parent"
profile:
  prose:
    lexicons:
      capitalized-allow:
        - NATO
        - ASIL
      sentence-abbrev:
        - Sec.
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics.filter((d) => d.severity === "error"), []);
  const eff = result.effective!;
  // ASIL is a duplicate — deduplicated; NATO is new; parent order preserved.
  assertEquals(
    eff.prose.lexicons["capitalized-allow"].value,
    ["ASIL", "IEC", "NATO"],
  );
  assertEquals(eff.prose.lexicons["capitalized-allow"].origin, "@test/child");
  // sentence-abbrev: Fig. from parent, Sec. added by child.
  assertEquals(
    eff.prose.lexicons["sentence-abbrev"].value,
    ["Fig.", "Sec."],
  );
  assertEquals(eff.prose.lexicons["sentence-abbrev"].origin, "@test/child");
});

Deno.test("mergeChain: prose lexicons default to empty when absent", () => {
  const chain = singleTierChain(`
id: "@test/no-prose"
version: 1.0.0
`);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics.filter((d) => d.severity === "error"), []);
  const eff = result.effective!;
  assertEquals(eff.prose.lexicons["capitalized-allow"].value, []);
  assertEquals(eff.prose.lexicons["sentence-abbrev"].value, []);
});

Deno.test("merge: kinds from a single tier are seeded with provenance", () => {
  const chain = singleTierChain(`id: p1
version: "0"
markspec-schema: "1"
profile:
  kinds:
    firmware:
      description: Embedded firmware
`);
  const { effective, diagnostics } = mergeChain(chain);
  assertEquals(diagnostics.filter((d) => d.severity === "error").length, 0);
  const fw = effective!.kinds.get("firmware");
  assertEquals(fw?.value.description, "Embedded firmware");
  assertEquals(fw?.origin, "p1");
});

Deno.test("merge: kinds union across tiers; child wins on description (provenance preserved)", () => {
  const chain = multiTierChain([
    `id: p1
version: "0"
markspec-schema: "1"
profile:
  kinds:
    firmware:
      description: from parent
`,
    `id: p2
version: "0"
markspec-schema: "1"
profile:
  kinds:
    firmware:
      description: from child
    mechanical:
      description: child only
`,
  ]);
  const { effective } = mergeChain(chain);
  const fw = effective!.kinds.get("firmware");
  assertEquals(fw?.value.description, "from child");
  assertEquals(fw?.origin, "p2");
  // `overrides` records the parent that lost the description battle.
  assertEquals(fw?.overrides, ["p1"]);
  const mech = effective!.kinds.get("mechanical");
  assertEquals(mech?.origin, "p2");
  // `mech` is an additive-only kind (no parent); no overrides chain.
  assertEquals(mech?.overrides, undefined);
});

Deno.test("merge: per-type discipline is seeded from a single tier", () => {
  const chain = singleTierChain(`id: p1
version: "0"
markspec-schema: "1"
profile:
  types:
    SoftwareRequirement:
      extends: Requirement
      discipline: software
`);
  const { effective } = mergeChain(chain);
  const td = effective?.types.get("SoftwareRequirement")?.value;
  assertEquals(td?.discipline.value, "software");
  assertEquals(td?.discipline.origin, "p1");
});

Deno.test("merge: child tier reassigning a type's discipline wins (LWW with provenance)", () => {
  const chain = multiTierChain([
    `id: p1
version: "0"
markspec-schema: "1"
profile:
  types:
    MyType:
      extends: Requirement
      discipline: software
`,
    `id: p2
version: "0"
markspec-schema: "1"
profile:
  types:
    MyType:
      extends: Requirement
      discipline: hardware
`,
  ]);
  const { effective } = mergeChain(chain);
  const td = effective?.types.get("MyType")?.value;
  assertEquals(td?.discipline.value, "hardware");
  assertEquals(td?.discipline.origin, "p2");
});

Deno.test("merge: child adds discipline where parent had none", () => {
  const chain = multiTierChain([
    `id: p1
version: "0"
markspec-schema: "1"
profile:
  types:
    MyType:
      extends: Requirement
`,
    `id: p2
version: "0"
markspec-schema: "1"
profile:
  types:
    MyType:
      extends: Requirement
      discipline: software
`,
  ]);
  const { effective } = mergeChain(chain);
  const td = effective?.types.get("MyType")?.value;
  assertEquals(td?.discipline.value, "software");
  assertEquals(td?.discipline.origin, "p2");
});

Deno.test("merge: parent's discipline is preserved when child omits it", () => {
  const chain = multiTierChain([
    `id: p1
version: "0"
markspec-schema: "1"
profile:
  types:
    MyType:
      extends: Requirement
      discipline: software
`,
    `id: p2
version: "0"
markspec-schema: "1"
profile:
  types:
    MyType:
      extends: Requirement
      # no discipline — parent's value should survive
`,
  ]);
  const { effective } = mergeChain(chain);
  const td = effective?.types.get("MyType")?.value;
  assertEquals(td?.discipline.value, "software");
  assertEquals(td?.discipline.origin, "p1");
});

Deno.test("merge: PROFILE-DISCIPLINE-004 when discipline references unknown kind", () => {
  const chain = singleTierChain(`id: p1
version: "0"
markspec-schema: "1"
profile:
  types:
    BadType:
      extends: Requirement
      discipline: nonsense
`);
  const { effective, diagnostics } = mergeChain(chain);
  assertEquals(effective, null);
  const d = diagnostics.find((d) => d.code === "PROFILE-DISCIPLINE-004");
  assertEquals(d?.severity, "error");
  assertEquals(d?.message.includes("nonsense"), true);
  assertEquals(d?.message.includes("BadType"), true);
});

Deno.test("merge: PROFILE-DISCIPLINE-004 accepts profile-declared kinds", () => {
  // Parent declares the kind; child references it. Order matters because
  // validation runs after the full chain folds.
  const chain = multiTierChain([
    `id: p1
version: "0"
markspec-schema: "1"
profile:
  kinds:
    firmware:
      description: embedded
`,
    `id: p2
version: "0"
markspec-schema: "1"
profile:
  types:
    MyType:
      extends: Requirement
      discipline: firmware
`,
  ]);
  const { effective, diagnostics } = mergeChain(chain);
  assertEquals(
    diagnostics.filter((d) => d.code === "PROFILE-DISCIPLINE-004").length,
    0,
  );
  assertEquals(
    effective?.types.get("MyType")?.value.discipline.value,
    "firmware",
  );
});

Deno.test("merge: PROFILE-DISCIPLINE-004 accepts core kinds (software/hardware/system)", () => {
  const chain = singleTierChain(`id: p1
version: "0"
markspec-schema: "1"
profile:
  types:
    MyType:
      extends: Requirement
      discipline: software
`);
  const { effective, diagnostics } = mergeChain(chain);
  assertEquals(
    diagnostics.filter((d) => d.code === "PROFILE-DISCIPLINE-004").length,
    0,
  );
  assertEquals(
    effective?.types.get("MyType")?.value.discipline.value,
    "software",
  );
});

// ---------------------------------------------------------------------------
// ADR-017 Slice 5 — disciplineMode merge + resolution
// ---------------------------------------------------------------------------

Deno.test("merge: disciplineMode declared in a single tier is honoured", () => {
  const chain = singleTierChain(`id: p1
version: "0"
markspec-schema: "1"
profile:
  discipline-mode: flat
`);
  const { effective, diagnostics } = mergeChain(chain);
  assertEquals(diagnostics.filter((d) => d.severity === "error").length, 0);
  assertEquals(effective?.disciplineMode.value, "flat");
  assertEquals(effective?.disciplineMode.origin, "declared");
});

Deno.test("merge: disciplineMode LWW — child tier overrides parent", () => {
  const chain = multiTierChain([
    `id: p1
version: "0"
markspec-schema: "1"
profile:
  discipline-mode: tiered
`,
    `id: p2
version: "0"
markspec-schema: "1"
profile:
  discipline-mode: flat
`,
  ]);
  const { effective } = mergeChain(chain);
  assertEquals(effective?.disciplineMode.value, "flat");
  assertEquals(effective?.disciplineMode.origin, "declared");
});

Deno.test("merge: disciplineMode falls back to inference when no tier declared", () => {
  const chain = singleTierChain(`id: p1
version: "0"
markspec-schema: "1"
profile:
  types:
    SoftwareRequirement:
      extends: Requirement
      discipline: software
`);
  const { effective } = mergeChain(chain);
  // Inferred from the profile's tiered requirement type.
  assertEquals(effective?.disciplineMode.value, "tiered");
  assertEquals(effective?.disciplineMode.origin, "inferred");
});

Deno.test("merge: empty profile chain → disciplineMode 'none' inferred", () => {
  const chain = singleTierChain(`id: p1
version: "0"
markspec-schema: "1"
profile: {}
`);
  const { effective } = mergeChain(chain);
  assertEquals(effective?.disciplineMode.value, "none");
  assertEquals(effective?.disciplineMode.origin, "inferred");
});

Deno.test("merge: child tier with no disciplineMode does NOT overwrite parent's declaration", () => {
  const chain = multiTierChain([
    `id: p1
version: "0"
markspec-schema: "1"
profile:
  discipline-mode: flat
`,
    `id: p2
version: "0"
markspec-schema: "1"
profile: {}
`,
  ]);
  const { effective } = mergeChain(chain);
  // Parent's declaration survives — child has no opinion.
  assertEquals(effective?.disciplineMode.value, "flat");
  assertEquals(effective?.disciplineMode.origin, "declared");
});

Deno.test("mergeChain: delivers resolve absPath per tier, parent-first", () => {
  const chain = multiTierChain([
    `id: base
version: 1.0.0
markspec-schema: "1"
profile:
  delivers:
    - path: ref/base.md
      corpus: true
`,
    `id: leaf
version: 2.0.0
markspec-schema: "1"
profile:
  delivers:
    - path: ref/leaf.md
`,
  ]);
  const { effective } = mergeChain(chain);
  assertEquals(effective?.delivers, [
    {
      profileId: "base",
      profileVersion: "1.0.0",
      path: "ref/base.md",
      // Built with `join` so the expected separator matches production
      // (`deliveredFromTier` uses `join(baseDir, path)`) on Windows too.
      absPath: join("/fixture/t0", "ref/base.md"),
      baseDir: "/fixture/t0",
      corpus: true,
      description: undefined,
    },
    {
      profileId: "leaf",
      profileVersion: "2.0.0",
      path: "ref/leaf.md",
      absPath: join("/fixture/t1", "ref/leaf.md"),
      baseDir: "/fixture/t1",
      corpus: false,
      description: undefined,
    },
  ]);
});

Deno.test("mergeChain: declares flows into a fresh effective type (#727)", () => {
  const chain = singleTierChain(`
id: "@acme/single"
version: 1.0.0
profile:
  types:
    ux-contract:
      extends: Contract
      declares: ux-surface
`);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  assertEquals(
    result.effective!.types.get("ux-contract")?.value.declares?.value,
    "ux-surface",
  );
});

Deno.test("mergeChain: tightened type keeps the parent's declares (#727)", () => {
  const chain = multiTierChain([
    `
id: "@acme/parent"
version: 1.0.0
profile:
  types:
    ux-contract:
      extends: Contract
      declares: ux-surface
`,
    `
id: "@acme/child"
version: 1.0.0
extends: "../parent"
profile:
  types:
    ux-contract:
      extends: Contract
      description: tightened by the child
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.diagnostics, []);
  assertEquals(
    result.effective!.types.get("ux-contract")?.value.declares?.value,
    "ux-surface",
  );
});

Deno.test("mergeChain: sync declarations keep parent and manifest order across profiles", () => {
  const { effective, diagnostics } = mergeChain(multiTierChain([
    `id: base
version: 1.0.0
profile:
  sync:
    - path: sync/z.yaml
      description: Base binding
    - path: sync/a.yaml
`,
    `id: child
version: 2.0.0
profile:
  sync:
    - path: sync/z.yaml
`,
  ]));
  assertEquals(diagnostics, []);
  assertEquals(effective?.sync, [
    {
      profileId: "base",
      profileVersion: "1.0.0",
      path: "sync/z.yaml",
      absPath: join("/fixture/t0", "sync/z.yaml"),
      baseDir: "/fixture/t0",
      description: "Base binding",
    },
    {
      profileId: "base",
      profileVersion: "1.0.0",
      path: "sync/a.yaml",
      absPath: join("/fixture/t0", "sync/a.yaml"),
      baseDir: "/fixture/t0",
      description: undefined,
    },
    {
      profileId: "child",
      profileVersion: "2.0.0",
      path: "sync/z.yaml",
      absPath: join("/fixture/t1", "sync/z.yaml"),
      baseDir: "/fixture/t1",
      description: undefined,
    },
  ]);
});

Deno.test("mergeChain: sync keeps the first declaration of a repeated profile ID and path", () => {
  const { effective, diagnostics } = mergeChain(multiTierChain([
    `id: same
version: 1.0.0
profile:
  sync:
    - path: sync/shared.yaml
`,
    `id: same
version: 2.0.0
profile:
  sync:
    - path: sync/shared.yaml
    - path: sync/child.yaml
`,
  ]));
  assertEquals(diagnostics, []);
  assertEquals(effective?.sync.map((m) => [m.profileVersion, m.path]), [
    ["1.0.0", "sync/shared.yaml"],
    ["2.0.0", "sync/child.yaml"],
  ]);
});

Deno.test("mergeChain: rejects a profile default removed by a child enum restriction", () => {
  const chain = multiTierChain([
    `
id: "@acme/base"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      values: [draft, reviewed]
      default: draft
`,
    `
id: "@acme/child"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      values: [reviewed]
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics.map((d) => d.code), ["PROFILE-DEFAULT-001"]);
});

Deno.test("mergeChain: rejects a type default exceeding a child cardinality restriction", () => {
  const chain = multiTierChain([
    `
id: "@acme/base"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      attributes:
        - name: Labels
          type: tag-list
          default: [a, b]
`,
    `
id: "@acme/child"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      attributes:
        - name: Labels
          type: tag-list
          cardinality: 0..1
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics.map((d) => d.code), ["PROFILE-DEFAULT-001"]);
});

Deno.test("mergeChain: checks a profile default inherited by a narrower type declaration", () => {
  const chain = multiTierChain([
    `
id: "@acme/base"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      values: [draft, reviewed]
      default: draft
`,
    `
id: "@acme/child"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      attributes:
        - name: Status
          type: enum
          values: [reviewed]
`,
  ]);
  const result = mergeChain(chain);
  assertEquals(result.effective, null);
  assertEquals(result.diagnostics.map((d) => d.code), ["PROFILE-DEFAULT-001"]);
});

Deno.test("mergeChain: rejects each forbidden default at its declaring tier", () => {
  for (
    const key of [
      "Id",
      "Type",
      "Discipline-frozen",
      "Verified-by",
      "Satisfies",
      "Verifies",
      "Caused-by",
      "Tracks",
      "Tracked-by",
    ]
  ) {
    const chain = multiTierChain([
      `
id: "@acme/base"
version: 1.0.0
profile:
  attributes:
    - name: ${key}
      type: text
      default: hardware
`,
      `
id: "@acme/child"
version: 1.0.0
profile:
  attributes:
    - name: Related-items
      type: id-list
      inverse: {name: Tracked-by, category: related}
  types:
    requirement:
      extends: Requirement
      traceability:
        Tracks: {target: [requirement]}
`,
    ]);
    const { effective, diagnostics } = mergeChain(chain);
    assertEquals(effective, null, key);
    assertEquals(
      diagnostics.map(({ code, severity, location }) => ({
        code,
        severity,
        location,
      })),
      [{
        code: "PROFILE-DEFAULT-001",
        severity: "error",
        location: { file: "/fixture/t0/markspec.yaml", line: 1, column: 1 },
      }],
      key,
    );
  }
});

Deno.test("mergeChain: rejects a trace default declared on a type", () => {
  const { effective, diagnostics } = mergeChain(singleTierChain(`
id: "@acme/base"
version: 1.0.0
profile:
  types:
    requirement:
      extends: Requirement
      attributes:
        - name: Tracks
          type: id-list
          default: REQ-0001
      traceability:
        Tracks: {target: [requirement]}
`));
  assertEquals(effective, null);
  assertEquals(diagnostics.map((d) => d.code), ["PROFILE-DEFAULT-001"]);
});
