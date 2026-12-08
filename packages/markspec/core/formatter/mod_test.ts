/**
 * @module formatter/mod_test
 *
 * Unit tests for the formatter. Exercises `Id:` stamping, CSV
 * expansion on repeatable universal attributes, canonical ordering,
 * and idempotent output.
 */

import { loadMarkdownFormatter } from "./dprint.ts";

import {
  assert,
  assertEquals,
  assertFalse,
  assertStringIncludes,
} from "@std/assert";
import { parseMarkdown } from "../parser/markdown.ts";
import { normalizeProseModals } from "../util/modals.ts";
import {
  format,
  isSentenceInitial,
  normalizeModalKeywords,
  renderAttributeBlock,
} from "./mod.ts";

const MOCK_ULID = "01HGW2Q8MNP3RSTVWXYZABCDEF";
const MOCK_ULID_2 = "01HGW2Q8MNP3RSTVWXYZABCDEG";
const NBSP = String.fromCharCode(0xa0);
const BOM = String.fromCharCode(0xfeff);

const PRESERVE_CONVENTIONS = new Map([
  ["modal-keywords", {
    value: { name: "modal-keywords", settings: { casing: "preserve" } },
    origin: "@test/legacy",
  }],
]);

Deno.test("format: preserves profile-declared modal casing throughout the body", () => {
  const md = `- [REQ-001] Legacy wording

  The system SHALL act When requested.

  - The value MUST remain While enabled.

  > The component SHOULD wait Unless released.

      Id: ${MOCK_ULID}
`;
  const result = format(md, { conventions: PRESERVE_CONVENTIONS });
  assertEquals(result.output, md);
  assertFalse(result.changed);
  assertEquals(
    format(result.output, { conventions: PRESERVE_CONVENTIONS }).output,
    md,
  );
  assertStringIncludes(
    format(md).output,
    "The system shall act when requested.",
  );
});

Deno.test("format: other casing conventions keep the canonical casing", () => {
  const md =
    `- [REQ-001] Wording\n\n  The system SHALL act.\n\n      Id: ${MOCK_ULID}\n`;
  for (const casing of ["rfc2119", "iso"]) {
    const conventions = new Map([
      ["modal-keywords", {
        value: { name: "modal-keywords", settings: { casing } },
        origin: "@test/profile",
      }],
    ]);
    assertStringIncludes(
      format(md, { conventions }).output,
      "The system shall act.",
    );
  }
});

function mockUlid(): () => string {
  const stack = [MOCK_ULID_2, MOCK_ULID];
  return () => stack.pop() ?? MOCK_ULID;
}

// ---------------------------------------------------------------------------
// Id auto-assignment
// ---------------------------------------------------------------------------

Deno.test("format: assigns Id to identified entry with no identity", () => {
  const md = `- [REQ-001] Title

  Body.
`;
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.changed, true);
  assertStringIncludes(result.output, `Id: ${MOCK_ULID}`);
});

Deno.test("format: stamps Id at the head of a trailer block that omits it", () => {
  // The documented authoring path (docs/templates): omit `Id:` and let
  // fmt add it into the existing trailer block.
  const md = `- [SAD_BRK_0001] Title

  Body.

      Satisfies: STK_BRK_0001
      Labels: ASIL-B
`;
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(
    result.output,
    `- [SAD_BRK_0001] Title

  Body.

      Id: ${MOCK_ULID}
      Satisfies: STK_BRK_0001
      Labels: ASIL-B
`,
  );
});

Deno.test("format: empty Id: placeholder is replaced in place, not fenced", () => {
  const md = `- [SAD_X_0001] Title

  Body.

      Id:
      Satisfies: STK_X_0001
`;
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(
    result.output,
    `- [SAD_X_0001] Title

  Body.

      Id: ${MOCK_ULID}
      Satisfies: STK_X_0001
`,
  );
  assert(
    result.diagnostics.some((d) =>
      d.code === "MSL-F001" && d.message.includes("removed empty 'Id:'")
    ),
  );
});

Deno.test("format: empty-valued trailer keeps sibling trace links as trailers", () => {
  // Regression: one blank `Labels:` used to demote the whole block — and
  // its `Satisfies:` link — to fenced body text.
  const md = `- [SAD_X_0001] Title

  Body.

      Satisfies: STK_X_0001
      Labels:
`;
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(
    result.output,
    `- [SAD_X_0001] Title

  Body.

      Id: ${MOCK_ULID}
      Satisfies: STK_X_0001
`,
  );
});

Deno.test("format: all-placeholder trailer block is replaced by a stamped Id", () => {
  const md = `- [SAD_X_0001] Title

  Body.

      Id:
      Satisfies:
      Labels:

- [SAD_X_0002] Two

  Body two.

      Id: ${MOCK_ULID_2}
`;
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(
    result.output,
    `- [SAD_X_0001] Title

  Body.

      Id: ${MOCK_ULID}

- [SAD_X_0002] Two

  Body two.

      Id: ${MOCK_ULID_2}
`,
  );
});

Deno.test("format: body code block with a non-trailer line is left alone", () => {
  const md = `- [SAD_X_0001] Title

  Body.

      Config:
      run --fast
`;
  // Trailing indented code that is not all trailer-shaped is body code:
  // its empty `Config:` line must survive.
  const result = format(md, { generateUlid: mockUlid() });
  assertStringIncludes(result.output, "Config:");
  assertStringIncludes(result.output, "run --fast");
});

Deno.test("format: existing Id is preserved", () => {
  const md = `- [REQ-001] Title

  Body.

  Id: ${MOCK_ULID}
`;
  const result = format(md);
  assertStringIncludes(result.output, `Id: ${MOCK_ULID}`);
  // Only the one Id appears (no duplicate assignment).
  const matches = result.output.match(/Id: /g) ?? [];
  assertEquals(matches.length, 1);
});

Deno.test("format: referenced entry without Id is NOT auto-assigned", () => {
  const md = `- [ISO-26262-6] Standard
`;
  const result = format(md, {
    file: "references.md",
    generateUlid: mockUlid(),
  });
  // Referenced entries' Id is a URI that must be author-provided.
  assertEquals(result.output.includes(MOCK_ULID), false);
});

Deno.test("format: emits MSL-F001 info diagnostic on Id assignment", () => {
  const md = `- [REQ-001] Title

  Body.
`;
  const result = format(md, { generateUlid: mockUlid() });
  const assigned = result.diagnostics.find((d) => d.code === "MSL-F001");
  assertEquals(assigned?.severity, "info");
  assertStringIncludes(assigned?.message ?? "", MOCK_ULID);
});

// ---------------------------------------------------------------------------
// Canonical ordering
// ---------------------------------------------------------------------------

Deno.test("format: canonical order places Id first, universal attrs last", () => {
  const md = `- [REQ-001] Title

  Body.

      Labels: important
      Id: ${MOCK_ULID}
      Supersedes: OLD-001
`;
  const result = format(md);
  const output = result.output;
  // Id: appears before Labels: and Supersedes:.
  const idIdx = output.indexOf("Id:");
  const labelsIdx = output.indexOf("Labels:");
  const supersedesIdx = output.indexOf("Supersedes:");
  assertEquals(idIdx >= 0, true);
  assertEquals(labelsIdx > idIdx, true);
  assertEquals(supersedesIdx > idIdx, true);
});

Deno.test("format: unknown (profile-declared) attributes preserved", () => {
  const md = `- [REQ-001] Title

  Body.

      Id: ${MOCK_ULID}
      Derived-from: PARENT-001
      Labels: one
`;
  const result = format(md);
  // Unknown keys survive the formatter — profile-aware validation handles
  // them separately.
  assertStringIncludes(result.output, "Derived-from: PARENT-001");
  assertStringIncludes(result.output, "Labels: one");
});

// ---------------------------------------------------------------------------
// CSV expansion on repeatable universal attrs
// ---------------------------------------------------------------------------

Deno.test("format: Labels CSV expands to multi-line", () => {
  const md = `- [REQ-001] Title

  Body.

      Id: ${MOCK_ULID}
      Labels: one, two, three
`;
  const result = format(md);
  assertStringIncludes(result.output, "Labels: one");
  assertStringIncludes(result.output, "Labels: two");
  assertStringIncludes(result.output, "Labels: three");
  // CSV on one line should no longer appear as such.
  assertEquals(result.output.includes("one, two, three"), false);
});

Deno.test("format: multi-line Labels preserved", () => {
  const md = `- [REQ-001] Title

  Body.

      Id: ${MOCK_ULID}
      Labels: one
      Labels: two
`;
  const result = format(md);
  assertStringIncludes(result.output, "Labels: one");
  assertStringIncludes(result.output, "Labels: two");
});

// ---------------------------------------------------------------------------
// Idempotence
// ---------------------------------------------------------------------------

Deno.test("format: output is idempotent (format twice = format once)", () => {
  const md = `- [REQ-001] Title

  Body.

      Id: ${MOCK_ULID}
      Labels: important
`;
  const once = format(md);
  const twice = format(once.output);
  assertEquals(twice.output, once.output);
});

Deno.test("format: unchanged-input does not mutate source", () => {
  const md = `- [REQ-001] Title

  Body.

      Id: ${MOCK_ULID}
`;
  const result = format(md);
  // Already canonical form — changed should be false.
  assertEquals(result.changed, false);
});

// ---------------------------------------------------------------------------
// Front matter
// ---------------------------------------------------------------------------

for (
  const [name, yaml, codes] of [
    ["invalid YAML", "labels: [a\n", ["MSL-D001"]],
    ["non-mapping YAML", "\nProse.\n\n", ["MSL-D001"]],
    ["non-mapping metadata", "metadata: draft\n", ["MSL-D001"]],
    ["retired status", "status: draft\n", ["MSL-D002"]],
    ["a YAML comment", "labels: [a] # Keep this comment\n", []],
    ["an unknown key", "layout: p\n", ["MSL-D001"]],
  ] as const
) {
  Deno.test(`format: preserves ${name} while formatting the body`, () => {
    const block = `---\n${yaml}--- \t\n\n`;
    const options = { file: "doc.md" };
    const result = format(block + "# Title", options);
    assertEquals(
      result.diagnostics.map((d) => [d.code, d.location?.file]),
      codes.map((code) => [code, "doc.md"]),
    );
    assertEquals(result.output, block + "# Title\n");
    assertEquals(format(result.output, options).changed, false);
    assertEquals(result.preservedRanges, [
      { start: 0, end: block.split("\n").length - 1 },
    ]);
  });
}

Deno.test("format: normalizes an entry trailer below preserved front matter", () => {
  const block = "---\nlayout: p\n---\n\n";
  const result = format(
    `${block}- [REQ-001] Title\n\n  Body.\n\n      Labels: A, B\n`,
    { file: "doc.md", generateUlid: mockUlid() },
  );
  assertEquals(result.output.slice(0, block.length), block);
  assertStringIncludes(result.output, `      Id: ${MOCK_ULID}\n`);
  assertStringIncludes(result.output, "      Labels: A\n      Labels: B\n");
});

Deno.test("format: removes forbidden keys only from a block it rewrites", () => {
  const yaml = "title: In YAML\nauthor: Alice\nlabels: [a]\n";
  const body = "# In Markdown\n";
  const result = format(`---\n${yaml}---\n\n${body}`);
  assertEquals(result.output, `---\nlabels: [a]\n---\n\n${body}`);
  assertEquals(result.diagnostics.map((d) => d.code), ["MSL-D001", "MSL-D001"]);

  const preserved = `---\n${yaml}layout: p\n---\n\n${body}`;
  assertEquals(format(preserved).output, preserved);
});

Deno.test("format: keeps inline dashes inside a front-matter value", () => {
  const input = "---\ndocument-id: A---B\n---\n\n# Title\n";
  assertEquals(format(input).output, input);
});

for (
  const [name, core, metadata] of [
    [
      "octal numbers",
      "document-id: 0123\nexternal-id: 0123\n",
      "  code: 0123\n",
    ],
    ["decimals", "document-type: 1.10\n", "  version: 1.10\n"],
    ["dates", "external-id: 2026-01-01\n", "  released: 2026-01-01\n"],
    [
      "large integers",
      "references: 12345678901234567890\n",
      "  big: 12345678901234567890\n",
    ],
    [
      "anchors and aliases",
      "deprecated: &top x\nsupersedes: *top\n",
      "  base: &b x\n  copy: *b\n",
    ],
  ]
) {
  Deno.test(`format: keeps the source of ${name} in core keys and metadata`, () => {
    const nested = `metadata:\n${metadata}`;
    const first = format(`---\n${nested}${core}---\n\n`);
    assertEquals(first.output, `---\n${core}${nested}---\n\n`);
    assertEquals(first.diagnostics, []);
    assertEquals(format(first.output).changed, false);
  });
}

