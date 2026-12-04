/**
 * @module core/defaults/mod_test
 *
 * Tests for resolving and validating inherited attributes.
 */

import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { ulid } from "@std/ulid";
import { applyDefaultAttributes, effectiveAttributeRows } from "./mod.ts";
import { classifyDisciplineDefaults } from "../compiler/discipline_classifier.ts";
import { parseMarkspecYaml } from "../config/markspec.ts";
import { disciplineDefaultForEntry } from "../model/default_attributes.ts";
import { parseMarkdown } from "../parser/markdown.ts";
import { parseManifest } from "../profile/manifest.ts";
import { mergeChain } from "../profile/merge.ts";
import { runPipeline } from "../validator/pipeline.ts";
import {
  CORE_DISCIPLINE_REGISTRY,
  type EffectiveProfile,
  type Entry,
} from "../model/mod.ts";

const PROFILE = `
id: "@test/defaults"
version: 1.0.0
profile:
  labels:
    branch:
      kind: set
      values: {profile: null, project: null, document: null, entry: null, shared: null}
  attributes:
    - name: Status
      type: enum
      values: [base, type, project, document, entry]
      default: base
    - name: Labels
      type: tag-list
      cardinality: 0..5
      default: [profile, shared]
    - name: Rank
      type: integer
    - name: Custom-reference
      type: id-list
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      required: [Status]
      attributes:
        - name: Status
          type: enum
          values: [base, type, project, document, entry]
          default: type
        - name: Tags
          type: tag-list
      traceability:
        Allocated-to:
          target: [software-component, hardware-component]
        Tracks:
          target: [requirement]
    software-component:
      extends: SoftwareComponent
      display-id-pattern: "SWC-{n:04d}"
    hardware-component:
      extends: HardwareComponent
      display-id-pattern: "HWC-{n:04d}"
    test:
      extends: Test
      display-id-pattern: "TST-{n:04d}"
`;

function mergeProfiles(...manifests: string[]) {
  return mergeChain({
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
    tiers: manifests.map((yaml, index) => {
      const { manifest, diagnostics } = parseManifest(yaml);
      assert(manifest, JSON.stringify(diagnostics));
      const baseDir = `/profile/${index}`;
      return {
        id: manifest.id,
        version: manifest.version,
        specifier: { kind: "local", path: baseDir },
        manifest,
        sourcePath: `${baseDir}/markspec.yaml`,
        baseDir,
      };
    }),
  });
}

function profile(yaml = PROFILE): EffectiveProfile {
  const merged = mergeProfiles(yaml);
  assert(merged.effective, JSON.stringify(merged.diagnostics));
  return merged.effective;
}

function entry(displayId: string, trailers = "", file = "req.md"): Entry {
  const [entry] = parseMarkdown(
    `- [${displayId}] Entry\n\n      Id: ${ulid()}\n${trailers}`,
    { file },
  ).entries;
  return entry;
}

function values(
  defaults: Record<string, string | readonly string[]>,
): Map<string, string | readonly string[]> {
  return new Map(Object.entries(defaults));
}

function project(defaults: Record<string, string | readonly string[]>) {
  return { file: ".markspec.yaml", values: values(defaults) };
}

Deno.test("effectiveAttributeRows: returns the authored rows when there are no defaults", () => {
  const authored = entry("REQ-0001", "      Labels: entry\n");
  assertStrictEquals(effectiveAttributeRows(authored), authored.rawAttributes);
});

Deno.test("effectiveAttributeRows: preserves authored order and identifies each inherited source", () => {
  const authored = entry("REQ-0001", "      Labels: entry\n");
  assert(authored.id);
  const component = entry("SWC-0001");
  const active = profile();
  const defaults = applyDefaultAttributes([authored, component], active, {
    project: project({ Labels: ["project"], "Allocated-to": "SWC-0001" }),
    documents: new Map([["req.md", values({ Labels: ["document"] })]]),
  });
  assertEquals(defaults.diagnostics, []);
  const fromProfile = { kind: "profile", profile: "@test/defaults" } as const;
  const fromConfig = { kind: "config", file: ".markspec.yaml" } as const;
  assertEquals(effectiveAttributeRows(defaults.entries[0]), [
    { key: "Id", value: authored.id },
    { key: "Labels", value: "entry" },
    { key: "Status", value: "type", inherited: fromProfile },
    { key: "Labels", value: "profile", inherited: fromProfile },
    { key: "Labels", value: "shared", inherited: fromProfile },
    { key: "Labels", value: "project", inherited: fromConfig },
    {
      key: "Labels",
      value: "document",
      inherited: { kind: "front-matter", file: "req.md" },
    },
    { key: "Allocated-to", value: "SWC-0001", inherited: fromConfig },
  ]);
});

