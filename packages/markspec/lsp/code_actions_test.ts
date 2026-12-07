/**
 * @module lsp/code_actions_test
 *
 * Unit tests for {@linkcode buildCodeActions} — produces LSP code
 * actions (quick fixes) for the diagnostics MarkSpec knows how to
 * mechanically repair.
 */

import { assertEquals } from "@std/assert";
import { format, parse, parseFile, validate } from "../core/mod.ts";
import {
  buildCodeActions,
  type LspDiagnosticLike,
  sourceEntriesForCodeActions,
} from "./code_actions.ts";
import { toLspDiagnostic } from "./diagnostics.ts";

function diag(opts: {
  code: string;
  message: string;
  line: number;
  character: number;
}): LspDiagnosticLike {
  return {
    code: opts.code,
    severity: 2,
    message: opts.message,
    range: {
      start: { line: opts.line, character: opts.character },
      end: { line: opts.line, character: Number.MAX_SAFE_INTEGER },
    },
  };
}

const DOC_WITH_GENERATED = `# Test

- [REQ-001] My requirement

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Superseded-by: 01HGW2Q8MNP3RSTVWXYZABCDEG
`;

const DOC_WITH_TYPO = `# Test

- [REQ-001] My requirement

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: Requirment
`;

const DOC_WITH_DUP_TYPE = `# Test

- [REQ-001] My requirement

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: Requirement
      Type: Specification
`;

const DOC_WITH_CSV_REFS = `# Test

- [REQ-001] My requirement

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      References: ISO-1, ISO-2, ISO-3
`;

const DOC_WITH_EMPTY_LABELS = `# Test

- [REQ-001] My requirement

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Labels: , ,
`;

Deno.test("buildCodeActions: MSL-A012 → remove empty repeatable line", () => {
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A012",
      message:
        "REQ-001: 'Labels' is a repeatable attribute but the value list is empty (spec §1.8)",
      line: 2,
      character: 0,
    }),
  ], DOC_WITH_EMPTY_LABELS);
  assertEquals(actions.length, 1);
  const a = actions[0];
  assertEquals(a.title, "Remove empty 'Labels' line");
  assertEquals(a.kind, "quickfix");
  const edit = a.edit!.changes!["file:///x.md"][0];
  // Labels line is line 7 (0-based); the edit deletes the whole line.
  assertEquals(edit.newText, "");
  assertEquals(edit.range.start.line, 7);
  assertEquals(edit.range.start.character, 0);
  assertEquals(edit.range.end.line, 8);
  assertEquals(edit.range.end.character, 0);
});

Deno.test("buildCodeActions: MSL-A012 with missing source text yields no action", () => {
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A012",
      message:
        "REQ-001: 'Labels' is a repeatable attribute but the value list is empty",
      line: 2,
      character: 0,
    }),
  ]);
  assertEquals(actions, []);
});

const DOC_WITH_EMPTY_SATISFIES = `# Test

- [REQ-001] My requirement

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Satisfies:
`;

const P021_SATISFIES_MSG =
  `REQ-001: trailer line does not match 'Key: Value' syntax (spec section 4.1): "Satisfies:"`;

/** An MSL-P021 diagnostic located on the offending trailer line. */
function p021(line: number, message = P021_SATISFIES_MSG): LspDiagnosticLike {
  return diag({ code: "MSL-P021", message, line, character: 6 });
}

Deno.test("buildCodeActions: MSL-P021 empty-valued trailer → remove line", () => {
  const actions = buildCodeActions("file:///x.md", [
    p021(7),
  ], DOC_WITH_EMPTY_SATISFIES);
  assertEquals(actions.length, 1);
  const a = actions[0];
  assertEquals(a.title, "Remove empty 'Satisfies' line");
  assertEquals(a.kind, "quickfix");
  assertEquals(a.isPreferred, true);
  const edit = a.edit!.changes!["file:///x.md"][0];
  // Satisfies line is line 7 (0-based); the edit deletes the whole line.
  assertEquals(edit.newText, "");
  assertEquals(edit.range.start, { line: 7, character: 0 });
  assertEquals(edit.range.end, { line: 8, character: 0 });
});

Deno.test("buildCodeActions: MSL-P021 does not depend on the message wording", () => {
  const actions = buildCodeActions("file:///x.md", [
    p021(7, "REQ-001: some future wording without a quoted line"),
  ], DOC_WITH_EMPTY_SATISFIES);
  assertEquals(actions.length, 1);
  assertEquals(actions[0].title, "Remove empty 'Satisfies' line");
});

Deno.test("buildCodeActions: MSL-P021 empty Id: with trailing spaces → remove line", () => {
  const doc = `- [REQ-001] My requirement

  Body.

      Id:\u0020\u0020
      Labels: ASIL-B
`;
  const actions = buildCodeActions("file:///x.md", [p021(4)], doc);
  assertEquals(actions.length, 1);
  assertEquals(actions[0].title, "Remove empty 'Id' line");
  const edit = actions[0].edit!.changes!["file:///x.md"][0];
  assertEquals(edit.range.start, { line: 4, character: 0 });
  assertEquals(edit.range.end, { line: 5, character: 0 });
});

