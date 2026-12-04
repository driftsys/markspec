import { assert, assertEquals } from "@std/assert";
import {
  type MappingLayer,
  mergeMappingLayers,
  parseMapping,
  parseMappingLayer,
} from "./mapping.ts";

const JIRA_LAYER = "schema: 1\nsystem: jira\n";
const JIRA_BASE = JIRA_LAYER +
  "direction: inbound\nidentity: {external-id-scheme: jira}\n";

function layer(yaml: string, path: string): MappingLayer {
  const parsed = parseMappingLayer(yaml, path);
  assertEquals(parsed.diagnostics, []);
  assert(parsed.layer);
  return parsed.layer;
}

Deno.test("parseMappingLayer preserves omissions in a partial overlay", () => {
  const parsed = layer(
    JIRA_LAYER + "attributes: [{markspec: Title, external: summary}]\n",
    "overlay.yaml",
  );
  assertEquals(parsed.direction, undefined);
  assertEquals(parsed.identity, undefined);
  assertEquals(parsed.conflict, undefined);
  assertEquals(parsed.cache, undefined);
  const [row] = parsed.attributes;
  assert(!row.drop);
  assertEquals(row.direction, undefined);
});

Deno.test("parseMappingLayer checks local fields before merging", () => {
  for (
    const [yaml, code] of [
      ["system: jira\n", "MSL-S001"],
      ["schema: 1\n", "MSL-S001"],
      [JIRA_LAYER + "direction: null\n", "MSL-S001"],
      [JIRA_LAYER + "identity: {}\n", "MSL-S001"],
      [JIRA_LAYER + "attributes: [{markspec: Title}]\n", "MSL-S001"],
      [JIRA_LAYER + "conflict: {default: newest-wins}\n", "MSL-S003"],
      [JIRA_LAYER + "cache: {ttl: invalid}\n", "MSL-S005"],
    ]
  ) {
    const result = parseMappingLayer(yaml, "layer.yaml");
    assertEquals(result.layer, undefined);
    assertEquals(
      result.diagnostics.map(({ code, severity, location }) => [
        code,
        severity,
        location?.file,
      ]),
      [[code, "error", "layer.yaml"]],
    );
  }
});

Deno.test("parseMappingLayer checks drop row shape and boolean values", () => {
  for (
    const row of [
      "markspec: Title, drop: true, external: summary",
      "markspec: Title, drop: true, direction: inbound",
      "markspec: Title, drop: true, locked: false",
      "markspec: Title, drop: true, extra: null",
      "markspec: Title, drop: 'true', external: summary",
      "markspec: Title, drop: null, external: summary",
      "markspec: Title, drop: false",
      "drop: true",
    ]
  ) {
    const result = parseMappingLayer(
      JIRA_LAYER + `attributes: [{${row}}]\n`,
      "overlay.yaml",
    );
    assertEquals(result.layer, undefined, row);
    assertEquals(result.diagnostics[0]?.code, "MSL-S001", row);
  }
  const parsed = layer(
    JIRA_LAYER + `attributes:
  - {markspec: Title, drop: true}
  - {markspec: Labels, external: labels, drop: false}
`,
    "overlay.yaml",
  );
  assertEquals(parsed.attributes[0], { markspec: "Title", drop: true });
  assertEquals(parsed.attributes[1].drop === true, false);
});

Deno.test("parseMapping and a one-layer merge preserve the same rows and warnings", () => {
  const yaml = JIRA_BASE + `attributes:
  - {markspec: Title, external: summary, direction: unspecified}
  - {markspec: Title, external: title}
  - {markspec: Stale, drop: true}
`;
  const result = parseMapping(yaml, "jira.yaml");
  const merged = mergeMappingLayers([[layer(yaml, "jira.yaml")]]);
  assert(result.mapping);
  assertEquals(merged.mappings, [result.mapping]);
  assertEquals(merged.diagnostics, result.diagnostics);
  assertEquals(result.mapping.sourcePath, "jira.yaml");
  assertEquals(result.mapping.sources, ["jira.yaml"]);
  assertEquals(result.mapping.conflict, { default: "manual" });
  assertEquals(result.mapping.cache, { ttlMs: 900_000 });
  assertEquals(
    result.mapping.attributes.map(({ external, direction }) => [
      external,
      direction,
    ]),
    [["summary", "inbound"], ["title", "inbound"]],
  );
  assertEquals(result.diagnostics.map((diagnostic) => diagnostic.code), [
    "MSL-S007",
  ]);
});

