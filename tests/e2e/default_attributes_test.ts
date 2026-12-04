/**
 * @module tests/e2e/default_attributes_test
 *
 * CLI acceptance tests for effective attributes and their provenance.
 */

import {
  assertEquals,
  assertNotMatch,
  assertStringIncludes,
} from "@std/assert";
import { join } from "@std/path";
import { ulid } from "@std/ulid";
import { parse as parseYaml } from "@std/yaml";
import { markspec, markspecInDir, markspecPersist } from "./helpers.ts";

const PROFILE = `id: "@test/defaults"
version: 1.0.0
markspec-schema: "1"
profile:
  labels:
    test-labels:
      kind: set
      values: {base: null, shared: null, project: null, document: null, entry: null, extra: null}
  attributes:
    - name: Status
      type: enum
      values: [draft, ready, reviewed, approved]
      default: draft
    - name: Labels
      type: tag-list
      default: [base, shared]
      cardinality: 0..5
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      required: [Status, Priority]
      attributes:
        - name: Priority
          type: integer
          cardinality: 1..1
      traceability:
        Allocated-to:
          target: [software-component, hardware-component]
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

const CONFIG = "default-profile: false\nprofiles: [./profile]\n";
const BASE = {
  "project.yaml": "name: defaults\nversion: 0.1.0\n",
  ".markspec.yaml": CONFIG,
  "profile/markspec.yaml": PROFILE,
};

const PROJECT_DEFAULTS = CONFIG + `default-attributes:
  Status: ready
  Priority: "1"
  Labels: [project, shared]
  Allocated-to: SWC-0001
`;

const ENTRIES = {
  "docs/requirements.md": `---
labels: [document, shared]
default-attributes:
  Status: reviewed
---

- [REQ-0001] Inherited allocation

  The system shall record each command.
`,
  "overrides.md": `---
labels: [document, shared]
default-attributes:
  Status: reviewed
  Discipline: software
---

- [REQ-0002] Authored allocation

  The system shall report the actuator position.

      Status: approved
      Labels: entry, shared
      Allocated-to: HWC-0001

- [TST-0001] Test without an allocation rule

  This test checks the command log.
`,
  "components.md": `- [SWC-0001] Software component

  This component processes commands.

- [HWC-0001] Hardware component

  This component moves the actuator.
`,
};

function attributes(
  entry: { rawAttributes: { key: string; value: string }[] },
  key: string,
) {
  return entry.rawAttributes.filter((attr) => attr.key === key).map((attr) =>
    attr.value
  );
}

Deno.test("defaults CLI: inherited and authored display IDs generate allocation inverses", async () => {
  const componentId = ulid();
  const inheritedId = ulid();
  const authoredId = ulid();
  const compiled = await markspec(["compile", "--format", "json", "doc.md"], {
    ...BASE,
    ".markspec.yaml": CONFIG +
      "default-attributes:\n  Allocated-to: SWC-0001\n",
    "profile/markspec.yaml": `id: "@test/allocation-inverses"
version: 1.0.0
markspec-schema: "1"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      attributes:
        - name: Allocated-to
          type: id-list
          inverse:
            name: Allocated
            category: software-component
      traceability:
        Allocated-to:
          target: [software-component]
    software-component:
      extends: SoftwareComponent
      display-id-pattern: "SWC-{n:04d}"
`,
    "doc.md": `- [SWC-0001] Software component

  This component processes commands.

      Id: ${componentId}

- [REQ-0001] Inherited allocation

  The system shall record each command.

      Id: ${inheritedId}

- [REQ-0002] Authored allocation

  The system shall report the actuator position.

      Id: ${authoredId}
      Allocated-to: SWC-0001