Deno.test("buildCodeActions: MSL-P021 non-empty malformed line yields no action", () => {
  const doc = `- [REQ-001] My requirement

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      not a trailer
`;
  const actions = buildCodeActions("file:///x.md", [p021(5)], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-P021 with missing source text yields no action", () => {
  const actions = buildCodeActions("file:///x.md", [p021(7)]);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-P021 ignores an unindented line", () => {
  const doc = `- [REQ-001] My requirement

  Satisfies:
`;
  const actions = buildCodeActions("file:///x.md", [p021(2)], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-P021 on a non-trailer line yields no action", () => {
  // A diagnostic pointing at a title line (or out of range) is not
  // fixable — the fix never scans for a matching line elsewhere.
  const actions = buildCodeActions("file:///x.md", [
    p021(2),
    p021(99),
  ], DOC_WITH_EMPTY_SATISFIES);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-P021 never reaches into the next entry", () => {
  const doc = `- [REQ-001] First

  Body.

      Satisfies:

- [REQ-002] Second

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
      Satisfies:
`;
  const actions = buildCodeActions("file:///x.md", [p021(4)], doc);
  assertEquals(actions.length, 1);
  const edits = actions[0].edit!.changes!["file:///x.md"];
  assertEquals(edits.length, 1);
  // REQ-001's block (and its leading blank) only — REQ-002 untouched.
  assertEquals(edits[0].range.start, { line: 3, character: 0 });
  assertEquals(edits[0].range.end, { line: 5, character: 0 });
});

Deno.test("buildCodeActions: MSL-P021 matches a tab-indented trailer", () => {
  const doc =
    "- [REQ-001] First\n\n  Body.\n\n\tId: 01HGW2Q8MNP3RSTVWXYZABCDEF\n\tSatisfies:\n";
  const actions = buildCodeActions("file:///x.md", [p021(5)], doc);
  assertEquals(actions.length, 1);
  const edit = actions[0].edit!.changes!["file:///x.md"][0];
  assertEquals(edit.range.start, { line: 5, character: 0 });
  assertEquals(edit.range.end, { line: 6, character: 0 });
});

Deno.test("buildCodeActions: MSL-P021 targets the trailer, not a body example", () => {
  const doc = `- [REQ-001] First

  Example:

      Satisfies:

  More body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Satisfies:
`;
  const actions = buildCodeActions("file:///x.md", [p021(9)], doc);
  assertEquals(actions.length, 1);
  const edits = actions[0].edit!.changes!["file:///x.md"];
  assertEquals(edits.length, 1);
  assertEquals(edits[0].range.start, { line: 9, character: 0 });
  assertEquals(edits[0].range.end, { line: 10, character: 0 });
});

Deno.test("buildCodeActions: MSL-P021 drops an all-empty block and its leading blank", () => {
  const doc = `- [REQ-001] First

  Body.

      Id:
      Satisfies:
`;
  const actions = buildCodeActions("file:///x.md", [p021(5)], doc);
  assertEquals(actions.length, 1);
  assertEquals(actions[0].title, "Remove empty trailer lines");
  const edits = actions[0].edit!.changes!["file:///x.md"];
  assertEquals(edits.length, 1);
  // Lines 3 (blank) through 5 removed: the body ends at "  Body.".
  assertEquals(edits[0].range.start, { line: 3, character: 0 });
  assertEquals(edits[0].range.end, { line: 6, character: 0 });
});

Deno.test("buildCodeActions: MSL-P021 removes every empty line in the block", () => {
  const doc = `- [REQ-001] First

  Body.

      Id:
      Labels: ASIL-B
      Satisfies:
`;
  const actions = buildCodeActions("file:///x.md", [p021(6)], doc);
  assertEquals(actions.length, 1);
  const edits = actions[0].edit!.changes!["file:///x.md"];
  assertEquals(edits.map((e) => e.range.start.line), [4, 6]);
});

Deno.test("buildCodeActions: MSL-A011 → rewrite citation CSV as multi-line", () => {
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A011",
      message:
        "REQ-001: 'References' is citation-typed and must use multi-line form (spec §2.3.2)",
      line: 2,
      character: 0,
    }),
  ], DOC_WITH_CSV_REFS);
  assertEquals(actions.length, 1);
  const a = actions[0];
  assertEquals(a.title, "Rewrite 'References' as multi-line");
  assertEquals(a.kind, "quickfix");
  const edit = a.edit!.changes!["file:///x.md"][0];
  // The CSV line (line 7) is replaced with three indented lines,
  // preserving the original 6-space indent.
  assertEquals(edit.range.start.line, 7);
  assertEquals(edit.range.start.character, 0);
  assertEquals(edit.range.end.line, 8);
  assertEquals(edit.range.end.character, 0);
  assertEquals(
    edit.newText,
    "      References: ISO-1\n      References: ISO-2\n      References: ISO-3\n",
  );
});

Deno.test("buildCodeActions: MSL-A011 with a single value yields no action", () => {
  const doc = `# Test\n\n      References: ISO-1\n`;
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A011",
      message:
        "REQ-001: 'References' is citation-typed and must use multi-line form",
      line: 0,
      character: 0,
    }),
  ], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-A013 → remove duplicate single-cardinality lines", () => {
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A013",
      message:
        "REQ-001: 'Type' is single-cardinality but appears more than once (spec §1.8)",
      line: 2,
      character: 0,
    }),
  ], DOC_WITH_DUP_TYPE);
  assertEquals(actions.length, 1);
  const a = actions[0];
  assertEquals(a.title, "Remove duplicate 'Type' line(s)");
  assertEquals(a.kind, "quickfix");
  const edits = a.edit!.changes!["file:///x.md"];
  // First Type line (line 7) is kept; the duplicate (line 8) is
  // deleted. Exactly one edit, covering line 8's full line.
  assertEquals(edits.length, 1);
  assertEquals(edits[0].newText, "");
  assertEquals(edits[0].range.start.line, 8);
  assertEquals(edits[0].range.start.character, 0);
  assertEquals(edits[0].range.end.line, 9);
  assertEquals(edits[0].range.end.character, 0);
});

Deno.test("buildCodeActions: MSL-A013 with only one occurrence yields no action", () => {
  // Defensive: a single Type line means nothing to dedup.
  const doc = `# Test\n\n      Type: Requirement\n`;
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A013",
      message:
        "REQ-001: 'Type' is single-cardinality but appears more than once",
      line: 0,
      character: 0,
    }),
  ], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-T020 → suggest closest core type", () => {
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-T020",
      message:
        "REQ-001: Type: 'Requirment' is not a core type or a profile-declared type",
      line: 2,
      character: 0,
    }),
  ], DOC_WITH_TYPO);
  // Should suggest 'Requirement' (closest match).
  const reqAction = actions.find((a) => a.title.includes("Requirement"));
  assertEquals(
    reqAction !== undefined,
    true,
    `expected a 'Requirement' suggestion, got: ${
      actions.map((a) => a.title).join(", ")
    }`,
  );
  const edit = reqAction!.edit!.changes!["file:///x.md"][0];
  assertEquals(edit.newText, "Requirement");
  // Line 7 (0-based) is the `Type: Requirment` line. Column 12 is
  // where 'Requirment' starts (after `      Type: `).
  assertEquals(edit.range.start.line, 7);
  assertEquals(edit.range.start.character, 12);
  assertEquals(edit.range.end.character, 22); // 12 + 'Requirment'.length
});

Deno.test("buildCodeActions: MSL-T020 with valid core type far from any match yields no action", () => {
  // 'Xyz' has edit distance >3 to every core type → no suggestion.
  const doc = `# Test\n\n      Type: Xyz\n`;
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-T020",
      message: "REQ-001: Type: 'Xyz' is not a core type",
      line: 0,
      character: 0,
    }),
  ], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-A030 → remove generated-attribute line", () => {
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A030",
      message:
        "REQ-001: 'Superseded-by' has generated origin and must not appear in source",
      line: 2,
      character: 0,
    }),
  ], DOC_WITH_GENERATED);
  assertEquals(actions.length, 1);
  const a = actions[0];
  assertEquals(a.title, "Remove 'Superseded-by' line");
  assertEquals(a.kind, "quickfix");
  const edit = a.edit!.changes!["file:///x.md"][0];
  // The Superseded-by line is line 7 (0-based) of DOC_WITH_GENERATED.
  // The TextEdit covers the entire line including its trailing newline.
  assertEquals(edit.newText, "");
  assertEquals(edit.range.start.line, 7);
  assertEquals(edit.range.start.character, 0);
  assertEquals(edit.range.end.line, 8);
  assertEquals(edit.range.end.character, 0);
});

Deno.test("buildCodeActions: MSL-A030 with missing source text yields no action", () => {
  // Without the document text, the helper can't locate the line.
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A030",
      message: "REQ-001: 'Derives' has generated origin",
      line: 2,
      character: 0,
    }),
  ]);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-M060 → lowercase keyword quick fix", () => {
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-M060",
      message: "REQ-001: modal keyword 'SHALL' in body prose is uppercase",
      line: 4,
      character: 14,
    }),
  ]);
  assertEquals(actions.length, 1);
  const a = actions[0];
  assertEquals(a.title, "Lowercase 'shall'");
  assertEquals(a.kind, "quickfix");
  assertEquals(a.isPreferred, true);
  const edit = a.edit!.changes!["file:///x.md"][0];
  assertEquals(edit.newText, "shall");
  assertEquals(edit.range.start.line, 4);
  assertEquals(edit.range.start.character, 14);
  assertEquals(edit.range.end.line, 4);
  // 'SHALL' is 5 chars.
  assertEquals(edit.range.end.character, 19);
});

