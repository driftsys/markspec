/**
 * @module parser/frontmatter_test
 */

import {
  assert,
  assertEquals,
  assertExists,
  assertStringIncludes,
} from "@std/assert";
import {
  extractFrontMatter,
  frontMatterDefaults,
  rewriteFrontMatter,
  stripFrontMatter,
} from "./frontmatter.ts";

Deno.test("rewriteFrontMatter: keeps other keys in source order after metadata", () => {
  const input = "---\nsidebar_position: 1.10\nmetadata: {}\n" +
    "asil: B\ntitle: Removed\ndocument-id: 0123\nlayout: 'wide'\n---\n";
  const expected = "---\ndocument-id: 0123\nmetadata: {}\n" +
    "sidebar_position: 1.10\nasil: B\nlayout: 'wide'\n---\n\n";
  assertEquals(
    rewriteFrontMatter(input, ["document-id", "metadata"]),
    expected,
  );
  assertEquals<unknown>(
    extractFrontMatter(expected).attributes["document-id"],
    83,
  );
});

Deno.test("stripFrontMatter: normalizes CRLF while preserving source line numbers", () => {
  const md = "---\r\nrender: {}\r\n---\r\n\r\n# Title\r\n\r\nBody.\r\n";
  const stripped = stripFrontMatter(md);
  assertEquals(stripped, "\n\n\n\n# Title\n\nBody.\n");
  assertEquals(stripped.split("\n").length, md.split("\r\n").length);
});

Deno.test("stripFrontMatter: strips through the standalone closing delimiter", () => {
  const md = "---\r\ndocument-id: A---B\r\nmetadata:\r\n  text: |-\r\n" +
    "    ---\r\n--- \t\r\n# Title\r\n";
  assertEquals(stripFrontMatter(md), "\n\n\n\n\n\n# Title\n");
});

Deno.test("extractFrontMatter: no front matter returns input unchanged", () => {
  const md = "# Title\n\nBody.\n";
  const result = extractFrontMatter(md);
  assertEquals(result.hadFrontMatter, false);
  assertEquals(result.markdown, md);
  assertEquals(result.attributes, {});
  assertEquals(result.diagnostics.length, 0);
});

Deno.test("extractFrontMatter: retains the authored PDF attribute visibility list", async (t) => {
  for (
    const [render, expected] of [
      ["{hide-attributes: [Id, Owner-team, Safety2]}", {
        "hide-attributes": ["Id", "Owner-team", "Safety2"],
      }],
      ["{hide-attributes: []}", { "hide-attributes": [] }],
      ["{}", {}],
    ] as const
  ) {
    await t.step(render, () => {
      const result = extractFrontMatter(
        `---\nrender: ${render}\n---\n\n# Title\n`,
      );
      assertEquals(result.diagnostics, []);
      assertEquals(result.attributes.render, expected);
    });
  }
});

Deno.test("extractFrontMatter: rejects invalid render settings", async (t) => {
  for (
    const render of [
      "null",
      "[]",
      "Id",
      "{show-attributes: []}",
      "{hide-attributes: null}",
      "{hide-attributes: Id}",
      "{hide-attributes: [Id, 1]}",
      "{hide-attributes: [owner-team]}",
      "{hide-attributes: [Owner_team]}",
    ]
  ) {
    await t.step(render, () => {
      const result = extractFrontMatter(
        `---\nrender: ${render}\n---\n\n# Title\n`,
        {
          file: "doc.md",
          allowedKeys: ["render"],
        },
      );
      assertEquals(result.attributes.render, undefined);
      assertEquals(
        result.diagnostics.map(({ code, severity, location }) => ({
          code,
          severity,
          location,
        })),
        [{
          code: "MSL-D001",
          severity: "error",
          location: { file: "doc.md", line: 1, column: 1 },
        }],
      );
    });
  }
});

Deno.test("extractFrontMatter: extracts core keys", () => {
  const md = `---
document-id: 01HGW2D0DOCPQ4FGHIJKLMNOPQR
document-type: requirements
deprecated: "Replaced by v2"
---

# Title
`;
  const result = extractFrontMatter(md);
  assert(result.hadFrontMatter);
  assertEquals(
    result.attributes["document-id"],
    "01HGW2D0DOCPQ4FGHIJKLMNOPQR",
  );
  assertEquals(result.attributes["document-type"], "requirements");
  assertEquals(result.attributes.deprecated, "Replaced by v2");
  assertEquals(result.markdown, "# Title\n");
});

