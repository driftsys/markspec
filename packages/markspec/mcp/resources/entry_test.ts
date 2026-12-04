/**
 * @module mcp/resources/entry_test
 *
 * Unit tests for the markspec://entry/{id} Markdown renderer.
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { join, resolve } from "@std/path";
import type { Entry, Link } from "../../core/mod.ts";
import { makeDisplayId } from "../../core/mod.ts";
import { renderEntry } from "./entry.ts";

const PROJ = resolve("/proj");
const STK_FILE = join(PROJ, "docs", "product", "stakeholder-requirements.md");
const VAL_FILE = join(PROJ, "tests", "val_aeb.rs");

const ENTRY: Entry = {
  displayId: makeDisplayId("STK_AEB_0001"),
  title: "Stop on imminent collision",
  body:
    "When the system detects an imminent collision with a stationary object,\nit shall command emergency braking.",
  rawAttributes: [
    { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
    { key: "Labels", value: "ASIL-B" },
  ],
  typedAttributes: new Map(),
  id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
  type: "stakeholder-requirement",
  shape: "Authored",
  location: {
    file: STK_FILE,
    line: 42,
    column: 1,
  },
  source: { kind: "markdown" },
  bodyTokens: [],
};

const FORWARD: Link[] = [
  {
    from: makeDisplayId("STK_AEB_0001"),
    to: makeDisplayId("SYS_AEB_0012"),
    kind: "satisfies",
    location: {
      file: STK_FILE,
      line: 47,
      column: 1,
    },
  },
];

const REVERSE: Link[] = [
  {
    from: makeDisplayId("VAL_AEB_0001"),
    to: makeDisplayId("STK_AEB_0001"),
    kind: "verifies",
    location: { file: VAL_FILE, line: 12, column: 1 },
  },
];

const TITLES = new Map<string, string>([
  ["SYS_AEB_0012", "Object threat assessment"],
  ["VAL_AEB_0001", "Vehicle stops before collision"],
]);

Deno.test("renderEntry: includes title and type", () => {
  const md = renderEntry(ENTRY, [], [], TITLES);
  assertStringIncludes(md, "# STK_AEB_0001 — Stop on imminent collision");
  assertStringIncludes(md, "**Type**: stakeholder-requirement");
  assertStringIncludes(md, "**Shape**: Authored");
});

Deno.test("renderEntry: includes ULID and location", () => {
  const md = renderEntry(ENTRY, [], [], TITLES);
  assertStringIncludes(md, "**Id**: `01HGW2Q8MNP3RSTVWXYZABCDEF`");
  assertStringIncludes(md, "stakeholder-requirements.md:42");
});

Deno.test("renderEntry: renders location relative to projectRoot", () => {
  const md = renderEntry(ENTRY, [], [], TITLES, PROJ);
  assertStringIncludes(
    md,
    `**Location**: ${
      join("docs", "product", "stakeholder-requirements.md")
    }:42`,
  );
  assertEquals(
    md.includes(STK_FILE),
    false,
  );
});

Deno.test("renderEntry: includes body paragraph", () => {
  const md = renderEntry(ENTRY, [], [], TITLES);
  assertStringIncludes(md, "When the system detects an imminent collision");
});

Deno.test("renderEntry: includes non-Id attributes", () => {
  const md = renderEntry(ENTRY, [], [], TITLES);
  assertStringIncludes(md, "## Attributes");
  assertStringIncludes(md, "- **Labels**: ASIL-B");
});

Deno.test("renderEntry: attributes name the source of each inherited value", () => {
  const entry: Entry = {
    ...ENTRY,
    rawAttributes: [...ENTRY.rawAttributes, { key: "Labels", value: "review" }],
    inheritedAttributes: [
      {
        key: "Labels",
        values: ["review"],
        source: { kind: "front-matter", file: "docs/requirements.md" },
      },
      {
        key: "Discipline",
        values: ["software"],
        source: { kind: "profile", profile: "@test/defaults" },
      },
    ],
  };
  assertStringIncludes(
    renderEntry(entry, [], [], TITLES),
    "## Attributes\n\n- **Labels**: ASIL-B\n" +
      "- **Labels**: review (inherited from docs/requirements.md)\n" +
      "- **Discipline**: software (inherited from profile @test/defaults)\n",
  );
});

Deno.test("renderEntry: includes outgoing links with target titles", () => {
  const md = renderEntry(ENTRY, FORWARD, [], TITLES);
  assertStringIncludes(md, "## Outgoing links");
  assertStringIncludes(
    md,
    "**satisfies** → [SYS_AEB_0012](markspec://entry/SYS_AEB_0012) — Object threat assessment",
  );
});

Deno.test("renderEntry: includes incoming links with source titles", () => {
  const md = renderEntry(ENTRY, [], REVERSE, TITLES);
  assertStringIncludes(md, "## Incoming links");
  assertStringIncludes(
    md,
    "**verifies** ← [VAL_AEB_0001](markspec://entry/VAL_AEB_0001) — Vehicle stops before collision",
  );
});

Deno.test("renderEntry: omits Outgoing/Incoming sections when empty", () => {
  const md = renderEntry(ENTRY, [], [], TITLES);
  assertEquals(md.includes("## Outgoing links"), false);
  assertEquals(md.includes("## Incoming links"), false);
});

Deno.test("renderEntry: omits Attributes section when only Id present", () => {
  const idOnly: Entry = {
    ...ENTRY,
    rawAttributes: [{ key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" }],
  };
  const md = renderEntry(idOnly, [], [], TITLES);
  assertEquals(md.includes("## Attributes"), false);
});

Deno.test("renderEntry: shows Origin when the entry is corpus-delivered (ADR-030)", () => {
  const corpusEntry: Entry = {
    ...ENTRY,
    origin: {
      kind: "profile",
      profileId: "platform-arch",
      profileVersion: "1.2.0",
    },
  };
  const md = renderEntry(corpusEntry, [], [], TITLES);
  assertStringIncludes(
    md,
    "**Origin**: delivered by platform-arch@1.2.0 (read-only)",
  );
});

Deno.test("renderEntry: omits Origin for a project-authored entry", () => {
  const md = renderEntry(ENTRY, [], [], TITLES);
  assertEquals(md.includes("**Origin**"), false);
});

Deno.test("renderEntry: upstream entry shows 'from upstream' origin (slice 5)", () => {
  const upstream: Entry = {
    ...ENTRY,
    origin: { kind: "upstream", upstreamId: "product", version: "v2.1.0" },
    location: { file: "docs/product/stk.md", line: 12, column: 1 },
  };
  const md = renderEntry(upstream, [], [], TITLES);
  assertStringIncludes(
    md,
    "**Origin**: from upstream product@v2.1.0 (read-only)",
  );
});

Deno.test("renderEntry: upstream entry annotates its Location as upstream (slice 5)", () => {
  const upstream: Entry = {
    ...ENTRY,
    origin: { kind: "upstream", upstreamId: "product", version: "v2.1.0" },
    location: { file: "docs/product/stk.md", line: 12, column: 1 },
  };
  // projectRoot undefined → relativeToRoot returns the (already relative)
  // upstream path unchanged; the annotation marks it as non-local.
  const md = renderEntry(upstream, [], [], TITLES);
  assertStringIncludes(
    md,
    "**Location**: docs/product/stk.md:12 (in upstream product)",
  );
});