Deno.test("buildCodeActions: MSL-M060 with NOT suffix → lowercases both tokens", () => {
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-M060",
      message: "REQ-001: modal keyword 'MUST NOT' in body prose is uppercase",
      line: 0,
      character: 10,
    }),
  ]);
  assertEquals(actions.length, 1);
  const edit = actions[0].edit!.changes!["file:///x.md"][0];
  assertEquals(edit.newText, "must not");
  assertEquals(edit.range.end.character, 18);
});

Deno.test("buildCodeActions: unrelated diagnostic code yields no action", () => {
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-T020",
      message: "REQ-001: Type: 'NotARealType' is not a core type",
      line: 5,
      character: 0,
    }),
  ]);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: empty diagnostics list yields empty actions", () => {
  assertEquals(buildCodeActions("file:///x.md", []), []);
});

Deno.test("buildCodeActions: MSL-M060 with malformed message yields no action", () => {
  // Missing the 'KEYWORD' single-quoted token in the message.
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-M060",
      message: "REQ-001: something went wrong",
      line: 0,
      character: 0,
    }),
  ]);
  assertEquals(actions, []);
});

// ─────────────────────────────────────────────────────────────────────
// Task 27 — MSL-L / MSL-S code actions
// ─────────────────────────────────────────────────────────────────────

Deno.test("MSL-L310: code action adds Reference-url placeholder", () => {
  const docText = `- [@ISO-26262-6] ISO 26262 Part 6

      Id: urn:iso:std:iso:26262:-6:ed-2
`;
  const actions = buildCodeActions(
    "file:///t.md",
    [diag({
      code: "MSL-L310",
      message: "Reference 'ISO-26262-6' has no Reference-url:",
      line: 0,
      character: 0,
    })],
    docText,
  );
  assertEquals(actions.length, 1);
  assertEquals(actions[0].title.includes("Reference-url"), true);
});

Deno.test("MSL-L010: the listing diagnostic gets no Reference-url action (#1146)", () => {
  const docText = `- [@ISO-26262-6] ISO 26262 Part 6

      Id: urn:iso:std:iso:26262:-6:ed-2
`;
  const actions = buildCodeActions(
    "file:///t.md",
    [diag({
      code: "MSL-L010",
      message: "redundant directive '<!-- markspec:references -->'",
      line: 0,
      character: 0,
    })],
    docText,
  );
  assertEquals(actions, []);
});

Deno.test("MSL-S003: code action replaces newest-wins with manual", () => {
  const docText = `conflict:
  default: newest-wins
`;
  const actions = buildCodeActions(
    "file:///jira.yaml",
    [diag({
      code: "MSL-S003",
      message: "Unknown conflict policy 'newest-wins'",
      line: 1,
      character: 11,
    })],
    docText,
  );
  assertEquals(actions.length, 1);
  assertEquals(actions[0].title.includes("manual"), true);
});

Deno.test("MSL-S002: code action removes locked: true line", () => {
  const docText = `attributes:
  - markspec: Labels
    external: labels
    direction: outbound
    locked: true
`;
  const actions = buildCodeActions(
    "file:///jira.yaml",
    [diag({
      code: "MSL-S002",
      message:
        "Attribute 'Labels': locked: true contradicts direction: outbound",
      line: 4,
      character: 4,
    })],
    docText,
  );
  assertEquals(actions.length, 1);
  assertEquals(actions[0].title.toLowerCase().includes("locked"), true);
});

Deno.test("MSL-S010: code action surfaces connector-required workflow note", () => {
  const actions = buildCodeActions(
    "file:///t.md",
    [diag({
      code: "MSL-S010",
      message: "Locked attribute 'Title' was edited locally",
      line: 0,
      character: 0,
    })],
    "(any text — handler doesn't read it)",
  );
  assertEquals(actions.length, 1);
  assertEquals(actions[0].title.toLowerCase().includes("upstream"), true);
});

Deno.test("buildCodeActions: MSL-P021 fix lines up with the parser's location", async () => {
  const { diagnostics } = await parseFile(DOC_WITH_EMPTY_SATISFIES, {
    file: "/x.md",
  });
  const lspDiags = diagnostics
    .filter((d) => d.code === "MSL-P021")
    .map(toLspDiagnostic);
  assertEquals(lspDiags.length, 1);
  assertEquals(lspDiags[0].range.start, { line: 7, character: 6 });
  const actions = buildCodeActions(
    "file:///x.md",
    lspDiags,
    DOC_WITH_EMPTY_SATISFIES,
  );
  assertEquals(actions.length, 1);
  const edit = actions[0].edit!.changes!["file:///x.md"][0];
  assertEquals(edit.range.start, { line: 7, character: 0 });
});

Deno.test("buildCodeActions: MSL-P021 fix lines up after YAML front matter", async () => {
  const doc = `---\ndocument-id: DOC-1\n---\n\n${DOC_WITH_EMPTY_SATISFIES}`;
  const { diagnostics } = await parseFile(doc, { file: "/x.md" });
  const lspDiags = diagnostics
    .filter((d) => d.code === "MSL-P021")
    .map(toLspDiagnostic);
  assertEquals(lspDiags.length, 1);
  const actions = buildCodeActions("file:///x.md", lspDiags, doc);
  assertEquals(actions.length, 1);
  const edit = actions[0].edit!.changes!["file:///x.md"][0];
  // DOC_WITH_EMPTY_SATISFIES's `Satisfies:` (line 7) shifted by 4 lines.
  assertEquals(edit.range.start, { line: 11, character: 0 });
});

// ---------------------------------------------------------------------------
// MSL-P023 — a trailer line is not indented, git style (#914)
// ---------------------------------------------------------------------------

const P023_ULID_A = "01HGW2Q8MNP3RSTVWXYZABCDEF";
const P023_ULID_B = "01HGW2Q8MNP3RSTVWXYZABCDEG";

/** Apply the MSL-P023 quick fix to `doc` and return the edited text. */
async function applyP023Fix(doc: string): Promise<string> {
  const { diagnostics } = await parseFile(doc, { file: "x.md" });
  const p023 = diagnostics.filter((d) => d.code === "MSL-P023").map(
    toLspDiagnostic,
  );
  assertEquals(p023.length, 1);
  const actions = buildCodeActions("file:///x.md", p023, doc);
  assertEquals(actions.length, 1);
  assertEquals(actions[0].title, "Indent trailer block");
  const edits = [...actions[0].edit!.changes!["file:///x.md"]].sort((a, b) =>
    b.range.start.line - a.range.start.line
  );
  const lines = doc.split("\n");
  for (const e of edits) {
    assertEquals(e.range.start.line, e.range.end.line);
    const line = lines[e.range.start.line];
    lines[e.range.start.line] = line.slice(0, e.range.start.character) +
      e.newText + line.slice(e.range.end.character);
  }
  return lines.join("\n");
}