Deno.test("effectiveAttributeRows: keeps a label authored when a default repeats it", () => {
  const authored = entry("REQ-0001", "      Labels: shared\n");
  assert(authored.id);
  const active = profile(PROFILE.replaceAll(/^\s+default: .*\n/gm, "\n"));
  const defaults = applyDefaultAttributes([authored], active, {
    project: project({ Labels: ["shared", "project"] }),
  });
  assertEquals(defaults.diagnostics, []);
  assertEquals(effectiveAttributeRows(defaults.entries[0]), [
    { key: "Id", value: authored.id },
    { key: "Labels", value: "shared" },
    {
      key: "Labels",
      value: "project",
      inherited: { kind: "config", file: ".markspec.yaml" },
    },
  ]);
});

Deno.test("effectiveAttributeRows: includes the inherited Discipline without removing authored rows", () => {
  const authored = entry("REQ-0001", "      Labels: entry\n");
  assert(authored.id);
  assertEquals(
    effectiveAttributeRows({
      ...authored,
      inheritedAttributes: [{
        key: "Discipline",
        values: ["software"],
        source: { kind: "config", file: ".markspec.yaml" },
      }],
    }),
    [
      { key: "Id", value: authored.id },
      { key: "Labels", value: "entry" },
      {
        key: "Discipline",
        value: "software",
        inherited: { kind: "config", file: ".markspec.yaml" },
      },
    ],
  );
});

const configSource = { kind: "config", file: ".markspec.yaml" } as const;
for (
  const [reason, key, values] of [
    ["a different value", "Labels", ["project"]],
    ["a different key", "Tags", ["second"]],
    ["a different order", "Labels", ["second", "first"]],
    ["more values than raw rows", "Labels", [
      "first",
      "second",
      "third",
      "fourth",
    ]],
  ] as const
) {
  Deno.test(`effectiveAttributeRows: keeps raw rows authored with ${reason}`, () => {
    const authored = entry(
      "REQ-0001",
      "      Labels: first\n      Labels: second\n",
    );
    assertEquals(
      effectiveAttributeRows({
        ...authored,
        inheritedAttributes: [{
          key: "Discipline",
          values: ["software"],
          source: configSource,
        }, {
          key,
          values,
          source: configSource,
        }],
      }),
      [
        ...authored.rawAttributes,
        { key: "Discipline", value: "software", inherited: configSource },
      ],
    );
  });
}

Deno.test("applyDefaultAttributes: skips classification when all sources are empty", () => {
  const active = profile(PROFILE.replaceAll(/^\s+default: .*\n/gm, "\n"));
  let typeReads = 0;
  const source = {
    ...entry("REQ-0001"),
    get type() {
      typeReads++;
      return undefined;
    },
  };
  const result = applyDefaultAttributes([source], active, {
    project: project({}),
    documents: new Map([["req.md", values({})]]),
  });
  assertStrictEquals(result.entries[0], source);
  assertEquals(result.diagnostics, []);
  assertEquals(result.disciplineDefaults.size, 0);
  assertEquals(typeReads, 0);
});

Deno.test("applyDefaultAttributes: scalar precedence from profile to authored values", () => {
  const inputs = [
    entry("TST-0001", "", "base.md"),
    entry("REQ-0001", "", "type.md"),
    entry("REQ-0002", "", "project.md"),
    entry("REQ-0003", "", "document.md"),
    entry("REQ-0004", "      Status: entry\n", "document.md"),
  ];
  const active = profile();
  const base = applyDefaultAttributes(inputs.slice(0, 2), active, {});
  const scoped = applyDefaultAttributes(inputs.slice(2), active, {
    project: project({ Status: "project" }),
    documents: new Map([["document.md", values({ Status: "document" })]]),
  });
  assertEquals([...base.diagnostics, ...scoped.diagnostics], []);
  assertEquals(
    [...base.entries, ...scoped.entries].map((e) =>
      e.typedAttributes.get("Status")
    ),
    [["base"], ["type"], ["project"], ["document"], ["entry"]],
  );
  assertEquals(base.entries[1].inheritedAttributes?.[0], {
    key: "Status",
    values: ["type"],
    source: {
      kind: "profile",
      profile: "@test/defaults",
    },
  });
  assertEquals(scoped.entries[1].inheritedAttributes?.[0]?.source, {
    kind: "front-matter",
    file: "document.md",
  });
  assert(
    !scoped.entries[2].inheritedAttributes?.some((a) => a.key === "Status"),
  );
  assertEquals(scoped.entries[1].attributeLines, inputs[3].attributeLines);
  assertEquals(inputs[3].typedAttributes.has("Status"), false);
  assertEquals(
    applyDefaultAttributes(inputs.slice(2, 3), active, {
      project: project({ Status: "document" }),
    }).entries[0].typedAttributes.get("Status"),
    ["document"],
  );
});