Deno.test("format: reorders whole front-matter segments and drops the forbidden segment", () => {
  const metadata = "metadata:\n    owner: 'équipe'\n";
  const labels = "labels: [a, 'b']\n\n";
  const defaults = "default-attributes:\n    Status:  reviewed \n";
  const removed = "description: |\n    Entire forbidden segment.\n\n";
  const references = "references:\n    - REF-1\n    - REF-2\n";
  const input =
    `---\n\n${metadata}${defaults}${removed}${references}${labels}document-id: D\n--- \t\n# Title\n`;
  const result = format(input);
  assertEquals(
    result.output,
    `---\n\ndocument-id: D\n${labels}${defaults}${references}${metadata}---\n\n# Title\n`,
  );
  assertEquals(result.diagnostics.map((d) => d.code), ["MSL-D001"]);
  assertEquals(format(result.output).changed, false);
});

Deno.test("format: normalizes delimiters around byte-stable canonical front-matter YAML", () => {
  const yaml = "\n  \n" +
    'document-id:\t  "véhicule\tcafé"  \n\n' +
    "labels: [a, 'b']\nmetadata: { version: 1.10 }  \n\n";
  const result = format(`---\n${yaml}--- \t\n\n\n# Title`, { file: "doc.md" });
  assertEquals(result.output, `---\n${yaml}---\n\n# Title\n`);
  assertEquals(format(result.output).changed, false);
});

Deno.test("format: keeps a blank YAML line while normalizing delimiters at EOF", () => {
  const result = format("---\n\n--- \t");
  assertEquals(result.output, "---\n\n---\n\n");
  assertEquals(format(result.output).changed, false);
});

Deno.test("format: emits an empty block after dropping every front-matter key", () => {
  const input = "---\n\ntitle: Removed\n\nauthor: Someone\n--- \t";
  const result = format(input);
  assertEquals(result.output, "---\n---\n\n");
  assertEquals(format(result.output).changed, false);
});

for (
  const [name, yaml] of [
    ["quoted root keys", "labels: [a]\n'document-id': 0123\n"],
    ["complex root keys", "labels: [a]\n? [document-id]\n: 0123\n"],
    ["a flow root mapping", "{labels: [a], document-id: 0123}\n"],
    ["an indented root mapping", "  labels: [a]\n  document-id: 0123\n"],
    [
      "a multiline quote with a key-like continuation",
      'metadata: {}\ndocument-id: "first\ntitle: second\n  third"\n',
    ],
    [
      "a key-like continuation in an otherwise ordered block",
      'document-id: "first\nlabels: second\n  third"\n',
    ],
    [
      "a multiline quote with a column-zero continuation",
      "metadata: {}\ndocument-id: 'first\nsecond'\n",
    ],
    [
      "a multiline plain scalar with a column-zero continuation",
      "metadata: {}\ndocument-id: first\nsecond\n",
    ],
    ["a root tag", "!!map\nlabels: [a]\ndocument-id: 0123\n"],
    [
      "a YAML directive",
      "%YAML 1.1\n--- !!map\nlabels: [a]\ndocument-id: 0123\n",
    ],
    ["a document end marker", "labels: [a]\ndocument-id: 0123\n...\n"],
    ["duplicate YAML keys", "labels: [a]\nlabels: [b]\n"],
    ["a tab before a key", "labels: [a]\n\tdocument-id: 0123\n"],
    [
      "a root merge key",
      "metadata: &m {document-id: 0123}\n<<: *m\nlabels: [a]\n",
    ],
    [
      "an alias that would precede its anchor",
      "metadata: &m {version: 1.10}\ndocument-id: *m\n",
    ],
    [
      "an alias whose anchor would be dropped",
      "title: &id 0123\ndocument-id: *id\n",
    ],
    [
      "a merge whose anchor would be dropped",
      "title: &base {version: 1.10}\nmetadata:\n  <<: *base\n",
    ],
    [
      "a repeated anchor with different dates",
      "external-id: &date 2026-01-01\ndocument-id: &date 2026-01-02\n" +
      "supersedes: *date\n",
    ],
    [
      "a repeated anchor with equal values",
      "external-id: &id 0123\ndocument-id: &id 83\nsupersedes: *id\n",
    ],
    [
      "a kept newline that would change meaning at EOF",
      "metadata:\n  note: |+\n    café\n\nlabels: [a]\n",
    ],
    [
      "a kept newline that would change meaning away from EOF",
      "labels: [a]\ndocument-id: |+\n  text\n\n",
    ],
  ]
) {
  Deno.test(`format: preserves the full front-matter block with ${name}`, () => {
    const block = `---\n${yaml}--- \t\n\n\n`;
    const result = format(block + "# Title", { file: "doc.md" });
    assertEquals(result.output, block + "# Title\n");
    assertEquals(result.preservedRanges, [
      { start: 0, end: block.split("\n").length - 1 },
    ]);
    assertEquals(format(result.output).changed, false);

    const crlfBlock = block.replaceAll("\n", "\r\n");
    assertEquals(
      format(crlfBlock + "# Title\r\n", { endOfLine: "lf" }).output,
      crlfBlock + "# Title\n",
    );
  });
}

for (const indicator of ["|", ">", "|+", "|-", ">2-", "|+2"]) {
  Deno.test(`format: moves a ${indicator} front-matter scalar to and from the last position`, () => {
    const metadata =
      `metadata:\n    note: ${indicator}\n      café\n      key: text\n`;
    const id = `document-id: ${indicator}\n  café\n  key: text\n`;
    const input = `---\n${metadata}${id}---\n\n`;
    const expected = `---\n${id}${metadata}---\n\n`;
    assertEquals(format(input).output, expected);
    assertEquals(format(expected).changed, false);
  });
}

for (
  const [name, core] of [
    ["an unindented list", "labels:\n- a\n- 'b'\n"],
    [
      "an indented multiline plain scalar",
      "document-id: first\n  labels:second\n",
    ],
    [
      "an indented multiline quote",
      "document-id: 'first\n  labels: second'\n",
    ],
    ["an explicit value tag", "document-id: !!str 0123\n"],
  ]
) {
  Deno.test(`format: reorders and preserves ${name} in front matter`, () => {
    assertEquals(
      format(`---\nmetadata: {}\n${core}---\n\n`).output,
      `---\n${core}metadata: {}\n---\n\n`,
    );
  });
}

Deno.test("format: moves a cross-segment merge without moving it ahead of its anchor", () => {
  const anchor = "document-id: &base {owner: safety}\n";
  const merge = "metadata:\n  <<: *base\n";
  const labels = "labels: [a]\n";
  assertEquals(
    format(`---\n${anchor}${merge}${labels}---\n\n`).output,
    `---\n${anchor}${labels}${merge}---\n\n`,
  );
});

Deno.test("format: preserves front-matter bytes with mixed and configured line endings", () => {
  const block = "---\r\nlabels: [a] # Comment\n--- \t\r\n\r\n";
  const result = format(block + "# Title\r\n", { endOfLine: "lf" });
  assertEquals(result.output, block + "# Title\n");
  assertEquals(format(result.output, { endOfLine: "lf" }).changed, false);
});

Deno.test("format: keeps a tab marker inside preserved front matter", () => {
  const input = "---\n\n-\t[REQ-001] Title\n---\n\n# Title\n";
  assertEquals(format(input, { file: "doc.md" }).output, input);
});

for (const [name, ending] of [["CRLF", "\r\n"], ["lone CR", "\r"]]) {
  Deno.test(`format: a rewritten front-matter block keeps ${name} line endings`, () => {
    const input = "---\nmetadata: { note: café }\nlabels: [a]\n--- \t\n# Title"
      .replaceAll("\n", ending);
    const expected =
      "---\nlabels: [a]\nmetadata: { note: café }\n---\n\n# Title\n"
        .replaceAll("\n", ending);
    const result = format(input, { file: "doc.md" });
    assertEquals(result.output, expected);
    assertEquals(format(result.output).changed, false);
  });
}

Deno.test("format: the unread Id diagnostic counts front matter lines", () => {
  for (const eol of ["\n", "\r\n", "\r"]) {
    const input =
      "---\nlayout: p\n---\n\n- [REQ-001] Unread\nId: original\n\n  Body.\n"
        .replaceAll("\n", eol);
    const result = format(input, { file: "a.md", generateUlid: mockUlid() });
    assertEquals(
      result.diagnostics.find((d) => d.code === "MSL-F014")?.location?.line,
      6,
    );
  }
});

Deno.test("format: orders every core key and metadata and applies the configured line ending (#1165)", () => {
  const segments = [
    "document-id: DOC\n",
    "document-type: guide\n",
    "labels: [a]\n",
    "default-attributes: {}\n",
    'deprecated: "reason"\n',
    "external-id: X-1\n",
    "supersedes: OLD\n",
    "references: [R]\n",
    "render: {}\n",
    "metadata: {version: 1.10}\n",
  ];
  const input = `---\n${segments.toReversed().join("")}---\n\n# Title\n`;
  const expected = `---\n${segments.join("")}---\n\n# Title\n`;
  for (const [endOfLine, eol] of [["lf", "\n"], ["crlf", "\r\n"]] as const) {
    for (const source of [input, input.replaceAll("\n", "\r\n")]) {
      const result = format(source, { endOfLine });
      assertEquals(result.diagnostics, []);
      assertEquals(result.output, expected.replaceAll("\n", eol));
    }
  }
});

Deno.test("format: preserves an invalid block ending at EOF", () => {
  const input = "---\nlabels: [a\n--- \t";
  assertEquals(format(input).output, input);
  assertEquals(format(input).changed, false);
});

Deno.test("format: preserves YAML front matter", () => {
  const md = `---
document-id: 01HGW2D0DOCPQ4FGHIJKLMNOPQR
document-type: requirements
---

- [REQ-001] Title

  Body.

  Id: ${MOCK_ULID}
`;
  const result = format(md);
  assertStringIncludes(
    result.output,
    "document-id: 01HGW2D0DOCPQ4FGHIJKLMNOPQR",
  );
  assertStringIncludes(result.output, "document-type: requirements");
});

Deno.test("format: preserves front-matter defaults and the entry text", () => {
  const md = `---
default-attributes:
  Status: reviewed
  Labels:
    - internal
---

- [REQ-001] Title

  Body.

      Id: ${MOCK_ULID}
`;
  const result = format(md);
  assertEquals(result.diagnostics, []);
  assertEquals(result.output, md);
});

Deno.test("format: keeps malformed front-matter defaults available for correction", () => {
  const md = "---\ndefault-attributes:\n  Status: 42\n---\n\n# Title\n";
  const result = format(md);
  assertEquals(result.diagnostics.map((d) => d.code), ["MSL-D001"]);
  assertEquals(result.output, md);
});

Deno.test("format: keeps invalid front-matter render settings available for correction", () => {
  const md = "---\nrender:\n  hide-attributes: Id\n---\n\n# Title\n";
  const result = format(md);
  assertEquals(result.diagnostics.map((d) => d.code), ["MSL-D001"]);
  assertEquals(result.output, md);
});

Deno.test("format: places render last among core front-matter keys", () => {
  const md = `---
metadata:
  audience: external
render:
  hide-attributes: [Id, Labels]
references: REF-001
document-type: requirements
---

# Title
`;
  const expected = `---
document-type: requirements
references: REF-001
render:
  hide-attributes: [Id, Labels]
metadata:
  audience: external
---

# Title
`;
  const result = format(md);
  assertEquals(result.diagnostics, []);
  assertEquals(result.output, expected);
  const roundTrip = format(result.output);
  assertEquals(roundTrip.diagnostics, []);
  assertEquals(roundTrip.output, expected);
});

// ---------------------------------------------------------------------------
// Multiple entries
// ---------------------------------------------------------------------------

Deno.test("format: assigns distinct Ids to multiple identified entries", () => {
  const md = `- [REQ-001] First

  Body.

- [REQ-002] Second

  Body.
`;
  const result = format(md, { generateUlid: mockUlid() });
  assertStringIncludes(result.output, `Id: ${MOCK_ULID}`);
  assertStringIncludes(result.output, `Id: ${MOCK_ULID_2}`);
});

