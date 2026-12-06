/**
 * @module tests/e2e/create_test
 *
 * E2E tests for `markspec create <type> <paths...>` — scaffolds a
 * new entry block on stdout, using the active profile's
 * display-id-pattern and the next available number.
 */

import {
  assertEquals,
  assertNotMatch,
  assertStringIncludes,
} from "@std/assert";
import { markspec } from "./helpers.ts";

const PROJECT_YAML = `name: phase5-e2e\nversion: 0.1.0\n`;

const PROFILE_YAML = `id: "@velnora/phase5-typed"
version: 0.1.0
markspec-schema: "1"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`;

const BASE_FILES = {
  "project.yaml": PROJECT_YAML,
  ".markspec.yaml": `profiles:\n  - ./profiles/typed\n`,
  "profiles/typed/markspec.yaml": PROFILE_YAML,
};

const ULID_RE = /Id: [0-9A-HJKMNP-TV-Z]{26}/;
const OWNER_PROFILE_YAML = PROFILE_YAML + `      required: [Owner]
      attributes:
        - name: Owner
          type: text
`;

Deno.test("create: empty project scaffolds REQ-0001 with assigned ULID", async () => {
  const { code, stdout } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Empty\n`,
      },
    },
  );
  assertEquals(code, 0);
  assertStringIncludes(stdout, "REQ-0001");
  // ULID is stamped, not a placeholder.
  assertEquals(
    ULID_RE.test(stdout),
    true,
    `expected an Id: with a real ULID, got: ${stdout}`,
  );
});

Deno.test("create: with existing entries, scaffolds the next display ID", async () => {
  const { code, stdout } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Example

- [REQ-0001] First

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF

- [REQ-0002] Second

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
`,
      },
    },
  );
  assertEquals(code, 0);
  assertStringIncludes(stdout, "REQ-0003");
});

Deno.test("create: unknown type fails with error", async () => {
  const { code, stderr } = await markspec(
    ["create", "no-such-type", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Empty\n`,
      },
    },
  );
  assertEquals(code, 1);
  assertStringIncludes(stderr, "no-such-type");
});

Deno.test("create: prints the scaffold with no inferred Type trailer", async () => {
  const { code, stdout } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Empty\n`,
      },
    },
  );
  assertEquals(code, 0);
  assertEquals(
    stdout.replace(ULID_RE, "Id: <ULID>"),
    "- [REQ-0001] Requirement title\n\n  Body text.\n\n      Id: <ULID>\n\n",
  );
});

Deno.test("create: reports missing Owner even when an input file has a document default", async () => {
  const { code, stdout, stderr } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "profiles/typed/markspec.yaml": OWNER_PROFILE_YAML,
        "req.md":
          "---\ndefault-attributes:\n  Owner: Alex\n---\n\n# Requirements\n",
      },
    },
  );
  assertEquals(code, 0, stderr);
  assertStringIncludes(
    stderr,
    "create: REQ-0001 needs required attributes: Owner\n",
  );
  assertNotMatch(stdout, /^ +Owner:|needs required attributes/m);
});

Deno.test("create: a project default satisfies required Owner for the draft and existing entries", async () => {
  const { code, stdout, stderr } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "profiles/typed/markspec.yaml": OWNER_PROFILE_YAML,
        ".markspec.yaml": BASE_FILES[".markspec.yaml"] +
          "default-attributes:\n  Owner: Alex\n",
        "req.md": `# Requirements

- [REQ-0001] First

  The recorder shall retain the event.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
      },
    },
  );
  assertEquals(code, 0, stderr);
  assertEquals(stderr, "");
  assertStringIncludes(stdout, "- [REQ-0002] Requirement title");
  assertNotMatch(stdout, /^ +Owner:/m);
});

Deno.test("create: reports Owner when its project default is invalid", async () => {
  const { code, stderr } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "profiles/typed/markspec.yaml": OWNER_PROFILE_YAML,
        ".markspec.yaml": BASE_FILES[".markspec.yaml"] +
          "default-attributes:\n  Owner: [Alex, Jules]\n",
        "req.md": "# Requirements\n",
      },
    },
  );
  assertEquals(code, 0, stderr);
  assertEquals(stderr, "create: REQ-0001 needs required attributes: Owner\n");
});