Deno.test("applyDefaultAttributes: non-trace lists append in source order without duplicates", () => {
  const source = entry(
    "REQ-0001",
    "      Labels: entry, shared\n      Tags: entry, shared\n",
  );
  const { entries: [effective], diagnostics } = applyDefaultAttributes(
    [source],
    profile(),
    {
      project: project({
        Labels: ["project", "shared"],
        Tags: ["project", "shared"],
      }),
      documents: new Map([[
        "req.md",
        values({
          Labels: ["document", "project"],
          Tags: ["document", "project"],
        }),
      ]]),
    },
  );
  assertEquals(diagnostics, []);
  assertEquals(effective.typedAttributes.get("Labels"), [
    "profile",
    "shared",
    "project",
    "document",
    "entry",
  ]);
  assertEquals(effective.typedAttributes.get("Tags"), [
    "project",
    "shared",
    "document",
    "entry",
  ]);
  assertEquals(
    effective.inheritedAttributes?.filter((a) => a.key === "Labels"),
    [
      {
        key: "Labels",
        values: ["profile"],
        source: {
          kind: "profile",
          profile: "@test/defaults",
        },
      },
      {
        key: "Labels",
        values: ["project"],
        source: { kind: "config", file: ".markspec.yaml" },
      },
      {
        key: "Labels",
        values: ["document"],
        source: { kind: "front-matter", file: "req.md" },
      },
    ],
  );
  assertEquals(effective.attributeLines, source.attributeLines);
  assert(
    effective.rawAttributes.some((attr) =>
      attr.key === "Labels" && attr.value === "document"
    ),
  );
});

Deno.test("applyDefaultAttributes: authored labels have no inherited source even when a default orders them", () => {
  const source = entry("REQ-0001", "      Labels: first, second\n");
  const { entries: [effective], diagnostics } = applyDefaultAttributes(
    [source],
    null,
    { project: project({ Labels: ["second"] }) },
  );
  assertEquals(diagnostics, []);
  assertEquals(effective.inheritedAttributes, undefined);
  assertEquals(effective.rawAttributes, source.rawAttributes);
  assertEquals(effective.typedAttributes.get("Labels"), ["second", "first"]);
});

Deno.test("applyDefaultAttributes: Discipline uses document, project, type, then profile precedence", () => {
  const active = profile(
    PROFILE.replace(
      "  attributes:\n",
      "  attributes:\n    - name: Discipline\n      type: text\n      default: hardware\n",
    ).replace(
      "      attributes:\n",
      "      attributes:\n        - name: Discipline\n          type: text\n          default: software\n",
    ),
  );
  const base = applyDefaultAttributes(
    [entry("TST-0001", "", "test.md"), entry("REQ-0001")],
    active,
    {},
  );
  const scoped = applyDefaultAttributes(
    [entry("REQ-0002"), entry("REQ-0003", "", "sub/x.md")],
    active,
    {
      project: project({ Discipline: "system" }),
      documents: new Map([["sub/x.md", values({ Discipline: "hardware" })]]),
    },
  );
  assertEquals([...base.diagnostics, ...scoped.diagnostics], []);
  const effective = [base, scoped].flatMap(({ entries, disciplineDefaults }) =>
    classifyDisciplineDefaults(
      entries,
      disciplineDefaults,
      CORE_DISCIPLINE_REGISTRY,
    )
  );
  assertEquals(effective.map((e) => e.derivedDiscipline), [
    "hardware",
    "software",
    "system",
    "hardware",
  ]);
  assertEquals(
    effective.map((e) =>
      e.inheritedAttributes?.find(({ key }) => key === "Discipline")?.source
        .kind
    ),
    ["profile", "profile", "config", "front-matter"],
  );
});

