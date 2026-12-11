/**
 * @module tests/e2e/lint_q500_boundaries_test
 *
 * E2E: an MSL-Q500 phrase stops at punctuation and brackets, and a display ID
 * is not a candidate term (#1171).
 */

import { assertEquals } from "@std/assert";
import { markspec } from "./helpers.ts";

const DOC = `- [SRS_DEMO_0001] Frame delivery

  The Frame Scheduler shall forward each frame to the Display Driver. Its
  deadline is defined in SRS_DEMO_0002. The Display Driver shall log each frame
  as set by the Frame Scheduler (§3.1). The log is kept.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;

Deno.test("e2e: lint stops a Q500 phrase at punctuation and skips display IDs (#1171)", async () => {
  const { stdout, stderr } = await markspec(
    ["lint", "--format", "json", "req.md"],
    {
      files: {
        "project.yaml": "name: q500-e2e\nversion: 0.1.0\n",
        ".markspec.yaml": "profiles:\n  - ./profiles/p\n",
        "profiles/p/markspec.yaml": `markspec-schema: "1"
id: "@acme/q500"
version: 0.1.0
profile:
  types:
    software-requirement:
      extends: Requirement
      display-id-pattern: "SRS_{scope}_{n:04d}"
`,
        "req.md": DOC,
      },
    },
  );
  const parsed = JSON.parse(stdout) as {
    diagnostics: Array<{ code: string; message: string }>;
  };
  const phrases = parsed.diagnostics
    .filter((d) => d.code === "MSL-Q500")
    .map((d) => /'([^']+)'/.exec(d.message)?.[1]);
  assertEquals(
    phrases,
    ["Frame Scheduler", "Display Driver", "Display Driver", "Frame Scheduler"],
    stderr,
  );
});