// ---------------------------------------------------------------------------
// Empty / no-entry input
// ---------------------------------------------------------------------------

Deno.test("format: empty input returns unchanged", () => {
  const result = format("");
  assertEquals(result.changed, false);
  assertEquals(result.output, "");
});

Deno.test("format: markdown with no entries returns unchanged", () => {
  const md = `# Heading

Just prose.
`;
  const result = format(md);
  assertEquals(result.changed, false);
  assertEquals(result.output, md);
});

// ---------------------------------------------------------------------------
// renderAttributeBlock — indented code block emission
// ---------------------------------------------------------------------------

Deno.test("renderAttributeBlock: emits indented code block (4-space prefix, no backslash)", () => {
  const block = renderAttributeBlock(
    [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDE" },
      { key: "Satisfies", value: "SYS_BRK_0042" },
      { key: "Labels", value: "ASIL-B" },
    ],
    2, // body indent of a list-item entry
  );

  const expected = "      Id: 01HGW2Q8MNP3RSTVWXYZABCDE\n" +
    "      Satisfies: SYS_BRK_0042\n" +
    "      Labels: ASIL-B";

  assertEquals(block, expected);
});

Deno.test("renderAttributeBlock: doc-comment indent (no list wrapper)", () => {
  const block = renderAttributeBlock(
    [{ key: "Id", value: "01HGW3C4DEF6ABCDEFGHJKMNPQ" }],
    0, // doc comment, no list nesting
  );
  assertEquals(block, "    Id: 01HGW3C4DEF6ABCDEFGHJKMNPQ");
});

// ---------------------------------------------------------------------------
// isSentenceInitial — sentence-start predicate (§3.4.1 EARS rule)
// ---------------------------------------------------------------------------

Deno.test("isSentenceInitial: offset 0 is sentence-initial", () => {
  assertEquals(isSentenceInitial("When pressed", 0), true);
});

Deno.test("isSentenceInitial: only whitespace to the left is sentence-initial", () => {
  assertEquals(isSentenceInitial("   When pressed", 3), true);
  assertEquals(isSentenceInitial("\t\tWhen pressed", 2), true);
});

Deno.test("isSentenceInitial: after terminator (with/without spaces) is sentence-initial", () => {
  assertEquals(isSentenceInitial("Done. When ready", 6), true); // after '.'
  assertEquals(isSentenceInitial("Done!  When ready", 7), true); // after '!'
  assertEquals(isSentenceInitial("Done?\tWhen ready", 6), true); // after '?'
});

Deno.test("isSentenceInitial: after a word/comma/semicolon is NOT sentence-initial", () => {
  assertEquals(isSentenceInitial("act When triggered", 4), false); // after 't'
  assertEquals(isSentenceInitial("a, When b", 3), false); // after ','
  assertEquals(isSentenceInitial("a; When b", 3), false); // after ';'
});

// ---------------------------------------------------------------------------
// normalizeModalKeywords — §3.4.1 case normalisation
// ---------------------------------------------------------------------------

Deno.test("normalizeModalKeywords: RFC 2119 keywords always lowercased", () => {
  assertEquals(
    normalizeModalKeywords("The system SHALL respond and SHOULD log."),
    "The system shall respond and should log.",
  );
  // Even sentence-initial RFC 2119 is lowercased.
  assertEquals(normalizeModalKeywords("MUST hold."), "must hold.");
  // `… NOT` suffix is part of the match.
  assertEquals(
    normalizeModalKeywords("The widget MUST NOT fail and MAY retry."),
    "The widget must not fail and may retry.",
  );
});

Deno.test("normalizeModalKeywords: EARS preserved sentence-initial, lowercased mid-sentence", () => {
  assertEquals(
    normalizeModalKeywords("When the button is pressed the lamp lights."),
    "When the button is pressed the lamp lights.",
  );
  assertEquals(
    normalizeModalKeywords("The lamp lights When the button is pressed."),
    "The lamp lights when the button is pressed.",
  );
  // Sentence-initial after a terminator is also preserved.
  assertEquals(
    normalizeModalKeywords("Idle. While charging the LED blinks."),
    "Idle. While charging the LED blinks.",
  );
});

Deno.test("normalizeModalKeywords: fenced code blocks left verbatim", () => {
  const input = "Prose SHALL lower.\n```\nlet SHALL = 1; // When code\n```\n";
  assertEquals(
    normalizeModalKeywords(input),
    "Prose shall lower.\n```\nlet SHALL = 1; // When code\n```\n",
  );
});

Deno.test("normalizeModalKeywords: indented (code/trailer) lines left verbatim", () => {
  // 4-space and tab-indented lines after a blank line (an indented code
  // block or a trailer) are not prose. Directly after a paragraph line they
  // are lazy continuation lines, which are prose (#1031).
  assertEquals(
    normalizeModalKeywords("Prose SHALL lower.\n\n    SHALL stay\n\tMUST stay"),
    "Prose shall lower.\n\n    SHALL stay\n\tMUST stay",
  );
  assertEquals(
    normalizeModalKeywords("Prose SHALL lower.\n    SHALL lower"),
    "Prose shall lower.\n    shall lower",
  );
});

// ---------------------------------------------------------------------------
// SP3 Task 5 — §5.2-via-AST: normalizeBodyAst + astEquivalent guard
//
// The body modal-keyword pass is now AST-native (normalizeBodyAst), not the
// pre-parse whole-body string pass. These tests are characterization guards
// for the cutover: they MUST stay green while the mechanism moves onto the
// AST. They additionally pin idempotence + `changed` accuracy and the §2.5
// verbatim improvement (modal-looking word in a fenced code block is NOT
// lowercased — the new AST path respects verbatim boundaries; the old
// whole-body string pass could get this wrong).
// ---------------------------------------------------------------------------

Deno.test("format: body modal keyword canonicalized via the AST", async () => {
  const { format } = await import("./mod.ts");
  const doc =
    "- [TST_FM_0001] Probe\n\n  The driver SHALL debounce inputs.\n\n      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV\n";
  const out = format(doc, { file: "t.md" }).output;
  assert(out.includes("The driver shall debounce inputs."));
  assertFalse(out.includes("SHALL"));
});

Deno.test("format: idempotent on non-canonical body (modal + blank runs)", async () => {
  const { format } = await import("./mod.ts");
  const doc =
    "- [TST_FM_0002] Probe\n\n  The system MUST stop.\n\n\n\n  More prose.\n\n      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV\n";
  const once = format(doc, { file: "t.md" }).output;
  const twice = format(once, { file: "t.md" }).output;
  assertEquals(twice, once);
});

Deno.test("format: same-line-marker note canonicalized + idempotent", async () => {
  const { format } = await import("./mod.ts");
  const doc =
    "- [TST_FM_0003] Probe\n\n  > [!NOTE] inline body.\n\n      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV\n";
  const once = format(doc, { file: "t.md" }).output;
  assertEquals(format(once, { file: "t.md" }).output, once);
});

Deno.test("format: changed=true on uppercase-modal body, false on re-format", () => {
  const doc =
    "- [TST_FM_0004] Probe\n\n  The system SHALL stop.\n\n      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV\n";
  const first = format(doc, { file: "t.md" });
  assertEquals(first.changed, true);
  const second = format(first.output, { file: "t.md" });
  assertEquals(second.changed, false);
});

Deno.test("format: modal-looking word inside a fenced code block is NOT lowercased (§2.5 verbatim)", () => {
  const doc = [
    "- [TST_FM_0005] Probe",
    "",
    "  Prose with no modal here.",
    "",
    "  ```rust",
    "  let SHALL = 1; // MUST stay verbatim",
    "  ```",
    "",
    "      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV",
    "",
  ].join("\n");
  const once = format(doc, { file: "t.md" }).output;
  assertStringIncludes(once, "let SHALL = 1; // MUST stay verbatim");
  // Idempotent over the verbatim case.
  assertEquals(format(once, { file: "t.md" }).output, once);
});

Deno.test("format: inter-entry blank runs are still collapsed", () => {
  const doc = [
    "- [TST_FM_0006] First",
    "",
    "  Body one.",
    "",
    "      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV",
    "",
    "",
    "",
    "- [TST_FM_0007] Second",
    "",
    "  Body two.",
    "",
    "      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAW",
    "",
  ].join("\n");
  const out = format(doc, { file: "t.md" }).output;
  assertFalse(/\n\n\n/.test(out));
  // Idempotent.
  assertEquals(format(out, { file: "t.md" }).output, out);
});

Deno.test("format: deflist with inline markup is canonicalized + idempotent", () => {
  const doc = [
    "- [TST_FM_0008] Probe",
    "",
    "  Term",
    "  : The definition SHALL hold and uses `code`.",
    "",
    "      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV",
    "",
  ].join("\n");
  const once = format(doc, { file: "t.md" }).output;
  const twice = format(once, { file: "t.md" }).output;
  assertEquals(twice, once);
});

Deno.test("format: mixed multi-entry doc is idempotent across the AST cutover", () => {
  const doc = [
    "# Heading",
    "",
    "- [TST_FM_0009] Alpha",
    "",
    "  The driver MUST debounce When pressed.",
    "",
    "      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV",
    "",
    "- [TST_FM_0010] Beta",
    "",
    "  > [!NOTE] note body MAY be terse.",
    "",
    "      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAW",
    "",
  ].join("\n");
  const once = format(doc, { file: "t.md" }).output;
  const twice = format(once, { file: "t.md" }).output;
  assertEquals(twice, once);
  // RFC 2119 lowercased; sentence-initial EARS preserved is exercised
  // elsewhere — here just confirm the body modal was canonicalized.
  assertFalse(once.includes("MUST debounce"));
  assertStringIncludes(once, "must debounce");
});

Deno.test("Slice 3 formatter: stamps today's date when Discipline-frozen: is bare kind", () => {
  const input = `# Test

- [REQ_001] Title

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Discipline-frozen: software
`;
  const { output, changed } = format(input, {
    today: () => "2026-05-25",
  });
  assertEquals(changed, true);
  assertEquals(
    output.includes("Discipline-frozen: software @ 2026-05-25"),
    true,
  );
});

Deno.test("Slice 3 formatter: leaves already-dated Discipline-frozen: alone (idempotent)", () => {
  const input = `# Test

- [REQ_001] Title

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Discipline-frozen: software @ 2026-03-12
`;
  const { output } = format(input, {
    today: () => "2026-05-25",
  });
  assertEquals(
    output.includes("Discipline-frozen: software @ 2026-03-12"),
    true,
  );
  assertEquals(output.includes("2026-05-25"), false);
});

Deno.test("Slice 3 formatter: malformed Discipline-frozen: value is untouched (validator handles it)", () => {
  const input = `# Test

- [REQ_001] Title

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Discipline-frozen: Software
`;
  const { output } = format(input, {
    today: () => "2026-05-25",
  });
  // Uppercase 'S' — doesn't match the bare-kind regex; formatter punts.
  assertEquals(output.includes("Discipline-frozen: Software"), true);
  assertEquals(output.includes("@ 2026-05-25"), false);
});

Deno.test("format: formatMarkdownProse formats prose around entries", () => {
  const input = `# Title

Ragged
prose.

- [STK_0001] Entry

  Body.

      Id: 01JADYKACKQKGVGHT9K7Y6PBPA
`;
  const unwrap = (md: string): string =>
    md.split(/\n{2,}/).map((p) => p.replace(/\n(?!$)/g, " ")).join("\n\n") +
    "\n";
  const result = format(input, {
    file: "t.md",
    formatMarkdownProse: unwrap,
  });
  assertEquals(result.changed, true);
  assertStringIncludes(result.output, "Ragged prose.");
  assertStringIncludes(result.output, "- [STK_0001] Entry");
  assertStringIncludes(result.output, "      Id: 01JADYKACKQKGVGHT9K7Y6PBPA");
});

Deno.test("format: formatMarkdownProse formats entry-less documents", () => {
  const unwrap = (md: string): string => md.replace(/\n(?!$)/g, " ");
  const result = format("Just\nprose.\n", {
    file: "t.md",
    formatMarkdownProse: unwrap,
  });
  assertEquals(result.changed, true);
  assertEquals(result.output, "Just prose.\n");
});

Deno.test("format: without formatMarkdownProse, entry-less documents are untouched", () => {
  const result = format("Just\nprose.\n", { file: "t.md" });
  assertEquals(result.changed, false);
  assertEquals(result.output, "Just\nprose.\n");
});