Deno.test("parseMapping and a one-layer merge report a locked row before a valid row with the same name", () => {
  const yaml = JIRA_BASE + `attributes:
  - {markspec: Stale, drop: true}
  - {markspec: Title, external: summary, direction: outbound, locked: true}
  - {markspec: Title, external: title}
`;
  const result = parseMapping(yaml, "jira.yaml");
  const merged = mergeMappingLayers([[layer(yaml, "jira.yaml")]]);
  assertEquals(result.mapping, undefined);
  assertEquals(merged.mappings, []);
  assertEquals(merged.failedSystems, ["jira"]);
  assertEquals(merged.diagnostics, result.diagnostics);
  assertEquals(
    result.diagnostics.map(({ code, severity, location }) => [
      code,
      severity,
      location?.file,
    ]),
    [
      ["MSL-S007", "warning", "jira.yaml"],
      ["MSL-S002", "error", "jira.yaml"],
    ],
  );
  assert(result.diagnostics[0].message.includes("'Stale'"));
  assert(result.diagnostics[1].message.includes("'Title'"));
});

Deno.test("mergeMappingLayers validates every locked row in a group", () => {
  const base = layer(
    JIRA_BASE + `attributes:
  - {markspec: Title, external: summary, locked: true}
  - {markspec: Title, external: title, locked: true}
`,
    "base.yaml",
  );
  const overlay = layer(JIRA_LAYER + "direction: outbound\n", "overlay.yaml");
  const result = mergeMappingLayers([[base], [overlay]]);
  assertEquals(result.mappings, []);
  assertEquals(result.diagnostics.map(({ code }) => code), [
    "MSL-S002",
    "MSL-S002",
  ]);
});

Deno.test("mergeMappingLayers replaces row groups in place and appends new groups in file order", () => {
  const base = layer(
    JIRA_BASE + `attributes:
  - {markspec: Component, external: component}
  - {markspec: Title, external: summary, direction: bidirectional, locked: true}
  - {markspec: Obsolete, external: old}
  - {markspec: Labels, external: labels}
  - {markspec: Title, external: legacy_title}
`,
    "base.yaml",
  );
  const overlay = layer(
    JIRA_LAYER + `attributes:
  - {markspec: Status, external: state}
  - {markspec: Title, external: title}
  - {markspec: Obsolete, drop: true}
  - {markspec: Priority, external: priority}
  - {markspec: Title, external: short_title}
  - {markspec: Temporary, external: temporary}
`,
    "overlay.yaml",
  );
  const project = layer(
    JIRA_LAYER + "attributes: [{markspec: Temporary, drop: true}]\n",
    "project.yaml",
  );
  const result = mergeMappingLayers([[base], [overlay], [project]]);
  assertEquals(result.diagnostics, []);
  assertEquals(result.failedSystems, []);
  const [mapping] = result.mappings;
  assertEquals(mapping.attributes, [
    {
      markspec: "Component",
      external: "component",
      direction: "inbound",
      locked: false,
    },
    {
      markspec: "Title",
      external: "title",
      direction: "inbound",
      locked: false,
    },
    {
      markspec: "Title",
      external: "short_title",
      direction: "inbound",
      locked: false,
    },
    {
      markspec: "Labels",
      external: "labels",
      direction: "inbound",
      locked: false,
    },
    {
      markspec: "Status",
      external: "state",
      direction: "inbound",
      locked: false,
    },
    {
      markspec: "Priority",
      external: "priority",
      direction: "inbound",
      locked: false,
    },
  ]);
  assertEquals(mapping.sources, ["base.yaml", "overlay.yaml", "project.yaml"]);
  assertEquals(mapping.sourcePath, "project.yaml");
});

