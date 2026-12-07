/**
 * @module tests/e2e/format_test
 *
 * E2E tests for `markspec fmt` subcommand.
 */

import { assertEquals, assertMatch, assertStringIncludes } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { markspecInDir, markspecPersist } from "./helpers.ts";

const CLI_ENTRY = fromFileUrl(
  new URL("../../packages/markspec/main.ts", import.meta.url),
);

/** `.editorconfig` that asks for CRLF. Without it `fmt` writes LF (#984),
 * so the CRLF tests below set it. */
const CRLF_EDITORCONFIG = {
  ".editorconfig": "root = true\n[*]\nend_of_line = crlf\n",
};

Deno.test("fmt: preserves front matter that it cannot rewrite and reports no drift after formatting", async () => {
  const blocks = {
    "invalid.md": "---\nlabels: [a\n---\n\n",
    "prose.md": "---\n\nProse.\n\n---\n\n",
    "metadata.md": "---\nmetadata: draft\n---\n\n",
    "status.md": "---\nstatus: draft\n---\n\n",
    "comment.md": "---\r\nmetadata:\r\n  example: | # Comment\r\n" +
      "      Satisfies: 01SYS000000000000000000001\r\n--- \t\r\n\r\n",
    "inline.md": "---\ndocument-id: A---B\n---\n\n",
    "unknown.md": "---\nlayout: p\ntitle: Kept\n---\n\n",
    "forbidden.md": "---\ntitle: Removed\n---\n\n",
  };
  const run = await markspecPersist(["fmt", ...Object.keys(blocks)], {
    "project.yaml": "name: front-matter\nversion: 0.1.0\n",
    "target.md": "# Target\n\n- [SYS_0001] Target\n\n  Body.\n\n" +
      "      Id: 01SYS000000000000000000001\n",
    ...Object.fromEntries(
      Object.entries(blocks).map(([file, block]) => [file, block + "# Title"]),
    ),
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    for (const [file, block] of Object.entries(blocks)) {
      const expected = (file === "forbidden.md" ? "---\n---\n\n" : block) +
        "# Title\n";
      assertEquals(
        await Deno.readTextFile(join(run.dir, file)),
        expected,
        file,
      );
    }
    const recheck = await markspecInDir(run.dir, ["fmt", "--check"]);
    assertEquals(recheck.code, 0, recheck.stderr);
    const check = await markspecInDir(run.dir, ["check"]);
    assertStringIncludes(check.stderr, "MSL-D001");
    assertStringIncludes(check.stderr, "MSL-D002");
    assertEquals(check.stderr.includes("MSL-F010"), false, check.stderr);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("fmt: copies front-matter values on both runs and passes project-wide check", async () => {
  const metadata = "metadata:\n  version: 1.10\n  released: 2026-01-01\n" +
    "  base: &b x\n  copy: *b\n  example: |\n" +
    "      Satisfies: 01SYS000000000000000000001\n";
  const kept = "document-id: 0123\nlabels: [draft]\n";
  const input = `---\n${metadata}title: Removed\n${kept}--- \t\n\n# Title\n`;
  const expected = `---\n${kept}${metadata}---\n\n# Title\n`;
  const unsafe = "---\nlabels: [draft]\n'document-id': 0456\n--- \t\n# Other\n";
  const run = await markspecPersist(["fmt"], {
    "project.yaml": "name: front-matter\nversion: 0.1.0\n",
    "document.md": input,
    "unsafe.md": unsafe,
    "target.md": "# Target\n\n- [SYS_0001] Target\n\n  Body.\n\n" +
      "      Id: 01SYS000000000000000000001\n",
  });
  try {
    const document = join(run.dir, "document.md");
    assertEquals(run.code, 0, run.stderr);
    assertEquals(await Deno.readTextFile(document), expected);
    assertEquals(await Deno.readTextFile(join(run.dir, "unsafe.md")), unsafe);

    const second = await markspecInDir(run.dir, ["fmt"]);
    assertEquals(second.code, 0, second.stderr);
    assertEquals(await Deno.readTextFile(document), expected);
    assertEquals(await Deno.readTextFile(join(run.dir, "unsafe.md")), unsafe);

    const check = await markspecInDir(run.dir, ["check"]);
    assertEquals(check.code, 0, check.stderr);
    assertEquals(check.stderr.includes("MSL-F010"), false, check.stderr);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

/** Run markspec fmt in a temp dir, return result + file contents. */
async function runFormat(
  files: Record<string, string>,
  args: string[] = [],
): Promise<{
  code: number;
  stdout: string;
  stderr: string;
  readFile: (name: string) => Promise<string>;
}> {
  const dir = await Deno.makeTempDir();
  const filePaths: string[] = [];

  for (const [name, content] of Object.entries(files)) {
    const fullPath = join(dir, name);
    await Deno.writeTextFile(fullPath, content);
    // A config file such as `.editorconfig` is written but not formatted.
    if (!name.startsWith(".")) filePaths.push(fullPath);
  }

  const cmd = new Deno.Command("deno", {
    args: [
      "run",
      "--allow-read",
      "--allow-write",
      CLI_ENTRY,
      "fmt",
      ...args,
      ...filePaths,
    ],
    cwd: dir,
    stdout: "piped",
    stderr: "piped",
  });
  const result = await cmd.output();

  return {
    code: result.code,
    stdout: new TextDecoder().decode(result.stdout),
    stderr: new TextDecoder().decode(result.stderr),
    readFile: (name: string) => Deno.readTextFile(join(dir, name)),
  };
}

// ---------------------------------------------------------------------------
// Attribute normalization
// ---------------------------------------------------------------------------

Deno.test("format: normalizes attribute order in file", async () => {
  const input = `# Test

- [SRS_BRK_0001] Title

  Body text.

      Labels: ASIL-B
      Id: SRS_01HGW2Q8MNP3
      Satisfies: SYS_BRK_0042
`;
  const { code, stderr } = await runFormat({ "req.md": input });
  assertEquals(code, 0);
  assertStringIncludes(stderr, "1 file(s) formatted");
});

Deno.test("format: writes normalized attributes back to file", async () => {
  const input = `# Test

- [SRS_BRK_0001] Title

  Body text.

      Labels: ASIL-B
      Id: SRS_01HGW2Q8MNP3
`;
  const { readFile } = await runFormat({ "req.md": input });
  const output = await readFile("req.md");
  // Id should come before Labels
  const idIdx = output.indexOf("Id:");
  const labelsIdx = output.indexOf("Labels:");
  assertEquals(idIdx < labelsIdx, true, "Id should come before Labels");
});

// ---------------------------------------------------------------------------
// Trailer key re-casing (spec §3.3.4)
// ---------------------------------------------------------------------------

Deno.test("format: rewrites trailer keys to TitleCase-Hyphenated", async () => {
  const input = "# Test\n\n" +
    "- [REQ-001] Title\n\n" +
    "  Body.\n\n" +
    "      ID: 01HGW2Q8MNP3RSTVWXYZABCDEF\n" +
    "      LABELS: ASIL-B\n";
  const { readFile } = await runFormat({ "req.md": input });
  const output = await readFile("req.md");
  // Keys must land in canonical TitleCase-Hyphenated form.
  assertEquals(
    /^\s*Id:\s/m.test(output),
    true,
    `'Id:' should be canonical; output:\n${output}`,
  );
  assertEquals(
    /^\s*Labels:\s/m.test(output),
    true,
    `'Labels:' should be canonical; output:\n${output}`,
  );
  // Loud-case inputs must be gone.
  assertEquals(output.includes("ID: "), false);
  assertEquals(output.includes("LABELS: "), false);
});

Deno.test("format: lowercases interior of hyphenated key", async () => {
  const input = "# Test\n\n" +
    "- [REF-001] My reference\n\n" +
    "  Body.\n\n" +
    "      Id: urn:iso:std:iso:26262:-6:ed-2\n" +
    "      Reference-URL: https://example.org/spec\n";
  const { readFile } = await runFormat({ "req.md": input });
  const output = await readFile("req.md");
  // Canonical form is `Reference-url` (lowercase after hyphen) per
  // spec §3.3.4 examples.
  assertEquals(
    /^\s*Reference-url:\s/m.test(output),
    true,
    `'Reference-url:' should be the canonical form; output:\n${output}`,
  );
  assertEquals(output.includes("Reference-URL: "), false);
});

// ---------------------------------------------------------------------------
// Blank-line collapse (spec §3.4.3 / §5.2)
// ---------------------------------------------------------------------------

Deno.test("format: collapses consecutive blank lines to one", async () => {
  const input = "# Test\n\n" +
    "- [REQ-001] Title\n\n" +
    "  Body line one.\n\n\n\n" +
    "  Body line two.\n\n" +
    "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n";
  const { readFile } = await runFormat({ "req.md": input });
  const output = await readFile("req.md");
  assertEquals(
    /\n\n\n/.test(output),
    false,
    `multi-blank should collapse to a single blank line; output:\n${output}`,
  );
});

Deno.test("format: blank-line collapse is idempotent", async () => {
  const input = "# Test\n\n" +
    "- [REQ-001] Title\n\n\n\n" +
    "  Body.\n\n\n" +
    "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n";
  const pass1 = await runFormat({ "req.md": input });
  const out1 = await pass1.readFile("req.md");

  const pass2 = await runFormat({ "req.md": out1 });
  const out2 = await pass2.readFile("req.md");

  assertEquals(out1, out2);
});

// ---------------------------------------------------------------------------
// Idempotence — spec §3.1 / §5.3
// ---------------------------------------------------------------------------

Deno.test("format: idempotent after bullet rewrite", async () => {
  const input = "# Test\n\n" +
    "* [REQ-001] Title\n\n" +
    "  Body.\n\n" +
    "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n";
  const pass1 = await runFormat({ "req.md": input });
  const out1 = await pass1.readFile("req.md");

  const pass2 = await runFormat({ "req.md": out1 });
  const out2 = await pass2.readFile("req.md");

  assertEquals(out1, out2, "format must be idempotent on bullet rewrite");
});

Deno.test("format: idempotent after key re-casing", async () => {
  const input = "# Test\n\n" +
    "- [REQ-001] Title\n\n" +
    "  Body.\n\n" +
    "      ID: 01HGW2Q8MNP3RSTVWXYZABCDEF\n" +
    "      LABELS: ASIL-B\n";
  const pass1 = await runFormat({ "req.md": input });
  const out1 = await pass1.readFile("req.md");

  const pass2 = await runFormat({ "req.md": out1 });
  const out2 = await pass2.readFile("req.md");

  assertEquals(out1, out2, "format must be idempotent on key re-casing");
});

Deno.test("format: idempotent across combined transforms", async () => {
  const input = "# Test\n\n" +
    "* [REQ-001] Title\n\n" +
    "  The driver SHALL debounce raw inputs.\n\n" +
    "      ID: 01HGW2Q8MNP3RSTVWXYZABCDEF\n" +
    "      LABELS: ASIL-B\n";
  const pass1 = await runFormat({ "req.md": input });
  const out1 = await pass1.readFile("req.md");

  const pass2 = await runFormat({ "req.md": out1 });
  const out2 = await pass2.readFile("req.md");

  assertEquals(
    out1,
    out2,
    "format must be idempotent across bullet + key-case + modal normalisation",
  );
});

// ---------------------------------------------------------------------------
// Title-line normalisation — bullet character (spec §3.2)
// ---------------------------------------------------------------------------

Deno.test("format: rewrites * bullet to - on entry title line", async () => {
  const input = "# Test\n\n" +
    "* [REQ-001] Title\n\n" +
    "  Body.\n\n" +
    "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n";
  const { readFile } = await runFormat({ "req.md": input });
  const output = await readFile("req.md");
  // Bullet should have been rewritten.
  assertEquals(
    output.includes("* [REQ-001]"),
    false,
    `'*' bullet should be normalised to '-'; output:\n${output}`,
  );
  assertEquals(
    output.includes("- [REQ-001]"),
    true,
    `'-' bullet should be in output; output:\n${output}`,
  );
});

Deno.test("format: rewrites + bullet to - on entry title line", async () => {
  const input = "# Test\n\n" +
    "+ [REQ-001] Title\n\n" +
    "  Body.\n\n" +
    "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n";
  const { readFile } = await runFormat({ "req.md": input });
  const output = await readFile("req.md");
  assertEquals(output.includes("+ [REQ-001]"), false);
  assertEquals(output.includes("- [REQ-001]"), true);
});

// ---------------------------------------------------------------------------
// Body normalisation — modal keywords (spec §3.4.1)
// ---------------------------------------------------------------------------

Deno.test("format: EARS keywords lowercased mid-sentence, preserved sentence-initial", async () => {
  const input = `# Test

- [SRS_BRK_0001] Sensor input

  When invalid, the driver shall ignore. The system reports When errors
  occur, and While running, it shall check the cycle counter.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const { readFile } = await runFormat({ "req.md": input });
  const output = await readFile("req.md");
  // Sentence-initial "When" (line start) → preserved
  assertStringIncludes(output, "When invalid");
  // Mid-sentence "When" (after ", and ") → lowercased
  assertStringIncludes(output, "reports when errors");
  // Mid-sentence "While" (after "and ") → lowercased. Match across
  // whitespace — ADR-029's 80-column prose wrap may re-flow this onto
  // the next line, so the separator is not always a single space.
  assertMatch(output, /and\s+while running/);
});

Deno.test("format: lowercases uppercase modal keywords in body prose", async () => {
  const input = `# Test

- [SRS_BRK_0001] Sensor debouncing

  The sensor driver SHALL debounce raw inputs and MUST reject spikes
  shorter than the configured window; MAY emit telemetry.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const { code, readFile } = await runFormat({ "req.md": input });
  assertEquals(code, 0);
  const output = await readFile("req.md");
  assertStringIncludes(output, "shall debounce");
  assertStringIncludes(output, "must reject");
  assertStringIncludes(output, "may emit");
  assertEquals(
    output.includes("SHALL"),
    false,
    `SHALL should be normalised; output:\n${output}`,
  );
  assertEquals(
    output.includes("MUST"),
    false,
    `MUST should be normalised; output:\n${output}`,
  );
  assertEquals(
    output.includes("MAY "),
    false,
    `MAY should be normalised; output:\n${output}`,
  );
});

// ---------------------------------------------------------------------------
// Canonical trailer ordering — spec §3.3.2 six-group rule
// ---------------------------------------------------------------------------

Deno.test("format: trailer ordering follows §3.3.2 six-group rule", async () => {
  const input = `# Test

- [SRS_BRK_0001] Title

  Body text.

      Labels: ASIL-B
      Satisfies: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: Specification
      Part-of: 01HGW2Q8MNP3RSTVWXYZABCDEG
      Id: 01HGW2Q8MNP3RSTVWXYZABCDEH
`;
  const { code, readFile } = await runFormat({ "req.md": input });
  assertEquals(code, 0);
  const output = await readFile("req.md");

  const trailerKeys = output
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^[A-Z][A-Za-z0-9-]*:\s/.test(l))
    .map((l) => l.split(":")[0]);

  assertEquals(
    trailerKeys,
    ["Id", "Type", "Part-of", "Satisfies", "Labels"],
    "trailers must follow §3.3.2 order: Id/Type → trace-upstream → Labels",
  );
});

// ---------------------------------------------------------------------------
// ULID assignment
// ---------------------------------------------------------------------------

Deno.test("format: assigns Id to identified entry missing identity", async () => {
  const input = `# Test

- [SRS_BRK_0001] Title

  Body text.

  Labels: ASIL-B
`;
  const { code, stderr, readFile } = await runFormat({ "req.md": input });
  assertEquals(code, 0);
  assertStringIncludes(stderr, "assigned Id:");
  const output = await readFile("req.md");
  assertStringIncludes(output, "Id: ");
});

// The documented authoring path (docs/templates, entry-authoring skill):
// omit `Id:` and let fmt add it. An empty `Id:` placeholder is not a valid
// trailer line (spec §2, MSL-P021), so the templates must not use one.

Deno.test("format: entry with no trailer block gets a canonical Id: trailer", async () => {
  const input = [
    "- [SAD_X_0001] Title",
    "",
    "  The system shall do a thing.",
    "",
  ].join("\n");
  const { code, readFile } = await runFormat({ "a.md": input });
  assertEquals(code, 0);
  const output = await readFile("a.md");
  assertMatch(
    output,
    /^- \[SAD_X_0001\] Title\n\n {2}The system shall do a thing\.\n\n {6}Id: [0-9A-HJKMNP-TV-Z]{26}\n$/,
  );
});

Deno.test("format: trailer block without Id: gets Id: stamped in place", async () => {
  // Shape of the docs/templates worked examples.
  const input = [
    "- [SAD_BRK_0001] Interrupt-driven acquisition pipeline",
    "",
    "  The sensor pipeline shall use an interrupt-driven architecture.",
    "",
    "      Satisfies: STK_BRK_0001",
    "      Labels: ASIL-B",
    "",
  ].join("\n");
  const { code, readFile } = await runFormat({ "a.md": input });
  assertEquals(code, 0);
  const output = await readFile("a.md");
  assertMatch(
    output,
    new RegExp(
      "^- \\[SAD_BRK_0001\\] Interrupt-driven acquisition pipeline\\n\\n" +
        " {2}The sensor pipeline shall use an interrupt-driven architecture\\.\\n\\n" +
        " {6}Id: [0-9A-HJKMNP-TV-Z]{26}\\n" +
        " {6}Satisfies: STK_BRK_0001\\n" +
        " {6}Labels: ASIL-B\\n$",
    ),
  );
  // No body code block (fenced or indented) was synthesized.
  assertEquals(output.includes("```"), false);
});

Deno.test("format: old-template blank placeholders are repaired losslessly", async () => {
  // Entries copied from the pre-fix templates carry `Id:` and blank
  // trailers. fmt drops the empty lines, stamps Id in place, keeps every
  // real trace link a trailer.
  const input = [
    "- [SAD_BRK_0001] Interrupt-driven acquisition pipeline",
    "",
    "  The sensor pipeline shall use an interrupt-driven architecture.",
    "",
    "      Id:",
    "      Satisfies: STK_BRK_0001",
    "      Labels:",
    "",
  ].join("\n");
  const { code, stderr, readFile } = await runFormat({ "a.md": input });
  assertEquals(code, 0);
  assertStringIncludes(stderr, "removed empty 'Id:'");
  assertStringIncludes(stderr, "removed empty 'Labels:'");
  const output = await readFile("a.md");
  assertMatch(
    output,
    new RegExp(
      "\\n\\n {6}Id: [0-9A-HJKMNP-TV-Z]{26}\\n" +
        " {6}Satisfies: STK_BRK_0001\\n$",
    ),
  );
  assertEquals(output.includes("```"), false);
});

Deno.test("format: synthesized origin derives deterministic ULID from Source", async () => {
  // First run: Origin: synthesized + Source: → ULID derived per §3.5.
  const input = `# Test

- [serde] serde framework

  Body text.

      Origin: synthesized
      Source: crates/foo/Cargo.toml
`;
  const { code: code1, readFile: readFile1 } = await runFormat({
    "req.md": input,
  });
  assertEquals(code1, 0);
  const output1 = await readFile1("req.md");

  // ULID(timestamp=0, randomness=truncate(SHA-256("crates/foo/Cargo.toml"), 80))
  // The timestamp half is "0000000000" — assert that prefix appears.
  assertStringIncludes(output1, "Id: 0000000000");

  // Determinism: re-run on the *same input again* → same Id.
  const { readFile: readFile2 } = await runFormat({ "req.md": input });
  const output2 = await readFile2("req.md");
  assertEquals(extractId(output1), extractId(output2));
});

/** Extract the bare ULID value of the first `Id:` trailer in a file. */
function extractId(content: string): string {
  const m = /Id:\s*([0-9A-HJKMNP-TV-Z]{26})/.exec(content);
  if (!m) throw new Error(`no Id: trailer found in:\n${content}`);
  return m[1];
}

// ---------------------------------------------------------------------------
// Idempotent
// ---------------------------------------------------------------------------

Deno.test("format: second run reports 0 formatted", async () => {
  const input = `# Test

- [SRS_BRK_0001] Title

  Body text.

      Id: SRS_01HGW2Q8MNP3
      Satisfies: SYS_BRK_0042
      Labels: ASIL-B
`;
  const { stderr } = await runFormat({ "req.md": input });
  assertStringIncludes(stderr, "0 file(s) formatted");
});

// ---------------------------------------------------------------------------
// --check mode
// ---------------------------------------------------------------------------

Deno.test("format: --check exits 1 when changes needed", async () => {
  const input = `# Test

- [SRS_BRK_0001] Title

  Body text.

      Labels: ASIL-B
      Id: SRS_01HGW2Q8MNP3
`;
  const { code, readFile } = await runFormat({ "req.md": input }, ["--check"]);
  assertEquals(code, 1);
  // File should NOT be modified in check mode
  const output = await readFile("req.md");
  assertEquals(output, input);
});

Deno.test("format: --check exits 0 when clean", async () => {
  const input = `# Test

- [SRS_BRK_0001] Title

  Body text.

      Id: SRS_01HGW2Q8MNP3
      Satisfies: SYS_BRK_0042
      Labels: ASIL-B
`;
  const { code } = await runFormat({ "req.md": input }, ["--check"]);
  assertEquals(code, 0);
});

// ---------------------------------------------------------------------------
// No args
// ---------------------------------------------------------------------------

Deno.test("format: no files exits 1", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const cmd = new Deno.Command("deno", {
      args: [
        "run",
        "--allow-read",
        "--allow-write",
        CLI_ENTRY,
        "fmt",
      ],
      cwd: dir,
      stdout: "piped",
      stderr: "piped",
    });
    const result = await cmd.output();
    assertEquals(result.code, 1);
    const stderr = new TextDecoder().decode(result.stderr);
    assertStringIncludes(stderr, "no project root found");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

// ---------------------------------------------------------------------------
// PR 4 formatter cutover — canonicalization survives AST routing
// ---------------------------------------------------------------------------

/**
 * Verifies that formatting a NON-canonical body that exercises multiple AST
 * block shapes (UPPERCASE modal, extra blank lines, fenced code block, GFM
 * table) still produces the fully canonical output AND is idempotent.
 *
 * This test is the PR 4 "watch it pass" case: it proves that
 * normalizeModalKeywords and collapseBlankLines are still applied BEFORE
 * the body is emitted via render(buildBodyAst(canonicalBody)), i.e.
 * canonicalization survives the AST routing introduced in PR 4.
 */
Deno.test(
  "format: canonicalization survives AST routing (PR 4 cutover)",
  async () => {
    // Non-canonical input:
    //   - UPPERCASE modal keywords (SHALL, MUST) — must be lowercased
    //   - Extra consecutive blank lines in the body — must be collapsed
    //   - A fenced code block — must be preserved verbatim
    //   - A GFM table — must survive, realigned to ADR-029's canonical form
    const input = `# Test

- [SRS_BRK_0001] Sensor debouncing

  The sensor driver SHALL debounce raw inputs.


  It MUST reject spikes shorter than the configured window.

  \`\`\`rust
  fn debounce(v: u32) -> u32 { v }
  \`\`\`

  | Signal | Threshold |
  |--------|-----------|
  | Raw    | 50 ms     |

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
    const pass1 = await runFormat({ "req.md": input });
    assertEquals(pass1.code, 0);
    const out1 = await pass1.readFile("req.md");

    // Modal keywords must be lowercased.
    assertEquals(out1.includes("SHALL"), false, "SHALL must be lowercased");
    assertEquals(out1.includes("MUST"), false, "MUST must be lowercased");
    assertStringIncludes(out1, "shall debounce");
    assertStringIncludes(out1, "must reject");

    // Extra blank lines must be collapsed (no triple newlines).
    assertEquals(
      /\n\n\n/.test(out1),
      false,
      "multiple blank lines must collapse to one",
    );

    // Code block must be preserved verbatim.
    assertStringIncludes(
      out1,
      "```rust\n  fn debounce(v: u32) -> u32 { v }\n  ```",
    );

    // Table must be present, aligned to ADR-029's canonical dprint form
    // (padded cells, spaced pipes — not the byte-identical input divider).
    assertStringIncludes(out1, "| Signal | Threshold |");
    assertStringIncludes(out1, "| ------ | --------- |");

    // Idempotence: second format produces the exact same output.
    const pass2 = await runFormat({ "req.md": out1 });
    const out2 = await pass2.readFile("req.md");
    assertEquals(
      out1,
      out2,
      "format must be idempotent after AST routing (PR 4 cutover)",
    );
  },
);

// ---------------------------------------------------------------------------
// PR 4 safe fallback — §5.4 loss-of-information guarantee
//
// Bodies containing Markdown constructs not yet covered by the AST
// equivalence gate (thematic break `---`, hard line break, link reference
// definition, setext heading) must be preserved byte-for-byte by the
// formatter — the safe-conditional-fallback branch keeps the original string
// rather than splicing potentially lossy AST output. Each test below verifies
// both preservation (no corruption) and idempotence.
// ---------------------------------------------------------------------------

/**
 * Build an already-canonical document wrapping `body` so we can measure the
 * formatter's behaviour on the body construct alone, without also triggering
 * unrelated canonicalization (modal keywords, attr ordering, ULID assignment).
 *
 * The constructed doc has:
 *   - a fixed, pre-assigned `Id:` → no ULID stamp on pass 1
 *   - no uppercase modals → normalizeModalKeywords is a no-op
 *   - no extra blank lines → collapseBlankLines is a no-op
 * so any deviation between `format(doc).output` and `doc` is attributable
 * exclusively to the AST body step.
 */
function makeCanonicalDoc(body: string): string {
  // Each body line is indented 2 spaces (continuation indent for a top-level
  // list item). The attr block uses the 6-space trailer indent.
  const indentedBody = body
    .split("\n")
    .map((l) => (l.trim() === "" ? "" : `  ${l}`))
    .join("\n");
  return `# Test\n\n- [SRS_BRK_0001] Title\n\n${indentedBody}\n\n      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n`;
}

Deno.test(
  "format: safe fallback — thematic break body preserved and idempotent",
  async () => {
    // `---` is a valid CommonMark thematic break. The AST builder maps it to
    // an UnknownNode whose render is NOT yet guaranteed byte-identical, so
    // the mismatch branch must keep the original string.
    const body = "Paragraph before.\n\n---\n\nParagraph after.";
    const doc = makeCanonicalDoc(body);

    const pass1 = await runFormat({ "req.md": doc });
    assertEquals(pass1.code, 0);
    const out1 = await pass1.readFile("req.md");

    // The thematic break must survive unchanged.
    assertStringIncludes(
      out1,
      "---",
      `thematic break should be preserved; output:\n${out1}`,
    );

    // The formatter must be a no-op on an already-canonical document (the
    // body construct does not affect any formatter pass other than the AST step,
    // and the safe fallback keeps the original lines).
    assertEquals(
      out1,
      doc,
      `format should be a no-op on a canonical doc with a thematic-break body; output:\n${out1}`,
    );

    // Idempotence: second pass must produce identical output.
    const pass2 = await runFormat({ "req.md": out1 });
    const out2 = await pass2.readFile("req.md");
    assertEquals(
      out1,
      out2,
      "format must be idempotent on thematic-break body",
    );
  },
);

Deno.test(
  "format: hard line break body is canonicalized to backslash form and idempotent (ADR-029)",
  async () => {
    // Two trailing spaces before `\n` form a CommonMark hard line break.
    // ADR-029's whole-document Markdown pass (dprint) canonicalizes this
    // to the backslash-continuation form — CommonMark-semantically
    // equivalent (gated by `markdownSemanticallyEquivalent`), not
    // byte-identical to the trailing-space input.
    const body = "Line one.  \nLine two.";
    const doc = makeCanonicalDoc(body);

    const pass1 = await runFormat({ "req.md": doc });
    assertEquals(pass1.code, 0);
    const out1 = await pass1.readFile("req.md");

    // The hard line break must survive as a backslash continuation —
    // not stripped, not merged into a single line.
    assertStringIncludes(
      out1,
      "Line one.\\\n  Line two.",
      `hard line break should survive as a backslash continuation; output:\n${
        JSON.stringify(out1)
      }`,
    );

    const pass2 = await runFormat({ "req.md": out1 });
    const out2 = await pass2.readFile("req.md");
    assertEquals(
      out1,
      out2,
      "format must be idempotent on hard-line-break body",
    );
  },
);

Deno.test(
  "format: safe fallback — link reference definition body preserved and idempotent",
  async () => {
    // A link reference definition `[id]: url` is valid CommonMark but is not
    // currently covered by the body-AST builder, so the mismatch branch must
    // keep the original string, preventing silent deletion.
    const body = "See [foo] for details.\n\n[foo]: https://example.com";
    const doc = makeCanonicalDoc(body);

    const pass1 = await runFormat({ "req.md": doc });
    assertEquals(pass1.code, 0);
    const out1 = await pass1.readFile("req.md");

    // The link reference definition must survive.
    assertStringIncludes(
      out1,
      "[foo]: https://example.com",
      `link reference definition should be preserved; output:\n${out1}`,
    );

    assertEquals(
      out1,
      doc,
      `format should be a no-op on a canonical doc with a link-ref-def body; output:\n${out1}`,
    );

    const pass2 = await runFormat({ "req.md": out1 });
    const out2 = await pass2.readFile("req.md");
    assertEquals(
      out1,
      out2,
      "format must be idempotent on link-ref-def body",
    );
  },
);

Deno.test(
  "format: setext heading inside body is canonicalized to ATX form and idempotent (§5.4 no-loss, ADR-029)",
  async () => {
    // A setext heading (underline style) is a valid Markdown construct. It is
    // an MSL-B040 validation error (headings inside entry bodies are not
    // allowed by the spec), but the FORMATTER must still not destroy the
    // heading text — §5.4 guarantees no loss of information. ADR-029's
    // Markdown pass (dprint) canonicalizes the setext underline to ATX
    // (`## Subheading`) rather than preserving the underline byte-identically.
    const body = "Subheading\n----------\n\nBody paragraph.";
    const doc = makeCanonicalDoc(body);

    const pass1 = await runFormat({ "req.md": doc });
    assertEquals(pass1.code, 0);
    const out1 = await pass1.readFile("req.md");

    // The heading text must survive, now in canonical ATX form.
    assertStringIncludes(
      out1,
      "## Subheading",
      `setext heading should be canonicalized to ATX form; output:\n${out1}`,
    );
    assertStringIncludes(
      out1,
      "Body paragraph.",
      `body paragraph should be preserved; output:\n${out1}`,
    );

    const pass2 = await runFormat({ "req.md": out1 });
    const out2 = await pass2.readFile("req.md");
    assertEquals(
      out1,
      out2,
      "format must be idempotent on setext-heading body",
    );
  },
);

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

Deno.test("format: reports summary to stderr", async () => {
  const input = `# Test

- [SRS_BRK_0001] Title

  Body text.

      Id: SRS_01HGW2Q8MNP3
      Labels: ASIL-B
`;
  const { stderr } = await runFormat({ "req.md": input });
  assertStringIncludes(stderr, "file(s) formatted");
  assertStringIncludes(stderr, "total)");
});

// ---------------------------------------------------------------------------
// Formatter fallback guard — regression test (ADR-014 §Decision-2)
//
// The formatter's emitBodyViaAst() uses a safe conditional fallback:
//   astEquivalent(buildBodyAst(emittedBody), canonical)  →  emit via AST
//   otherwise                                           →  keep original body
//
// ADR-029 adds a further polish step, applied AFTER the AST emit succeeds:
// the emitted body is run through the whole-document Markdown formatter
// (dprint), gated by CommonMark-semantic equivalence rather than the
// byte-identical relation this test originally verified. A hard line break
// (`line  \nline`) round-trips through the AST fine, so it now reaches the
// polish step, which canonicalizes it to the backslash-continuation form.
//
// If someone removes the fallback guard in emitBodyViaAst(), the formatter
// could still corrupt bodies with constructs the AST doesn't cover at all
// (thematic breaks, link-reference definitions, …) — see the "safe
// fallback" tests above, which still hold.
// ---------------------------------------------------------------------------

Deno.test(
  "format: entry body with hard line break is canonicalized to backslash form and idempotent (ADR-029)",
  async () => {
    // The body contains a hard line break: two trailing spaces before \n.
    // ADR-029's Markdown pass canonicalizes this to a backslash
    // continuation — CommonMark-semantically equivalent, not
    // byte-identical to the trailing-space input.
    const input = [
      "# Test",
      "",
      "- [REQ-001] Hard-line-break requirement",
      "",
      "  This sentence ends here.  ",
      "  This continues on the next line.",
      "",
      "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF",
      "",
    ].join("\n");

    const pass1 = await runFormat({ "req.md": input });
    assertEquals(
      pass1.code,
      0,
      `format should succeed on a hard-line-break body; stderr: ${pass1.stderr}`,
    );

    const out1 = await pass1.readFile("req.md");

    // The hard line break must survive as a backslash continuation.
    assertStringIncludes(
      out1,
      "This sentence ends here.\\\n  This continues on the next line.",
      `hard line break should survive as a backslash continuation; got:\n${out1}`,
    );

    // Idempotency: a second pass must not touch the already-canonical file.
    const pass2 = await runFormat({ "req.md": out1 });
    const out2 = await pass2.readFile("req.md");
    assertEquals(
      out1,
      out2,
      "format must be idempotent on a body containing a hard line break",
    );
  },
);

// ---------------------------------------------------------------------------
// Line-ending tests — STK-WIN-0004.
//
// A CRLF source file must remain CRLF after `markspec fmt`; the
// formatter normalises `\r\n` → `\n` internally so entry bodies and
// AST nodes never carry a `\r`, then restores the original ending on
// write-back. A pure-LF file is never silently converted to CRLF.
// ---------------------------------------------------------------------------

Deno.test(
  "format: CRLF file round-trips byte-stable through format",
  async () => {
    const lfInput = [
      "# CRLF round-trip",
      "",
      "- [REQ-001] Sample requirement",
      "",
      "  The system shall preserve CRLF line endings on write-back.",
      "",
      "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF",
      "",
    ].join("\n");
    const crlfInput = lfInput.replace(/\n/g, "\r\n");

    const { code, readFile } = await runFormat({
      ...CRLF_EDITORCONFIG,
      "req.md": crlfInput,
    });
    assertEquals(code, 0);

    const out = await readFile("req.md");
    // The file remains CRLF — no lone \n introduced, no \r dropped.
    assertEquals(
      out.includes("\r\n"),
      true,
      `output must keep CRLF line endings; got:\n${JSON.stringify(out)}`,
    );
    assertEquals(
      /(?<!\r)\n/.test(out),
      false,
      `output must not contain bare LF (would mix line endings); got:\n${
        JSON.stringify(out)
      }`,
    );
  },
);

Deno.test(
  "format: LF file is not silently converted to CRLF",
  async () => {
    const lfInput = [
      "# LF preservation",
      "",
      "- [REQ-002] LF-only requirement",
      "",
      "  The formatter shall not introduce carriage returns into a pure-LF file.",
      "",
      "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG",
      "",
    ].join("\n");

    const { code, readFile } = await runFormat({ "req.md": lfInput });
    assertEquals(code, 0);

    const out = await readFile("req.md");
    assertEquals(
      out.includes("\r"),
      false,
      `LF input must never grow a CR on output; got:\n${JSON.stringify(out)}`,
    );
  },
);

Deno.test(
  "format: CRLF file with missing ULID — stamped Id stays on its own CRLF-terminated line",
  async () => {
    // The formatter stamps a fresh ULID into the trailer. The new line
    // must use the source file's ending; without that, the line would
    // be CRLF...CRLF...LF...CRLF — mixed.
    const lfInput = [
      "- [REQ-003] Needs a ULID",
      "",
      "  The formatter shall stamp a ULID.",
      "",
    ].join("\n");
    const crlfInput = lfInput.replace(/\n/g, "\r\n");

    const { code, readFile } = await runFormat({
      ...CRLF_EDITORCONFIG,
      "req.md": crlfInput,
    });
    assertEquals(code, 0);

    const out = await readFile("req.md");
    assertEquals(out.includes("\r\n"), true);
    assertEquals(/(?<!\r)\n/.test(out), false);
    // The stamped Id must be a valid ULID on a canonical trailer line.
    assertMatch(out, /^ {6}Id: [0-9A-HJKMNP-TV-Z]{26}\r$/m);
  },
);

Deno.test(
  "format: CRLF file — Id stamped above existing trailers keeps CRLF endings",
  async () => {
    // Mid-block insertion: the new Id line lands between CRLF trailer
    // lines and must not introduce a bare LF.
    const crlfInput = [
      "- [REQ-004] Needs a ULID",
      "",
      "  The formatter shall stamp a ULID.",
      "",
      "      Satisfies: STK_1",
      "      Labels: X",
      "",
    ].join("\r\n");

    const { code, readFile } = await runFormat({
      ...CRLF_EDITORCONFIG,
      "req.md": crlfInput,
    });
    assertEquals(code, 0);

    const out = await readFile("req.md");
    assertEquals(/(?<!\r)\n/.test(out), false);
    assertMatch(
      out,
      /\r\n {6}Id: [0-9A-HJKMNP-TV-Z]{26}\r\n {6}Satisfies: STK_1\r\n {6}Labels: X\r\n$/,
    );
  },
);

// ---------------------------------------------------------------------------
// Whole-document Markdown formatting (ADR-029, #649)
// ---------------------------------------------------------------------------

Deno.test("fmt: aligns misaligned tables in entry bodies (#649)", async () => {
  const input = `- [STK_0006] Misaligned table

  Intro prose.

  | Mode | Longer heading |
  |--|--|
  | Fast | x |
  | Safe | a much longer cell value |

      Id: 01JADYKACKQKGVGHT9K7Y6PBPA
`;
  const { code, readFile } = await runFormat({ "t.md": input });
  assertEquals(code, 0);
  const out = await readFile("t.md");
  assertStringIncludes(out, "| Safe | a much longer cell value |");
  assertStringIncludes(out, "| Fast | x                        |");
});

Deno.test("fmt: wraps ragged prose chapters at 80 columns", async () => {
  const long =
    "This overview chapter line is deliberately much longer than the eighty column limit so the formatter must wrap it.";
  const input =
    `# Overview\n\n${long}\n\n- [STK_0007] E\n\n  B.\n\n      Id: 01JADYKACKQKGVGHT9K7Y6PBPC\n`;
  const { code, readFile } = await runFormat({ "t.md": input });
  assertEquals(code, 0);
  const out = await readFile("t.md");
  for (const line of out.split("\n")) {
    if (line.length > 80 && !line.includes("|")) {
      throw new Error(`prose line exceeds 80 cols: ${line}`);
    }
  }
});

Deno.test("fmt: soft-limit contract — wide tables and long URLs stay single-line", async () => {
  const url =
    "<https://example.com/a/very/long/url/that/exceeds/eighty/columns/deliberately/xyz>";
  const input =
    `Prose with ${url} inside.\n\n| A wide table heading here | another wide heading here | third wide heading |\n|--|--|--|\n| a | b | c |\n`;
  const { code, readFile } = await runFormat({ "t.md": input });
  assertEquals(code, 0);
  const out = await readFile("t.md");
  assertStringIncludes(out, "https://example.com/a/very/long/url");
  assertStringIncludes(
    out,
    "| A wide table heading here | another wide heading here | third wide heading |",
  );
});

Deno.test("fmt: preserves CRLF line endings through the markdown pass", async () => {
  const input = "Ragged\r\nprose line that is short.\r\n";
  const { code, readFile } = await runFormat({
    ...CRLF_EDITORCONFIG,
    "t.md": input,
  });
  assertEquals(code, 0);
  const out = await readFile("t.md");
  assertStringIncludes(out, "\r\n");
  assertEquals(
    out.includes("\n") && !out.replace(/\r\n/g, "").includes("\n"),
    true,
  );
});

Deno.test("fmt --check: exits 1 on markdown-only drift", async () => {
  const { code } = await runFormat(
    { "t.md": "* asterisk bullet\n" },
    ["--check"],
  );
  assertEquals(code, 1);
});

// ---------------------------------------------------------------------------
// ADR-029 scope guard — the whole-document markdown pass must never touch
// source files, even when passed explicitly on the command line.
// ---------------------------------------------------------------------------

Deno.test("fmt: never rewrites source files passed explicitly (ADR-029 scope guard)", async () => {
  const rust =
    'fn main() {\n    let x = compute(1, 2);\n    println!("{}", x);\n}\n';
  const { code, readFile } = await runFormat({ "main.rs": rust });
  assertEquals(code, 0);
  assertEquals(await readFile("main.rs"), rust);
});

// ---------------------------------------------------------------------------
// Soft-wrapped bracket-title entries (#686)
// ---------------------------------------------------------------------------

Deno.test("fmt: stamps a wrapped-title entry instead of silently skipping it (#686)", async () => {
  // Regression: when the `- [ID] Title` line wrapped onto a second physical
  // line, fmt treated the block as not-an-entry — no Id minted, no
  // diagnostic. Expected: an Id is stamped and the title is kept, wrapped
  // at the line width as prim does (#984).
  const input = [
    "# Requirements",
    "",
    "- [FREQ_0001] The system shall compute a very long descriptive title that",
    "  wraps onto a second physical line for readability",
    "",
    "  The system shall compute the value within 200 ms.",
    "",
    "      Satisfies: STK_0001",
    "",
  ].join("\n");
  const { code, readFile } = await runFormat({ "req.md": input });
  assertEquals(code, 0);
  const output = await readFile("req.md");
  // A real ULID (Crockford base32, 26 chars) was minted.
  assertMatch(output, /^\s*Id: [0-9A-HJKMNP-TV-Z]{26}$/m);
  // Title kept, wrapped at the line width (#984).
  assertStringIncludes(
    output,
    "- [FREQ_0001] The system shall compute a very long descriptive title " +
      "that wraps\n  onto a second physical line for readability\n",
  );
  // Body preserved.
  assertStringIncludes(
    output,
    "The system shall compute the value within 200 ms.",
  );
});

Deno.test("format: preserves nested shorter fence blank lines (#705)", async () => {
  const input = [
    "- [TST_FM_0705] Example",
    "",
    "  ````markdown",
    "  ```text",
    "  alpha",
    "",
    "",
    "  beta",
    "  ```",
    "  ````",
    "",
    "      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV",
    "",
  ].join("\n");
  const result = await runFormat({ "req.md": input });
  assertEquals(result.code, 0, result.stderr);
  assertStringIncludes(await result.readFile("req.md"), "alpha\n\n\n");
});

Deno.test("format: tab marker output passes check and a second fmt", async () => {
  const { markspecInDir, markspecPersist } = await import("./helpers.ts");
  const run = await markspecPersist(["fmt", "req.md"], {
    "req.md":
      "-\t[REQ-001] Title\n\n    The system SHALL work.\n\n        Labels: DRAFT\n",
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    const output = await Deno.readTextFile(join(run.dir, "req.md"));
    assertMatch(output, /\n {6}Id: [0-9A-HJKMNP-TV-Z]{26}\n/);
    assertEquals(
      output.replace(/[0-9A-HJKMNP-TV-Z]{26}/g, "<ID>"),
      "- [REQ-001] Title\n\n  The system shall work.\n\n      Id: <ID>\n      Labels: DRAFT\n",
    );
    const check = await markspecInDir(run.dir, ["check", "req.md"]);
    assertEquals(check.code, 0, check.stderr);
    const again = await markspecInDir(run.dir, ["fmt", "req.md"]);
    assertEquals(again.code, 0, again.stderr);
    assertEquals(await Deno.readTextFile(join(run.dir, "req.md")), output);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("format: adjacent tab markers retain separate bodies and Ids", async () => {
  const { markspecInDir, markspecPersist } = await import("./helpers.ts");
  const run = await markspecPersist(["fmt", "req.md"], {
    "req.md": "-\t[REQ-001] First\n\n    First body.\n\n" +
      "-\t[REQ-002] Second\n\n    Second body.\n",
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    const output = await Deno.readTextFile(join(run.dir, "req.md"));
    const ids = [...output.matchAll(/Id: ([0-9A-HJKMNP-TV-Z]{26})/g)];
    assertEquals(new Set(ids.map((match) => match[1])).size, 2);
    assertEquals(
      output.replace(/[0-9A-HJKMNP-TV-Z]{26}/g, "<ID>"),
      "- [REQ-001] First\n\n  First body.\n\n      Id: <ID>\n\n" +
        "- [REQ-002] Second\n\n  Second body.\n\n      Id: <ID>\n",
    );
    const check = await markspecInDir(run.dir, ["check", "req.md"]);
    assertEquals(check.code, 0, check.stderr);
    const again = await markspecInDir(run.dir, ["fmt", "req.md"]);
    assertEquals(again.code, 0, again.stderr);
    assertEquals(await Deno.readTextFile(join(run.dir, "req.md")), output);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("format: nested tab marker keeps its list hierarchy and Id", async () => {
  const { markspecInDir, markspecPersist } = await import("./helpers.ts");
  const run = await markspecPersist(["fmt", "req.md"], {
    "req.md": "- Parent\n\n  -\t[REQ-001] Nested\n\n    Body.\n\n" +
      "        Labels: DRAFT\n\n- Sibling\n",
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    const output = await Deno.readTextFile(join(run.dir, "req.md"));
    assertMatch(output, /\n {8}Id: [0-9A-HJKMNP-TV-Z]{26}\n/);
    assertEquals(
      output.replace(/[0-9A-HJKMNP-TV-Z]{26}/g, "<ID>"),
      "- Parent\n\n  - [REQ-001] Nested\n\n    Body.\n\n        Id: <ID>\n" +
        "        Labels: DRAFT\n\n- Sibling\n",
    );
    const again = await markspecInDir(run.dir, ["fmt", "req.md"]);
    assertEquals(again.code, 0, again.stderr);
    assertEquals(await Deno.readTextFile(join(run.dir, "req.md")), output);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("format: refused tab marker stays unchanged while other entries format", async () => {
  const { markspecInDir, markspecPersist } = await import("./helpers.ts");
  const refused = "*\t[REQ-001] Unsafe\n\n    Body SHALL stay.\n\n\n";
  const run = await markspecPersist(["fmt", "req.md"], {
    "req.md": refused +
      "  - child\n\n- [REQ-002] Safe\n\n  Body SHALL change.\n",
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(run.stderr, "warning:");
    assertStringIncludes(run.stderr, "MSL-F013");
    const output = await Deno.readTextFile(join(run.dir, "req.md"));
    assertEquals(output.slice(0, refused.length), refused);
    assertMatch(output, /\n {6}Id: [0-9A-HJKMNP-TV-Z]{26}\n/);
    assertEquals(
      output.replace(/[0-9A-HJKMNP-TV-Z]{26}/g, "<ID>"),
      refused +
        "  - child\n\n- [REQ-002] Safe\n\n  Body shall change.\n\n      Id: <ID>\n",
    );
    const again = await markspecInDir(run.dir, ["fmt", "req.md"]);
    assertEquals(again.code, 0, again.stderr);
    assertStringIncludes(again.stderr, "MSL-F013");
    assertEquals(await Deno.readTextFile(join(run.dir, "req.md")), output);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("format: refused tab marker retains trace values in a project", async () => {
  const { markspecInDir, markspecPersist } = await import("./helpers.ts");
  const targetId = "01HGW2Q8MNP3RSTVWXYZABCDEF";
  const refused =
    `-\t[REQ-001] Unsafe\n\n    Body.\n\n        Satisfies: ${targetId}\n`;
  const input = refused + "\n  - child\n\n- [REQ-002] Safe\n\n  Body.\n\n" +
    `      Satisfies: ${targetId}\n`;
  const run = await markspecPersist(["fmt", "req.md"], {
    "project.yaml": "project:\n  name: test\n",
    "req.md": input,
    "target.md":
      `- [REQ-003] Target\n\n  Target body.\n\n      Id: ${targetId}\n`,
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    const output = await Deno.readTextFile(join(run.dir, "req.md"));
    assertEquals(output.slice(0, refused.length), refused);
    assertStringIncludes(output, "      Satisfies: REQ-003\n");
    const again = await markspecInDir(run.dir, ["fmt", "req.md"]);
    assertEquals(again.code, 0, again.stderr);
    assertEquals(await Deno.readTextFile(join(run.dir, "req.md")), output);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

for (
  const { name, input, refusals } of [
    {
      name: "paragraph outside the entry",
      input: "# T\n\n-\t[REQ-001] Title one\n\n  The system shall do X.\n",
      refusals: 1,
    },
    {
      name: "adjacent refused entries",
      input: "# T\n\n-\t[REQ-001] Title one\n\n  The system shall do X.\n\n" +
        "-\t[REQ-002] Title two\n\n  The system shall do Y.\n",
      refusals: 2,
    },
    {
      name: "nested list outside the entry",
      input:
        "-\t[REQ-001] Title one\n\n  - child\n\n  The system shall do X.\n",
      refusals: 1,
    },
    {
      name: "refused entry inside a nested list",
      input:
        "- Parent\n\n    -\t[REQ-001] Title one\n\n      The system shall do X.\n",
      refusals: 1,
    },
  ]
) {
  Deno.test(`format: tab refusal stays unchanged twice with ${name}`, async () => {
    const { markspecInDir, markspecPersist } = await import("./helpers.ts");
    const first = await markspecPersist(["fmt", "a.md"], {
      "project.yaml": 'name: demo\nversion: "1.0.0"\n',
      "a.md": input,
    });
    try {
      const firstBytes = await Deno.readFile(join(first.dir, "a.md"));
      const second = await markspecInDir(first.dir, ["fmt", "a.md"]);
      const secondBytes = await Deno.readFile(join(first.dir, "a.md"));
      for (const run of [first, second]) {
        assertEquals(run.code, 0, run.stderr);
        assertEquals((run.stderr.match(/MSL-F013/g) ?? []).length, refusals);
      }
      assertEquals(firstBytes, new TextEncoder().encode(input));
      assertEquals(secondBytes, firstBytes);
    } finally {
      await Deno.remove(first.dir, { recursive: true });
    }
  });
}

for (
  const { name, body, childIndent } of [
    { name: "inside the list item", body: "    Body.", childIndent: "  " },
    { name: "outside the list item", body: "  Body.", childIndent: "    " },
  ]
) {
  Deno.test(`format: refused ULID references ${name} produce no check drift`, async () => {
    const { markspecInDir, markspecPersist } = await import("./helpers.ts");
    const targetId = "01HGW2Q8MNP3RSTVWXYZABCDEF";
    const input =
      `-\t[REQ-001] Unsafe\n\n${body}\n\n        Satisfies: ${targetId}\n\n${childIndent}- child\n`;
    const run = await markspecPersist(["fmt"], {
      "project.yaml": "name: test\nversion: 0.1.0\n",
      "req.md": input,
      "target.md": `- [REQ-003] Target\n\n      Id: ${targetId}\n`,
    });
    try {
      assertEquals(run.code, 0, run.stderr);
      assertStringIncludes(run.stderr, "MSL-F013");
      const check = await markspecInDir(run.dir, ["check", "--format", "json"]);
      const diagnostics = JSON.parse(check.stdout) as { code: string }[];
      assertEquals(
        diagnostics.some((d) => d.code === "MSL-F010"),
        false,
        check.stdout,
      );
      assertEquals(
        diagnostics.some((d) => d.code === "MSL-F011"),
        false,
        check.stdout,
      );
      assertEquals(await Deno.readTextFile(join(run.dir, "req.md")), input);
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

Deno.test("format: refusal retains differently indented neighbouring context twice", async () => {
  const { markspecInDir, markspecPersist } = await import("./helpers.ts");
  const input = " -   Plain 973\n- \t[REQ-976] T976\n\n  Labels: X\n";
  const first = await markspecPersist(["fmt", "req.md"], { "req.md": input });
  try {
    const output = await Deno.readTextFile(join(first.dir, "req.md"));
    const second = await markspecInDir(first.dir, ["fmt", "req.md"]);
    for (const run of [first, second]) {
      assertEquals(run.code, 0, run.stderr);
      assertEquals((run.stderr.match(/MSL-F013/g) ?? []).length, 1);
    }
    assertEquals(output, input);
    assertEquals(await Deno.readTextFile(join(first.dir, "req.md")), output);
  } finally {
    await Deno.remove(first.dir, { recursive: true });
  }
});

// ---------------------------------------------------------------------------
// Final newline and `md` fences (#984)
// ---------------------------------------------------------------------------

Deno.test("format: adds a missing final newline", async () => {
  const { code, readFile } = await runFormat({ "doc.md": "# Title\n\nText." });
  assertEquals(code, 0);
  assertEquals(await readFile("doc.md"), "# Title\n\nText.\n");
});

Deno.test("check: reports a missing final newline as MSL-F010", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.writeTextFile(join(dir, ".markspec.yaml"), "");
    await Deno.writeTextFile(join(dir, "doc.md"), "# Title\n\nText.");
    const result = await new Deno.Command("deno", {
      args: ["run", "--allow-read", "--allow-write", CLI_ENTRY, "check"],
      cwd: dir,
      stdout: "piped",
      stderr: "piped",
    }).output();
    const stderr = new TextDecoder().decode(result.stderr);
    assertEquals(result.code, 1);
    assertStringIncludes(stderr, "MSL-F010");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("format: keeps md fence content and formats the prose around it", async () => {
  const fence = "~~~Markdown title=x\n*  item\n\nSome   text.\n~~~";
  const input = `Para   one\nwrapped.\n\n${fence}\n\n\`\`\`md\n*  b\n\`\`\`\n`;
  const { code, readFile, stderr } = await runFormat({ "doc.md": input });
  assertEquals(code, 0);
  const out = await readFile("doc.md");
  assertStringIncludes(out, "Para one wrapped.");
  // dprint may normalize the fence delimiters; the content stays.
  assertStringIncludes(out, "\n*  item\n\nSome   text.\n");
  assertStringIncludes(out, "```md\n*  b\n```");
  assertEquals(stderr.includes("MSL-F012"), false);
});

Deno.test("check: is clean after fmt adds the final newline", async () => {
  const dir = await Deno.makeTempDir();
  const run = (sub: string) =>
    new Deno.Command("deno", {
      args: ["run", "--allow-read", "--allow-write", CLI_ENTRY, sub],
      cwd: dir,
      stdout: "piped",
      stderr: "piped",
    }).output();
  try {
    await Deno.writeTextFile(join(dir, ".markspec.yaml"), "");
    await Deno.writeTextFile(join(dir, "doc.md"), "# Title\n\nText.\t");
    assertEquals((await run("fmt")).code, 0);
    const check = await run("check");
    const stderr = new TextDecoder().decode(check.stderr);
    assertEquals(check.code, 0, stderr);
    assertEquals(stderr.includes("MSL-F010"), false);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("fmt and check agree on wrapped trace-key prose (#1062)", async () => {
  const { markspecInDir, markspecPersist } = await import("./helpers.ts");
  const first = await markspecPersist(["check", "plan.md"], {
    ".editorconfig": "root = true\n[*.md]\nmax_line_length = 33\n",
    "plan.md": `- [REQ-001] Plan

  Consulter le document pour voir Tests : le plan.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
  });
  try {
    assertEquals(first.code, 0, first.stderr + first.stdout);
    const formatted = await markspecInDir(first.dir, ["fmt", "plan.md"]);
    assertEquals(formatted.code, 0, formatted.stderr);
    const checked = await markspecInDir(first.dir, ["check", "plan.md"]);
    assertEquals(checked.code, 0, checked.stderr + checked.stdout);
    const repeated = await markspecInDir(first.dir, [
      "fmt",
      "--check",
      "plan.md",
    ]);
    assertEquals(repeated.code, 0, repeated.stderr);
  } finally {
    await Deno.remove(first.dir, { recursive: true });
  }
});

Deno.test("check explains how to repair an unread identity (#1056)", async () => {
  const { markspec } = await import("./helpers.ts");
  const result = await markspec(["check", "entry.md"], {
    "entry.md": `- [REQ-001] Example

  Body.
  Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
  More prose.
`,
  });
  assertEquals(result.code, 1);
  assertStringIncludes(
    result.stdout + result.stderr,
    "review the Id: at line 4 and place the intended identity in the final trailer",
  );
});