`,
  });
  assertEquals(compiled.code, 0, compiled.stderr);
  const { entries, links, diagnostics } = JSON.parse(compiled.stdout);
  assertEquals(diagnostics, []);
  assertEquals(entries["REQ-0001"].typedAttributes["Allocated-to"], [
    "SWC-0001",
  ]);
  assertEquals(entries["REQ-0002"].typedAttributes["Allocated-to"], [
    "SWC-0001",
  ]);
  assertEquals(entries["SWC-0001"].typedAttributes.Allocated, [
    inheritedId,
    authoredId,
  ]);
  assertEquals(
    links.filter((link: { origin?: string }) => link.origin === "generated")
      .map(({ from, to, kind }: { from: string; to: string; kind: string }) => [
        from,
        to,
        kind,
      ]),
    [
      ["SWC-0001", "REQ-0001", "allocated-to"],
      ["SWC-0001", "REQ-0002", "allocated-to"],
    ],
  );
});

Deno.test("defaults CLI: precedence, effective allocations and provenance agree across commands", async () => {
  const fmt = await markspecPersist(["fmt"], { ...BASE, ...ENTRIES });
  try {
    assertEquals(fmt.code, 0, fmt.stderr);
    const paths = Object.keys(ENTRIES);
    const command = (args: string[]) => markspecInDir(fmt.dir, args);
    const configPath = join(fmt.dir, ".markspec.yaml");
    const profile = await command([
      "compile",
      "--format",
      "json",
      "components.md",
    ]);
    assertEquals(profile.code, 0, profile.stderr);
    assertEquals(
      attributes(JSON.parse(profile.stdout).entries["SWC-0001"], "Status"),
      ["draft"],
    );

    const before = await Promise.all(
      paths.map((path) => Deno.readTextFile(join(fmt.dir, path))),
    );
    await Deno.writeTextFile(configPath, PROJECT_DEFAULTS);

    const doctor = await command(["doctor", "--format", "json"]);
    assertEquals(doctor.code, 0, doctor.stderr);
    assertNotMatch(doctor.stderr, /MSL-L006/);

    const fullCheck = await command(["check", "--format", "json"]);
    assertNotMatch(fullCheck.stdout + fullCheck.stderr, /MSL-T02[89]/);
    const localCheck = await command([
      "check",
      "--format",
      "json",
      "docs/requirements.md",
    ]);
    for (const check of [fullCheck, localCheck]) {
      // Priority is required and supplied only by the project default.
      assertEquals(check.code, 0, check.stdout + check.stderr);
      assertEquals(JSON.parse(check.stdout), []);
    }

    const compiled = await command(["compile", "--format", "json", ...paths]);
    assertEquals(compiled.code, 0, compiled.stderr);
    const { entries, links, diagnostics } = JSON.parse(compiled.stdout);
    assertEquals(diagnostics, []);
    const inherited = entries["REQ-0001"];
    const own = entries["REQ-0002"];
    const target = entries["SWC-0001"];
    const test = entries["TST-0001"];
    assertEquals([target, inherited, own].map((e) => attributes(e, "Status")), [
      ["ready"],
      ["reviewed"],
      ["approved"],
    ]);
    assertEquals(inherited.typedAttributes.Labels, [
      "base",
      "shared",
      "project",
      "document",
    ]);
    assertEquals(own.typedAttributes.Labels, [
      "base",
      "shared",
      "project",
      "document",
      "entry",
    ]);
    assertEquals(
      [inherited, own, target, test].map((e) => attributes(e, "Allocated-to")),
      [
        ["SWC-0001"],
        ["HWC-0001"],
        [],
        [],
      ],
    );
    assertEquals(own.derivedDiscipline, "hardware");
    assertEquals([inherited, test].map((e) => e.derivedDiscipline), [
      "software",
      "software",
    ]);
    assertEquals(attributes(test, "Discipline"), []);

    const source = inherited.inheritedAttributes.find((a: { key: string }) =>
      a.key === "Allocated-to"
    );
    assertEquals(source.key, "Allocated-to");
    assertEquals(source.values, ["SWC-0001"]);
    assertEquals(source.source.kind, "config");
    assertEquals(source.source.file, ".markspec.yaml");
    assertEquals(links.map((link: { inherited?: unknown }) => link.inherited), [
      source.source,
      undefined,
    ]);

    for (const format of ["json", "yaml"]) {
      const exported = await command(["export", format, ...paths]);
      assertEquals(exported.code, 0, exported.stderr);
      const output = format === "json"
        ? JSON.parse(exported.stdout)
        : parseYaml(exported.stdout);
      assertEquals(
        output.entries["REQ-0001"].inheritedAttributes,
        inherited.inheritedAttributes,
      );
      assertEquals(
        output.entries["REQ-0002"].typedAttributes,
        own.typedAttributes,
      );
      assertEquals(output.links, links);
      assertEquals(output.links[0].inherited.file, ".markspec.yaml");
      assertEquals(
        output.entries["REQ-0001"].inheritedAttributes.find(
          (attribute: { source: { kind: string } }) =>
            attribute.source.kind === "profile",
        ).source.file,
        "profile/markspec.yaml",
      );
      assertEquals(
        output.entries["REQ-0001"].inheritedAttributes.find(
          (attribute: { key: string }) => attribute.key === "Status",
        ).source.file,
        "docs/requirements.md",
      );
    }

    const report = await command([
      "report",
      "traceability",
      "--format",
      "json",
      "--label",
      "document",
      ...paths,
    ]);
    assertEquals(report.code, 0, report.stderr);
    assertEquals(
      JSON.parse(report.stdout).map(
        ({ id, allocatedTo }: { id: string; allocatedTo: string }) => [
          id,
          allocatedTo,
        ],
      ),
      [
        ["REQ-0001", "SWC-0001 (inherited from .markspec.yaml)"],
        ["REQ-0002", "HWC-0001"],
        ["TST-0001", ""],
      ],
    );

    const shown = await command(["show", "REQ-0001", ...paths]);
    assertEquals(shown.code, 0, shown.stderr);
    assertStringIncludes(
      shown.stdout,
      "Allocated-to: SWC-0001 (from .markspec.yaml)",
    );
    assertStringIncludes(shown.stdout, "Status: reviewed (from front matter)");
    assertStringIncludes(
      shown.stdout,
      "Labels: base (from profile @test/defaults)",
    );

    const repeatedFmt = await command(["fmt"]);
    assertEquals(repeatedFmt.code, 0, repeatedFmt.stderr);
    assertEquals(
      await Promise.all(
        paths.map((path) => Deno.readTextFile(join(fmt.dir, path))),
      ),
      before,
    );

    await Deno.writeTextFile(
      configPath,
      PROJECT_DEFAULTS.replace(
        "Allocated-to: SWC-0001",
        "Allocated-to: HWC-0001",
      ),
    );
    const changed = await command(["compile", "--format", "json", ...paths]);
    assertEquals(changed.code, 0, changed.stderr);
    const changedEntry = JSON.parse(changed.stdout).entries["REQ-0001"];
    assertEquals(attributes(changedEntry, "Allocated-to"), ["HWC-0001"]);
    assertEquals(changedEntry.derivedDiscipline, "hardware");
  } finally {
    await Deno.remove(fmt.dir, { recursive: true });
  }
});

Deno.test("defaults CLI: bare check accepts an inherited rationale for a prose suppression", async () => {
  const fmt = await markspecPersist(["fmt"], {
    ...BASE,
    "req.md": `- [REQ-0001] Command processing

  The system shall use some processing mechanism.

      Priority: 1
      Markspec-disable: MSL-Q302