Deno.test("mergeMappingLayers appends same-layer rows when a drop removes their inherited group", () => {
  const base = layer(
    JIRA_BASE + `attributes:
  - {markspec: Title, external: summary}
  - {markspec: Labels, external: labels}
  - {markspec: Title, external: legacy_title}
`,
    "base.yaml",
  );
  const overlay = layer(
    JIRA_LAYER + `attributes:
  - {markspec: Status, external: state}
  - {markspec: Title, external: title}
  - {markspec: Title, drop: true}
  - {markspec: Title, external: short_title}
`,
    "overlay.yaml",
  );
  const result = mergeMappingLayers([[base], [overlay]]);
  assertEquals(result.diagnostics, []);
  assertEquals(result.mappings[0].attributes.map((row) => row.external), [
    "labels",
    "state",
    "title",
    "short_title",
  ]);
});

Deno.test("mergeMappingLayers warns about drops without inherited rows", () => {
  const base = layer(JIRA_BASE, "base.yaml");
  const overlay = layer(
    JIRA_LAYER + `attributes:
  - {markspec: New, external: new}
  - {markspec: New, drop: true}
`,
    "overlay.yaml",
  );
  const project = layer(
    JIRA_LAYER + "attributes: [{markspec: Stale, drop: true}]\n",
    "project.yaml",
  );
  const result = mergeMappingLayers([[base], [overlay], [project]]);
  assertEquals(result.failedSystems, []);
  assertEquals(result.mappings[0].attributes.map((row) => row.markspec), [
    "New",
  ]);
  assertEquals(
    result.diagnostics.map(({ code, severity, location, message }) => [
      code,
      severity,
      location?.file,
      message,
    ]),
    [
      [
        "MSL-S007",
        "warning",
        "overlay.yaml",
        "No inherited mapping row for 'New' to drop",
      ],
      [
        "MSL-S007",
        "warning",
        "project.yaml",
        "No inherited mapping row for 'Stale' to drop",
      ],
    ],
  );
});

Deno.test("mergeMappingLayers overrides top-level fields and defaults row direction after merging", () => {
  const base = layer(
    JIRA_BASE.replace("external-id-scheme: jira", "external-id-scheme: old") +
      `conflict: {default: remote-wins}
cache: {ttl: 1h}
attributes:
  - {markspec: Title, external: summary}
  - {markspec: Labels, external: labels, direction: bidirectional}
`,
    "base.yaml",
  );
  const overlay = layer(
    JIRA_LAYER + `direction: outbound
identity: {external-id-scheme: jira}
conflict: {default: local-wins}
attributes: [{markspec: Status, external: state}]
`,
    "overlay.yaml",
  );
  const project = layer(JIRA_LAYER + "cache: {ttl: 2h}\n", "project.yaml");
  for (
    const [groups, ttlMs] of [
      [[[base], [overlay]], 3_600_000],
      [[[base], [overlay], [project]], 7_200_000],
    ] as const
  ) {
    const result = mergeMappingLayers(groups);
    assertEquals(result.diagnostics, []);
    const [mapping] = result.mappings;
    assertEquals(mapping.direction, "outbound");
    assertEquals(mapping.identity, { externalIdScheme: "jira" });
    assertEquals(mapping.conflict, { default: "local-wins" });
    assertEquals(mapping.cache, { ttlMs });
    assertEquals(mapping.attributes.map((row) => row.direction), [
      "outbound",
      "bidirectional",
      "outbound",
    ]);
  }
});