Deno.test("format: prose gate fallback emits MSL-F012 info", () => {
  const truncate = (md: string): string =>
    md.trimEnd().split(" ").slice(0, -1).join(" ") + "\n";
  const result = format("some prose words here\n", {
    file: "t.md",
    formatMarkdownProse: truncate,
  });
  assertEquals(result.changed, false);
  assertEquals(
    result.diagnostics.some((d) => d.code === "MSL-F012"),
    true,
  );
});

Deno.test("format: formatMarkdownProse re-wraps entry bodies (gated)", () => {
  const input = `- [STK_0001] Entry

  Ragged
  body prose.

      Id: 01JADYKACKQKGVGHT9K7Y6PBPA
`;
  const unwrap = (md: string): string =>
    md.split(/\n{2,}/).map((p) => p.replace(/\n(?!$)/g, " ")).join("\n\n") +
    "\n";
  const result = format(input, { file: "t.md", formatMarkdownProse: unwrap });
  assertEquals(result.changed, true);
  assertStringIncludes(result.output, "  Ragged body prose.");
});

Deno.test("format: polished entry-body lines never exceed 80 columns including indent", async () => {
  // Regression (ADR-029 convergence): the body polish formats the body
  // DEDENTED and re-indents +2 afterwards. Without an indent-adjusted
  // width budget, a wrap point landing on exactly 80 columns dedented
  // becomes 82 columns re-indented — which an external whole-file dprint
  // (78-col budget for list content) re-wraps, ping-ponging forever.
  const { loadMarkdownFormatter } = await import("./dprint.ts");
  const proseFormat = await loadMarkdownFormatter();
  const input = `- [STK_9003] Width budget

  The system shall demonstrate a deliberately very long ragged body paragraph that must reflow under the indent-adjusted width budget so no emitted line exceeds eighty columns.

      Id: 01JADYKACKQKGVGHT9K7Y6PBPD
`;
  const result = format(input, {
    file: "t.md",
    formatMarkdownProse: proseFormat,
  });
  for (const line of result.output.split("\n")) {
    if (line.length > 80) throw new Error(`line exceeds 80 cols: ${line}`);
  }
});

Deno.test("format: body gate rejects destructive output with MSL-F012, keeps canonical body", () => {
  const input = `- [STK_0001] Entry

  Body prose here.

      Id: 01JADYKACKQKGVGHT9K7Y6PBPA
`;
  const truncate = (md: string): string =>
    md.trimEnd().split(" ").slice(0, -1).join(" ") + "\n";
  const result = format(input, {
    file: "t.md",
    formatMarkdownProse: truncate,
  });
  assertStringIncludes(result.output, "  Body prose here.");
  assertEquals(
    result.diagnostics.some(
      (d) => d.code === "MSL-F012" && d.message.includes("STK_0001"),
    ),
    true,
  );
});

// ---------------------------------------------------------------------------
// ADR-029 follow-ups: scope guard + throw hardening
// ---------------------------------------------------------------------------

Deno.test("format: markdown pass is disabled for non-.md files even when the callback is wired (ADR-029 scope guard in format())", () => {
  let called = false;
  const spy = (md: string): string => {
    called = true;
    return md.replace(/\n(?!$)/g, " ");
  };
  const src =
    'fn main() {\n    let x = compute(1, 2);\n    println!("{}", x);\n}\n';
  const result = format(src, { file: "main.rs", formatMarkdownProse: spy });
  assertEquals(called, false);
  assertEquals(result.output, src);
});

Deno.test("format: markdown pass still runs for .md files (control for the scope guard)", () => {
  let called = false;
  const spy = (md: string): string => {
    called = true;
    return md;
  };
  format("# Heading\n\nsome prose.\n", {
    file: "doc.md",
    formatMarkdownProse: spy,
  });
  assertEquals(called, true);
});

Deno.test("format: a throwing markdown formatter degrades to fallback, never crashes (entry body)", () => {
  const thrower = (): string => {
    throw new Error("simulated dprint WASM panic");
  };
  const input = `- [STK_9004] Throw safety

  The system shall keep its canonical body when the Markdown formatter errors.

      Id: 01JADYKACKQKGVGHT9K7Y6PBPE
`;
  const result = format(input, { file: "t.md", formatMarkdownProse: thrower });
  assertStringIncludes(
    result.output,
    "The system shall keep its canonical body when the Markdown formatter errors.",
  );
  assertEquals(result.diagnostics.some((d) => d.code === "MSL-F012"), true);
});

Deno.test("format: a throwing markdown formatter degrades to fallback for prose segments too", () => {
  const thrower = (): string => {
    throw new Error("simulated dprint WASM panic");
  };
  const result = format("# Overview\n\nragged prose here.\n", {
    file: "t.md",
    formatMarkdownProse: thrower,
  });
  // No throw; original prose preserved; the fallback is reported with the
  // accurate "errored" cause (not the semantic-rejection wording).
  assertStringIncludes(result.output, "ragged prose here.");
  assertEquals(
    result.diagnostics.some(
      (d) => d.code === "MSL-F012" && d.message.includes("errored"),
    ),
    true,
  );
});

// ---------------------------------------------------------------------------
// Soft-wrapped title lines (#686)
// ---------------------------------------------------------------------------

Deno.test("format: collapses a soft-wrapped title to one line and stamps Id", () => {
  // #686: an entry whose bracket-title line wraps onto a second physical
  // line was silently skipped — no Id minted, no diagnostic. The formatter
  // must detect it, collapse the title to a single line, and stamp an Id
  // without dropping or duplicating the wrapped continuation or the body.
  const md = [
    "- [FREQ_0001] The system shall compute a very long descriptive title that",
    "  wraps onto a second physical line for readability",
    "",
    "  The system shall compute the value within 200 ms.",
    "",
    "      Satisfies: STK_0001",
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.changed, true);
  // Title collapsed onto a single physical line.
  assertStringIncludes(
    result.output,
    "- [FREQ_0001] The system shall compute a very long descriptive title " +
      "that wraps onto a second physical line for readability\n",
  );
  // Id stamped — no longer silently skipped.
  assertStringIncludes(result.output, `Id: ${MOCK_ULID}`);
  // Body preserved; continuation line neither clobbered nor duplicated.
  assertStringIncludes(
    result.output,
    "The system shall compute the value within 200 ms.",
  );
  assertEquals(
    result.output.split("wraps onto a second physical line").length - 1,
    1,
    "the wrapped continuation text must appear exactly once",
  );
  // Idempotent: re-formatting the output changes nothing.
  const second = format(result.output, { generateUlid: mockUlid() });
  assertEquals(second.output, result.output);
});