Deno.test("applyDefaultAttributes: only eligible authored entries inherit allocation", () => {
  const active = profile(PROFILE.replace(
    'display-id-pattern: "SWC-{n:04d}"',
    'display-id-pattern: "SWC-{n:04d}"\n      traceability:\n        Allocated-to: {target: [software-component]}',
  ));
  const target = entry("SWC-0001");
  const upstream: Entry = {
    ...entry("REQ-0003"),
    origin: { kind: "upstream", upstreamId: "platform", version: "1.0.0" },
  };
  const [reference] =
    parseMarkdown("- [REF] Reference\n\n      Id: urn:test:reference\n", {
      file: "req.md",
    }).entries;
  const { entries, diagnostics } = applyDefaultAttributes(
    [
      entry("REQ-0001"),
      entry("REQ-0002", "      Allocated-to: HWC-0001\n"),
      target,
      entry("HWC-0001"),
      entry("TST-0001"),
      upstream,
      reference,
    ],
    active,
    { project: project({ "Allocated-to": [target.id!] }) },
  );
  assertEquals(diagnostics, []);
  assertEquals(entries.map((e) => e.typedAttributes.get("Allocated-to")), [
    [target.id!],
    ["HWC-0001"],
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  assertEquals(entries[5], upstream);
  assertEquals(entries[6], reference);
});

Deno.test("applyDefaultAttributes: delivered corpus entries inherit no defaults", () => {
  const corpus: Entry = {
    ...entry("REQ-0001", "", "corpus.md"),
    origin: {
      kind: "profile",
      profileId: "@test/defaults",
      profileVersion: "1.0.0",
    },
  };
  assertEquals(corpus.shape, "Authored");
  const { entries: [effective], diagnostics } = applyDefaultAttributes(
    [corpus, entry("SWC-0001")],
    profile(),
    {
      project: project({ "Allocated-to": ["SWC-0001"] }),
      documents: new Map([["corpus.md", values({ Discipline: "software" })]]),
    },
  );
  assertEquals(diagnostics, []);
  assertEquals(effective, corpus);
});

Deno.test("applyDefaultAttributes: reports each forbidden, unknown or invalid default at its source", () => {
  for (
    const [key, value, code] of [
      ["Id", ["id"], "MSL-A060"],
      ["Type", ["requirement"], "MSL-A060"],
      ["Verified-by", ["TST-0001"], "MSL-A060"],
      ["Satisfies", ["REQ-0001"], "MSL-A060"],
      ["Verifies", ["REQ-0001"], "MSL-A060"],
      ["Tracks", ["REQ-0001"], "MSL-A060"],
      ["Custom-reference", ["REQ-0001"], "MSL-A060"],
      ["Unknown", ["x"], "MSL-A061"],
      ["Rank", ["many"], "MSL-A062"],
      ["Status", ["unknown"], "MSL-A062"],
      ["Status", ["base", "type"], "MSL-A062"],
      ["Discipline", ["firmware"], "MSL-A062"],
      ["Discipline-frozen", ["hardware @ 2026-01-15"], "MSL-A060"],
      ["Labels", ["with spaces"], "MSL-A062"],
      ["Labels", ["unknown"], "MSL-A063"],
    ] as const
  ) {
    const { entries, diagnostics } = applyDefaultAttributes(
      [entry("REQ-0001"), entry("REQ-0002")],
      profile(),
      { documents: new Map([["req.md", new Map([[key, value]])]]) },
    );
    assertEquals(
      diagnostics.map(({ code, severity, location }) => ({
        code,
        severity,
        location,
      })),
      [{
        code,
        severity: code === "MSL-A063" ? "warning" : "error",
        location: { file: "req.md", line: 1, column: 1 },
      }],
      key,
    );
    assert(
      entries.every((e) =>
        !e.inheritedAttributes?.some((a) => a.source.kind === "front-matter")
      ),
      key,
    );
  }
});

for (
  const [key, yamlValue, active] of [
    ["Discipline", "[]", null],
    [
      "Status",
      "[draft]",
      profile(`
id: "@test/scalar-default"
version: 1.0.0
profile:
  attributes:
    - name: Status
      type: enum
      cardinality: 0..1
      values: [draft, reviewed]
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`),
    ],
  ] as const
) {
  Deno.test(`applyDefaultAttributes: rejects ${key}: ${yamlValue} in .markspec.yaml`, () => {
    const file = ".markspec.yaml";
    const { config, diagnostics: configDiagnostics } = parseMarkspecYaml(
      `default-attributes:\n  ${key}: ${yamlValue}\n`,
      file,
    );
    assertEquals(configDiagnostics, []);
    assert(config);
    const { entries: [effective], diagnostics, disciplineDefaults } =
      applyDefaultAttributes([entry("REQ-0001")], active, {
        project: { file, values: config.defaultAttributes },
      });
    assertEquals(
      diagnostics.map(({ code, severity, location }) => ({
        code,
        severity,
        location,
      })),
      [{
        code: "MSL-A062",
        severity: "error",
        location: { file, line: 1, column: 1 },
      }],
    );
    assertEquals(effective.typedAttributes.has(key), false);
    assertEquals(effective.inheritedAttributes, undefined);
    assertEquals(disciplineDefaults.size, 0);
  });
}

Deno.test("applyDefaultAttributes: warning for a declared default with no eligible type", () => {
  const result = applyDefaultAttributes([entry("REQ-0001")], profile(), {
    project: project({ "Reference-document": ["manual.md"] }),
  });
  assertEquals(
    result.diagnostics.map(({ code, severity }) => ({ code, severity })),
    [
      { code: "MSL-A064", severity: "warning" },
    ],
  );
  assertEquals(
    result.entries[0].typedAttributes.has("Reference-document"),
    false,
  );
});

Deno.test("applyDefaultAttributes: core-only defaults leave labels open and reject custom keys", () => {
  const { entries: [effective], diagnostics } = applyDefaultAttributes(
    [entry("REQ-0001")],
    null,
    {
      project: project({
        Labels: ["open"],
        Status: "draft",
        "Allocated-to": ["SWC-0001"],
      }),
    },
  );
  assertEquals(effective.typedAttributes.get("Labels"), ["open"]);
  assertEquals(effective.typedAttributes.has("Allocated-to"), false);
  assertEquals(diagnostics.map((d) => d.code), ["MSL-A061"]);
});

Deno.test("applyDefaultAttributes: an unknown profile label is diagnosed at merge and omitted from entries", () => {
  const merged = mergeProfiles(
    PROFILE.replace("default: [profile, shared]", "default: [unknown]"),
  );
  assert(merged.effective);
  assertEquals(
    merged.diagnostics.map(({ code, severity, location }) => ({
      code,
      severity,
      location,
    })),
    [{
      code: "MSL-A063",
      severity: "warning",
      location: { file: "/profile/0/markspec.yaml", line: 1, column: 1 },
    }],
  );
  const result = applyDefaultAttributes(
    [entry("REQ-0001"), entry("REQ-0002")],
    merged.effective,
    {},
  );
  assertEquals(result.diagnostics, []);
  assert(result.entries.every((e) => !e.typedAttributes.has("Labels")));
});

Deno.test("applyDefaultAttributes: project defaults cannot freeze discipline", () => {
  const result = applyDefaultAttributes([entry("REQ-0001")], null, {
    project: project({ "Discipline-frozen": ["hardware @ 2026-01-15"] }),
  });
  assertEquals(
    result.diagnostics.map(({ code, severity, location }) => ({
      code,
      severity,
      location,
    })),
    [{
      code: "MSL-A060",
      severity: "error",
      location: { file: ".markspec.yaml", line: 1, column: 1 },
    }],
  );
  assertEquals(
    result.entries[0].typedAttributes.has("Discipline-frozen"),
    false,
  );
});

Deno.test("applyDefaultAttributes: reports a profile allocation once at the tier that declared its default", () => {
  const inputs = [
    entry("REQ-0001"),
    entry("REQ-0002"),
    entry("SWC-0001"),
    entry("TST-0001"),
  ];
  for (
    const [target, declaredUpstreamIds, code] of [
      ["SWC-0002", [], "MSL-L006"],
      ["SWC-0002", ["platform"], "MSL-T014"],
      ["TST-0001", [], "MSL-R083"],
    ] as const
  ) {
    const merged = mergeProfiles(
      PROFILE.replace(
        "  attributes:\n",
        `  attributes:
    - name: Allocated-to
      type: id-list
      default: ${target}
`,
      ).replace(
        'display-id-pattern: "SWC-{n:04d}"',
        `display-id-pattern: "SWC-{n:04d}"
      traceability:
        Allocated-to: {target: [software-component, hardware-component]}`,
      ),
      `
id: "@test/child"
version: 1.0.0
profile:
  attributes:
    - name: Allocated-to
      type: id-list
`,
    );
    assert(merged.effective);
    assertEquals(merged.diagnostics, []);
    const result = applyDefaultAttributes(inputs, merged.effective, {}, {
      declaredUpstreamIds,
    });
    assertEquals(
      result.diagnostics.map(({ code, location }) => ({ code, location })),
      [{
        code,
        location: { file: "/profile/0/markspec.yaml", line: 1, column: 1 },
      }],
    );
    assert(result.entries.every((e) => !e.typedAttributes.has("Allocated-to")));
  }
});

Deno.test("applyDefaultAttributes: invalid allocation is reported once at the project file", () => {
  const inputs = [entry("REQ-0001"), entry("REQ-0002"), entry("TST-0001")];
  const active = profile();
  for (
    const [target, declaredUpstreamIds, code] of [
      ["SWC-0001", [], "MSL-L006"],
      ["SWC-0001", ["platform"], "MSL-T014"],
      ["TST-0001", [], "MSL-R083"],
      ["TST-0001 [locator]", [], "MSL-A062"],
    ] as const
  ) {
    const result = applyDefaultAttributes(inputs, active, {
      project: project({ "Allocated-to": [target] }),
    }, { declaredUpstreamIds });
    assertEquals(
      result.diagnostics.map(({ code, location }) => ({ code, location })),
      [
        { code, location: { file: ".markspec.yaml", line: 1, column: 1 } },
      ],
    );
    assert(result.entries.every((e) => !e.typedAttributes.has("Allocated-to")));
  }
  const local = applyDefaultAttributes(inputs, active, {
    project: project({ "Allocated-to": ["SWC-0001"] }),
  }, { projectWide: false, declaredUpstreamIds: ["platform"] });
  assertEquals(local.diagnostics, []);
  assertEquals(local.entries[0].typedAttributes.get("Allocated-to"), [
    "SWC-0001",
  ]);
});

Deno.test("applyDefaultAttributes: the document allocation replaces the project allocation", () => {
  const { entries, diagnostics } = applyDefaultAttributes(
    [
      entry("REQ-0001"),
      entry("REQ-0002", "", "other.md"),
      entry("SWC-0001"),
      entry("HWC-0001"),
    ],
    profile(),
    {
      project: project({ "Allocated-to": ["SWC-0001"] }),
      documents: new Map([[
        "req.md",
        values({ "Allocated-to": ["HWC-0001"] }),
      ]]),
    },
  );
  assertEquals(diagnostics, []);
  assertEquals(
    entries.slice(0, 2).map((e) => e.typedAttributes.get("Allocated-to")),
    [
      ["HWC-0001"],
      ["SWC-0001"],
    ],
  );
});

Deno.test("applyDefaultAttributes: allocation must satisfy the profile target rule", () => {
  const active = profile(PROFILE.replace(
    "target: [software-component, hardware-component]",
    "target: [software-component]",
  ));
  const { entries, diagnostics } = applyDefaultAttributes(
    [
      entry("REQ-0001"),
      entry("HWC-0001"),
    ],
    active,
    {
      project: project({ "Allocated-to": ["HWC-0001"] }),
    },
  );
  assertEquals(diagnostics.map((d) => d.code), ["MSL-R083"]);
  assertEquals(entries[0].typedAttributes.has("Allocated-to"), false);
});

Deno.test("applyDefaultAttributes: rejects a target allowed by the profile but forbidden by the core allocation rule", () => {
  const active = profile(PROFILE.replace(
    "target: [software-component, hardware-component]",
    "target: [test]",
  ));
  const { entries, diagnostics } = applyDefaultAttributes(
    [entry("REQ-0001"), entry("TST-0001")],
    active,
    { project: project({ "Allocated-to": "TST-0001" }) },
  );
  assertEquals(diagnostics.map(({ code, location }) => [code, location]), [
    ["MSL-R083", { file: ".markspec.yaml", line: 1, column: 1 }],
  ]);
  assertEquals(entries[0].typedAttributes.has("Allocated-to"), false);
});

Deno.test("applyDefaultAttributes: removes self-targets from the winning allocation", () => {
  const active = profile(PROFILE.replace(
    'display-id-pattern: "SWC-{n:04d}"',
    `display-id-pattern: "SWC-{n:04d}"
      traceability:
        Allocated-to: {target: [software-component]}`,
  ));
  const self = entry("SWC-0001", "", "software.md");
  const inputs = [self, entry("SWC-0002"), entry("SWC-0003")];
  for (
    const [targets, expected] of [
      [["SWC-0001", self.id!, "SWC-0002"], ["SWC-0002"]],
      [["SWC-0001"], undefined],
    ] as const
  ) {
    const result = applyDefaultAttributes(inputs, active, {
      project: project({ "Allocated-to": ["SWC-0003"] }),
      documents: new Map([[
        "software.md",
        new Map([["Allocated-to", targets]]),
      ]]),
    });
    assertEquals(result.diagnostics, []);
    assertEquals(
      result.entries[0].typedAttributes.get("Allocated-to"),
      expected,
    );
    assertEquals(
      result.entries[0].inheritedAttributes?.find((a) =>
        a.key === "Allocated-to"
      ),
      expected && {
        key: "Allocated-to",
        values: expected,
        source: { kind: "front-matter", file: "software.md" },
      },
    );
  }
});

Deno.test("applyDefaultAttributes: a profile may declare an extra discipline kind", () => {
  const active = profile(PROFILE.replace(
    "profile:\n",
    "profile:\n  kinds:\n    firmware: Firmware\n",
  ));
  const { entries, diagnostics, disciplineDefaults } = applyDefaultAttributes(
    [entry("REQ-0001")],
    active,
    { project: project({ Discipline: "firmware" }) },
  );
  assertEquals(diagnostics, []);
  assertEquals(
    disciplineDefaultForEntry(entries[0], disciplineDefaults)?.values,
    ["firmware"],
  );
});

Deno.test("applyDefaultAttributes: checks document defaults against the types in that document", () => {
  const active = profile(
    PROFILE.replace(
      "target: [software-component, hardware-component]",
      "target: [software-component]",
    ).replace(
      "    software-component:\n",
      `    hardware-requirement:
      extends: Requirement
      display-id-pattern: "HREQ-{n:04d}"
      traceability:
        Allocated-to:
          target: [hardware-component]
    software-component:
`,
    ),
  );
  const { entries, diagnostics } = applyDefaultAttributes(
    [
      entry("REQ-0001", "", "software.md"),
      entry("HREQ-0001", "", "hardware.md"),
      entry("SWC-0001"),
      entry("HWC-0001"),
    ],
    active,
    {
      documents: new Map([
        ["software.md", values({ "Allocated-to": ["SWC-0001"] })],
        ["hardware.md", values({ "Allocated-to": ["HWC-0001"] })],
      ]),
    },
  );
  assertEquals(diagnostics, []);
  assertEquals(
    entries.slice(0, 2).map((e) => e.typedAttributes.get("Allocated-to")),
    [
      ["SWC-0001"],
      ["HWC-0001"],
    ],
  );
});

const ALLOCATION_PROFILE = PROFILE.replace(
  "  attributes:\n",
  `  attributes:
    - name: Allocated-to
      type: id-list
      default: SWC-0001
`,
).replace(
  "    software-component:\n",
  `    design:
      extends: Specification
      display-id-pattern: "DES-{n:04d}"
      traceability:
        Allocated-to:
          target: [hardware-component]
    software-component:
`,
);

Deno.test("applyDefaultAttributes: a profile allocation applies only to types accepting its target", () => {
  const { entries, diagnostics } = applyDefaultAttributes(
    [entry("REQ-0001"), entry("DES-0001"), entry("SWC-0001")],
    profile(ALLOCATION_PROFILE),
    {},
  );
  assertEquals(diagnostics, []);
  assertEquals(entries.map((e) => e.typedAttributes.get("Allocated-to")), [
    ["SWC-0001"],
    undefined,
    undefined,
  ]);
});

Deno.test("applyDefaultAttributes: an ineligible project allocation falls through to the profile default", () => {
  const { entries, diagnostics } = applyDefaultAttributes(
    [
      entry("REQ-0001"),
      entry("DES-0001"),
      entry("SWC-0001"),
      entry("HWC-0001"),
    ],
    profile(ALLOCATION_PROFILE.replace(
      "target: [software-component, hardware-component]",
      "target: [software-component]",
    )),
    { project: project({ "Allocated-to": "HWC-0001" }) },
  );
  assertEquals(diagnostics, []);
  assertEquals(
    entries.slice(0, 2).map((e) =>
      e.inheritedAttributes?.find(({ key }) => key === "Allocated-to")
    ),
    [
      {
        key: "Allocated-to",
        values: ["SWC-0001"],
        source: { kind: "profile", profile: "@test/defaults" },
      },
      {
        key: "Allocated-to",
        values: ["HWC-0001"],
        source: { kind: "config", file: ".markspec.yaml" },
      },
    ],
  );
});

Deno.test("applyDefaultAttributes: a type allocation shadows the profile allocation for that type", () => {
  const active = profile(ALLOCATION_PROFILE.replace(
    'display-id-pattern: "DES-{n:04d}"',
    `display-id-pattern: "DES-{n:04d}"
      attributes:
        - name: Allocated-to
          type: id-list
          default: HWC-0001`,
  ));
  const { entries, diagnostics } = applyDefaultAttributes(
    [
      entry("REQ-0001"),
      entry("DES-0001"),
      entry("SWC-0001"),
      entry("HWC-0001"),
    ],
    active,
    {},
  );
  assertEquals(diagnostics, []);
  assertEquals(entries.map((e) => e.typedAttributes.get("Allocated-to")), [
    ["SWC-0001"],
    ["HWC-0001"],
    undefined,
    undefined,
  ]);
});

Deno.test("applyDefaultAttributes: freeze divergence uses the discipline fallback after copying the entry location", () => {
  const source = entry(
    "REQ-0001",
    "      Discipline-frozen: hardware @ 2026-01-15\n",
  );
  const { entries, diagnostics, disciplineDefaults } = applyDefaultAttributes(
    [source],
    null,
    {
      project: project({ Discipline: "software" }),
    },
  );
  assertEquals(diagnostics, []);
  const transformed = entries.map((entry) => ({
    ...entry,
    location: { ...entry.location },
  }));
  const divergence = runPipeline(transformed, null, {}, { disciplineDefaults })
    .diagnostics.filter((d) => d.code === "MSL-T030");
  assertEquals(divergence.length, 1);
  assert(divergence[0].message.includes("software"));
});

Deno.test("applyDefaultAttributes: an upstream entry at the same location does not use a local fallback", () => {
  const local = entry("REQ-0001");
  const upstream: Entry = {
    ...entry("REQ-0002"),
    origin: { kind: "upstream", upstreamId: "upstream", version: "1.0.0" },
  };
  assertEquals(upstream.location, local.location);
  const { entries, diagnostics, disciplineDefaults } = applyDefaultAttributes(
    [local, upstream],
    null,
    { project: project({ Discipline: "software" }) },
  );
  assertEquals(diagnostics, []);
  const [classifiedLocal, classifiedUpstream] = classifyDisciplineDefaults(
    entries,
    disciplineDefaults,
    CORE_DISCIPLINE_REGISTRY,
  );
  assertEquals(classifiedLocal.derivedDiscipline, "software");
  assertEquals(classifiedUpstream.inheritedAttributes, undefined);
});

Deno.test("applyDefaultAttributes: allocation lists contribute only targets accepted by each type", () => {
  const active = profile(ALLOCATION_PROFILE.replace(
    "target: [software-component, hardware-component]",
    "target: [software-component]",
  ));
  const { entries, diagnostics } = applyDefaultAttributes(
    [
      entry("REQ-0001"),
      entry("DES-0001"),
      entry("SWC-0001"),
      entry("HWC-0001"),
    ],
    active,
    { project: project({ "Allocated-to": ["SWC-0001", "HWC-0001"] }) },
  );
  assertEquals(diagnostics, []);
  assertEquals(entries.map((e) => e.typedAttributes.get("Allocated-to")), [
    ["SWC-0001"],
    ["HWC-0001"],
    undefined,
    undefined,
  ]);
  assertEquals(
    entries.slice(0, 2).map((e) =>
      e.inheritedAttributes?.find((a) => a.key === "Allocated-to")?.source.kind
    ),
    ["config", "config"],
  );
});

Deno.test("applyDefaultAttributes: partial resolution reserves capacity for known allocation targets", () => {
  const active = profile(
    ALLOCATION_PROFILE.replace(
      "target: [software-component, hardware-component]",
      "target: [software-component]",
    ).replaceAll(
      "        Allocated-to:\n          target:",
      "        Allocated-to:\n          cardinality: 0..1\n          target:",
    ),
  );
  const inputs = [
    entry("REQ-0001"),
    entry("DES-0001"),
    entry("SWC-0001"),
  ];
  const result = applyDefaultAttributes(inputs, active, {
    project: project({ "Allocated-to": ["HWC-0001", "SWC-0001"] }),
  }, { projectWide: false });
  assertEquals(result.diagnostics, []);
  assertEquals(
    result.entries.slice(0, 2).map((e) =>
      e.typedAttributes.get("Allocated-to")
    ),
    [["SWC-0001"], ["HWC-0001"]],
  );
  assertEquals(
    runPipeline(result.entries, active, {}, { projectWide: false })
      .diagnostics.filter((d) => d.code.startsWith("MSL-L")),
    [],
  );
});

Deno.test("applyDefaultAttributes: freeze validation uses the classified allocation target", () => {
  const active = profile();
  const frozen = entry(
    "REQ-0001",
    "      Discipline-frozen: software @ 2026-01-15\n",
  );
  const target = entry("SWC-0001", "", "software.md");
  for (const reference of [target.displayId, target.id!]) {
    const sources = {
      project: project({
        "Allocated-to": [reference],
        Discipline: "hardware",
      }),
    };
    for (const projectWide of [true, false]) {
      const inputs = projectWide ? [frozen, target] : [frozen];
      const result = applyDefaultAttributes(inputs, active, sources, {
        projectWide,
      });
      assertEquals(result.diagnostics, []);
      assertEquals(
        runPipeline(result.entries, active, {}, {
          projectWide,
          disciplineDefaults: result.disciplineDefaults,
        }).diagnostics
          .filter((d) => d.code === "MSL-T030"),
        [],
        `${reference}, projectWide: ${projectWide}`,
      );
    }
  }
});
