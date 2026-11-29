/**
 * @module tests/e2e/no_types_hint_test
 *
 * E2E tests for the error that `next-id`, `insert`, and `create` print when
 * the active profile declares no entry types (#1076).
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { markspec } from "./helpers.ts";

const BARE_FILES = {
  "project.yaml": "name: bare\nversion: 0.1.0\n",
  ".markspec.yaml": "profiles: []\n",
  "docs/req.md": "# Empty\n",
};

const COMMANDS: Record<string, string[]> = {
  "next-id": ["next-id", "requirement", "docs/req.md"],
  "insert": ["insert", "requirement", "docs/req.md"],
  "create": ["create", "requirement", "docs/req.md"],
};

for (const [name, args] of Object.entries(COMMANDS)) {
  Deno.test(`${name}: profile without types explains how to declare one`, async () => {
    const { code, stderr } = await markspec(args, BARE_FILES);
    assertEquals(code, 1);
    assertStringIncludes(stderr, "type 'requirement' is not declared");
    assertStringIncludes(stderr, "declares no entry types");
    assertStringIncludes(stderr, "@markspec/profile-default");
    assertStringIncludes(stderr, "RFC 2119 baseline");
    assertStringIncludes(stderr, "display-id-pattern");
    assertStringIncludes(stderr, "profiles:");
    assertStringIncludes(
      stderr,
      "driftsys.github.io/markspec/guide/profiles.html#declare-a-type-for-insert-create-and-next-id",
    );
  });
}

Deno.test("insert: profile with types keeps the short message", async () => {
  const { code, stderr } = await markspec(
    ["insert", "no-such-type", "docs/req.md"],
    {
      "project.yaml": "name: typed\nversion: 0.1.0\n",
      ".markspec.yaml": "profiles:\n  - ./profile\n",
      "profile/markspec.yaml": `id: "@local/project"
version: 0.1.0
markspec-schema: "1"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`,
      "docs/req.md": "# Empty\n",
    },
  );
  assertEquals(code, 1);
  assertStringIncludes(stderr, "type 'no-such-type' is not declared");
  assertEquals(stderr.includes("declares no entry types"), false);
});

Deno.test("insert: local profile without types omits the baseline sentence", async () => {
  const { code, stderr } = await markspec(
    ["insert", "requirement", "docs/req.md"],
    {
      "project.yaml": "name: empty\nversion: 0.1.0\n",
      ".markspec.yaml": "profiles:\n  - ./profile\n",
      "profile/markspec.yaml": `id: "@local/empty"
version: 0.1.0
markspec-schema: "1"
profile:
  types: {}
`,
      "docs/req.md": "# Empty\n",
    },
  );
  assertEquals(code, 1);
  assertStringIncludes(stderr, "@local/empty@0.1.0 declares no entry types");
  assertEquals(stderr.includes("RFC 2119"), false);
});