const P023_FIX_CASES: Record<string, string> = {
  "trailer at end of file": `- [REQ-001] My requirement

  Body.

  Id: ${P023_ULID_A}
  Satisfies: REQ-002
`,
  "trailer followed directly by the next list item": `- [REQ-001] One

  Body.

  Id: ${P023_ULID_A}
  Satisfies: REQ-002
- [REQ-002] Two

  Body two.

      Id: ${P023_ULID_B}
`,
  "trailer followed directly by a heading": `- [REQ-001] One

  Body.

  Id: ${P023_ULID_A}
  Satisfies: REQ-002
# Next

- [REQ-002] Two

  Body two.

      Id: ${P023_ULID_B}
`,
  "three-space trailer": `- [REQ-001] My requirement

  Body.

     Id: ${P023_ULID_A}
     Satisfies: REQ-002
`,
  "mixed-indent trailer": `- [REQ-001] My requirement

  Body.

  Id: ${P023_ULID_A}
      Satisfies: REQ-002
`,
  "tab-led trailer": `- [REQ-001] My requirement

  Body.

\tId: ${P023_ULID_A}
\tSatisfies: REQ-002
`,
  "trailer after a lazy-continuation body": `- [REQ-001] My requirement

  Body starts here
and continues lazily.

  Id: ${P023_ULID_A}
  Satisfies: REQ-002
`,
  "git-style entry after a canonical entry": `- [REQ-000] Zero

  Body zero.

      Id: ${P023_ULID_B}

- [REQ-001] One

  Body.

  Id: ${P023_ULID_A}
  Satisfies: REQ-002
`,
  "wide list marker": `-   [REQ-001] My requirement

    Body.

    Id: ${P023_ULID_A}
    Satisfies: REQ-002
`,
};

for (const [name, doc] of Object.entries(P023_FIX_CASES)) {
  Deno.test(`buildCodeActions: MSL-P023 fix matches fmt — ${name}`, async () => {
    const fixed = await applyP023Fix(doc);
    const formatted = format(doc, { file: "x.md" }).output;
    if (name === "trailer after a lazy-continuation body") {
      // fmt also reflows the lazy body line, which the quick fix leaves
      // alone: the trailer lines match, and fmt gives the same result
      // from the fixed text.
      assertEquals(fixed.split("\n").slice(5), formatted.split("\n").slice(5));
      assertEquals(format(fixed, { file: "x.md" }).output, formatted);
    } else {
      assertEquals(fixed, formatted);
    }
    const before = (await parseFile(doc, { file: "x.md" })).entries;
    const after = (await parseFile(fixed, { file: "x.md" })).entries;
    assertEquals(
      after.map((e) => [e.displayId, e.id]),
      before.map((e) => [e.displayId, e.id]),
    );
    assertEquals(
      after.map((e) => e.rawAttributes.map((x) => [x.key, x.value])),
      before.map((e) => e.rawAttributes.map((x) => [x.key, x.value])),
    );
    const ids = after.map((e) => e.id);
    assertEquals(ids.includes(P023_ULID_A), true);
  });
}

Deno.test("buildCodeActions: MSL-P023 without document text → no action", () => {
  const actions = buildCodeActions("file:///x.md", [
    diag({ code: "MSL-P023", message: "x", line: 4, character: 2 }),
  ]);
  assertEquals(actions.length, 0);
});

/** MSL-P023 quick-fix actions for `doc`, from its own diagnostics. */
async function p023Actions(doc: string) {
  const { diagnostics } = await parseFile(doc, { file: "x.md" });
  const p023 = diagnostics.filter((d) => d.code === "MSL-P023").map(
    toLspDiagnostic,
  );
  return { p023, actions: buildCodeActions("file:///x.md", p023, doc) };
}

Deno.test("buildCodeActions: MSL-P023 skips trailer lines already canonical", async () => {
  const { actions } = await p023Actions(P023_FIX_CASES["mixed-indent trailer"]);
  const edits = actions[0].edit!.changes!["file:///x.md"];
  assertEquals(edits.map((e) => e.range.start.line), [4]);
});

Deno.test("buildCodeActions: MSL-P023 offers no fix for a trailer with a continuation line", async () => {
  const doc = `- [REQ-001] My requirement

  Body.

  Id: ${P023_ULID_A}
  Satisfies: REQ-002,
    REQ-003
`;
  const { p023, actions } = await p023Actions(doc);
  assertEquals(p023.length, 1);
  assertEquals(actions, []);
  assertEquals(format(doc, { file: "x.md" }).output, doc);
});

Deno.test("buildCodeActions: MSL-P023 outside the trailer range → no action", async () => {
  const doc = P023_FIX_CASES["trailer at end of file"];
  const { p023 } = await p023Actions(doc);
  const moved = [{
    ...p023[0],
    range: {
      start: { line: 2, character: 2 },
      end: { line: 2, character: 2 },
    },
  }];
  assertEquals(buildCodeActions("file:///x.md", moved, doc), []);
});

Deno.test("buildCodeActions: MSL-A011 keeps an escaped ']' inside a locator (#915)", () => {
  const doc = [
    "- [REQ-001] Title",
    "",
    "  Body.",
    "",
    "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF",
    "      References: x [a\\]b, c], y",
    "",
  ].join("\n");
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A011",
      message: "REQ-001: 'References' is citation-typed",
      line: 0,
      character: 0,
    }),
  ], doc);
  assertEquals(
    actions[0].edit!.changes!["file:///x.md"][0].newText,
    "      References: x [a\\]b, c]\n      References: y\n",
  );
});

Deno.test("buildCodeActions: MSL-A011 splits at a backslash comma outside a locator (#915)", () => {
  const doc = [
    "- [REQ-001] Title",
    "",
    "      References: x\\, y",
    "",
  ].join("\n");
  const actions = buildCodeActions("file:///x.md", [
    diag({ code: "MSL-A011", message: "'References'", line: 0, character: 0 }),
  ], doc);
  assertEquals(
    actions[0].edit!.changes!["file:///x.md"][0].newText,
    "      References: x\\\n      References: y\n",
  );
});

// ---------------------------------------------------------------------------
// Quick fixes stay inside the diagnosed entry's trailer block (#952)
// ---------------------------------------------------------------------------

const BLOCK_ID_A = "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF";
const BLOCK_ID_B = "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG";

/** Two entries; `a` and `b` are the trailer lines of each (after the Id). */
function twoEntries(a: string[], b: string[], eol = "\n"): string {
  return [
    "# Test",
    "",
    "- [REQ-001] First",
    "",
    "  Body.",
    "",
    BLOCK_ID_A,
    ...a,
    "",
    "- [REQ-002] Second",
    "",
    "  Body.",
    "",
    BLOCK_ID_B,
    ...b,
    "",
  ].join(eol);
}

/** A diagnostic located, like the validator's, at REQ-001's title line. */
function titleDiag(code: string, key: string): LspDiagnosticLike {
  return diag({
    code,
    message: `REQ-001: '${key}' is wrong`,
    line: 2,
    character: 0,
  });
}

function editsOf(actions: ReturnType<typeof buildCodeActions>) {
  return actions[0].edit!.changes!["file:///x.md"];
}

