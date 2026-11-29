/**
 * @module lsp/hover_test
 *
 * Unit tests for the LSP hover helpers — display-ID extraction at a
 * cursor position and Markdown-formatted hover content from an Entry.
 */

import { assertEquals } from "@std/assert";
import type { EffectiveProfile, Entry } from "../core/mod.ts";
import { makeDisplayId } from "../core/model/mod.ts";
import { displayIdAtPosition, formatHoverContent } from "./hover.ts";

const ULID = "01HGW2Q8MNP3RSTVWXYZABCDEF";

function makeEntry(opts: {
  displayId: string;
  title: string;
  type?: string;
  body?: string;
}): Entry {
  return {
    displayId: makeDisplayId(opts.displayId),
    title: opts.title,
    body: opts.body ?? "",
    rawAttributes: [{ key: "Id", value: ULID }],
    typedAttributes: new Map(),
    id: ULID,
    shape: "Authored",
    type: opts.type,
    location: { file: "t.md", line: 1, column: 1 },
    source: { kind: "markdown" },
    bodyTokens: [],
  };
}

// --- displayIdAtPosition ---

Deno.test("displayIdAtPosition: extracts ID from inside [BRACKETED]", () => {
  const line = "- [REQ-001] My requirement";
  // Cursor at index 5 — middle of REQ-001.
  assertEquals(displayIdAtPosition(line, 5), "REQ-001");
});

Deno.test("displayIdAtPosition: extracts ID from trace value", () => {
  const line = "      Satisfies: REQ-001";
  // Cursor at index 20 — middle of REQ-001.
  assertEquals(displayIdAtPosition(line, 20), "REQ-001");
});

Deno.test("displayIdAtPosition: extracts ID from underscored form", () => {
  const line = "      Satisfies: SRS_BRK_0042";
  assertEquals(displayIdAtPosition(line, 23), "SRS_BRK_0042");
});

Deno.test("displayIdAtPosition: returns undefined when cursor is on whitespace", () => {
  const line = "      Satisfies:    ";
  assertEquals(displayIdAtPosition(line, 19), undefined);
});

Deno.test("displayIdAtPosition: returns undefined when cursor is past end", () => {
  const line = "- [REQ-001] My req";
  assertEquals(displayIdAtPosition(line, 999), undefined);
});

Deno.test("displayIdAtPosition: rejects short / non-ID-like tokens", () => {
  const line = "- [REQ-001] my requirement";
  // Cursor on the word "my".
  assertEquals(displayIdAtPosition(line, 13), undefined);
});

Deno.test("displayIdAtPosition: accepts a three-character ID", () => {
  assertEquals(displayIdAtPosition("[ABC]", 2), "ABC");
});

Deno.test("displayIdAtPosition: colon separates an ID from following text", () => {
  assertEquals(displayIdAtPosition("SYS_A: x", 2), "SYS_A");
});

Deno.test("displayIdAtPosition: rejects a token with a leading underscore", () => {
  assertEquals(displayIdAtPosition("_SYS_A", 3), undefined);
});

// --- formatHoverContent ---

Deno.test("displayIdAtPosition: slash belongs to an ID as in the parser grammar", () => {
  const line = "SYS_A/SYS_B";
  assertEquals(displayIdAtPosition(line, 2), "SYS_A/SYS_B");
  assertEquals(displayIdAtPosition(line, 5), "SYS_A/SYS_B");
  assertEquals(displayIdAtPosition(line, 8), "SYS_A/SYS_B");
});

Deno.test("displayIdAtPosition: allows internal and trailing dots, underscores and hyphens", () => {
  for (const id of ["REQ_", "REQ-", "REQ.", "REQ/", "REQ.part-_"]) {
    assertEquals(displayIdAtPosition(`[${id}]`, 2), id);
  }
  for (const id of ["_REQ", "-REQ", ".REQ", "/REQ"]) {
    assertEquals(displayIdAtPosition(`[${id}]`, 2), undefined);
  }
});

Deno.test("formatHoverContent: returns title + type + Id when type is set", () => {
  const entry = makeEntry({
    displayId: "REQ-001",
    title: "Sensor debouncing",
    type: "Requirement",
  });
  const md = formatHoverContent(entry);
  assertEquals(md.includes("REQ-001"), true);
  assertEquals(md.includes("Sensor debouncing"), true);
  assertEquals(md.includes("Requirement"), true);
  assertEquals(md.includes(ULID), true);
});

Deno.test("formatHoverContent: omits type line when no type is set", () => {
  const entry = makeEntry({
    displayId: "TST-001",
    title: "Unit test",
  });
  const md = formatHoverContent(entry);
  assertEquals(md.includes("TST-001"), true);
  // 'Type:' label should be absent.
  assertEquals(md.includes("**Type:**"), false);
});