Deno.test("extractFrontMatter: preserves scalar and list default attribute values", () => {
  const result = extractFrontMatter(`---
default-attributes:
  Status: reviewed
  Labels: [one, two]
---

# Title
`);
  assertEquals(result.diagnostics, []);
  assertEquals(result.attributes["default-attributes"], {
    Status: "reviewed",
    Labels: ["one", "two"],
  });
  assertEquals(result.markdown, "# Title\n");
});

Deno.test("extractFrontMatter: reports malformed default attributes at line 1", () => {
  const file = "requirements.md";
  for (
    const value of [
      "null",
      "draft",
      "[draft]",
      "!!timestamp 2026-12-03",
      "{Status: 42}",
      "{Labels: [one, false]}",
    ]
  ) {
    const result = extractFrontMatter(
      `---\ndefault-attributes: ${value}\n---\n`,
      { file },
    );
    assertEquals(result.attributes["default-attributes"], undefined, value);
    assertStringIncludes(result.diagnostics[0].message, "must be a mapping");
    assertEquals(
      result.diagnostics.map(({ code, severity, location }) => ({
        code,
        severity,
        location,
      })),
      [{
        code: "MSL-D001",
        severity: "error",
        location: { file, line: 1, column: 1 },
      }],
      value,
    );
  }
});

Deno.test("extractFrontMatter: reports both label sources as a conflict at line 1", () => {
  const file = "requirements.md";
  const result = extractFrontMatter(
    `---
default-attributes:
  Labels: []
  Status: reviewed
labels: [one]
---
`,
    { file },
  );
  assertEquals(
    result.diagnostics.map(({ code, severity, location }) => ({
      code,
      severity,
      location,
    })),
    [{
      code: "MSL-A065",
      severity: "error",
      location: { file, line: 1, column: 1 },
    }],
  );
  assertEquals(
    frontMatterDefaults(result.attributes),
    new Map([["Status", "reviewed"]]),
  );
});

Deno.test("frontMatterDefaults: preserves default shapes and folds in document labels", () => {
  for (
    const labels of [
      "labels: [one, two]\ndefault-attributes:",
      "default-attributes:\n  Labels: [one, two]",
    ]
  ) {
    const { attributes, diagnostics } = extractFrontMatter(
      `---\n${labels}\n  Status: reviewed\n---\n`,
    );
    assertEquals(diagnostics, []);
    assertEquals(
      frontMatterDefaults(attributes),
      new Map<string, string | readonly string[]>([["Status", "reviewed"], [
        "Labels",
        ["one", "two"],
      ]]),
    );
  }
  assertEquals(frontMatterDefaults({}), new Map());
});

Deno.test("extractFrontMatter: preserves metadata map verbatim", () => {
  const md = `---
document-id: 01HGW...
metadata:
  owner: safety-team
  cost-center: ENG-042
  nested:
    jira-epic: PROJ-123
---

# Title
`;
  const result = extractFrontMatter(md);
  assertEquals(result.attributes.metadata, {
    owner: "safety-team",
    "cost-center": "ENG-042",
    nested: { "jira-epic": "PROJ-123" },
  });
});

Deno.test("extractFrontMatter: retains invalid metadata for correction", () => {
  const result = extractFrontMatter("---\nmetadata: [one]\n---\n");
  assertEquals(result.attributes, {});
  assertEquals(
    result.diagnostics.map(({ code, severity }) => [code, severity]),
    [
      ["MSL-D001", "error"],
    ],
  );
  assertEquals(result.preserveFrontMatter, true);
});

Deno.test("extractFrontMatter: allowlisting metadata still requires a mapping", () => {
  const result = extractFrontMatter("---\nmetadata: [one]\n---\n", {
    allowedKeys: ["metadata"],
  });
  assertEquals(result.attributes, {});
  assertEquals(result.diagnostics.map(({ code }) => code), ["MSL-D001"]);
  assertEquals(result.preserveFrontMatter, true);
});

Deno.test("extractFrontMatter: rejects forbidden keys", () => {
  const md = `---
title: My Document
author: Alice
date: 2026-04-18
---

# Title
`;
  const result = extractFrontMatter(md);
  assertEquals(result.diagnostics.length, 3);
  for (const diag of result.diagnostics) {
    assertEquals(diag.code, "MSL-D001");
    assertEquals(diag.severity, "error");
  }
  assertEquals(result.attributes, {});
  assert(!result.preserveFrontMatter);
});

Deno.test("extractFrontMatter: rejects unknown keys", () => {
  const md = `---
document-id: 01HGW...
bogus: something
---
`;
  const result = extractFrontMatter(md);
  assertEquals(result.diagnostics.length, 1);
  assertEquals(result.diagnostics[0].code, "MSL-D001");
  assert(result.diagnostics[0].message.includes("bogus"));
  assertEquals(result.preserveFrontMatter, true);
});