Deno.test("buildCodeActions: MSL-A012 picks the empty line, not an earlier same-key line (#952)", () => {
  const a = ["      Labels: ASIL-B", "      Labels: , ,"];
  const doc = twoEntries(a, ["      Labels: , ,"]);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A012", "Labels"),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions).length, 1);
  assertEquals(editsOf(actions)[0].range.start.line, 8);
});

Deno.test("buildCodeActions: MSL-A012 never edits the following entry (#952)", () => {
  // The empty `Labels:` exists only in REQ-002.
  const doc = twoEntries([], ["      Labels: , ,"]);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A012", "Labels"),
  ], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-A012 gives repeated diagnostics their own lines (#952)", () => {
  const doc = twoEntries(["      Labels: , ,", "      Labels: ,"], []);
  const d = titleDiag("MSL-A012", "Labels");
  const actions = buildCodeActions("file:///x.md", [d, d], doc);
  assertEquals(actions.length, 2);
  assertEquals(editsOf(actions)[0].range.start.line, 7);
  assertEquals(
    actions[1].edit!.changes!["file:///x.md"][0].range.start.line,
    8,
  );
});

Deno.test("buildCodeActions: MSL-A012 follows the citation rule, `,` is not empty (#952)", () => {
  const doc = twoEntries(["      References: ,"], []);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A012", "References"),
  ], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-A012 reads a tab-led line and a trailing backslash (#952)", () => {
  const doc = twoEntries(["\tLabels: , ,\\"], []);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A012", "Labels"),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions)[0].range.start.line, 7);
});

Deno.test("buildCodeActions: MSL-A012 works on a CRLF document (#952)", () => {
  const doc = twoEntries(["      Labels: , ,"], [], "\r\n");
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A012", "Labels"),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions)[0].range.start.line, 7);
});

Deno.test("buildCodeActions: MSL-A011 picks the CSV line, not an earlier same-key line (#952)", () => {
  const a = ["      References: ISO-1", "      References: ISO-2, ISO-3"];
  const doc = twoEntries(a, ["      References: ISO-4, ISO-5"]);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A011", "References"),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions).length, 1);
  assertEquals(editsOf(actions)[0].range.start.line, 8);
  assertEquals(
    editsOf(actions)[0].newText,
    "      References: ISO-2\n      References: ISO-3\n",
  );
});

Deno.test("buildCodeActions: MSL-A011 never edits the following entry (#952)", () => {
  // REQ-001 has no `References:`; REQ-002 has a CSV one.
  const doc = twoEntries([], ["      References: ISO-4, ISO-5"]);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A011", "References"),
  ], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-A011 gives repeated diagnostics their own lines (#952)", () => {
  const doc = twoEntries([
    "      References: ISO-1, ISO-2",
    "      References: ISO-3, ISO-4",
  ], []);
  const d = titleDiag("MSL-A011", "References");
  const actions = buildCodeActions("file:///x.md", [d, d], doc);
  assertEquals(actions.length, 2);
  assertEquals(editsOf(actions)[0].range.start.line, 7);
  assertEquals(
    actions[1].edit!.changes!["file:///x.md"][0].range.start.line,
    8,
  );
});

Deno.test("buildCodeActions: MSL-A011 keeps CRLF line endings (#952)", () => {
  const doc = twoEntries(["      References: ISO-1, ISO-2"], [], "\r\n");
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A011", "References"),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(
    editsOf(actions)[0].newText,
    "      References: ISO-1\r\n      References: ISO-2\r\n",
  );
});

Deno.test("buildCodeActions: MSL-A013 removes duplicates only in the diagnosed entry (#952)", () => {
  const a = ["      Type: Requirement", "      Type: Specification"];
  const doc = twoEntries(a, a);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A013", "Type"),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions).length, 1);
  assertEquals(editsOf(actions)[0].range.start.line, 8);
});

Deno.test("buildCodeActions: MSL-A013 never edits the following entry (#952)", () => {
  // REQ-001 has no `Type:`; REQ-002 has two.
  const doc = twoEntries([], [
    "      Type: Requirement",
    "      Type: Specification",
  ]);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A013", "Type"),
  ], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-A013 works on a CRLF document (#952)", () => {
  const doc = twoEntries(
    ["      Type: Requirement", "      Type: Specification"],
    [],
    "\r\n",
  );
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A013", "Type"),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions)[0].range.start.line, 8);
});

Deno.test("buildCodeActions: MSL-A030 removes the line of the diagnosed entry (#952)", () => {
  const doc = twoEntries(["      Superseded-by: REQ-009"], [
    "      Superseded-by: REQ-009",
  ]);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A030", "Superseded-by"),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions)[0].range.start.line, 7);
});

Deno.test("buildCodeActions: MSL-T020 replaces the value of the diagnosed entry (#952)", () => {
  const doc = twoEntries(["      Type: Requirment"], [
    "      Type: Requirment",
  ]);
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-T020",
      message: "REQ-001: Type: 'Requirment' is not a core type",
      line: 2,
      character: 0,
    }),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions).length, 1);
  const edit = editsOf(actions)[0];
  assertEquals(edit.newText, "Requirement");
  assertEquals(edit.range.start, { line: 7, character: 12 });
  assertEquals(edit.range.end, { line: 7, character: 22 });
});

Deno.test("buildCodeActions: MSL-P021 regression guard, edits stay in the diagnosed entry (#952)", () => {
  // The parser does not count an empty `Key:` line as trailer, so this fix
  // keeps its own contiguous-run bound. The old code passed this test too.
  const doc = twoEntries(["      Satisfies:"], ["      Satisfies:"]);
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-P021",
      message: "malformed trailer line",
      line: 7,
      character: 6,
    }),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions).length, 1);
  assertEquals(editsOf(actions)[0].range.start.line, 7);
});

Deno.test("buildCodeActions: MSL-A012 skips a `Key :` line the parser skips (#952)", () => {
  // `Labels : ,` is inside the trailer block but is not an attribute line.
  const doc = twoEntries(
    ["      Labels: a \\", "      Labels : ,", "      Labels: ,"],
    [],
  );
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A012", "Labels"),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions)[0].range.start.line, 9);
});

Deno.test("buildCodeActions: MSL-A013 ignores empty-value lines (#952)", () => {
  const doc = twoEntries([
    "      Type: Requirement",
    "      Type: \\",
    "      Type: Specification",
  ], []);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A013", "Type"),
  ], doc);
  assertEquals(actions.length, 1);
  const edits = editsOf(actions);
  assertEquals(edits.length, 1);
  assertEquals(edits[0].range.start.line, 9);
});

Deno.test("buildCodeActions: MSL-A030 never removes a same-key line of the following entry (#965)", () => {
  const doc = twoEntries([], ["      Superseded-by: REQ-009"]);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A030", "Superseded-by"),
  ], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: MSL-T020 never edits a same-value line of the following entry (#965)", () => {
  const doc = twoEntries([], ["      Type: Requirment"]);
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-T020",
      message: "REQ-001: Type: 'Requirment' is not a core type",
      line: 2,
      character: 0,
    }),
  ], doc);
  assertEquals(actions, []);
});