Deno.test("mergeMappingLayers inherits settings through empty conflict and cache objects", () => {
  const base = layer(
    JIRA_BASE + "conflict: {default: remote-wins}\ncache: {ttl: 1h}\n",
    "base.yaml",
  );
  const overlay = layer(
    JIRA_LAYER + "conflict: {}\ncache: {}\n",
    "overlay.yaml",
  );
  const result = mergeMappingLayers([[base], [overlay]]);
  assertEquals(result.diagnostics, []);
  assertEquals(result.mappings[0].conflict, { default: "remote-wins" });
  assertEquals(result.mappings[0].cache, { ttlMs: 3_600_000 });
});

Deno.test("mergeMappingLayers requires direction and identity in the lowest layer", () => {
  for (
    const [yaml, missingField] of [
      [JIRA_LAYER + "identity: {external-id-scheme: jira}\n", "direction"],
      [JIRA_LAYER + "direction: inbound\n", "identity"],
    ]
  ) {
    const base = layer(yaml, "base.yaml");
    const standalone = parseMapping(yaml, "base.yaml");
    assertEquals(standalone.mapping, undefined);
    assertEquals(standalone.diagnostics[0]?.code, "MSL-S001");
    for (const overlayYaml of [JIRA_LAYER, JIRA_BASE]) {
      const result = mergeMappingLayers([[base], [
        layer(overlayYaml, "overlay.yaml"),
      ]]);
      assertEquals(result.mappings, []);
      assertEquals(result.failedSystems, ["jira"]);
      assertEquals(result.diagnostics.length, 1);
      assertEquals(result.diagnostics[0].code, "MSL-S001");
      assertEquals(result.diagnostics[0].location?.file, "overlay.yaml");
      assert(result.diagnostics[0].message.includes(missingField));
    }
  }
});

Deno.test("mergeMappingLayers reports merged S002 and S004 at the most specific file", () => {
  for (
    const [baseYaml, overlayYaml, projectYaml, code] of [
      [
        JIRA_BASE +
        "attributes: [{markspec: Title, external: summary, locked: true}]\n",
        JIRA_LAYER,
        JIRA_LAYER + "direction: outbound\n",
        "MSL-S002",
      ],
      [
        JIRA_BASE,
        JIRA_LAYER + "identity: {external-id-scheme: other}\n",
        JIRA_LAYER,
        "MSL-S004",
      ],
    ]
  ) {
    const result = mergeMappingLayers([
      [layer(baseYaml, "base.yaml")],
      [layer(overlayYaml, "overlay.yaml")],
      [layer(projectYaml, "project.yaml")],
    ]);
    assertEquals(result.mappings, []);
    assertEquals(result.failedSystems, ["jira"]);
    assertEquals(
      result.diagnostics.map(({ code, severity, location }) => [
        code,
        severity,
        location?.file,
      ]),
      [[code, "error", "project.yaml"]],
    );
  }
});

Deno.test("mergeMappingLayers validates locked rows only after overlays", () => {
  const base = layer(
    JIRA_BASE.replace("inbound", "outbound") +
      "attributes: [{markspec: Title, external: summary, locked: true}]\n",
    "base.yaml",
  );
  const overlay = layer(JIRA_BASE, "overlay.yaml");
  const result = mergeMappingLayers([[base], [overlay]]);
  assertEquals(result.diagnostics, []);
  assertEquals(result.mappings[0].attributes[0].direction, "inbound");
  assertEquals(result.mappings[0].attributes[0].locked, true);
});

for (
  const [yaml, code] of [
    [
      JIRA_LAYER +
      "attributes: [{markspec: Title, external: summary, locked: true, direction: outbound}]\n",
      "MSL-S002",
    ],
    [
      JIRA_LAYER + "identity: {external-id-scheme: other}\n",
      "MSL-S004",
    ],
  ]
) {
  Deno.test(`mergeMappingLayers reports explicit ${code} in an incomplete overlay`, () => {
    const result = mergeMappingLayers([[layer(yaml, "project.yaml")]], {
      deferIncomplete: true,
    });
    assertEquals(result.mappings, []);
    assertEquals(result.failedSystems, ["jira"]);
    assertEquals(
      result.diagnostics.map(({ code, severity, location }) => [
        code,
        severity,
        location?.file,
      ]),
      [[code, "error", "project.yaml"]],
    );
  });
}