Deno.test("extractFrontMatter: accepts allowlisted ecosystem keys into extra", () => {
  const md = `---
document-id: 01HGW...
layout: page
sidebar_position: 3
---
`;
  const result = extractFrontMatter(md, {
    allowedKeys: ["layout", "sidebar_position"],
  });
  assertEquals(result.diagnostics.length, 0);
  assertEquals(result.attributes.extra, {
    layout: "page",
    sidebar_position: 3,
  });
});

Deno.test("extractFrontMatter: CRLF line endings work", () => {
  const md = "---\r\ndocument-id: 01HGW...\r\n---\r\n# Title\r\n";
  const result = extractFrontMatter(md);
  assert(result.hadFrontMatter);
  assertEquals(result.attributes["document-id"], "01HGW...");
});

Deno.test("extractFrontMatter: malformed YAML emits a diagnostic", () => {
  const md = `---
document-id: [unclosed
---

# Title
`;
  const result = extractFrontMatter(md);
  assertEquals(result.diagnostics.length, 1);
  assertEquals(result.diagnostics[0].code, "MSL-D001");
  assertEquals(result.diagnostics[0].severity, "error");
  assertEquals(result.attributes, {});
  assertEquals(result.preserveFrontMatter, true);
});

Deno.test("extractFrontMatter: non-mapping YAML is rejected", () => {
  const md = `---
- just
- a
- list
---

# Title
`;
  const result = extractFrontMatter(md);
  assertEquals(result.diagnostics.length, 1);
  assertEquals(result.diagnostics[0].code, "MSL-D001");
  assert(result.diagnostics[0].message.includes("mapping"));
  assertEquals(result.preserveFrontMatter, true);
});

Deno.test("extractFrontMatter: retains explicit null even without a diagnostic", () => {
  const result = extractFrontMatter("---\nnull\n---\n");
  assertEquals(result.diagnostics, []);
  assertEquals(result.preserveFrontMatter, true);
});

Deno.test("extractFrontMatter: retains tagged scalars where a mapping is expected", () => {
  for (const yaml of ["!!timestamp 2026-12-08", "metadata: !!binary YQ=="]) {
    const result = extractFrontMatter(`---\n${yaml}\n---\n`);
    assertEquals(result.diagnostics, [], yaml);
    assertEquals(result.preserveFrontMatter, true, yaml);
  }
});

Deno.test("extractFrontMatter: retains YAML comments", () => {
  for (
    const yaml of [
      "# Comment only",
      "# Document comment\nlabels: [a]",
      "labels: [a] # Inline comment",
      "labels: a # Comment after a plain scalar",
      "labels: a\t# Comment after a tab",
      "labels:\n  - a # Comment after a list item",
      "# TODO: comment that looks like a mapping\nlabels: a",
      "metadata: # Comment after a key\n  a: b",
      'metadata:\n  text: "x" # Comment with "quotes"',
      'metadata:\n  text: "first\n    fake: " # Comment after a multiline quote "',
      "deprecated: |\n# Comment after an empty scalar\nlabels: a",
      "metadata:\n  a: |\n    x\n  b: |\n      \n    # Comment in a second scalar",
      'metadata:\n  color: "#fff" # Inline comment',
      "metadata:\n  text: |\n    # Scalar content\n  # Mapping comment",
      "metadata:\n  text: |\n      \n    # Comment below the inferred indentation",
      'metadata: { text: "first\n  fake: ", # Real comment"\n  color: blue }',
    ]
  ) {
    const result = extractFrontMatter(`---\n${yaml}\n---\n`);
    assertEquals(result.diagnostics, [], yaml);
    assertEquals(result.preserveFrontMatter, true, yaml);
  }
});

Deno.test("extractFrontMatter: an empty block is not preserved", () => {
  assert(!extractFrontMatter("---\n---\n\n# Title\n").preserveFrontMatter);
});

Deno.test("extractFrontMatter: accepts lone CR line endings", () => {
  const result = extractFrontMatter("---\rlabels: a\r---\r\r# Title\r");
  assertEquals(result.hadFrontMatter, true);
  assertEquals(result.diagnostics, []);
  assertEquals(result.markdown, "# Title\r");
});

Deno.test("extractFrontMatter: scalar hashes do not require preservation", () => {
  const result = extractFrontMatter(`---
metadata:
  color: "#fff"
  code: a#b
  quote: 'It''s # text'
  note: |-
    # Scalar content
    More text
---
`);
  assertEquals(result.diagnostics, []);
  assert(!result.preserveFrontMatter);
});