/** Source files in three comment layouts; each holds two entries. */
const SOURCE_LAYOUTS: Record<string, (a: string[], b: string[]) => string> = {
  "x.rs (/// comments)": (a, b) =>
    [
      "/// [REQ-001] First",
      "///",
      "///     Id: 01HGW2Q8MNP3RSTVWXYZABCDEF",
      ...a.map((l) => `///     ${l}`),
      "fn a() {}",
      "",
      "/// [REQ-002] Second",
      "///",
      "///     Id: 01HGW2Q8MNP3RSTVWXYZABCDEG",
      ...b.map((l) => `///     ${l}`),
      "fn b() {}",
      "",
    ].join("\n"),
  "x.rs (* block comment)": (a, b) =>
    [
      "/**",
      " * [REQ-001] First",
      " *",
      " *     Id: 01HGW2Q8MNP3RSTVWXYZABCDEF",
      ...a.map((l) => ` *     ${l}`),
      " */",
      "fn a() {}",
      "",
      "/**",
      " * [REQ-002] Second",
      " *",
      " *     Id: 01HGW2Q8MNP3RSTVWXYZABCDEG",
      ...b.map((l) => ` *     ${l}`),
      " */",
      "fn b() {}",
      "",
    ].join("\n"),
  "x.rs (block comment, no * prefix)": (a, b) =>
    [
      "/**",
      "    [REQ-001] First",
      "",
      "        Id: 01HGW2Q8MNP3RSTVWXYZABCDEF",
      ...a.map((l) => `        ${l}`),
      "*/",
      "fn a() {}",
      "",
      "/**",
      "    [REQ-002] Second",
      "",
      "        Id: 01HGW2Q8MNP3RSTVWXYZABCDEG",
      ...b.map((l) => `        ${l}`),
      "*/",
      "fn b() {}",
      "",
    ].join("\n"),
};

/** The 0-based line of the first line that holds `needle`. */
function lineOf(text: string, needle: string): number {
  return text.split("\n").findIndex((l) => l.includes(needle));
}

async function sourceActions(
  text: string,
  diagnostic: LspDiagnosticLike,
) {
  const parsed = await parseFile(text, { file: "/x.rs" });
  return buildCodeActions("file:///x.rs", [diagnostic], text, parsed.entries);
}

Deno.test("buildCodeActions: a source file with no entries gets no A030 or T020 fix, but keeps M060 (#965)", () => {
  // The text is a valid Markdown entry block; a source file must not take
  // the Markdown path.
  const text = twoEntries([
    "      Superseded-by: REQ-009",
    "      Type: Requirment",
  ], []);
  const actions = buildCodeActions(
    "file:///x.rs",
    [
      titleDiag("MSL-A030", "Superseded-by"),
      diag({
        code: "MSL-T020",
        message: "REQ-001: Type: 'Requirment' is not a core type",
        line: 2,
        character: 0,
      }),
      diag({
        code: "MSL-M060",
        message: "REQ-001: modal keyword 'SHALL' in body prose is uppercase",
        line: 4,
        character: 2,
      }),
    ],
    text,
    [],
  );
  assertEquals(actions.map((a) => a.title), ["Lowercase 'shall'"]);
});

for (const [name, layout] of Object.entries(SOURCE_LAYOUTS)) {
  const titleLine = (text: string) => lineOf(text, "[REQ-001]");

  Deno.test(`buildCodeActions: MSL-A030 removes the right line in ${name} (#965)`, async () => {
    const text = layout(["Superseded-by: REQ-009"], []);
    const actions = await sourceActions(
      text,
      diag({
        code: "MSL-A030",
        message: "REQ-001: 'Superseded-by' has generated origin",
        line: titleLine(text),
        character: 0,
      }),
    );
    assertEquals(actions.length, 1);
    const edit = actions[0].edit!.changes!["file:///x.rs"];
    assertEquals(edit.length, 1);
    assertEquals(edit[0].range.start.line, lineOf(text, "Superseded-by"));
    assertEquals(edit[0].range.end.line, lineOf(text, "Superseded-by") + 1);
  });

  Deno.test(`buildCodeActions: MSL-A030 skips a same-key line of the following entry in ${name} (#965)`, async () => {
    const text = layout([], ["Superseded-by: REQ-009"]);
    const actions = await sourceActions(
      text,
      diag({
        code: "MSL-A030",
        message: "REQ-001: 'Superseded-by' has generated origin",
        line: titleLine(text),
        character: 0,
      }),
    );
    assertEquals(actions, []);
  });

  Deno.test(`buildCodeActions: MSL-T020 replaces the right value in ${name} (#965)`, async () => {
    const text = layout(["Type: Requirment"], []);
    const actions = await sourceActions(
      text,
      diag({
        code: "MSL-T020",
        message: "REQ-001: Type: 'Requirment' is not a core type",
        line: titleLine(text),
        character: 0,
      }),
    );
    assertEquals(actions.length, 1);
    const edit = actions[0].edit!.changes!["file:///x.rs"][0];
    const line = lineOf(text, "Type: Requirment");
    assertEquals(edit.newText, "Requirement");
    assertEquals(edit.range.start.line, line);
    assertEquals(
      edit.range.start.character,
      text.split("\n")[line].indexOf("Requirment"),
    );
  });

  Deno.test(`buildCodeActions: MSL-T020 skips a same-value line of the following entry in ${name} (#965)`, async () => {
    const text = layout([], ["Type: Requirment"]);
    const actions = await sourceActions(
      text,
      diag({
        code: "MSL-T020",
        message: "REQ-001: Type: 'Requirment' is not a core type",
        line: titleLine(text),
        character: 0,
      }),
    );
    assertEquals(actions, []);
  });
}

Deno.test("buildCodeActions: MSL-A012 strips a continuation backslash before trailing spaces (#952)", () => {
  for (const tail of ["\\  ", "\\\t"]) {
    const doc = twoEntries([`      Labels: , ,${tail}`], []);
    const actions = buildCodeActions("file:///x.md", [
      titleDiag("MSL-A012", "Labels"),
    ], doc);
    assertEquals(actions.length, 1);
    assertEquals(editsOf(actions)[0].range.start.line, 7);
  }
});

Deno.test("buildCodeActions: MSL-A012 for two keys on one entry gives one action per line (#952)", () => {
  const doc = twoEntries(["      Labels: ,", "      External-id: ,"], []);
  const actions = buildCodeActions("file:///x.md", [
    titleDiag("MSL-A012", "Labels"),
    titleDiag("MSL-A012", "External-id"),
  ], doc);
  assertEquals(actions.length, 2);
  assertEquals(editsOf(actions)[0].range.start.line, 7);
  assertEquals(
    actions[1].edit!.changes!["file:///x.md"][0].range.start.line,
    8,
  );
});

Deno.test("buildCodeActions: a diagnostic after the trailer yields no action (#952)", () => {
  const doc = twoEntries([], ["      Labels: , ,"]);
  const last = doc.split("\n").length - 1; // the blank line after REQ-002
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A012",
      message: "REQ-002: 'Labels' is wrong",
      line: last,
      character: 0,
    }),
  ], doc);
  assertEquals(actions, []);
});

