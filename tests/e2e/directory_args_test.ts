/**
 * @module tests/e2e/directory_args_test
 *
 * E2E tests for path arguments of `compile`, `next-id` and the other
 * commands that read files through `compileProject` (#1073): a directory
 * argument expands to the files below it, and a path that cannot be read
 * ends the command with a non-zero exit code.
 */

import {
  assertEquals,
  assertNotEquals,
  assertStringIncludes,
} from "@std/assert";
import { markspec } from "./helpers.ts";

const FILES = {
  "project.yaml": "name: dir-args-e2e\nversion: 0.1.0\n",
  ".markspec.yaml": "profiles:\n  - ./profiles/typed\n",
  "profiles/typed/markspec.yaml": `id: "@acme/dir-args"
version: 0.1.0
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`,
  "docs/spec.md": `# Spec

- [REQ-0001] First requirement

  The system shall do the first thing.

      Id: 01JBRK00000000000000000001
`,
  "docs/more/extra.md": `# Extra

- [REQ-0002] Second requirement

  The system shall do the second thing.

      Id: 01JBRK00000000000000000002
`,
};

Deno.test("compile: a directory argument expands to the files below it", async () => {
  const { code, stdout, stderr } = await markspec(
    ["compile", "docs/"],
    FILES,
  );
  assertEquals(code, 0, stderr);
  assertEquals(stderr.includes("MSL-E000"), false, stderr);
  assertStringIncludes(stdout, "2 entries");
});

Deno.test("next-id: a directory argument counts the entries below it", async () => {
  const { code, stdout, stderr } = await markspec(
    ["next-id", "requirement", "docs/"],
    FILES,
  );
  assertEquals(code, 0, stderr);
  assertEquals(stdout.trim(), "REQ-0003");
});

Deno.test("show: a directory argument finds an entry below it", async () => {
  const { code, stdout, stderr } = await markspec(
    ["show", "REQ-0002", "docs/"],
    FILES,
  );
  assertEquals(code, 0, stderr);
  assertStringIncludes(stdout, "REQ-0002");
});

Deno.test("compile: a missing path exits non-zero", async () => {
  const { code, stderr } = await markspec(
    ["compile", "docs/spec.md", "docs/missing.md"],
    FILES,
  );
  assertNotEquals(code, 0);
  assertStringIncludes(stderr, "docs/missing.md");
});

Deno.test("next-id: a missing path exits non-zero and prints no ID", async () => {
  const { code, stdout } = await markspec(
    ["next-id", "requirement", "docs/missing.md"],
    FILES,
  );
  assertNotEquals(code, 0);
  assertEquals(stdout.trim(), "");
});

Deno.test("compile: files of a nested project are skipped with a warning", async () => {
  const { code, stdout, stderr } = await markspec(["compile", "docs/"], {
    ...FILES,
    "docs/vendor/sub/project.yaml": "name: nested\nversion: 0.1.0\n",
    "docs/vendor/sub/other.md": `# Other

- [REQ-0009] Nested requirement

  The nested system shall do another thing.

      Id: 01JBRK00000000000000000009
`,
  });
  assertEquals(code, 0, stderr);
  assertStringIncludes(stdout, "2 entries");
  assertStringIncludes(stderr, "nested project");
  // Windows prints the root with backslashes.
  assertStringIncludes(stderr.replaceAll("\\", "/"), "vendor/sub");
});