Deno.test("extractFrontMatter: ignores delimiter text inside a line", () => {
  const result = extractFrontMatter(
    "---\ndocument-id: A---B\nmetadata:\n  text: |\n    ---\n---suffix\n",
  );
  assertEquals(result.hadFrontMatter, false);
  const closed = extractFrontMatter(
    "---\ndocument-id: A---B\nmetadata:\n  text: |\n    ---\n--- \t\n# Title\n",
  );
  assertEquals(closed.diagnostics, []);
  assertEquals(closed.attributes["document-id"], "A---B");
  assertEquals(closed.attributes.metadata, { text: "---\n" });
  assertEquals(closed.markdown, "# Title\n");
});

Deno.test("extractFrontMatter: accepts a standalone closing delimiter at EOF", () => {
  for (
    const input of ["---\n---", "---\r\n--- \t", "---\r\nlabels: a\r\n--- "]
  ) {
    const result = extractFrontMatter(input);
    assertEquals(result.hadFrontMatter, true, input);
    assertEquals(result.diagnostics, [], input);
    assertEquals(result.markdown, "", input);
  }
});

Deno.test("extractFrontMatter: non-leading --- is not front matter", () => {
  const md = "# Title\n\n---\nnot-front-matter: true\n---\n";
  const result = extractFrontMatter(md);
  assertEquals(result.hadFrontMatter, false);
  assertEquals(result.markdown, md);
});

Deno.test("extractFrontMatter: empty front matter is valid", () => {
  const md = "---\n---\n# Title\n";
  const result = extractFrontMatter(md);
  assert(result.hadFrontMatter);
  assertEquals(result.attributes, {});
  assertEquals(result.diagnostics.length, 0);
});

Deno.test("extractFrontMatter: deprecated key accepted", () => {
  const md = `---
document-id: 01HGW2Q8MNP3RSTVWXYZABCDEF
deprecated: "Replaced by v2 architecture document"
---

# My Document
`;
  const result = extractFrontMatter(md);
  assertEquals(result.diagnostics.length, 0);
  assertEquals(
    result.attributes.deprecated,
    "Replaced by v2 architecture document",
  );
});

Deno.test("extractFrontMatter: status key emits MSL-D002 warning", () => {
  const md = `---
document-id: 01HGW2Q8MNP3RSTVWXYZABCDEF
status: draft
---

# My Document
`;
  const result = extractFrontMatter(md);
  const d002 = result.diagnostics.find((d) => d.code === "MSL-D002");
  assertExists(d002);
  assertEquals(d002.severity, "warning");
  assert(d002.message.includes("status"));
  assert(d002.message.includes("Labels: DRAFT"));
  assertEquals(result.preserveFrontMatter, true);
});

Deno.test("extractFrontMatter: rejects labels that are not strings", () => {
  for (const labels of ["42", "[valid, false]", "{key: value}"]) {
    const result = extractFrontMatter(
      `---\nlabels: ${labels}\n---\n\nBody.\n`,
      { file: "req.md" },
    );
    assertEquals(
      result.diagnostics.map(({ code, severity, location }) => ({
        code,
        severity,
        location,
      })),
      [{
        code: "MSL-D001",
        severity: "error",
        location: { file: "req.md", line: 1, column: 1 },
      }],
    );
    assertEquals(frontMatterDefaults(result.attributes), new Map());
  }
});

Deno.test("extractFrontMatter: preserves a block with accepted extra keys", () => {
  const result = extractFrontMatter(
    "---\nlayout: 1.10\npermalink: {nested: true}\n---\n\n# Document\n",
    { allowedKeys: ["layout", "permalink"] },
  );
  assertEquals(result.diagnostics, []);
  assertEquals(result.attributes.extra, {
    layout: 1.1,
    permalink: { nested: true },
  });
  assertEquals(result.preserveFrontMatter, true);
});

Deno.test("extractFrontMatter: an allowlist alone does not preserve a block", () => {
  const result = extractFrontMatter("---\ndocument-id: DOC\n---\n", {
    allowedKeys: ["layout"],
  });
  assertEquals(result.diagnostics, []);
  assertEquals(result.preserveFrontMatter, false);
});

Deno.test("extractFrontMatter: extra key declarations cannot permit title, author or status", () => {
  const result = extractFrontMatter(
    "---\ntitle: Example\nauthor: Author\nstatus: draft\n---\n",
    { allowedKeys: ["title", "author", "status"] },
  );
  assertEquals(result.attributes.extra, undefined);
  assertEquals(result.diagnostics.map(({ code }) => code), [
    "MSL-D001",
    "MSL-D001",
    "MSL-D002",
  ]);
});