Deno.test("buildCodeActions: real MSL-A012 diagnostics fix the right lines (#952)", async () => {
  const doc = twoEntries(
    ["      Labels: ASIL-B", "      Labels: , ,"],
    ["      Labels: , ,"],
  );
  const { diagnostics } = await parseFile(doc, { file: "/x.md" });
  const all = [...diagnostics, ...validate(parse(doc)).diagnostics];
  const a012 = all.filter((d) => d.code === "MSL-A012").map(toLspDiagnostic);
  assertEquals(a012.length, 2);
  const actions = buildCodeActions("file:///x.md", a012, doc);
  assertEquals(actions.length, 2);
  assertEquals(editsOf(actions)[0].range.start.line, 8);
  assertEquals(
    actions[1].edit!.changes!["file:///x.md"][0].range.start.line,
    15,
  );
});

// ---------------------------------------------------------------------------
// #965 review pass 1: comment close, owner selection, D2, wiring, bounds
// ---------------------------------------------------------------------------

const ID_LINE = "01HGW2Q8MNP3RSTVWXYZABCDEF";
const A030_DIAG = (line: number) =>
  diag({
    code: "MSL-A030",
    message: "REQ-001: 'Superseded-by' has generated origin",
    line,
    character: 0,
  });
const T020_DIAG = (line: number, value = "Requirment") =>
  diag({
    code: "MSL-T020",
    message: `REQ-001: Type: '${value}' is not a core type`,
    line,
    character: 0,
  });

Deno.test("buildCodeActions: MSL-A030 keeps the comment close of a *-prefixed block (#965)", async () => {
  const text = [
    "/**",
    " * [REQ-001] First",
    " *",
    ` *     Id: ${ID_LINE}`,
    " *     Superseded-by: REQ-009 */",
    "fn a() {}",
    "",
  ].join("\n");
  const actions = await sourceActions(text, A030_DIAG(1));
  assertEquals(actions.length, 1);
  const edit = actions[0].edit!.changes!["file:///x.rs"];
  assertEquals(edit.length, 1);
  assertEquals(edit[0].range, {
    start: { line: 4, character: 0 },
    end: { line: 4, character: " *     Superseded-by: REQ-009 */".length },
  });
  assertEquals(edit[0].newText, " */");
});

Deno.test("buildCodeActions: MSL-A030 keeps the comment close of an unprefixed block (#965)", async () => {
  const text = [
    "/**",
    "    [REQ-001] First",
    "",
    `        Id: ${ID_LINE}`,
    "        Superseded-by: REQ-009 */",
    "fn a() {}",
    "",
  ].join("\n");
  const actions = await sourceActions(text, A030_DIAG(1));
  assertEquals(actions.length, 1);
  const edit = actions[0].edit!.changes!["file:///x.rs"];
  assertEquals(edit.length, 1);
  assertEquals(edit[0].range.start, { line: 4, character: 0 });
  assertEquals(edit[0].newText, "        */");
});

Deno.test("buildCodeActions: MSL-A030 deletes a whole line that has no comment close (#965)", async () => {
  const text = SOURCE_LAYOUTS["x.rs (* block comment)"](
    ["Superseded-by: REQ-009"],
    [],
  );
  const actions = await sourceActions(text, A030_DIAG(1));
  assertEquals(actions[0].edit!.changes!["file:///x.rs"][0].newText, "");
});

Deno.test("buildCodeActions: source fixes target the second entry when the diagnostic is on its title (#965)", async () => {
  const layout = SOURCE_LAYOUTS["x.rs (/// comments)"];
  const text = layout(
    ["Superseded-by: REQ-009", "Type: Requirment"],
    ["Superseded-by: REQ-009", "Type: Requirment"],
  );
  const lines = text.split("\n");
  const second = lines.findIndex((l) => l.includes("[REQ-002]"));
  const a030 = await sourceActions(text, A030_DIAG(second));
  assertEquals(
    a030[0].edit!.changes!["file:///x.rs"][0].range.start.line,
    lines.findIndex((l, n) => n > second && l.includes("Superseded-by")),
  );
  const t020 = await sourceActions(text, T020_DIAG(second));
  assertEquals(
    t020[0].edit!.changes!["file:///x.rs"][0].range.start.line,
    lines.findIndex((l, n) => n > second && l.includes("Type:")),
  );
});

Deno.test("buildCodeActions: source fixes work when the diagnostic is on a trailer line (#965)", async () => {
  const text = SOURCE_LAYOUTS["x.rs (/// comments)"](
    ["Superseded-by: REQ-009", "Type: Requirment"],
    [],
  );
  const lines = text.split("\n");
  const attr = lines.findIndex((l) => l.includes("Superseded-by"));
  const a030 = await sourceActions(text, A030_DIAG(attr));
  assertEquals(
    a030[0].edit!.changes!["file:///x.rs"][0].range.start.line,
    attr,
  );
  const typeLine = lines.findIndex((l) => l.includes("Type: Requirment"));
  const t020 = await sourceActions(text, T020_DIAG(typeLine));
  assertEquals(
    t020[0].edit!.changes!["file:///x.rs"][0].range.start.line,
    typeLine,
  );
});

Deno.test("buildCodeActions: source fixes give no action for a diagnostic below the trailer (#965)", async () => {
  const text = SOURCE_LAYOUTS["x.rs (/// comments)"](
    ["Superseded-by: REQ-009", "Type: Requirment"],
    [],
  );
  const code = text.split("\n").findIndex((l) => l.startsWith("fn a"));
  assertEquals(await sourceActions(text, A030_DIAG(code)), []);
  assertEquals(await sourceActions(text, T020_DIAG(code)), []);
});

Deno.test("buildCodeActions: MSL-A030 gives no action when the attribute line does not hold the key (#965)", async () => {
  const text = SOURCE_LAYOUTS["x.rs (/// comments)"](
    ["Superseded-by: REQ-009"],
    [],
  );
  const parsed = await parseFile(text, { file: "/x.rs" });
  const code = text.split("\n").findIndex((l) => l.startsWith("fn a")) + 1;
  const stale = parsed.entries.map((e) => ({
    ...e,
    attributeLines: e.rawAttributes.map(() => code),
  }));
  assertEquals(
    buildCodeActions("file:///x.rs", [A030_DIAG(0)], text, stale),
    [],
  );
});

Deno.test("buildCodeActions: MSL-T020 picks the Type line that holds the bad value (#965)", async () => {
  const lines = ["Type: Requirement", "Type: Requirment"];
  const source = SOURCE_LAYOUTS["x.rs (/// comments)"](lines, []);
  const at = source.split("\n").findIndex((l) => l.includes("Requirment"));
  const sourceFix = await sourceActions(source, T020_DIAG(0));
  assertEquals(
    sourceFix[0].edit!.changes!["file:///x.rs"][0].range.start.line,
    at,
  );
  const doc = twoEntries(lines.map((l) => `      ${l}`), []);
  const mdAt = doc.split("\n").findIndex((l) => l.includes("Requirment"));
  const mdFix = buildCodeActions("file:///x.md", [T020_DIAG(2)], doc);
  assertEquals(editsOf(mdFix)[0].range.start.line, mdAt);
});