Deno.test("format: collapses a title wrapped across three physical lines", () => {
  const md = [
    "- [FREQ_0002] Alpha",
    "  beta",
    "  gamma",
    "",
    "  Body prose.",
    "",
    "      Satisfies: STK_0001",
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertStringIncludes(result.output, "- [FREQ_0002] Alpha beta gamma\n");
  assertStringIncludes(result.output, `Id: ${MOCK_ULID}`);
  assertStringIncludes(result.output, "Body prose.");
});

Deno.test("format: keeps the body and trailer inside a list item with a wide marker (#865)", () => {
  const md = [
    "-   [SYS_BRK_0001] Brake request",
    "",
    "    The system shall apply the brakes within 200 ms of a pedal press.",
    "",
    `        Id: ${MOCK_ULID}`,
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.changed, false);
  assertEquals(result.output, md);
  assertWideMarkerEntry(result.output);
});

Deno.test("format: stamps the Id inside a list item with a wide marker (#865)", () => {
  const md = [
    "-   [SYS_BRK_0001] Brake request",
    "",
    "    The system shall apply the brakes within 200 ms of a pedal press.",
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.changed, true);
  assertStringIncludes(result.output, `\n        Id: ${MOCK_ULID}`);
  assertStringIncludes(result.output, "\n    The system shall apply");
  assertWideMarkerEntry(result.output);
});

function assertWideMarkerEntry(output: string): void {
  const parsed = parseMarkdown(output);
  assertEquals(parsed.entries.length, 1);
  assertEquals(parsed.entries[0].displayId, "SYS_BRK_0001");
  assertEquals(
    parsed.entries[0].body,
    "The system shall apply the brakes within 200 ms of a pedal press.",
  );
  assertEquals(
    parsed.entries[0].rawAttributes,
    [{ key: "Id", value: MOCK_ULID }],
  );
  assertFalse(parsed.diagnostics.some((d) => d.code === "MSL-P030"));
}

Deno.test("format: keeps the body and trailer inside an indented wide-marker entry (#865)", () => {
  const md = [
    "  -   [SYS_BRK_0001] Brake request",
    "",
    "      The system shall apply the brakes within 200 ms of a pedal press.",
    "",
    `          Id: ${MOCK_ULID}`,
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.changed, false);
  assertEquals(result.output, md);
  assertWideMarkerEntry(result.output);
});

Deno.test("format: removes an empty trailer from a wide-marker entry before indented prose (#865)", () => {
  const md = [
    "-   [SYS_BRK_0001] Brake request",
    "",
    "    The system shall apply the brakes within 200 ms of a pedal press.",
    "",
    `        Id: ${MOCK_ULID}`,
    "        Satisfies:",
    "",
    "  Following paragraph outside the entry.",
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.changed, true);
  assertEquals(result.output, md.replace("        Satisfies:\n", ""));
  assert(
    result.diagnostics.some((d) =>
      d.code === "MSL-F001" &&
      d.message.includes("removed empty 'Satisfies:'")
    ),
  );
  assertWideMarkerEntry(result.output);
});

Deno.test("format: formats indented prose after a wide-marker entry (#865)", async () => {
  const { loadMarkdownFormatter } = await import("./dprint.ts");
  const proseFormat = await loadMarkdownFormatter();
  const md = [
    "-   [SYS_BRK_0001] Brake request",
    "",
    "    The system shall apply the brakes within 200 ms of a pedal press.",
    "",
    `        Id: ${MOCK_ULID}`,
    "",
    "  Following paragraph",
    "  wrapped outside the entry.",
    "",
  ].join("\n");
  const result = format(md, {
    file: "t.md",
    formatMarkdownProse: proseFormat,
  });
  assertEquals(result.changed, true);
  assertEquals(
    result.output,
    md.replace(
      "  Following paragraph\n  wrapped outside the entry.",
      "Following paragraph wrapped outside the entry.",
    ),
  );
  assertWideMarkerEntry(result.output);
});

Deno.test("format: collapses a wrapped title in a wide-marker entry (#865)", () => {
  const md = [
    "-   [SYS_BRK_0001] Brake request",
    "    within 200 ms",
    "",
    "    The system shall apply the brakes within 200 ms of a pedal press.",
    "",
    `        Id: ${MOCK_ULID}`,
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.changed, true);
  assertEquals(
    result.output,
    md.replace(
      "Brake request\n    within 200 ms",
      "Brake request within 200 ms",
    ),
  );
  assertWideMarkerEntry(result.output);
  assertEquals(
    parseMarkdown(result.output).entries[0].title,
    "Brake request within 200 ms",
  );
});

Deno.test("format: rewrites an asterisk wide marker and keeps its content column (#865)", () => {
  const md = [
    "*   [SYS_BRK_0001] Brake request",
    "",
    "    The system shall apply the brakes within 200 ms of a pedal press.",
    "",
    `        Id: ${MOCK_ULID}`,
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.changed, true);
  assertEquals(result.output, md.replace("*   [", "-   ["));
  assertWideMarkerEntry(result.output);
});

Deno.test("format: keeps a wide-marker entry at content column 3 (#865)", () => {
  const md = [
    "-  [SYS_BRK_0001] Brake request",
    "",
    "   The system shall apply the brakes within 200 ms of a pedal press.",
    "",
    `       Id: ${MOCK_ULID}`,
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.changed, false);
  assertEquals(result.output, md);
  assertWideMarkerEntry(result.output);
});

Deno.test("format: a lazy continuation line stays in the body and the trailer is not duplicated (#859)", () => {
  const md = [
    "- [SYS_BRK_0001] Brake request",
    "",
    "  The system shall apply the brakes when the pedal",
    "lazy continuation line.",
    "",
    `      Id: ${MOCK_ULID}`,
    "      Satisfies: STK_BRK_0001",
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.output.split(`Id: ${MOCK_ULID}`).length - 1, 1);
  assertEquals(result.output.split("Satisfies: STK_BRK_0001").length - 1, 1);
  assertStringIncludes(
    result.output,
    "the pedal\n  lazy continuation line.\n\n      Id:",
  );
  const second = format(result.output, { generateUlid: mockUlid() });
  assertEquals(second.output, result.output);
});

Deno.test("format: a lazy continuation line in an entry without a trailer gets one trailer (#859)", () => {
  const md = [
    "- [SYS_BRK_0001] Brake request",
    "",
    "  The system shall apply the brakes when the pedal",
    "lazy continuation line.",
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.output.split("Id: ").length - 1, 1);
  assertStringIncludes(
    result.output,
    "the pedal\n  lazy continuation line.\n\n      Id:",
  );
});

Deno.test("format: a wrapped title and a lazy continuation line keep one trailer (#859)", () => {
  const md = [
    "- [SYS_BRK_0001] Brake",
    "  request",
    "",
    "  The system shall apply the brakes when the pedal",
    "lazy continuation line.",
    "",
    `      Id: ${MOCK_ULID}`,
    "      Satisfies: STK_BRK_0001",
    "",
  ].join("\n");
  const result = format(md, { generateUlid: mockUlid() });
  assertEquals(result.output.split(`Id: ${MOCK_ULID}`).length - 1, 1);
  assertStringIncludes(result.output, "- [SYS_BRK_0001] Brake request\n");
  assertStringIncludes(result.output, "the pedal\n  lazy continuation line.");
});

Deno.test("format: preserves blank lines inside a nested shorter fence (#705)", () => {
  const code = [
    "  ````markdown",
    "  ```text",
    "  alpha",
    "",
    "",
    "  beta",
    "  ```",
    "  ````",
  ].join("\n");
  const input = [
    "- [TST_FM_0705] Example",
    "",
    code,
    "",
    "      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV",
    "",
  ].join("\n");
  const output = format(input, { file: "t.md" }).output;
  assertStringIncludes(output, "alpha\n\n\n");
  assertEquals(format(output, { file: "t.md" }).output, output);
});

for (const newline of ["\n", "\r\n"]) {
  for (const useDprint of [false, true]) {
    Deno.test(`format: dedented fenced content preserves blank lines (${JSON.stringify(newline)}, dprint=${useDprint})`, async () => {
      const formatMarkdownProse = useDprint
        ? await loadMarkdownFormatter()
        : undefined;
      const input = [
        "- [TST_FM_0705] Example",
        "",
        "   ~~~opaque_dsl",
        "  alpha",
        "",
        "",
        "  beta",
        "   ~~~",
        "",
        `      Id: ${MOCK_ULID}`,
        "",
      ].join(newline);
      const output =
        format(input, { file: "t.md", formatMarkdownProse }).output;
      assertStringIncludes(output, ["alpha", "", "", ""].join(newline));
      assertEquals(
        format(output, { file: "t.md", formatMarkdownProse }).output,
        output,
      );
    });
    Deno.test(`format: leading triple-backtick inline span is verbatim (${JSON.stringify(newline)}, dprint=${useDprint})`, async () => {
      const formatMarkdownProse = useDprint
        ? await loadMarkdownFormatter()
        : undefined;
      const input = [
        "- [TST_FM_0705] Example",
        "",
        "  ```SHALL NOT change```",
        "",
        `      Id: ${MOCK_ULID}`,
        "",
      ].join(newline);
      assertStringIncludes(
        format(input, { file: "t.md", formatMarkdownProse }).output,
        "SHALL NOT change",
      );
    });
  }
  Deno.test(`normalizeModalKeywords: inline code and adjacent prose (${JSON.stringify(newline)})`, () => {
    const input = [
      "```SHALL NOT change``` SHALL change.",
      "MUST change beside `MUST NOT change`.",
      "``SHALL",
      "NOT change`` MUST change.",
    ].join(newline);
    const expected = [
      "```SHALL NOT change``` shall change.",
      "must change beside `MUST NOT change`.",
      "``SHALL",
      "NOT change`` must change.",
    ].join(newline);
    assertEquals(normalizeModalKeywords(input), expected);
  });
}

Deno.test("format: CSV split keeps a locator with commas in one value, verbatim", () => {
  const md = `- [SAD_BRK_0001] Title

  Body.

      Id: ${MOCK_ULID}
      Verified-by: TST_A [x, y], TST_B [Brake  at 20 m]
`;
  const result = format(md, { generateUlid: mockUlid() });
  assertStringIncludes(
    result.output,
    `      Verified-by: TST_A [x, y]\n      Verified-by: TST_B [Brake  at 20 m]\n`,
  );
});

Deno.test("format: whole-document mode adds a missing final newline", () => {
  const identity = (md: string): string => md;
  const result = format("# Title\n\nText.", {
    file: "t.md",
    formatMarkdownProse: identity,
  });
  assertEquals(result.changed, true);
  assertEquals(result.output, "# Title\n\nText.\n");
});

Deno.test("format: whole-document mode keeps CRLF when it adds the final newline", () => {
  const identity = (md: string): string => md;
  const result = format("# Title\r\n\r\nText.", {
    file: "t.md",
    formatMarkdownProse: identity,
  });
  assertEquals(result.output, "# Title\r\n\r\nText.\r\n");
});

Deno.test("format: whole-document mode leaves an empty file empty", () => {
  const identity = (md: string): string => md;
  const result = format("", { file: "t.md", formatMarkdownProse: identity });
  assertEquals(result.output, "");
  assertEquals(result.changed, false);
});

Deno.test("format: whole-document mode removes a whitespace-only last line", () => {
  const identity = (md: string): string => md;
  const result = format("Text.\n\t", {
    file: "t.md",
    formatMarkdownProse: identity,
  });
  assertEquals(result.output, "Text.\n");
});

Deno.test("format: adds the final newline without the prose formatter", () => {
  // The LSP falls back to this mode when the WASM formatter cannot load.
  assertEquals(format("Just prose.", { file: "t.md" }).output, "Just prose.\n");
  assertEquals(
    format(
      "- [STK_0001] Entry\n\n  Body.\n\n      Id: 01JADYKACKQKGVGHT9K7Y6PBPA",
      { file: "t.md" },
    ).output.endsWith("PBPA\n"),
    true,
  );
});

Deno.test("format: does not add a final newline outside Markdown files", () => {
  assertEquals(format("Just prose.", { file: "t.rs" }).output, "Just prose.");
});

// ---------------------------------------------------------------------------
// Style options from .editorconfig (#984)
// ---------------------------------------------------------------------------

Deno.test("format: lineWidth widens prose and entry-body wrapping", async () => {
  const formatMarkdownProse = await loadMarkdownFormatter();
  const sentence = "The system shall keep this sentence on one line when " +
    "the configured line width is one hundred.";
  const input =
    `# Doc\n\n${sentence}\n\n- [REQ-0001] Title\n\n  ${sentence}\n\n` +
    `      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n`;
  const wide = format(input, {
    file: "a.md",
    formatMarkdownProse,
    lineWidth: 100,
  });
  assertEquals(wide.output, input);
  const narrow = format(input, { file: "a.md", formatMarkdownProse });
  assertEquals(narrow.changed, true);
});

Deno.test("format: endOfLine overrides the detected line ending", () => {
  assertEquals(
    format("# Doc\n\nText.\n", { file: "a.md", endOfLine: "crlf" }).output,
    "# Doc\r\n\r\nText.\r\n",
  );
  assertEquals(
    format("# Doc\r\n\r\nText.\r\n", { file: "a.md", endOfLine: "lf" }).output,
    "# Doc\n\nText.\n",
  );
  assertEquals(
    format("# Doc\r\n\r\nText.\r\n", { file: "a.md" }).output,
    "# Doc\r\n\r\nText.\r\n",
  );
});

// #989: `fmt` must never drop text from an entry body.
for (const colon of ["&#58;", "\\:"]) {
  Deno.test(`format: keeps every line after a '${colon}' line in an entry body (#989)`, async () => {
    const md = `- [REQ-0001] Imported paragraph

  Term
  ${colon} first line
  second line.
  third line shall stay.

      Id: ${MOCK_ULID}
`;
    const formatMarkdownProse = await loadMarkdownFormatter();
    const result = format(md, { file: "req.md", formatMarkdownProse });
    for (
      const words of [
        "Term",
        `${colon} first line`,
        "second line.",
        "third line shall stay.",
      ]
    ) {
      assertStringIncludes(result.output, words);
    }
    // Idempotent: a second run changes nothing (no MSL-F010 drift).
    const again = format(result.output, {
      file: "req.md",
      formatMarkdownProse,
    });
    assertEquals(again.output, result.output);
  });
}

// #989 text-loss guard: `fmt` compares the emitted body with the original
// body text as CommonMark (case-insensitive text, ordered-list start
// ignored) and keeps the original body, with MSL-F900, when they differ.

/** Wrap `body` in one entry, indented as a list-item continuation. */
function entryWithBody(body: string): string {
  const indented = body.split("\n").map((l) => l ? `  ${l}` : l).join("\n");
  return `- [REQ-0001] Title\n\n${indented}\n\n      Id: ${MOCK_ULID}\n`;
}

/** The MSL-F900 diagnostics of `format(entryWithBody(body))`. */
function formatBody(body: string, conventions?: typeof PRESERVE_CONVENTIONS) {
  const md = entryWithBody(body);
  const result = format(md, { file: "req.md", conventions });
  const f900 = result.diagnostics.filter((d) => d.code === "MSL-F900");
  return { md, result, f900 };
}

// The casing pass sees the body's link reference and footnote definitions,
// so it keeps a reference label (#1014). No input the emission changes is
// left for a guard-fallback test here; `md_equiv_test.ts` covers the
// comparison that the guard runs.
for (
  const [name, body, kept] of [
    [
      "a shortcut reference label",
      "See [SHALL].\n\n[SHALL]: http://a.example/",
      "See [SHALL].",
    ],
    [
      "a collapsed reference label",
      "See [SHALL][].\n\n[SHALL]: http://a.example/",
      "See [SHALL][].",
    ],
    [
      "a full reference label",
      "See [the rule][SHALL].\n\n[SHALL]: http://a.example/",
      "See [the rule][SHALL].",
    ],
    [
      "a reference image label",
      "See ![SHALL][img].\n\n[img]: p.png",
      "See ![SHALL][img].",
    ],
    [
      "a footnote reference label",
      "A note[^SHALL].\n\n[^SHALL]: It holds.",
      "A note[^SHALL].",
    ],
    [
      "a link label defined after a footnote",
      "A note[^n] and [SHALL].\n\n[^n]: It holds.\n\n[SHALL]: http://x.example/",
      "A note[^n] and [SHALL].",
    ],
    [
      "a label defined in a list item",
      "See [SHALL].\n\n- [SHALL]: http://x.example/",
      "See [SHALL].",
    ],
    // An unknown first block stays on the marker line (#1026).
    [
      "a label defined in an ordered list item",
      "See [SHALL].\n\n1. [SHALL]: http://x.example/",
      "  1. [SHALL]: http://x.example/",
    ],
    [
      "a label defined in a tight nested list item",
      "See [SHALL].\n\n- a\n  - [SHALL]: http://x.example/",
      "  - a\n    - [SHALL]: http://x.example/",
    ],
    [
      "a multi-line definition in an ordered list item",
      'See [SHALL].\n\n1. [SHALL]: http://x.example/\n   "title"',
      '  1. [SHALL]: http://x.example/\n     "title"',
    ],
    [
      "a lowercase label defined in an ordered list item",
      "See [x].\n\n1. [x]: http://x.example/",
      "  1. [x]: http://x.example/",
    ],
    [
      "a label defined in a list in a blockquote",
      "See [SHALL].\n\n> - [SHALL]: http://x.example/",
      "See [SHALL].",
    ],
    [
      "a label defined in a nested blockquote",
      "See [SHALL].\n\n> > [SHALL]: http://x.example/",
      "See [SHALL].",
    ],
    [
      "a label defined in a note",
      "See [SHALL].\n\n> [!NOTE]\n> [SHALL]: http://x.example/",
      "See [SHALL].",
    ],
    [
      "a label defined in a blockquote",
      "See [SHALL].\n\n> [SHALL]: http://x.example/",
      "See [SHALL].",
    ],
  ]
) {
  Deno.test(`format: keeps ${name} with no MSL-F900 (#1014)`, () => {
    const { result, f900 } = formatBody(body);
    assertEquals(f900, []);
    assertStringIncludes(result.output, kept);
    assertEquals(
      format(result.output, { file: "req.md" }).output,
      result.output,
    );
  });
}

// A thematic break as the first block of an item stays below the bare
// marker: `- ---` would be a top-level thematic break (#1026).
Deno.test("format: keeps a thematic break below a bare list marker (#1026)", () => {
  for (const body of ["Intro.\n\n-\n  ---", "Intro.\n\n-\n  - - -"]) {
    const { result, f900 } = formatBody(body);
    assertEquals(f900, []);
    assertEquals(
      format(result.output, { file: "req.md" }).output,
      result.output,
    );
  }
});

// Every block of a list item is indented to the item's content column, so
// a block under `1.` stays in the item (#1033).
for (
  const body of [
    "Intro.\n\n1. > quote",
    "Intro.\n\n1. ```\n   code\n   ```",
    "Intro.\n\n1. | a | b |\n   | - | - |\n   | 1 | 2 |",
    "Intro.\n\n1. 1. nested",
    "Intro.\n\n1. - nested",
    "Intro.\n\n- a\n  - > q",
    "Intro.\n\n1. [x]: http://x.example/\n\n   More text.",
    "Intro.\n\n1. [x]: http://x.example/\n   [y]: http://y.example/",
    "Intro.\n\n1. Some text\n   more text.",
    "Intro.\n\n1. # Heading",
    "Intro.\n\n1. <div>html</div>",
    "Intro.\n\n1. [^n]: A footnote.",
    "Intro.\n\n1. Setext\n   ---",
    "Intro.\n\n- # Heading",
    "Intro.\n\n- <div>html</div>",
  ]
) {
  Deno.test(`format: keeps every block of ${JSON.stringify(body.slice(8))} in its list item (#1033)`, () => {
    const { result, f900 } = formatBody(body);
    assertEquals(f900, []);
    assertEquals(
      format(result.output, { file: "req.md" }).output,
      result.output,
    );
  });
}

// A first block that starts with a non-space character starts on the
// marker line; later lines use the content column (#1033).
for (
  const [body, kept] of [
    ["1. > quote", "  1. > quote"],
    ["1. ```\n   code\n   ```", "  1. ```\n     code\n     ```"],
    ["1. 1. nested", "  1. 1. nested"],
    ["-\n  - nested", "  - - nested"],
    ["1. # Heading", "  1. # Heading"],
    ["1. <div>html</div>", "  1. <div>html</div>"],
    ["1. [^n]: A footnote.", "  1. [^n]: A footnote."],
    [
      `${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${n}. i${n}`).join("\n")}\n` +
      "10. [x]: http://x.example/\n    [y]: http://y.example/",
      "  10. [x]: http://x.example/\n      [y]: http://y.example/",
    ],
    ["1.\n   ---", "  1.\n     ---"],
  ]
) {
  Deno.test(`format: places ${JSON.stringify(body)} at the content column (#1033)`, () => {
    const { result, f900 } = formatBody(`Intro.\n\n${body}`);
    assertEquals(f900, []);
    assertStringIncludes(result.output, kept);
  });
}

