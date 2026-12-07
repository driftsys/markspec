import {
  assertEquals,
  assertExists,
  assertNotMatch,
  assertStringIncludes,
} from "@std/assert";
import { join } from "@std/path";
import { markspec } from "./helpers.ts";

const CONFIG = "default-profile: false\nprofiles: [./profile]\n";
const REQUIREMENTS_PATH = join("docs", "requirements.md");
const REQUIREMENT = `- [REQ-0001] Command log

  The system shall record each command.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
const BASE = {
  "project.yaml": "name: defaults\nversion: 0.1.0\n",
  ".markspec.yaml": CONFIG,
  "profile/markspec.yaml": `id: "@test/defaults"
version: 1.0.0
markspec-schema: "1"
profile:
  attributes:
    - name: Status
      type: enum
      values: [draft, ready]
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      traceability:
        Allocated-to:
          target: [software-component]
        Satisfies:
          target: [requirement]
    software-component:
      extends: SoftwareComponent
      display-id-pattern: "SWC-{n:04d}"
`,
  "docs/requirements.md": REQUIREMENT,
};
const INVALID_FRONT_MATTER = {
  ...BASE,
  "docs/requirements.md": `---
default-attributes:
  Status: rejected
---

${REQUIREMENT}`,
};

Deno.test("doctor: invalid front-matter default exits 2", async () => {
  const { code, stderr } = await markspec(["doctor"], {
    files: INVALID_FRONT_MATTER,
    cwd: "docs",
  });
  assertEquals(code, 2, stderr);
  assertStringIncludes(stderr, "Default attributes: 1 issue(s)");
  assertStringIncludes(
    stderr,
    `  error[MSL-A062]: ${REQUIREMENTS_PATH}: default 'Status':`,
  );
  assertEquals(stderr.match(/MSL-A062/g)?.length, 1);
});

Deno.test("doctor: unresolved default allocation exits 2", async () => {
  const { code, stderr } = await markspec(["doctor"], {
    ...BASE,
    ".markspec.yaml": CONFIG + `default-attributes:
  Allocated-to: SWC-9999
`,
  });
  assertEquals(code, 2, stderr);
  assertStringIncludes(stderr, "Default attributes: 1 issue(s)");
  assertStringIncludes(
    stderr,
    "  warning[MSL-L006]: .markspec.yaml: default 'Allocated-to': target 'SWC-9999'",
  );
});

Deno.test("doctor: clean project reports defaults and counts entries", async () => {
  const { code, stderr } = await markspec(["doctor"], BASE);
  assertEquals(code, 0, stderr);
  assertStringIncludes(stderr, "Default attributes: ok");
  assertStringIncludes(stderr, "Entries by discipline: system: 1");
});

Deno.test("doctor: a lockfile issue leaves the default issue count at zero", async () => {
  const files = {
    ...BASE,
    "markspec.lock": "this is not valid toml {{{",
  };
  const report = await markspec(["doctor"], files);
  assertEquals(report.code, 2, report.stderr);
  assertStringIncludes(report.stderr, "Default attributes: ok");
  assertStringIncludes(report.stderr, "warning[MSL-L301]");

  const json = await markspec(["doctor", "--format", "json"], files);
  assertEquals(json.code, 2, json.stderr);
  const output = JSON.parse(json.stdout);
  assertEquals(output.defaults.issues, 0);
  assertEquals(output.diagnostics.length, 1);
  assertEquals(output.diagnostics[0].code, "MSL-L301");
});

Deno.test("doctor: skips a nested project's defaults without a warning", async () => {
  const files = {
    ...BASE,
    "nested/project.yaml": "name: nested\nversion: 0.1.0\n",
    "nested/.markspec.yaml": "default-profile: false\n",
    "nested/requirements.md": `---
default-attributes:
  Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
---

${REQUIREMENT}`,
  };
  const nested = await markspec(["doctor"], { files, cwd: "nested" });
  assertEquals(nested.code, 2, nested.stderr);
  assertStringIncludes(nested.stderr, "error[MSL-A060]");

  const { code, stderr } = await markspec(["doctor"], files);
  assertEquals(code, 0, stderr);
  assertStringIncludes(stderr, "Default attributes: ok");
  assertNotMatch(
    stderr,
    /MSL-A060|warning: skipped the files of the nested project/,
  );

  const compiled = await markspec(["compile", "."], files);
  assertStringIncludes(
    compiled.stderr,
    "warning: skipped the files of the nested project",
  );
});

Deno.test("doctor: invalid nested project configuration exits 1 before the report", async () => {
  const files = {
    ...BASE,
    "nested/project.yaml": "name: nested\nversion: 0.1.0\n",
    "nested/.markspec.yaml": "exclude: 42\n",
    "nested/requirements.md": REQUIREMENT,
  };
  const { code, stdout, stderr } = await markspec(["doctor"], files);
  assertEquals(code, 1, stderr);
  assertEquals(stdout, "");
  assertStringIncludes(
    stderr,
    "error: .markspec.yaml: 'exclude' expected array, got number",
  );
  assertNotMatch(stderr, /Default attributes:/);
});

Deno.test("doctor: JSON includes default issues and their source", async () => {
  const { code, stdout, stderr } = await markspec(
    ["doctor", "--format", "json"],
    INVALID_FRONT_MATTER,
  );
  assertEquals(code, 2, stderr);
  const output = JSON.parse(stdout);
  assertEquals(output.defaults, { issues: 1 });
  assertEquals(output.diagnostics.length, 1);
  const [issue] = output.diagnostics;
  assertExists(issue);
  assertEquals(issue.severity, "error");
  assertEquals(issue.code, "MSL-A062");
  assertStringIncludes(
    issue.message,
    `${REQUIREMENTS_PATH}: default 'Status':`,
  );
  assertNotMatch(stderr, /MSL-A062/);
});

Deno.test("doctor: authored trace issue stays in check", async () => {
  const files = {
    ...BASE,
    "docs/requirements.md": REQUIREMENT + "      Satisfies: REQ-9999\n",
  };
  const check = await markspec(["check"], files);
  assertStringIncludes(check.stderr, "MSL-L006");
  assertStringIncludes(check.stderr, "REQ-9999");

  const { code, stderr } = await markspec(["doctor"], files);
  assertEquals(code, 0, stderr);
  assertStringIncludes(stderr, "Default attributes: ok");
  assertNotMatch(stderr, /MSL-L006|REQ-9999/);
});

Deno.test("doctor: front matter with both label sources exits 2", async () => {
  const { code, stderr } = await markspec(["doctor"], {
    files: {
      ...BASE,
      "docs/requirements.md": `---
labels: [document]
default-attributes:
  Labels: [base]
---

${REQUIREMENT}`,
    },
  });
  assertEquals(code, 2, stderr);
  assertStringIncludes(stderr, "Default attributes: 1 issue(s)");
  assertStringIncludes(stderr, `error[MSL-A065]: ${REQUIREMENTS_PATH}:`);
});