Deno.test("buildCodeActions: MSL-T020 edits the value, not the key, when the value is a prefix of it (#965)", () => {
  const doc = twoEntries(["      Type: Typ"], []);
  const actions = buildCodeActions("file:///x.md", [
    T020_DIAG(2, "Typ"),
  ], doc);
  assertEquals(actions.length, 1);
  assertEquals(editsOf(actions)[0].range.start.character, 12);
});

/** An entry with no trailer, then an entry whose trailer holds the keys. */
const NO_TRAILER_THEN_KEYS = [
  "# Test",
  "",
  "- [REQ-001] First",
  "",
  "  Body.",
  "",
  "- [REQ-002] Second",
  "",
  "  Body.",
  "",
  `      Id: ${ID_LINE}`,
  "      Superseded-by: REQ-009",
  "      Type: Requirment",
  "",
].join("\n");

Deno.test("buildCodeActions: Markdown A030 and T020 give no action when the diagnosed entry has no trailer block (#965)", () => {
  assertEquals(
    buildCodeActions("file:///x.md", [A030_DIAG(2)], NO_TRAILER_THEN_KEYS),
    [],
  );
  assertEquals(
    buildCodeActions("file:///x.md", [T020_DIAG(2)], NO_TRAILER_THEN_KEYS),
    [],
  );
});

Deno.test("buildCodeActions: Markdown A030 and T020 give no action for a diagnostic before any entry (#965)", () => {
  assertEquals(
    buildCodeActions("file:///x.md", [A030_DIAG(0)], NO_TRAILER_THEN_KEYS),
    [],
  );
  assertEquals(
    buildCodeActions("file:///x.md", [T020_DIAG(0)], NO_TRAILER_THEN_KEYS),
    [],
  );
});

Deno.test("sourceEntriesForCodeActions: parses a source file that has an A030 diagnostic (#965)", async () => {
  const parsed = [{ displayId: "REQ-001" }] as never;
  let parses = 0;
  const entries = await sourceEntriesForCodeActions(
    "/x.rs",
    "text",
    [{ code: "MSL-M060" }, { code: "MSL-A030" }],
    {
      parse: (_text, options) => {
        parses++;
        assertEquals(options.file, "/x.rs");
        return Promise.resolve({ entries: parsed });
      },
      warn: () => {},
    },
  );
  assertEquals(entries, parsed);
  assertEquals(parses, 1);
});

Deno.test("sourceEntriesForCodeActions: parses for T020 and skips the parse for other codes (#965)", async () => {
  let parses = 0;
  const io = {
    parse: () => {
      parses++;
      return Promise.resolve({ entries: [] });
    },
    warn: () => {},
  };
  await sourceEntriesForCodeActions("/x.rs", "t", [{ code: "MSL-T020" }], io);
  assertEquals(parses, 1);
  const none = await sourceEntriesForCodeActions(
    "/x.rs",
    "t",
    [{ code: "MSL-M060" }, { code: "MSL-A011" }],
    io,
  );
  assertEquals(none, []);
  assertEquals(parses, 1);
});

Deno.test("sourceEntriesForCodeActions: a parse failure gives [] and one warning (#965)", async () => {
  const warnings: string[] = [];
  const entries = await sourceEntriesForCodeActions(
    "/x.rs",
    "t",
    [{ code: "MSL-A030" }],
    {
      parse: () => Promise.reject(new Error("grammar missing")),
      warn: (m) => warnings.push(m),
    },
  );
  assertEquals(entries, []);
  assertEquals(warnings.length, 1);
});

Deno.test("sourceEntriesForCodeActions: a Markdown file gives undefined without parsing (#965)", async () => {
  let parses = 0;
  const entries = await sourceEntriesForCodeActions(
    "/x.md",
    "t",
    [{ code: "MSL-A030" }],
    {
      parse: () => {
        parses++;
        return Promise.resolve({ entries: [] });
      },
      warn: () => {},
    },
  );
  assertEquals(entries, undefined);
  assertEquals(parses, 0);
});

Deno.test("buildCodeActions: MSL-A030 keeps the text after the comment close (#965)", async () => {
  const text = [
    "/**",
    " * [REQ-001] First",
    " *",
    ` *     Id: ${ID_LINE}`,
    " *     Superseded-by: REQ-009 */ fn a() {}",
    "",
  ].join("\n");
  const actions = await sourceActions(text, A030_DIAG(1));
  assertEquals(actions.length, 1);
  assertEquals(
    actions[0].edit!.changes!["file:///x.rs"][0].newText,
    " */ fn a() {}",
  );
});

Deno.test("buildCodeActions: source fixes give no action for a diagnostic before the first entry (#965)", async () => {
  const text = "// header\n\n" +
    SOURCE_LAYOUTS["x.rs (/// comments)"](
      ["Superseded-by: REQ-009", "Type: Requirment"],
      [],
    );
  assertEquals(await sourceActions(text, A030_DIAG(0)), []);
  assertEquals(await sourceActions(text, T020_DIAG(0)), []);
});

/**
 * Entries parsed from a clean source file whose only attribute is
 * `Superseded-by` on the 4th line (0-based 3), and that text with that line
 * replaced by `line`. Models an entry list that is out of date with the text.
 */
async function withReplacedAttributeLine(line: string) {
  const clean = [
    "/// [REQ-001] First",
    "///",
    `///     Id: ${ID_LINE}`,
    "///     Superseded-by: REQ-009",
    "fn a() {}",
    "",
  ];
  const parsed = await parseFile(clean.join("\n"), { file: "/x.rs" });
  const text = clean.map((l, n) => n === 3 ? line : l).join("\n");
  return { text, entries: parsed.entries };
}

Deno.test("buildCodeActions: MSL-A030 does not match a key that is the tail of a longer key (#965)", async () => {
  const { text, entries } = await withReplacedAttributeLine(
    "///     Not-Superseded-by: REQ-009",
  );
  assertEquals(
    buildCodeActions("file:///x.rs", [A030_DIAG(0)], text, entries),
    [],
  );
});

Deno.test("buildCodeActions: MSL-A030 looks for the comment close after the key (#965)", async () => {
  // A close-like text before the key is not the comment close.
  const { text, entries } = await withReplacedAttributeLine(
    "///     a */ Superseded-by: REQ-009",
  );
  const actions = buildCodeActions(
    "file:///x.rs",
    [A030_DIAG(0)],
    text,
    entries,
  );
  assertEquals(actions.length, 1);
  assertEquals(actions[0].edit!.changes!["file:///x.rs"][0].newText, "");
});

Deno.test("buildCodeActions: MSL-A011 on an entry with a nested entry rewrites the parent's line (#928)", () => {
  const doc = `- [REQ-001] Parent

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      References: ISO-1, ISO-2

  - [REQ-003] Child

    Child body.

        Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
        References: ISO-8, ISO-9
`;
  const actions = buildCodeActions("file:///x.md", [
    diag({
      code: "MSL-A011",
      message:
        "REQ-001: 'References' is citation-typed and must use multi-line form",
      line: 0,
      character: 0,
    }),
  ], doc);
  assertEquals(actions.length, 1);
  const edit = actions[0].edit!.changes!["file:///x.md"][0];
  assertEquals(edit.range.start.line, 5);
  assertEquals(
    edit.newText,
    "      References: ISO-1\n      References: ISO-2\n",
  );
});
