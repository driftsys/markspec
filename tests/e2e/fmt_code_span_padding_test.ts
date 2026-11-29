/**
 * @module tests/e2e/fmt_code_span_padding_test
 *
 * E2E: `fmt` keeps the content of the code spans on a line that holds an odd
 * number of backticks as written, including the padding spaces (#1058). On
 * such a line the backtick pairing shifts, and the padding spaces are the
 * spaces between words of the source. A code span on a line with an even
 * number of backticks still loses its padding (the canonical form). After
 * `fmt`, a second `fmt` changes nothing and bare `check` reports no MSL-F010.
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { markspecInDir, markspecPersist } from "./helpers.ts";

const ROW =
  "Info` object sent to each listener containing: `id` (A/B) and `state` (OK / NOK).";
const PARA = "Para Info` obj containing: `id` (A/B) and `x` y.";
const BODY = "Body Info` obj containing: `id` (A/B) and `x` y.";

const DOC = `# Example

| Key | Value |
| --- | --- |
| Output | ${ROW} |

${PARA}

A paragraph with \` padded code \` and \`plain\` code.

- [REQ-0001] Imported entry

  ${BODY}

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;

Deno.test("e2e: fmt keeps code-span padding on a line with an odd number of backticks (#1058)", async () => {
  const { dir, code, stderr } = await markspecPersist(["fmt", "doc.md"], {
    "project.yaml": "name: code-span-e2e\nversion: 0.1.0\n",
    "doc.md": DOC,
  });
  try {
    assertEquals(code, 0, stderr);
    const out = await Deno.readTextFile(join(dir, "doc.md"));
    assertStringIncludes(out, ROW);
    assertStringIncludes(out, PARA);
    assertStringIncludes(out, BODY);
    // A line with paired backticks keeps the canonical form.
    assertStringIncludes(out, "with `padded code` and `plain` code.");

    const again = await markspecInDir(dir, ["fmt", "--check", "doc.md"]);
    assertEquals(again.code, 0, again.stderr);
    const check = await markspecInDir(dir, ["check"]);
    assert(!check.stderr.includes("MSL-F010"), check.stderr);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

const LONG =
  "Imported text Info` object sent to each listener containing: `id` (A/B) and `state` (OK / NOK) and more words ` so that the paragraph must wrap ` over several lines of output for sure.";

Deno.test("e2e: fmt is idempotent on a re-wrapped paragraph with an unpaired backtick (#1058)", async () => {
  const { dir, code, stderr } = await markspecPersist(["fmt", "doc.md"], {
    "project.yaml": "name: code-span-wrap-e2e\nversion: 0.1.0\n",
    "doc.md": `# Example\n\n${LONG}\n`,
  });
  try {
    assertEquals(code, 0, stderr);
    const once = await Deno.readTextFile(join(dir, "doc.md"));
    assert(once.split("\n").length > 4, once);
    const again = await markspecInDir(dir, ["fmt", "--check", "doc.md"]);
    assertEquals(again.code, 0, again.stderr);
    await markspecInDir(dir, ["fmt", "doc.md"]);
    assertEquals(await Deno.readTextFile(join(dir, "doc.md")), once);
    const check = await markspecInDir(dir, ["check"]);
    assert(!check.stderr.includes("MSL-F010"), check.stderr);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