// Continuation lines of `1.` use the 3-column content column (#1033).
Deno.test("format: indents ordered item continuation lines to the content column (#1033)", () => {
  const { result, f900 } = formatBody(
    "Intro.\n\n1. [x]: http://x.example/\n   [y]: http://y.example/",
  );
  assertStringIncludes(
    result.output,
    "  1. [x]: http://x.example/\n     [y]: http://y.example/",
  );
  assertEquals(f900, []);
});

Deno.test("format: lowercases the visible text of a full reference link (#1014)", () => {
  const { result, f900 } = formatBody(
    "See [SHALL] and [the rule MUST][MUST].\n\n[SHALL]: http://x.example/\n[MUST]: http://y.example/",
  );
  assertEquals(f900, []);
  assertStringIncludes(result.output, "See [SHALL] and [the rule must][MUST].");
});

// A table renders from its raw text, so the casing pass must change the raw
// text as well as the cells (#1015).
for (
  const [name, body, expected] of [
    ["a header cell", "| SHALL |\n|---|\n| x |", "| shall |"],
    ["a body cell", "| a |\n|---|\n| MUST |", "| must |"],
    ["inline code in a cell", "| `SHALL` |\n|---|\n| x |", "| `SHALL` |"],
    [
      "an EARS keyword starting a cell",
      "| When the car stops |\n|---|\n| a WHEN b MUST |",
      "| When the car stops |\n  |---|\n  | a WHEN b must |",
    ],
    ["an escaped pipe", "| a \\| When x |\n|---|\n| y |", "| a \\| when x |"],
    [
      "a pipe inside a closed code span",
      "| `a | SHALL` | y |\n|---|---|---|\n| 1 | 2 | 3 |",
      "| `a | shall` | y |",
    ],
    [
      "an unmatched backtick",
      "| a ` | When x |\n|---|---|\n| y | z |",
      "| a ` | When x |",
    ],
    [
      "a reference label in a cell",
      "| [SHALL] | [MUST][] |\n|---|---|\n| SHALL | y |\n\n[SHALL]: http://x.example/\n[MUST]: http://y.example/",
      "| [SHALL] | [MUST][] |\n  |---|---|\n  | shall | y |",
    ],
  ]
) {
  Deno.test(`format: casing in ${name} of a table gives no MSL-F900 (#1015)`, () => {
    const { result, f900 } = formatBody(body);
    assertEquals(
      result.diagnostics.filter((d) => d.code.startsWith("MSL-F9")),
      [],
    );
    assertEquals(f900, []);
    assertStringIncludes(result.output, expected);
    assertEquals(
      format(result.output, { file: "req.md" }).output,
      result.output,
    );
  });
}

// Intended canonical rewrites pass the guard.
for (
  const [name, body, expected] of [
    ["a bullet marker change", "* one\n* two", "  - one\n  - two"],
    ["a blank-line collapse", "a\n\n\n\nb", "  a\n\n  b"],
    ["ordered-list renumbering", "3. one\n4. two", "  1. one\n  2. two"],
    ["modal keyword lowercasing", "The system SHALL act.", "system shall act"],
    ["a definition list", "Term\n:   the definition.", "the definition."],
    ["a tilde fence", "~~~js\nx\n~~~", "  ```js\n  x\n  ```"],
    ["an indented code block", "Text.\n\n    code here", "  ```\n  code here"],
    ["a lazy continuation", "> quote\nlazy line", "  > lazy line"],
  ]
) {
  Deno.test(`format: the text-loss guard accepts ${name} (#989)`, () => {
    const { result, f900 } = formatBody(body);
    assertEquals(f900, []);
    assertStringIncludes(result.output, expected);
  });
}

// The AST emission keeps a paragraph verbatim; the prose pass removes the
// trailing whitespace. Three trailing spaces are a hard line break, which
// the prose pass writes as a backslash.
Deno.test("format: the text-loss guard accepts the removal of trailing whitespace (#989)", async () => {
  const md = entryWithBody("first line.   \nsecond line.\t");
  const result = format(md, {
    file: "req.md",
    formatMarkdownProse: await loadMarkdownFormatter(),
  });
  assertEquals(result.diagnostics.filter((d) => d.code === "MSL-F900"), []);
  assertStringIncludes(result.output, "  first line.\\\n  second line.\n");
  assertFalse(/[ \t]\n/.test(result.output));
});

Deno.test("format: the text-loss guard accepts preserved modal casing (#989)", () => {
  const { md, result, f900 } = formatBody(
    "The system SHALL act.",
    PRESERVE_CONVENTIONS,
  );
  assertEquals(f900, []);
  assertEquals(result.output, md);
});

// Character references decode to the same text on both sides: no fallback.
for (
  const body of [
    "Table: a &amp; b\n\n| a | b |\n|---|---|\n| 1 | 2 |",
    "Table: ratio &#58; x\n\n| a | b |\n|---|---|\n| 1 | 2 |",
    "![a &amp; b](p.png)",
    "$$\na &amp; b\n$$",
  ]
) {
  Deno.test(`format: no MSL-F900 for a character reference in ${JSON.stringify(body.split("\n")[0])} (#989)`, () => {
    assertEquals(formatBody(body).f900, []);
  });
}

// The casing pass lowercases prose and the visible text of a link, but
// keeps link URLs, link titles, autolinks and image paths and alt (#1009).
// Reference labels are covered by the #1014 tests above.
for (
  const [name, body, kept] of [
    [
      "a link URL",
      "The system SHALL follow [SHALL](http://x.example/SHALL) and\n" +
      "<http://x.example/MUST>.",
      [
        "The system shall follow [shall](http://x.example/SHALL) and",
        "<http://x.example/MUST>.",
      ],
    ],
    ["a link title", '[x](http://a.example/p "SHALL")', ['"SHALL"']],
    ["an image", "See ![SHALL](p/SHALL.png) MUST.", [
      "![SHALL](p/SHALL.png) must.",
    ]],
    ["a GFM literal autolink", "See http://y.example/MAY MUST.", [
      "http://y.example/MAY must.",
    ]],
    ["an HTML block", "<div>\nSHALL\n</div>\n\nIt MUST act.", [
      "SHALL",
      "It must act.",
    ]],
  ] as const
) {
  Deno.test(`format: keeps ${name} and lowercases the prose (#1009)`, () => {
    const { result, f900 } = formatBody(body);
    assertEquals(f900, []);
    for (const text of kept) assertStringIncludes(result.output, text);
    assertEquals(
      format(result.output, { file: "req.md" }).output,
      result.output,
    );
  });
}

// #1008: `fmt` keeps every line, link URL, emphasis, figure title, TeX
// escape and info string of captions, figures, math and code fences.
for (
  const [name, body, kept] of [
    [
      "a multi-line caption with a link and emphasis",
      "Table: see [the spec](http://a.example/p) and _this_\n" +
      "second line kept.\n\n| a | b |\n|---|---|\n| 1 | 2 |",
      [
        "[the spec](http://a.example/p)",
        "_this_",
        "second line kept.",
      ],
    ],
    [
      "a figure title and alt markup",
      '![a *b* &amp; c](p.png "The title")',
      ['![a *b* &amp; c](p.png "The title")'],
    ],
    [
      "TeX escapes in math",
      "$$\na \\\\ b \\_c\n$$",
      ["a \\\\ b \\_c"],
    ],
    [
      "the info string of a code fence",
      "```js title=x\nconst a = 1;\n```",
      ["```js title=x const a = 1; ```"],
    ],
  ] as const
) {
  Deno.test(`format: keeps ${name} (#1008)`, async () => {
    const formatMarkdownProse = await loadMarkdownFormatter();
    const md = entryWithBody(body);
    const result = format(md, { file: "req.md", formatMarkdownProse });
    assertEquals(
      result.diagnostics.filter((d) => d.code === "MSL-F900"),
      [],
    );
    // Compare with whitespace runs collapsed, so a re-wrap by the prose
    // pass and the list-item indentation do not matter.
    const flat = result.output.replace(/\s+/g, " ");
    for (const text of kept) assertStringIncludes(flat, text);
    // Idempotent: a second run changes nothing (no MSL-F010 drift).
    const again = format(result.output, {
      file: "req.md",
      formatMarkdownProse,
    });
    assertEquals(again.output, result.output);
    assertEquals(
      again.diagnostics.filter((d) => d.code === "MSL-F900"),
      [],
    );
  });
}

// The info string of a code fence is written back verbatim; trailing
// spaces on the fence line are removed (#1008). The prose pass (dprint)
// decodes an escape or a character reference in an info string; the
// equivalence gate rejects that output, so those bodies keep the AST
// emission and report MSL-F012 (info).
for (
  const [name, fenceLine, expected, f012] of [
    ["a character reference", "```js a&amp;b", "  ```js a&amp;b\n", 1],
    [
      "backslash escapes",
      "```js a\\_b \\{1\\}",
      "  ```js a\\_b \\{1\\}\n",
      1,
    ],
    ["several spaces", "```js    title=x", "  ```js    title=x\n", 0],
    ["trailing spaces", "```js title=x  ", "  ```js title=x\n", 0],
  ] as const
) {
  Deno.test(`format: keeps the info string of a code fence with ${name} (#1008)`, async () => {
    const formatMarkdownProse = await loadMarkdownFormatter();
    const md = entryWithBody(`${fenceLine}\nconst a = 1;\n\`\`\``);
    const result = format(md, { file: "req.md", formatMarkdownProse });
    assertEquals(
      result.diagnostics.filter((d) => d.code === "MSL-F900"),
      [],
    );
    assertStringIncludes(result.output, expected);
    assertEquals(
      result.diagnostics.filter((d) => d.code === "MSL-F012").length,
      f012,
    );
    const again = format(result.output, {
      file: "req.md",
      formatMarkdownProse,
    });
    assertEquals(again.output, result.output);
  });
}