Deno.test("mergeMappingLayers rejects a locked row inheriting the effective project outbound direction in an incomplete mapping", () => {
  const parent = layer(
    JIRA_LAYER + "direction: inbound\n" +
      "attributes: [{markspec: Title, external: summary, locked: true}]\n",
    "parent.yaml",
  );
  const overlay = layer(JIRA_LAYER + "direction: outbound\n", "project.yaml");
  const result = mergeMappingLayers([[parent], [overlay]], {
    deferIncomplete: true,
  });
  assertEquals(result.mappings, []);
  assertEquals(result.failedSystems, ["jira"]);
  assertEquals(
    result.diagnostics.map(({ code, severity, location }) => [
      code,
      severity,
      location?.file,
    ]),
    [["MSL-S002", "error", "project.yaml"]],
  );
});

Deno.test("mergeMappingLayers defers implicit row directions when no project layer supplies a direction", () => {
  const overlay = layer(
    JIRA_LAYER +
      "attributes: [{markspec: Title, external: summary, locked: true}]\n",
    "project.yaml",
  );
  const deferred = mergeMappingLayers([[overlay]], { deferIncomplete: true });
  assertEquals(deferred, { mappings: [], diagnostics: [], failedSystems: [] });

  const base = layer(JIRA_BASE.replace("inbound", "outbound"), "base.yaml");
  const merged = mergeMappingLayers([[base], [overlay]]);
  assertEquals(merged.diagnostics.map(({ code }) => code), ["MSL-S002"]);
});

Deno.test("mergeMappingLayers defers unmatched drops when the profile base is unavailable", () => {
  const overlay = layer(
    JIRA_LAYER + "attributes: [{markspec: Title, drop: true}]\n",
    "project.yaml",
  );
  const deferred = mergeMappingLayers([[overlay]], { deferIncomplete: true });
  assertEquals(deferred.diagnostics, []);

  const base = layer(JIRA_BASE, "base.yaml");
  const merged = mergeMappingLayers([[base], [overlay]]);
  assertEquals(merged.diagnostics.map(({ code }) => code), ["MSL-S007"]);
});

Deno.test("mergeMappingLayers checks only surviving explicit fields of an incomplete system", () => {
  const inherited = layer(
    JIRA_LAYER + "identity: {external-id-scheme: other}\n" +
      "attributes: [{markspec: Title, external: summary, locked: true, direction: outbound}]\n",
    "parent.yaml",
  );
  const overlay = layer(
    JIRA_LAYER + "identity: {external-id-scheme: jira}\n" +
      "attributes: [{markspec: Title, drop: true}]\n",
    "project.yaml",
  );
  const result = mergeMappingLayers([[inherited], [overlay]], {
    deferIncomplete: true,
  });
  assertEquals(result, { mappings: [], diagnostics: [], failedSystems: [] });
});

Deno.test("mergeMappingLayers rejects a duplicate system within a group and keeps other systems", () => {
  const result = mergeMappingLayers([
    [
      layer(JIRA_BASE, "first.yaml"),
      layer(JIRA_LAYER, "duplicate.yaml"),
      layer(JIRA_BASE.replaceAll("jira", "doors"), "doors.yaml"),
    ],
    [layer(JIRA_BASE, "overlay.yaml")],
  ]);
  assertEquals(result.mappings.map((mapping) => mapping.system), ["doors"]);
  assertEquals(result.failedSystems, ["jira"]);
  assertEquals(
    result.diagnostics.map(({ code, severity, location }) => [
      code,
      severity,
      location?.file,
    ]),
    [["MSL-S001", "error", "duplicate.yaml"]],
  );
});