`,
  });
  try {
    assertEquals(fmt.code, 0, fmt.stderr);
    const check = () => markspecInDir(fmt.dir, ["check", "--format", "json"]);
    const without = await check();
    assertStringIncludes(without.stdout, "MSL-Q900");
    assertStringIncludes(without.stdout, "MSL-Q302");

    await Deno.writeTextFile(
      join(fmt.dir, ".markspec.yaml"),
      CONFIG + "default-attributes:\n  Rationale: Reviewed and accepted.\n",
    );
    const withDefault = await check();
    assertEquals(withDefault.code, 0, withDefault.stdout + withDefault.stderr);
    assertNotMatch(withDefault.stdout, /MSL-Q(?:302|900|902)/);
  } finally {
    await Deno.remove(fmt.dir, { recursive: true });
  }
});

Deno.test("defaults CLI: a Discipline default leaves other missing required attributes as errors", async () => {
  const result = await markspec(["check", "--format", "json", "req.md"], {
    ...BASE,
    ".markspec.yaml": CONFIG + "default-attributes:\n  Discipline: software\n",
    "profile/markspec.yaml": PROFILE.replace(
      "required: [Status, Priority]",
      "required: [Status, Priority, Discipline]",
    ),
    "req.md": `- [REQ-0001] Command logging

  The system shall record each command.

      Id: ${ulid()}
