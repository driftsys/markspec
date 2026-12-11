/**
 * @module tests/e2e/lint_sentence_abbrev_test
 *
 * Blackbox E2E tests for the profile `prose.lexicons.sentence-abbrev` list
 * (#1176): an abbreviation in the list does not end a sentence, so two
 * `shall` clauses around it are one sentence and MSL-Q200 fires.
 */

import { assertEquals } from "@std/assert";
import { markspec } from "./helpers.ts";

/** A project whose local profile `sentence-abbrev` list is `[abbrevs]`. */
function abbrevProject(abbrevs: string): Record<string, string> {
  return {
    "project.yaml": "name: test-project\nversion: 0.0.1\n",
    ".markspec.yaml": "profiles:\n  - ./profiles/p\n",
    "profiles/p/markspec.yaml": `id: "@acme/abbrev"
version: 0.1.0
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:03d}"
  prose:
    lexicons:
      sentence-abbrev: [${abbrevs}]
`,
    "req.md": `- [REQ-001] Fault logging

  The ECU shall log the fault per Std. The ECU shall report the fault.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
  };
}

function hasQ200(stdout: string): boolean {
  const parsed = JSON.parse(stdout) as { diagnostics: Array<{ code: string }> };
  return parsed.diagnostics.some((d) => d.code === "MSL-Q200");
}

Deno.test("lint: a period not in the sentence-abbrev lists ends the sentence (#1176)", async () => {
  const { stdout, stderr } = await markspec(
    ["lint", "--format", "json", "req.md"],
    { files: abbrevProject("Cf.") },
  );
  assertEquals(hasQ200(stdout), false, stderr);
});

Deno.test("lint: a profile sentence-abbrev does not end the sentence (#1176)", async () => {
  const { stdout, stderr } = await markspec(
    ["lint", "--format", "json", "req.md"],
    { files: abbrevProject("Cf., Std.") },
  );
  assertEquals(hasQ200(stdout), true, stderr);
});

Deno.test("check: a profile sentence-abbrev does not end the sentence (#1176)", async () => {
  const { stdout, stderr } = await markspec(
    ["check", "--format", "json"],
    { files: abbrevProject("Std.") },
  );
  assertEquals(stdout.includes("MSL-Q200"), true, stdout + stderr);
});

Deno.test("check: a period not in the sentence-abbrev lists ends the sentence (#1176)", async () => {
  const { stdout, stderr } = await markspec(
    ["check", "--format", "json"],
    { files: abbrevProject("Cf.") },
  );
  assertEquals(stdout.includes("MSL-Q200"), false, stdout + stderr);
});
