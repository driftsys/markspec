import { assertEquals, assertMatch, assertNotMatch } from "@std/assert";
import { markspec } from "./helpers.ts";

const PROFILE = `id: "@test/entry-labels"
version: 1.0.0
markspec-schema: "1"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`;

const BASE = {
  "project.yaml": "name: entry-labels\nversion: 0.1.0\n",
  ".markspec.yaml": "default-profile: false\nprofiles: [./profile]\n",
  "profile/markspec.yaml": PROFILE + "  labels: [safety]\n",
};

function requirement(label: string): string {
  return `- [REQ-0001] Record commands

  The system shall record each command.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Labels: ${label}
`;
}

Deno.test("check: an unknown Markdown label warns at its trailer and exits 2", async () => {
  const { code, stderr } = await markspec(["check", "requirements.md"], {
    ...BASE,
    "requirements.md": requirement("unknown"),
  });
  assertEquals(code, 2, stderr);
  assertMatch(
    stderr,
    /warning\[MSL-A063\]: .*\brequirements\.md:6 label 'unknown' is not declared in the profile/,
  );
});

Deno.test("check: a declared entry label passes", async () => {
  const { code, stderr } = await markspec(["check", "requirements.md"], {
    ...BASE,
    "requirements.md": requirement("safety"),
  });
  assertEquals(code, 0, stderr);
  assertNotMatch(stderr, /MSL-A063/);
});

Deno.test("check: a profile without a label vocabulary accepts an entry label", async () => {
  const { code, stderr } = await markspec(["check", "requirements.md"], {
    ...BASE,
    "profile/markspec.yaml": PROFILE,
    "requirements.md": requirement("unknown"),
  });
  assertEquals(code, 0, stderr);
  assertNotMatch(stderr, /MSL-A063/);
});

Deno.test("check: an unknown label in a Rust doc comment warns at its trailer", async () => {
  const { code, stderr } = await markspec(["check", "lib.rs"], {
    files: {
      ...BASE,
      "lib.rs": `/// [REQ-0001] Record commands
///
/// The system shall record each command.
///
///     Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
///     Labels: unknown
fn record_command() {}
`,
    },
    permissions: ["--allow-env", "--allow-ffi"],
  });
  assertEquals(code, 2, stderr);
  assertMatch(
    stderr,
    /warning\[MSL-A063\]: .*\blib\.rs:6 label 'unknown' is not declared in the profile/,
  );
});

Deno.test("check: an unknown label in a .feature header warns at its trailer", async () => {
  const { code, stderr } = await markspec(["check", "commands.feature"], {
    ...BASE,
    "commands.feature": `# [REQ-0001] Record commands
#
# The system shall record each command.
#
# Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
# Labels: unknown
Feature: Command recording

  Scenario: Record a command
    When the system receives a command
    Then the system records the command
`,
  });
  assertEquals(code, 2, stderr);
  assertMatch(
    stderr,
    /warning\[MSL-A063\]: .*\bcommands\.feature:6 label 'unknown' is not declared in the profile/,
  );
});