`,
  });
  assertEquals(result.code, 1, result.stdout + result.stderr);
  const diagnostics = JSON.parse(result.stdout);
  assertEquals(diagnostics.length, 1, result.stdout);
  assertEquals(diagnostics[0].code, "MSL-A001");
  assertStringIncludes(diagnostics[0].message, "'Priority'");
});

Deno.test("defaults CLI: export from a subfolder uses project-relative provenance paths", async () => {
  const result = await markspec(["export", "json", "x.md"], {
    cwd: "sub",
    files: {
      ...BASE,
      ".markspec.yaml": "default-profile: false\ndefault-attributes:\n" +
        "  Rationale: Reviewed and accepted.\n",
      "sub/x.md": `---
labels: [document]
---

- [REQ_0001] Command logging

  The system shall record each command.

      Id: ${ulid()}
`,
    },
  });
  assertEquals(result.code, 0, result.stderr);
  const { entries } = JSON.parse(result.stdout);
  assertEquals(entries.REQ_0001.inheritedAttributes, [
    {
      key: "Rationale",
      values: ["Reviewed and accepted."],
      source: { kind: "config", file: ".markspec.yaml" },
    },
    {
      key: "Labels",
      values: ["document"],
      source: { kind: "front-matter", file: "sub/x.md" },
    },
  ]);
});

Deno.test("defaults CLI: source diagnostics are reported once and invalid values are skipped", async () => {
  const fmt = await markspecPersist(["fmt"], {
    ...BASE,
    "req.md": `---
default-attributes:
  Status: rejected
---

- [REQ-0001] First requirement

  The system shall record each command.

- [REQ-0002] Second requirement

  The system shall report the actuator position.
`,
  });
  try {
    assertEquals(fmt.code, 0, fmt.stderr);
    await Deno.writeTextFile(
      join(fmt.dir, ".markspec.yaml"),
      CONFIG + `default-attributes:
  Priority: "1"
  Allocated-to: SWC-9999
  Id: forbidden
  Unknown: ignored
  Reference-document: manual.md
  Labels: unknown-label
`,
    );
    const command = (args: string[]) => markspecInDir(fmt.dir, args);
    const expected = [
      ["MSL-A060", "error", ".markspec.yaml"],
      ["MSL-A061", "error", ".markspec.yaml"],
      ["MSL-A062", "error", "req.md"],
      ["MSL-A063", "warning", ".markspec.yaml"],
      ["MSL-A064", "warning", ".markspec.yaml"],
      ["MSL-L006", "warning", ".markspec.yaml"],
    ];
    const summarize = (
      diagnostics: {
        code: string;
        severity: string;
        location: { file: string; line: number };
      }[],
    ) =>
      diagnostics.map(({ code, severity, location }) => {
        assertEquals(location.line, 1, code);
        return [code, severity, location.file.split(/[/\\]/).at(-1)];
      }).sort();
    const check = await command(["check", "--format", "json"]);
    assertEquals(check.code, 1, check.stdout + check.stderr);
    assertEquals(summarize(JSON.parse(check.stdout)), expected);
    const local = await command(["check", "--format", "json", "req.md"]);
    assertEquals(local.code, 1, local.stdout + local.stderr);
    assertEquals(summarize(JSON.parse(local.stdout)), expected.slice(0, -1));

    const compiled = await command(["compile", "--format", "json", "req.md"]);
    const output = JSON.parse(compiled.stdout);
    assertEquals(summarize(output.diagnostics), expected);
    for (const id of ["REQ-0001", "REQ-0002"]) {
      const entry = output.entries[id];
      assertEquals(attributes(entry, "Status"), ["draft"]);
      assertEquals(attributes(entry, "Allocated-to"), []);
      assertEquals(attributes(entry, "Unknown"), []);
      assertEquals(entry.typedAttributes.Labels, ["base", "shared"]);
      assertEquals(attributes(entry, "Reference-document"), []);
      assertEquals(attributes(entry, "Id"), [entry.id]);
    }
  } finally {
    await Deno.remove(fmt.dir, { recursive: true });
  }
});

Deno.test("defaults CLI: file-local check applies a required default after trimming a whitespace-only typed value", async () => {
  // The legacy backslash keeps the whitespace-only value in the parsed trailer.
  const checked = await markspec(["check", "--format", "json", "req.md"], {
    ...BASE,
    "req.md": `---