// An indented code block whose first line looks like a fence opening has
// no info string: it is written back as a fenced block with no language
// (#1008).
Deno.test("format: an indented code block that starts with a fence line has no info string (#1008)", async () => {
  const md = entryWithBody("Text.\n\n    ```js x\n    y");
  const result = format(md, {
    file: "req.md",
    formatMarkdownProse: await loadMarkdownFormatter(),
  });
  assertEquals(result.diagnostics.filter((d) => d.code === "MSL-F900"), []);
  assertStringIncludes(result.output, "```js x\n  y");
  assertFalse(result.output.includes("``` x"));
});

// #1011: the body emitter writes a `feature` fence as `gherkin`; the #989
// text-loss guard must accept that rename and report no MSL-F900.
Deno.test("format: rewrites a feature fence in an entry body to gherkin (#1011)", async () => {
  const body =
    "The system shall act.\n\n```feature\nFeature: F\n  Scenario: S\n    Given a\n    When b\n    Then c\n```";
  const md = entryWithBody(body);
  const formatMarkdownProse = await loadMarkdownFormatter();
  const result = format(md, { file: "req.md", formatMarkdownProse });
  assertEquals(
    result.diagnostics.filter((d) => d.code === "MSL-F900"),
    [],
  );
  assertStringIncludes(result.output, "  ```gherkin\n  Feature: F\n");
  assertEquals(result.output.includes("```feature"), false);
  // Idempotent: a second run changes nothing.
  const again = format(result.output, { file: "req.md", formatMarkdownProse });
  assertEquals(again.output, result.output);
  assertEquals(again.diagnostics.filter((d) => d.code === "MSL-F900"), []);
});

// The feature-to-gherkin rename (#1011) and the verbatim info string after
// the language (#1008) together: only the language word changes.
Deno.test("format: rewrites a feature fence with an info string to gherkin and keeps the info string (#1008, #1011)", async () => {
  const body =
    "```feature title=x\nFeature: F\n  Scenario: S\n    Given a\n    When b\n    Then c\n```";
  const md = entryWithBody(body);
  const formatMarkdownProse = await loadMarkdownFormatter();
  const result = format(md, { file: "req.md", formatMarkdownProse });
  assertEquals(
    result.diagnostics.filter((d) => d.code === "MSL-F900"),
    [],
  );
  assertStringIncludes(result.output, "  ```gherkin title=x\n  Feature: F\n");
  assertEquals(result.output.includes("```feature"), false);
  const again = format(result.output, { file: "req.md", formatMarkdownProse });
  assertEquals(again.output, result.output);
  assertEquals(again.diagnostics.filter((d) => d.code === "MSL-F900"), []);
});

Deno.test("format: typedProfileKeys trims a profile typed value and keeps free text (#990)", () => {
  const md = `- [REQ-001] Title

  Body.

      Id: ${MOCK_ULID}
      HAZARD: HAZ-0001${BOM}${NBSP}
      Note: kept${NBSP}
      Comment: kept${NBSP}
`;
  const keys = new Set(["Hazard"]);
  const result = format(md, { typedProfileKeys: keys });
  assertStringIncludes(result.output, "      Hazard: HAZ-0001\n");
  assertStringIncludes(result.output, `      Note: kept${NBSP}\n`);
  assertStringIncludes(result.output, `      Comment: kept${NBSP}\n`);
  assert(result.changed);
  assertEquals(
    format(result.output, { typedProfileKeys: keys }).output,
    result.output,
  );
  // Without the option, the value keeps the characters.
  assertStringIncludes(format(md).output, `Hazard: HAZ-0001${BOM}${NBSP}\n`);
});

Deno.test("format: a profile typed value made only of U+00A0 loses its line (#990)", () => {
  const md = `- [REQ-001] Title

  Body.

      Id: ${MOCK_ULID}
      Hazard: ${NBSP}
      Labels: ASIL-B
`;
  const result = format(md, { typedProfileKeys: new Set(["Hazard"]) });
  assertEquals(result.output.includes("Hazard"), false);
  assertEquals(result.output.includes(NBSP), false);
  assertStringIncludes(result.output, "      Labels: ASIL-B\n");
});

Deno.test("format: the prose pass keeps a definition list in an entry body (#1010)", async () => {
  const formatMarkdownProse = await loadMarkdownFormatter();
  const input = `- [REQ-0001] Deflist

  Term
  : first line
  second line.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const once = format(input, { file: "req.md", formatMarkdownProse });
  assertStringIncludes(
    once.output,
    "\n  Term\n  : first line\n  second line.\n",
  );
  assert(
    once.diagnostics.some((d) =>
      d.code === "MSL-F012" && d.severity === "info"
    ),
  );
  const twice = format(once.output, { file: "req.md", formatMarkdownProse });
  assertEquals(twice.output, once.output);
});

Deno.test("format: the prose pass keeps a definition list nested in a list item (#1010)", async () => {
  const formatMarkdownProse = await loadMarkdownFormatter();
  const input = `- [REQ-0001] Nested deflist

  - item
    Term
    : first line
    second line.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const once = format(input, { file: "req.md", formatMarkdownProse });
  // A first block that starts with a non-space character starts on the
  // marker line (#1033).
  assertEquals(
    once.output,
    "- [REQ-0001] Nested deflist\n\n  - item\n    Term\n" +
      "    : first line\n    second line.\n\n" +
      "      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n",
  );
  assert(once.diagnostics.some((d) => d.code === "MSL-F012"));
  const twice = format(once.output, { file: "req.md", formatMarkdownProse });
  assertEquals(twice.output, once.output);
});

const RFC8174_CONVENTIONS = new Map([
  ["modal-keywords", {
    value: { name: "modal-keywords", settings: { casing: "rfc8174" } },
    origin: "@test/rfc8174",
  }],
]);

Deno.test("format: casing rfc8174 uppercases shall and must and a following not", () => {
  const md = `- [REQ-001] Wording

  The system shall stop and may log. It must not fail. When x, Y. The
  system Shall Not hang, and it should retry while idle.

  - The value MUST remain. A driver will notice.

      Id: ${MOCK_ULID}
`;
  const result = format(md, { conventions: RFC8174_CONVENTIONS });
  assertStringIncludes(
    result.output,
    "The system SHALL stop and may log. It MUST NOT fail. When x, Y. The\n  system SHALL NOT hang, and it should retry while idle.",
  );
  assertStringIncludes(
    result.output,
    "- The value MUST remain. A driver will notice.",
  );
  assert(result.changed);
  // Idempotent.
  const again = format(result.output, { conventions: RFC8174_CONVENTIONS });
  assertEquals(again.output, result.output);
  assertFalse(again.changed);
  // The default casing lowercases instead.
  assertStringIncludes(format(md).output, "It must not fail.");
});

Deno.test("format: casing rfc8174 keeps verbatim inline text as written", () => {
  const md = `- [REQ-001] Wording

  Use \`shall\` and [the must page](https://example.com/shall/must) and
  <https://example.com/shall> here; the system shall act.

      Id: ${MOCK_ULID}
`;
  const result = format(md, { conventions: RFC8174_CONVENTIONS });
  assertStringIncludes(result.output, "`shall`");
  assertStringIncludes(result.output, "(https://example.com/shall/must)");
  assertStringIncludes(result.output, "<https://example.com/shall>");
  assertStringIncludes(result.output, "[the MUST page]");
  assertStringIncludes(result.output, "the system SHALL act.");
});

Deno.test("format: casing rfc8174 is idempotent for `must` at a line end", async () => {
  const conventions = RFC8174_CONVENTIONS;
  const formatMarkdownProse = await loadMarkdownFormatter();
  const md = `- [REQ-001] Wording

  The system must
  not fail.

      Id: ${MOCK_ULID}
`;
  for (const prose of [undefined, formatMarkdownProse]) {
    const options = { file: "t.md", conventions, formatMarkdownProse: prose };
    const first = format(md, options);
    // With the Markdown formatter the two lines are joined.
    assertStringIncludes(
      first.output,
      prose ? "The system MUST NOT fail." : "The system MUST\n  NOT fail.",
    );
    const second = format(first.output, options);
    assertEquals(second.output, first.output);
    assertFalse(second.changed);
  }
});

Deno.test("format: casing rfc8174 keeps uppercase MAY, SHOULD and WILL as written", () => {
  const md = `- [REQ-001] Wording

  The system MAY log, SHOULD retry and WILL stop. A driver may, should, will.

      Id: ${MOCK_ULID}
`;
  const result = format(md, { conventions: RFC8174_CONVENTIONS });
  assertStringIncludes(
    result.output,
    "The system MAY log, SHOULD retry and WILL stop. A driver may, should, will.",
  );
});

Deno.test("format: casing rfc8174 keeps keywords in link titles, images and HTML", () => {
  const md = `- [REQ-001] Wording

  A [link](https://example.com "the shall title") and
  ![the must image](https://example.com/a.png "must title") and
  <span title="shall">x</span> here; the system shall act.

      Id: ${MOCK_ULID}
`;
  const result = format(md, { conventions: RFC8174_CONVENTIONS });
  assertStringIncludes(result.output, `"the shall title"`);
  assertStringIncludes(result.output, `![the must image]`);
  assertStringIncludes(result.output, `"must title"`);
  assertStringIncludes(result.output, `<span title="shall">`);
  assertStringIncludes(result.output, "the system SHALL act.");
});

// A table renders from its raw text, so the rfc8174 pass cases the raw text
// one cell at a time, as the default casing does (#1015).
Deno.test("format: casing rfc8174 uppercases shall and must in a table cell in one pass", async () => {
  const md = `- [REQ-001] Wording

  The system shall act.

  | Rule | Note |
  | ---- | ---- |
  | the system shall act | it must not fail |
  | it MAY log | \`shall\` stays |

      Id: ${MOCK_ULID}
`;
  const formatMarkdownProse = await loadMarkdownFormatter();
  for (const prose of [undefined, formatMarkdownProse]) {
    const options = {
      file: "req.md",
      conventions: RFC8174_CONVENTIONS,
      formatMarkdownProse: prose,
    };
    const first = format(md, options);
    assertEquals(
      first.diagnostics.filter((d) => d.code.startsWith("MSL-F9")),
      [],
    );
    assertStringIncludes(first.output, "The system SHALL act.");
    assertStringIncludes(first.output, "the system SHALL act");
    assertStringIncludes(first.output, "it MUST NOT fail");
    assertStringIncludes(first.output, "it MAY log");
    assertStringIncludes(first.output, "`shall` stays");
    const second = format(first.output, options);
    assertEquals(second.output, first.output);
    assertFalse(second.changed);
  }
});

Deno.test("format: casing preserve keeps a table cell as written", () => {
  const md = `- [REQ-001] Wording

  | Rule |
  | ---- |
  | the system SHALL act and must not fail |

      Id: ${MOCK_ULID}
`;
  const result = format(md, { conventions: PRESERVE_CONVENTIONS });
  assertEquals(
    result.diagnostics.filter((d) => d.code.startsWith("MSL-F9")),
    [],
  );
  assertStringIncludes(
    result.output,
    "| the system SHALL act and must not fail |",
  );
});

Deno.test("format: casing rfc8174 keeps a `Not` that starts an entry body paragraph", async () => {
  const formatMarkdownProse = await loadMarkdownFormatter();
  const md = `- [REQ-001] Wording

  Not all inputs are valid. The system must act.

  - Not every item.

      Id: ${MOCK_ULID}
`;
  for (const prose of [undefined, formatMarkdownProse]) {
    const result = format(md, {
      file: "t.md",
      conventions: RFC8174_CONVENTIONS,
      formatMarkdownProse: prose,
    });
    assertStringIncludes(
      result.output,
      "  Not all inputs are valid. The system MUST act.\n",
    );
    assertStringIncludes(result.output, "  - Not every item.\n");
  }
});