Deno.test("formatHoverContent: includes body excerpt (first paragraph)", () => {
  const entry = makeEntry({
    displayId: "REQ-001",
    title: "Title",
    body: "First paragraph.\n\nSecond paragraph.",
  });
  const md = formatHoverContent(entry);
  assertEquals(md.includes("First paragraph."), true);
  // Hover only previews first paragraph.
  assertEquals(md.includes("Second paragraph."), false);
});

Deno.test("displayIdAtPosition: ID inside a locator of a trailer line is no reference", () => {
  const line = "      Verifies: REQ_1 [Scenario REQ_2]";
  assertEquals(displayIdAtPosition(line, line.indexOf("REQ_1")), "REQ_1");
  assertEquals(displayIdAtPosition(line, line.indexOf("REQ_2")), undefined);
  assertEquals(displayIdAtPosition(line, line.indexOf("REQ_2") + 2), undefined);
});

Deno.test("displayIdAtPosition: ID inside a doc-comment trailer locator is no reference", () => {
  const line = "///     Verifies: REQ_1 [Scenario REQ_2]";
  assertEquals(displayIdAtPosition(line, line.indexOf("REQ_2")), undefined);
});

Deno.test("displayIdAtPosition: ID inside a .feature header locator is no reference", () => {
  const line = "# Verifies: REQ_1 [Scenario REQ_2]";
  assertEquals(displayIdAtPosition(line, line.indexOf("REQ_1"), true), "REQ_1");
  assertEquals(
    displayIdAtPosition(line, line.indexOf("REQ_2"), true),
    undefined,
  );
});

Deno.test("displayIdAtPosition: bracketed ID on a prose line is still an ID", () => {
  const line = "See REQ_1 [REQ_2] for details";
  assertEquals(displayIdAtPosition(line, line.indexOf("REQ_2")), "REQ_2");
});

Deno.test("displayIdAtPosition: git-style and 1-space doc-comment trailers", () => {
  for (
    const line of [
      "Verifies: REQ_1 [Scen REQ_2]",
      "/// Verifies: REQ_1 [Scen REQ_2]",
    ]
  ) {
    assertEquals(displayIdAtPosition(line, line.indexOf("REQ_2")), undefined);
    assertEquals(displayIdAtPosition(line, line.indexOf("REQ_1")), "REQ_1");
  }
});

Deno.test("displayIdAtPosition: passes featureFile to the locator gate", () => {
  // Without a comment marker the line is not a .feature header trailer.
  const line = "Verifies: REQ_1 [Scen REQ_2]";
  assertEquals(displayIdAtPosition(line, line.indexOf("REQ_2"), true), "REQ_2");
  assertEquals(
    displayIdAtPosition(line, line.indexOf("REQ_2"), false),
    undefined,
  );
});

// --- formatHoverContent type resolution (#1080) ---

function profileWithPattern(name: string, pattern: string): EffectiveProfile {
  const origin = "@test/profile";
  const none = { value: undefined, origin };
  return {
    types: new Map([[name, {
      value: {
        name,
        extends: "Requirement",
        displayIdPattern: { value: pattern, origin },
        displayIdPatternEnforcement: { value: "off", origin },
        color: none,
        required: { value: [], origin },
        attributes: new Map(),
        traceability: new Map(),
        description: none,
        attrDescriptions: new Map(),
        relationDescriptions: new Map(),
        discipline: none,
      },
      origin,
    }]]),
    disciplineMode: { value: "none", origin: "inferred" },
  } as unknown as EffectiveProfile;
}

Deno.test("formatHoverContent: classifies the type from the profile", () => {
  const entry = makeEntry({ displayId: "REQ-0001", title: "T" });
  const md = formatHoverContent(
    entry,
    profileWithPattern("requirement", "REQ-{n:04d}"),
  );
  assertEquals(md.includes("**Type:** requirement"), true);
});

Deno.test("formatHoverContent: falls back to the authored Type: attribute", () => {
  const entry = makeEntry({ displayId: "TST-001", title: "T" });
  const authored: Entry = {
    ...entry,
    rawAttributes: [...entry.rawAttributes, {
      key: "Type",
      value: "stakeholder-requirement",
    }],
  };
  const md = formatHoverContent(authored);
  assertEquals(md.includes("**Type:** stakeholder-requirement"), true);
});

Deno.test("formatHoverContent: entry.type wins over the authored value", () => {
  const entry = makeEntry({ displayId: "TST-001", title: "T", type: "Test" });
  const authored: Entry = {
    ...entry,
    rawAttributes: [{ key: "Type", value: "other" }],
  };
  assertEquals(formatHoverContent(authored).includes("**Type:** Test"), true);
});