default-attributes:
  Priority: "3"
---

- [REQ-0001] A requirement

  The system shall record each command.

      Id: ${ulid()}
      Priority: \u00a0\\
`,
  });
  assertEquals(
    JSON.parse(checked.stdout).map((d: { code: string }) => d.code),
    ["MSL-DEPRECATED-ATTR-001"],
  );
});

Deno.test("defaults CLI: merged cardinality and a changed profile are validated", async () => {
  const fmt = await markspecPersist(["fmt"], {
    ...BASE,
    ".markspec.yaml": PROJECT_DEFAULTS,
    ...ENTRIES,
    "overrides.md": ENTRIES["overrides.md"].replace(
      "Labels: entry, shared",
      "Labels: entry, extra, shared",
    ),
  });
  try {
    assertEquals(fmt.code, 0, fmt.stderr);
    const check = () => markspecInDir(fmt.dir, ["check", "--format", "json"]);
    const merged = await check();
    assertEquals(merged.code, 1, merged.stdout + merged.stderr);
    const [diagnostic] = JSON.parse(merged.stdout);
    assertEquals(diagnostic.code, "MSL-A002");
    assertStringIncludes(diagnostic.message, "REQ-0002");
    assertStringIncludes(diagnostic.message, "Labels");

    await Deno.writeTextFile(
      join(fmt.dir, "profile", "markspec.yaml"),
      PROFILE.replace("draft, ready, reviewed, approved", "draft, approved"),
    );
    const edited = await check();
    assertEquals(edited.code, 1, edited.stdout + edited.stderr);
    const invalid = JSON.parse(edited.stdout).filter(
      (d: { code: string }) => d.code === "MSL-A062",
    );
    assertEquals(
      invalid.map((d: { location: { file: string; line: number } }) => [
        d.location.file.split(/[/\\]/).at(-1),
        d.location.line,
      ]).sort(),
      [[".markspec.yaml", 1], ["overrides.md", 1], ["requirements.md", 1]],
    );
  } finally {
    await Deno.remove(fmt.dir, { recursive: true });
  }
});

Deno.test("defaults CLI: insert allocates an ID without reporting invalid defaults", async () => {
  const inserted = await markspec([
    "insert",
    "--print",
    "requirement",
    "req.md",
  ], {
    ...BASE,
    ".markspec.yaml": CONFIG + "default-attributes:\n  Unknown: ignored\n",
    "req.md": `---
labels: [document]
default-attributes:
  Labels: [shared]
  Another-unknown: ignored
---

- [REQ-0001] Existing requirement

  The system shall record each command.

      Id: ${ulid()}
      Priority: 1
`,
  });
  assertEquals(inserted.code, 0, inserted.stderr);
  assertStringIncludes(inserted.stdout, "[REQ-0002]");
  assertNotMatch(inserted.stderr, /MSL-A06[15]/);
});

Deno.test("defaults CLI: a list cannot supply the single-value Discipline default", async () => {
  for (
    const [file, projectDefaults, frontMatter] of [
      [".markspec.yaml", "default-attributes:\n  Discipline: [software]\n", ""],
      [
        "req.md",
        "",
        "---\ndefault-attributes:\n  Discipline: [software]\n---\n\n",
      ],
    ]
  ) {
    const compiled = await markspec(["compile", "--format", "json", "req.md"], {
      "project.yaml": BASE["project.yaml"],
      ".markspec.yaml": "default-profile: false\n" + projectDefaults,
      "req.md": frontMatter + `- [REQ_0001] Requirement

  The system shall record each command.

      Id: ${ulid()}
`,
    });
    const output = JSON.parse(compiled.stdout);
    assertEquals(output.entries.REQ_0001.derivedDiscipline, "system");
    assertEquals(output.entries.REQ_0001.inheritedAttributes, undefined);
    assertEquals(
      output.diagnostics.filter((d: { code: string }) => d.code === "MSL-A062")
        .map((d: { location: { file: string; line: number } }) => [
          d.location.file.split(/[/\\]/).at(-1),
          d.location.line,
        ]),
      [[file, 1]],
    );
  }
});