for (
  const [name, body, expected] of [
    [
      "a list item",
      "  - it must\n  - not every item.",
      "  - it MUST\n  - not every item.",
    ],
    [
      "a paragraph before a list",
      "  The system must\n  - not every item.",
      "  The system MUST\n\n  - not every item.",
    ],
    [
      "a blockquote with a heading",
      "  > # It must\n  > not fail.",
      "  > # It MUST\n  >\n  > not fail.",
    ],
    [
      "a note with a heading",
      "  > [!NOTE]\n  > # It must\n  > not fail.",
      "  > [!NOTE]\n  >\n  > # It MUST\n  >\n  > not fail.",
    ],
  ] as const
) {
  // The list cases pin existing behaviour; the heading cases reach the
  // same-block check.
  Deno.test(`format: casing rfc8174 keeps a \`not\` that starts the next block after ${name}`, async () => {
    const md = `- [REQ-001] Wording\n\n${body}\n\n      Id: ${MOCK_ULID}\n`;
    const options = {
      file: "t.md",
      conventions: RFC8174_CONVENTIONS,
      formatMarkdownProse: await loadMarkdownFormatter(),
    };
    const first = format(md, options);
    assertStringIncludes(first.output, expected);
    const second = format(first.output, options);
    assertEquals(second.output, first.output);
  });
}

Deno.test("format: casing rfc8174 joins a keyword and a `not` on two lines of a setext heading in a blockquote", async () => {
  const md = `- [REQ-001] Wording

  > It must
  > not fail
  > ===

      Id: ${MOCK_ULID}
`;
  const result = format(md, {
    file: "t.md",
    conventions: RFC8174_CONVENTIONS,
    formatMarkdownProse: await loadMarkdownFormatter(),
  });
  assertStringIncludes(result.output, "  > # It MUST NOT fail\n");
});

Deno.test("format: casing rfc8174 keeps a keyword in underscore emphasis and needs two passes for double-underscore emphasis", async () => {
  const options = {
    file: "t.md",
    conventions: RFC8174_CONVENTIONS,
    formatMarkdownProse: await loadMarkdownFormatter(),
  };
  const wrap = (body: string) =>
    `- [REQ-001] Wording\n\n  ${body}\n\n      Id: ${MOCK_ULID}\n`;
  const single = format(wrap("The system _must_ act."), options).output;
  assertStringIncludes(single, "  The system _must_ act.\n");
  assertEquals(format(single, options).output, single);
  const double = format(wrap("The system __must__ act."), options);
  assertStringIncludes(double.output, "  The system **must** act.\n");
  assertStringIncludes(
    format(double.output, options).output,
    "  The system **MUST** act.\n",
  );
});

Deno.test("format: casing rfc8174 gives the final form in one pass for a `not` on a continuation line indented four or more spaces", async () => {
  const formatMarkdownProse = await loadMarkdownFormatter();
  const md = `- [REQ-001] Wording

  The system must
      not fail.

      Id: ${MOCK_ULID}
`;
  for (const prose of [undefined, formatMarkdownProse]) {
    const options = {
      file: "t.md",
      conventions: RFC8174_CONVENTIONS,
      formatMarkdownProse: prose,
    };
    const first = format(md, options);
    assertStringIncludes(
      first.output,
      prose ? "The system MUST NOT fail." : "The system MUST\n      NOT fail.",
    );
    const second = format(first.output, options);
    assertEquals(second.output, first.output);
    assertFalse(second.changed);
  }
});

Deno.test("format: casing rfc8174 leaves a `not` that starts the paragraph after a blank line", () => {
  const md = `- [REQ-001] Wording

  The system must

  not fail.

      Id: ${MOCK_ULID}
`;
  const result = format(md, { conventions: RFC8174_CONVENTIONS });
  assertStringIncludes(result.output, "The system MUST\n\n  not fail.");
});

Deno.test("format: casing rfc8174 rewrites the body of an entry that is not a requirement", () => {
  const md = `- [TST-001] Check

  The tester must record the result. Must we stop?

      Id: ${MOCK_ULID}
      Type: Test
`;
  const result = format(md, { conventions: RFC8174_CONVENTIONS });
  assertStringIncludes(
    result.output,
    "The tester MUST record the result. MUST we stop?",
  );
});

Deno.test("format: casing rfc8174 keeps reference labels defined in the body", async () => {
  const md = `- [REQ-001] Labels

  See [shall] and it must act.

  [shall]: https://example.com

  | Col | Other |
  | --- | --- |
  | see [must] here and shall act | x |

  [must]: https://example.com

  A note[^shall] here.

  [^shall]: Footnote text.

      Id: ${MOCK_ULID}
`;
  for (const useDprint of [false, true]) {
    const formatMarkdownProse = useDprint
      ? await loadMarkdownFormatter()
      : undefined;
    const options = {
      file: "req.md",
      conventions: RFC8174_CONVENTIONS,
      formatMarkdownProse,
    };
    const once = format(md, options);
    assertFalse(once.diagnostics.some((d) => d.code.startsWith("MSL-F9")));
    assertStringIncludes(once.output, "See [shall] and it MUST act.");
    assertStringIncludes(once.output, "[shall]: https://example.com");
    assertStringIncludes(once.output, "see [must] here and SHALL act");
    assertStringIncludes(once.output, "[must]: https://example.com");
    assertStringIncludes(once.output, "[^shall]");
    const twice = format(once.output, options);
    assertEquals(twice.output, once.output);
  }
  assertEquals(
    normalizeProseModals("See [shall] x", "rfc8174", "[shall]: https://e.com"),
    "See [shall] x",
  );
});

Deno.test("format: casing rfc8174 uppercases a definition list term and definition", async () => {
  const md = `- [REQ-001] Terms

  Term must
  : the system shall act

      Id: ${MOCK_ULID}
`;
  for (const useDprint of [false, true]) {
    const formatMarkdownProse = useDprint
      ? await loadMarkdownFormatter()
      : undefined;
    const options = {
      file: "req.md",
      conventions: RFC8174_CONVENTIONS,
      formatMarkdownProse,
    };
    const once = format(md, options);
    assertStringIncludes(once.output, "Term MUST");
    assertStringIncludes(once.output, ": the system SHALL act");
    assertEquals(format(once.output, options).output, once.output);
  }
});

Deno.test("format: casing rfc8174 cases a table without outer pipes", async () => {
  const md = `- [REQ-001] Table

  A | B
  --- | ---
  x | it shall act

      Id: ${MOCK_ULID}
`;
  for (const useDprint of [false, true]) {
    const formatMarkdownProse = useDprint
      ? await loadMarkdownFormatter()
      : undefined;
    const options = {
      file: "req.md",
      conventions: RFC8174_CONVENTIONS,
      formatMarkdownProse,
    };
    const once = format(md, options);
    assertStringIncludes(once.output, "it SHALL act");
    assertEquals(format(once.output, options).output, once.output);
  }
});

Deno.test("format: casing rfc8174 table cell edge cases", () => {
  const md = `- [REQ-001] Cells

  | it must | not fail |
  | --- | --- |
  | it must \\| not fail | x |
  | a | b |

  | Header shall | B |
  | --- | --- |
  | a | b |

      Id: ${MOCK_ULID}
`;
  const out = format(md, {
    file: "req.md",
    conventions: RFC8174_CONVENTIONS,
  }).output;
  assertStringIncludes(out, "| it MUST | not fail |");
  assertStringIncludes(out, "it MUST \\| not fail");
  assertStringIncludes(out, "| Header SHALL | B |");
});

Deno.test("format: an unread identity is kept on its own line (#1056)", async (t) => {
  const formatMarkdownProse = await loadMarkdownFormatter();
  const id = "01HGW2Q8MNP3RSTVWXYZABCDEF";
  const prefix = "- [REQ-001] Parent";
  for (
    const [name, tail] of [
      ["prose", `\n\n  Body.\n  Id: ${id}\n  More prose.\n`],
      [
        "prose before a list",
        `\n\n  Body.\n  Id: ${id}\n  More prose.\n\n  - sib\n`,
      ],
      [
        "prose before a trailer",
        `\n\n  Body.\n  Id: ${id}\n  More prose.\n\n      Labels: x\n`,
      ],
      [
        "prose before a repairable placeholder",
        `\n\n  Body.\n  Id: ${id}\n  More prose.\n\n      Labels:\n`,
      ],
      [
        "git-style continuation",
        `\n\n  Body.\n\n  Id: ${id}\n  Satisfies: A,\n    B\n\n  More prose.\n`,
      ],
      ["uppercase indented", `\n\n  Body.\n\n      ID: ${id}\n\n  - sib\n`],
      ["uppercase git-style", `\n\n  Body.\n\n  ID: ${id}\n\n  More prose.\n`],
      ["lazy title continuation", `\nId: ${id}\n\n  Body.\n`],
      [
        "nested trailer",
        `\n\n  Body.\n\n\tId: ${id}\n\n  - sib\n\n      Id: ${MOCK_ULID}\n`,
      ],
    ]
  ) {
    await t.step(name, () => {
      const input = prefix + tail;
      const result = format(input, {
        file: "a.md",
        generateUlid: mockUlid(),
        formatMarkdownProse,
      });
      assertEquals(result.output, input);
      assert(result.diagnostics.some((d) => d.message.includes("Id:")));
    });
  }
});

Deno.test("format: a fenced identity example allows stamping (#1056)", async () => {
  const input =
    "- [REQ-001] Example\n\n  \`\`\`text\n  Id: example\n  \`\`\`\n";
  const result = format(input, {
    file: "a.md",
    generateUlid: mockUlid(),
    formatMarkdownProse: await loadMarkdownFormatter(),
  });
  assertStringIncludes(result.output, "  Id: example\n");
  assertEquals(parseMarkdown(result.output).entries[0].id, MOCK_ULID);
});

Deno.test("format: prose wrapping keeps a trace key out of trailer syntax (#1062)", async () => {
  const input = `- [REQ-001] Plan

  Consulter le document pour voir Tests : le plan.

      Id: ${MOCK_ULID}
`;
  const options = {
    file: "plan.md",
    lineWidth: 33,
    formatMarkdownProse: await loadMarkdownFormatter(),
  };
  assertEquals(parseMarkdown(input).diagnostics, []);
  const once = format(input, options).output;
  assertEquals(parseMarkdown(once).diagnostics, [], once);
  assertEquals(format(once, options).output, once);
});

Deno.test("format: an Id in a tab-indented fence allows stamping (#1056)", async () => {
  const input =
    "- [REQ-001] Example\n\n  Intro.\n\n\t~~~text\n\tId: example\n\t~~~\n";
  const result = format(input, {
    file: "a.md",
    generateUlid: mockUlid(),
    formatMarkdownProse: await loadMarkdownFormatter(),
  });
  assertEquals(parseMarkdown(result.output).entries[0].id, MOCK_ULID);
});

Deno.test("format: the unread Id diagnostic points at the original input line (#1056)", () => {
  const input = `- [REQ-001] Placeholder

  Body.

      Id:

- [REQ-002] Unread
Id: original

  Body.
`;
  const result = format(input, { file: "a.md", generateUlid: mockUlid() });
  assertEquals(
    result.diagnostics.find((d) => d.code === "MSL-F014")?.location?.line,
    8,
  );
});

Deno.test("format: identical trace-key lines can differ by position (#1062)", async () => {
  const input = `- [REQ-001] Example

  Introductory text
  Tests : a.
  After x Tests : a.

      Id: ${MOCK_ULID}
`;
  const options = {
    file: "a.md",
    lineWidth: 38,
    formatMarkdownProse: await loadMarkdownFormatter(),
  };
  assertEquals(parseMarkdown(input).diagnostics, []);
  const once = format(input, options).output;
  assertEquals(parseMarkdown(once).diagnostics, [], once);
  assertEquals(format(once, options).output, once);
});

Deno.test("format: preserves an unread Id between literal fence markers (#1056)", () => {
  const input =
    "- [REQ-001] Example\n\n      ~~~text\n      Id: X\n      ~~~\n";
  const result = format(input, { file: "a.md", generateUlid: mockUlid() });
  assertEquals(result.output, input);
});

Deno.test("format: a rewrap keeps a mid-line Id-like phrase as prose (#1062)", async () => {
  const input = `- [REQ-001] Plan

  Consulter le document pour voir id : exemple.

      Id: ${MOCK_ULID}
`;
  const options = {
    file: "plan.md",
    lineWidth: 33,
    formatMarkdownProse: await loadMarkdownFormatter(),
  };
  const once = format(input, options).output;
  assertEquals(parseMarkdown(once).entries[0].unreadIdentityLine, undefined);
  assertEquals(format(once, options).output, once);
});
