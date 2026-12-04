/**
 * @module reporter/mod_test
 *
 * Unit tests for the reporter module — traceability matrix, coverage
 * computation, CSV escaping, scope filtering, and empty-input guards.
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { ulid } from "@std/ulid";
import { report } from "./mod.ts";
import { compile, type CompileResult } from "../compiler/mod.ts";
import type { DisplayId, Entry, Link } from "../model/mod.ts";
import { loadChain } from "../profile/mod.ts";

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

/** Build a minimal Entry for use in tests. */
function makeEntry(
  id: string,
  title: string,
  opts: {
    file?: string;
    type?: string;
    labels?: string;
    origin?: { profileId: string; profileVersion: string };
  } = {},
): Entry {
  const rawAttributes: Array<{ key: string; value: string }> = [];
  if (opts.labels) {
    rawAttributes.push({ key: "Labels", value: opts.labels });
  }
  return {
    displayId: id as DisplayId,
    title,
    shape: "Authored" as const,
    source: { kind: "markdown" } as const,
    location: { file: opts.file ?? "test.md", line: 1, column: 1 },
    body: "",
    rawAttributes,
    typedAttributes: new Map(),
    type: opts.type,
    bodyTokens: [],
    origin: opts.origin
      ? {
        kind: "profile" as const,
        profileId: opts.origin.profileId,
        profileVersion: opts.origin.profileVersion,
      }
      : undefined,
  };
}

/** Clone an entry with an upstream origin (federated upstream, slice 4) —
 * used to test the reference-vs-dependency coverage-leaf classification. */
function withUpstreamOrigin(
  entry: Entry,
  upstreamId: string,
  version = "1.0.0",
): Entry {
  return { ...entry, origin: { kind: "upstream", upstreamId, version } };
}

/** Build a Link between two entries. */
function makeLink(
  from: string,
  to: string,
  kind: Link["kind"] = "satisfies",
): Link {
  return {
    from: from as DisplayId,
    to: to as DisplayId,
    kind,
    location: { file: "test.md", line: 1, column: 1 },
  };
}

/** Build a CompileResult from a list of entries and links. */
function makeResult(
  entries: Entry[],
  links: Link[] = [],
): CompileResult {
  const entriesMap = new Map<DisplayId, Entry>(
    entries.map((e) => [e.displayId, e]),
  );
  const forward = new Map<DisplayId, readonly Link[]>();
  const reverse = new Map<DisplayId, readonly Link[]>();

  for (const link of links) {
    const fwd = forward.get(link.from) ?? [];
    forward.set(link.from, [...fwd, link]);
    const rev = reverse.get(link.to) ?? [];
    reverse.set(link.to, [...rev, link]);
  }

  return {
    entries: entriesMap,
    links,
    forward,
    reverse,
    documents: new Map(),
    diagnostics: [],
    defaultDiagnostics: [],
    typeRegistry: { bindings: new Map(), typedefs: new Map() },
  };
}

// ---------------------------------------------------------------------------
// CSV escape tests
// ---------------------------------------------------------------------------

Deno.test("reporter CSV: entry with comma in title is double-quoted", () => {
  const result = makeResult([
    makeEntry("REQ_001", "Brake system, primary"),
  ]);
  const output = report(result, { kind: "traceability", format: "csv" });
  assertStringIncludes(output, '"Brake system, primary"');
});

Deno.test("reporter CSV: entry with double-quote in title uses doubled quotes", () => {
  const result = makeResult([
    makeEntry("REQ_001", 'The "main" system'),
  ]);
  const output = report(result, { kind: "traceability", format: "csv" });
  assertStringIncludes(output, '"The ""main"" system"');
});

Deno.test("reporter CSV: entry with leading/trailing whitespace preserves whitespace", () => {
  const result = makeResult([
    makeEntry("REQ_001", "  spaced title  "),
  ]);
  const output = report(result, { kind: "traceability", format: "csv" });
  // No special characters → not quoted; whitespace preserved verbatim
  assertStringIncludes(output, "  spaced title  ");
});

Deno.test("reporter CSV: entry with embedded newline in title is double-quoted", () => {
  const result = makeResult([
    makeEntry("REQ_001", "Title\nwith newline"),
  ]);
  const output = report(result, { kind: "traceability", format: "csv" });
  assertStringIncludes(output, '"Title\nwith newline"');
});

Deno.test("reporter CSV: entry with no special characters is not quoted", () => {
  const result = makeResult([
    makeEntry("REQ_001", "Plain title"),
  ]);
  const output = report(result, { kind: "traceability", format: "csv" });
  // Should appear without surrounding quotes
  assertStringIncludes(output, "REQ_001,Plain title,");
});

// ---------------------------------------------------------------------------
// Traceability matrix tests
// ---------------------------------------------------------------------------

Deno.test("reporter traceability md: A satisfies B — A row shows B in Satisfies column", () => {
  const a = makeEntry("SWE_001", "Software req A");
  const b = makeEntry("SYS_001", "System req B");
  const link = makeLink("SWE_001", "SYS_001");
  const result = makeResult([a, b], [link]);

  const output = report(result, { kind: "traceability", format: "md" });
  // A's row should have SYS_001 in the Satisfies column
  assertStringIncludes(output, "SWE_001");
  assertStringIncludes(output, "SYS_001");
  // The row for SWE_001 should reference SYS_001 as what it satisfies
  const aRow = output.split("\n").find((line) => line.includes("SWE_001"));
  assertStringIncludes(aRow ?? "", "SYS_001");
});

Deno.test("reporter traceability md: B shows A in Satisfied-by column (reverse link)", () => {
  const a = makeEntry("SWE_001", "Software req A");
  const b = makeEntry("SYS_001", "System req B");
  const link = makeLink("SWE_001", "SYS_001");
  const result = makeResult([a, b], [link]);

  const output = report(result, { kind: "traceability", format: "md" });
  // B's row (SYS_001) should have SWE_001 in the Satisfied-by column
  const bRow = output.split("\n").find((line) => line.includes("SYS_001"));
  assertStringIncludes(bRow ?? "", "SWE_001");
});

Deno.test("reporter traceability md: entry with no links shows em-dash in Satisfies", () => {
  const result = makeResult([
    makeEntry("STK_001", "Stakeholder req"),
  ]);
  const output = report(result, { kind: "traceability", format: "md" });
  // Em-dash (—) for empty Satisfies and Satisfied-by
  assertStringIncludes(output, "—");
});

Deno.test("reporter traceability md: header row is present", () => {
  const result = makeResult([makeEntry("REQ_001", "A requirement")]);
  const output = report(result, { kind: "traceability", format: "md" });
  assertStringIncludes(output, "ID");
  assertStringIncludes(output, "Title");
  assertStringIncludes(output, "Satisfies");
  assertStringIncludes(output, "Satisfied-by");
});

// ---------------------------------------------------------------------------
// Origin column (ADR-030): corpus provenance in the traceability matrix
// ---------------------------------------------------------------------------

Deno.test("reporter traceability md: corpus entry renders profileId@profileVersion in Origin column", () => {
  const entry = makeEntry("PLT_0001", "Platform core service", {
    origin: { profileId: "p", profileVersion: "1.0.0" },
  });
  const result = makeResult([entry]);

  const output = report(result, { kind: "traceability", format: "md" });

  assertStringIncludes(output, "Origin");
  const row = output.split("\n").find((line) => line.includes("PLT_0001"));
  assertStringIncludes(row ?? "", "p@1.0.0");
});

Deno.test("reporter traceability md: project entry renders 'project' in Origin column", () => {
  const entry = makeEntry("STK_0001", "Stakeholder req");
  const result = makeResult([entry]);

  const output = report(result, { kind: "traceability", format: "md" });

  const row = output.split("\n").find((line) => line.includes("STK_0001"));
  assertStringIncludes(row ?? "", "project");
});

Deno.test("reporter traceability csv: header includes Origin column between Type and Satisfies", () => {
  const result = makeResult([makeEntry("REQ_001", "A requirement")]);
  const output = report(result, { kind: "traceability", format: "csv" });
  assertStringIncludes(output, "ID,Title,Type,Origin,Satisfies,Satisfied-by");
});

Deno.test("reporter traceability csv: corpus entry row includes profileId@profileVersion", () => {
  const entry = makeEntry("PLT_0001", "Platform core service", {
    origin: { profileId: "p", profileVersion: "1.0.0" },
  });
  const result = makeResult([entry]);

  const output = report(result, { kind: "traceability", format: "csv" });

  const row = output.split("\n").find((line) => line.startsWith("PLT_0001,"));
  assertStringIncludes(row ?? "", ",p@1.0.0,");
});

Deno.test("reporter traceability csv: project entry row includes 'project'", () => {
  const result = makeResult([makeEntry("REQ_001", "A requirement")]);
  const output = report(result, { kind: "traceability", format: "csv" });
  const row = output.split("\n").find((line) => line.startsWith("REQ_001,"));
  assertStringIncludes(row ?? "", ",project,");
});

Deno.test("reporter traceability json: returns valid JSON array", () => {
  const a = makeEntry("REQ_001", "Requirement A");
  const b = makeEntry("REQ_002", "Requirement B");
  const link = makeLink("REQ_001", "REQ_002");
  const result = makeResult([a, b], [link]);

  const output = report(result, { kind: "traceability", format: "json" });
  const parsed = JSON.parse(output);
  assertEquals(Array.isArray(parsed), true);
  assertEquals(parsed.length, 2);
  const aRow = parsed.find(
    (r: { id: string }) => r.id === "REQ_001",
  );
  assertEquals(aRow?.satisfies, "REQ_002");
});

Deno.test("reporter traceability: allocation targets retain their provenance in every format", async (t) => {
  const projectRoot = Deno.cwd();
  const { chain, diagnostics } = await loadChain(
    { kind: "local", path: "./profile" },
    projectRoot,
    projectRoot,
    () =>
      Promise.resolve(`id: "@test/allocations"
version: 1.0.0
markspec-schema: "1"
profile:
  attributes:
    - name: Allocated-to
      type: id-list
      default: SWC-0001
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      traceability:
        Allocated-to:
          target: [software-component]
    software-component:
      extends: SoftwareComponent
      display-id-pattern: "SWC-{n:04d}"
`),
  );
  assertEquals(diagnostics, []);
  assert(chain);

  const files: Record<string, string> = {
    "requirements.md": `- [REQ-0001] Profile allocation

  The system shall record commands.

      Id: ${ulid()}
`,
    "docs/requirements.md": `---
default-attributes:
  Allocated-to: SWC-0002
---

- [REQ-0002] Document allocation

  The system shall record errors.

      Id: ${ulid()}

- [REQ-0003] Authored allocation

  The system shall report errors.

      Id: ${ulid()}
      Allocated-to: SWC-0001, SWC-0003
`,
    "components.md": `- [SWC-0001] Main component

  This component records commands.

      Id: ${ulid()}

- [SWC-0002] Secondary component

  This component records errors.

      Id: ${ulid()}

- [SWC-0003] Auxiliary component

  This component sends reports.

      Id: ${ulid()}
`,
  };
  const result = await compile(Object.keys(files), {
    profile: chain.effective,
    defaults: { projectRoot },
    readFile: (path) => Promise.resolve(files[path]),
  });
  assertEquals(result.diagnostics, []);

  await t.step("Markdown appends an allocation column", () => {
    const output = report(result, { kind: "traceability", format: "md" });
    const [header, , ...rows] = output.split("\n");
    assertEquals(
      header,
      "| ID | Title | Type | Origin | Satisfies | Satisfied-by | Allocated-to |",
    );
    assertEquals(rows.map((row) => row.split("|").at(-2)?.trim()), [
      "SWC-0001 (inherited from profile @test/allocations)",
      "SWC-0002 (inherited from docs/requirements.md)",
      "SWC-0001, SWC-0003",
      "",
      "",
      "",
    ]);
  });

  await t.step("CSV quotes multiple allocation targets in one cell", () => {
    const output = report(result, { kind: "traceability", format: "csv" });
    assertEquals(output.split("\n"), [
      "ID,Title,Type,Origin,Satisfies,Satisfied-by,Allocated-to",
      "REQ-0001,Profile allocation,requirement,project,,,SWC-0001 (inherited from profile @test/allocations)",
      "REQ-0002,Document allocation,requirement,project,,,SWC-0002 (inherited from docs/requirements.md)",
      'REQ-0003,Authored allocation,requirement,project,,,"SWC-0001, SWC-0003"',
      "SWC-0001,Main component,software-component,project,,,",
      "SWC-0002,Secondary component,software-component,project,,,",
      "SWC-0003,Auxiliary component,software-component,project,,,",
    ]);
  });

  await t.step("JSON includes the same allocation text in each row", () => {
    const output = report(result, { kind: "traceability", format: "json" });
    const rows: { allocatedTo: string }[] = JSON.parse(output);
    assertEquals(rows.map((row) => row.allocatedTo), [
      "SWC-0001 (inherited from profile @test/allocations)",
      "SWC-0002 (inherited from docs/requirements.md)",
      "SWC-0001, SWC-0003",
      "",
      "",
      "",
    ]);
  });
});

// ---------------------------------------------------------------------------
// Coverage computation tests
// ---------------------------------------------------------------------------

Deno.test("reporter coverage md: entry with outgoing satisfies is counted under With Satisfies", () => {
  // SWE_001 satisfies STK_001 — SWE_001 has outgoing link so it is NOT an orphan;
  // STK_001 has no outgoing link so it IS an orphan (no Satisfies of its own).
  const stk = makeEntry("STK_001", "Stakeholder req");
  const swe = makeEntry("SWE_001", "Software req");
  const link = makeLink("SWE_001", "STK_001");
  const result = makeResult([stk, swe], [link]);

  const output = report(result, { kind: "coverage", format: "md" });
  assertStringIncludes(output, "Coverage Report");
  // SWE_001 has outgoing Satisfies → With Satisfies: 1
  assertStringIncludes(output, "With Satisfies: 1");
  // STK_001 has no outgoing Satisfies → Without Satisfies: 1
  assertStringIncludes(output, "Without Satisfies (orphans): 1");
  // STK_001 appears in orphans list
  assertStringIncludes(output, "STK_001");
  // SWE_001 is NOT an orphan
  assertEquals(
    output.split("Orphan entries")[1]?.includes("SWE_001") ?? false,
    false,
  );
});

Deno.test("reporter coverage md: partial — some entries have no incoming links", () => {
  const stk = makeEntry("STK_001", "Stakeholder req");
  const swe = makeEntry("SWE_001", "Software req");
  // No links — swe is an orphan
  const result = makeResult([stk, swe], []);

  const output = report(result, { kind: "coverage", format: "md" });
  // Both entries have no satisfies link → both are orphans
  assertStringIncludes(output, "Orphan entries");
  assertStringIncludes(output, "STK_001");
  assertStringIncludes(output, "SWE_001");
});

Deno.test("reporter coverage md: 0% — no entries have incoming links", () => {
  const a = makeEntry("SYS_001", "System req");
  const b = makeEntry("SYS_002", "Another req");
  const result = makeResult([a, b], []);

  const output = report(result, { kind: "coverage", format: "md" });
  // The reporter uses bold Markdown: "- Without Satisfies (orphans): 2"
  assertStringIncludes(output, "Without Satisfies (orphans): 2");
});

Deno.test("reporter coverage json: stats include total and byType", () => {
  const a = makeEntry("REQ_001", "A", { type: "Requirement" });
  const b = makeEntry("REQ_002", "B", { type: "Requirement" });
  const result = makeResult([a, b], []);

  const output = report(result, { kind: "coverage", format: "json" });
  const parsed = JSON.parse(output);
  assertEquals(parsed.total, 2);
  assertEquals(typeof parsed.byType, "object");
  assertEquals(parsed.byType["Requirement"], 2);
});

Deno.test("reporter coverage csv: contains Metric,Value header", () => {
  const result = makeResult([makeEntry("REQ_001", "A requirement")]);
  const output = report(result, { kind: "coverage", format: "csv" });
  assertStringIncludes(output, "Metric,Value");
  assertStringIncludes(output, "Total entries,1");
});

// ---------------------------------------------------------------------------
// Federated-upstream coverage leaf semantics (slice 4): a `references:`
// upstream entry is a traceability leaf — no coverage expectation points at
// or from it. A `dependencies:` upstream entry participates like a project
// entry (inert in slice 4, proven here via a hand-built dependency-origin
// entry so the mechanism is ready for slice 3).
// ---------------------------------------------------------------------------

Deno.test("reporter coverage: reference-origin upstream entry with no Satisfies is not an orphan", () => {
  const ref = withUpstreamOrigin(
    makeEntry("UP_SYS_0001", "Upstream system req"),
    "refhub",
  );
  const result = makeResult([ref], []);

  // No `dependencyUpstreamIds` supplied — "refhub" is therefore a reference.
  const output = report(result, { kind: "coverage", format: "md" });

  assertEquals(output.includes("Orphan entries"), false);
  assertStringIncludes(output, "Without Satisfies (orphans): 0");
});

Deno.test("reporter coverage: reference-origin typed upstream entry with no incoming Satisfies is not unsatisfied", () => {
  const ref = withUpstreamOrigin(
    makeEntry("UP_SYS_0001", "Upstream system req", { type: "SYS" }),
    "refhub",
  );
  const result = makeResult([ref], []);

  const output = report(result, { kind: "coverage", format: "md" });

  assertEquals(output.includes("Unsatisfied parents"), false);
});

Deno.test("reporter coverage: dependency-origin upstream entry with no coverage participates like a project entry", () => {
  const dep = withUpstreamOrigin(
    makeEntry("UP_SYS_0001", "Upstream system req"),
    "gitdep",
  );
  const result = makeResult([dep], []);

  const output = report(result, {
    kind: "coverage",
    format: "md",
    dependencyUpstreamIds: new Set(["gitdep"]),
  });

  assertStringIncludes(output, "Without Satisfies (orphans): 1");
  const orphansSection = output.split("## Orphan entries")[1] ?? "";
  assertStringIncludes(orphansSection, "UP_SYS_0001");
});

Deno.test("reporter coverage: project entry stays an orphan while a reference-leaf beside it is excluded", () => {
  const project = makeEntry("STK_001", "Stakeholder req");
  const ref = withUpstreamOrigin(
    makeEntry("UP_SYS_0001", "Upstream system req"),
    "refhub",
  );
  const result = makeResult([project, ref], []);

  const output = report(result, { kind: "coverage", format: "md" });

  assertStringIncludes(output, "Without Satisfies (orphans): 1");
  const orphansSection = output.split("## Orphan entries")[1] ?? "";
  assertStringIncludes(orphansSection, "STK_001");
  assertEquals(orphansSection.includes("UP_SYS_0001"), false);
});

// Review fix: `withSatisfies` was not gated by `!isReferenceLeaf` — a
// reference leaf with a resolving outgoing Satisfies inflated the coverage
// numerator even though it is excluded from the orphan/unsatisfied gap
// lists. A reference leaf must participate in NO coverage count.
Deno.test("reporter coverage: reference-leaf with a resolving outgoing Satisfies is NOT counted in With Satisfies", () => {
  const ref = withUpstreamOrigin(
    makeEntry("UP_SYS_0001", "Upstream system req"),
    "refhub",
  );
  const target = withUpstreamOrigin(
    makeEntry("UP_SYS_0002", "Upstream target req"),
    "refhub",
  );
  const link = makeLink("UP_SYS_0001", "UP_SYS_0002");
  // No `dependencyUpstreamIds` supplied — "refhub" is therefore a reference.
  const result = makeResult([ref, target], [link]);

  const output = report(result, { kind: "coverage", format: "json" });
  const parsed = JSON.parse(output);
  assertEquals(parsed.withSatisfies, 0);
  assertEquals(parsed.withoutSatisfies, 0);
});

// Control: an ordinary project entry with a resolving outgoing Satisfies
// is still counted — the gating must not over-exclude project entries.
Deno.test("reporter coverage: project entry with a resolving outgoing Satisfies IS counted in With Satisfies", () => {
  const stk = makeEntry("STK_001", "Stakeholder req");
  const swe = makeEntry("SWE_001", "Software req");
  const link = makeLink("SWE_001", "STK_001");
  const result = makeResult([stk, swe], [link]);

  const output = report(result, { kind: "coverage", format: "json" });
  const parsed = JSON.parse(output);
  assertEquals(parsed.withSatisfies, 1);
});

// ---------------------------------------------------------------------------
// Scope filter tests
// ---------------------------------------------------------------------------

Deno.test("reporter scope filter: SYS prefix with underscores matches 'SYS' scope", () => {
  const sys = makeEntry("SYS_AEB_0001", "System req");
  const swe = makeEntry("SWE_AEB_0001", "Software req");
  const result = makeResult([sys, swe], []);

  const output = report(result, {
    kind: "traceability",
    format: "md",
    scope: "SYS",
  });
  assertStringIncludes(output, "SYS_AEB_0001");
  // SWE entry should be filtered out
  assertEquals(output.includes("SWE_AEB_0001"), false);
});

Deno.test("reporter scope filter: hyphenated IDs also match scope correctly", () => {
  const req = makeEntry("REQ-001", "A requirement");
  const sys = makeEntry("SYS_001", "A system req");
  const result = makeResult([req, sys], []);

  const output = report(result, {
    kind: "coverage",
    format: "md",
    scope: "SYS",
  });
  // REQ-001 should not match 'SYS' scope
  assertEquals(output.includes("REQ-001"), false);
  // SYS_001 should match — use bold Markdown format
  assertStringIncludes(output, "**Total entries:** 1");
});

Deno.test("reporter scope filter: REQ hyphen IDs not filtered by SYS scope", () => {
  const req001 = makeEntry("REQ-001", "Req one");
  const req002 = makeEntry("REQ-002", "Req two");
  const result = makeResult([req001, req002], []);

  const output = report(result, {
    kind: "traceability",
    format: "md",
    scope: "SYS",
  });
  // Neither REQ-001 nor REQ-002 matches the SYS scope
  assertEquals(output.includes("REQ-001"), false);
  assertEquals(output.includes("REQ-002"), false);
  // No data rows → just the header + separator
  const lines = output.split("\n").filter((l) => l.trim().startsWith("|"));
  // Only header + separator rows (2 lines), no data rows
  assertEquals(lines.length, 2);
});

// ---------------------------------------------------------------------------
// Empty input tests
// ---------------------------------------------------------------------------

Deno.test("reporter traceability md: empty input produces only header (no crash)", () => {
  const result = makeResult([]);
  const output = report(result, { kind: "traceability", format: "md" });
  // Should produce a valid Markdown table header and separator, but no data rows
  assertStringIncludes(output, "ID");
  assertStringIncludes(output, "Satisfies");
  // Should not crash
  const lines = output.split("\n").filter((l) => l.trim().startsWith("|"));
  // Only header + separator, no data rows
  assertEquals(lines.length, 2);
});

Deno.test("reporter traceability json: empty input produces empty array", () => {
  const result = makeResult([]);
  const output = report(result, { kind: "traceability", format: "json" });
  const parsed = JSON.parse(output);
  assertEquals(parsed, []);
});

Deno.test("reporter coverage md: empty input produces report with zero totals", () => {
  const result = makeResult([]);
  const output = report(result, { kind: "coverage", format: "md" });
  assertStringIncludes(output, "Coverage Report");
  assertStringIncludes(output, "**Total entries:** 0");
});

Deno.test("reporter coverage json: empty input produces zero-count stats", () => {
  const result = makeResult([]);
  const output = report(result, { kind: "coverage", format: "json" });
  const parsed = JSON.parse(output);
  assertEquals(parsed.total, 0);
  assertEquals(parsed.withSatisfies, 0);
  assertEquals(parsed.withoutSatisfies, 0);
});

// ---------------------------------------------------------------------------
// Criterion-level coverage (epic #915, scenario locators)
// ---------------------------------------------------------------------------

/** Clone an entry with scenario criteria (as the compiler attaches them). */
function withCriteria(entry: Entry, names: string[]): Entry {
  return {
    ...entry,
    criteria: names.map((name) => ({
      form: "scenario" as const,
      name,
      addressable: true,
      location: { file: "test.md", line: 1, column: 1 },
    })),
  };
}

/** Build a `verifies` link with optional locator fields. */
function verifyLink(
  from: string,
  to: string,
  extra: Partial<Pick<Link, "locator" | "locatorResolved" | "origin">> = {},
): Link {
  return { ...makeLink(from, to, "verifies"), ...extra };
}

const REQ_CRITERIA = ["Brake at 20 m", "No braking beyond 40 m"];

function criteriaJson(result: CompileResult, label?: string, scope?: string) {
  const parsed = JSON.parse(
    report(result, { kind: "coverage", format: "json", label, scope }),
  );
  return parsed.criteria;
}

Deno.test("reporter criteria: a resolved locator verifies one criterion (partial)", () => {
  const req = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const tst = makeEntry("TST_0012", "Test", { type: "Test" });
  const result = makeResult([req, tst], [
    verifyLink("TST_0012", "REQ_0010", {
      locator: "Brake at 20 m",
      locatorResolved: true,
    }),
  ]);
  assertEquals(criteriaJson(result), {
    total: 2,
    verified: 1,
    entries: [{
      displayId: "REQ_0010",
      title: "Brake",
      state: "partial",
      verified: 1,
      total: 2,
      criteria: [
        { name: "Brake at 20 m", addressable: true, verifiedBy: ["TST_0012"] },
        { name: "No braking beyond 40 m", addressable: true, verifiedBy: [] },
      ],
    }],
  });
});

Deno.test("reporter criteria: a whole-entry Verifies covers every criterion (full)", () => {
  const req = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const tst = makeEntry("TST_0012", "Test", { type: "Test" });
  const result = makeResult([req, tst], [verifyLink("TST_0012", "REQ_0010")]);
  const c = criteriaJson(result);
  assertEquals(c.entries[0].state, "full");
  assertEquals(c.verified, 2);
});

Deno.test("reporter criteria: an entry with no verifier is none", () => {
  const req = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const c = criteriaJson(makeResult([req]));
  assertEquals(c.entries[0].state, "none");
  assertEquals(c.entries[0].verified, 0);
});

Deno.test("reporter criteria: an unresolved locator does not count", () => {
  const req = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const tst = makeEntry("TST_0013", "Test", { type: "Test" });
  const result = makeResult([req, tst], [
    verifyLink("TST_0013", "REQ_0010", {
      locator: "Brake at 30 m",
      locatorResolved: false,
    }),
  ]);
  assertEquals(criteriaJson(result).entries[0].state, "none");
});

Deno.test("reporter criteria: a locator on Satisfies never counts as verification", () => {
  const req = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const swe = makeEntry("SWE_0001", "Child");
  const result = makeResult([req, swe], [{
    ...makeLink("SWE_0001", "REQ_0010", "satisfies"),
    locator: "Brake at 20 m",
  }]);
  assertEquals(criteriaJson(result).entries[0].state, "none");
});

Deno.test("reporter criteria: a generated inverse names the same verifier once", () => {
  const req = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const tst = makeEntry("TST_0012", "Test", { type: "Test" });
  const result = makeResult([req, tst], [
    verifyLink("TST_0012", "REQ_0010", {
      locator: "Brake at 20 m",
      locatorResolved: true,
    }),
    verifyLink("REQ_0010", "TST_0012", {
      locator: "Brake at 20 m",
      locatorResolved: true,
      origin: "generated",
    }),
  ]);
  const c = criteriaJson(result);
  assertEquals(c.entries[0].criteria[0].verifiedBy, ["TST_0012"]);
  assertEquals(c.entries[0].state, "partial");
});

Deno.test("reporter criteria: scope and label filters apply", () => {
  const req = withCriteria(
    makeEntry("REQ_BRK_0010", "Brake", { labels: "ASIL-B" }),
    REQ_CRITERIA,
  );
  const other = withCriteria(makeEntry("REQ_ACC_0001", "Acc"), ["Keep gap"]);
  const result = makeResult([req, other]);
  assertEquals(
    criteriaJson(result, undefined, "BRK").entries.map((e: Entry) =>
      e.displayId
    ),
    ["REQ_BRK_0010"],
  );
  assertEquals(
    criteriaJson(result, "ASIL-B").entries.map((e: Entry) => e.displayId),
    ["REQ_BRK_0010"],
  );
  // No filtered entry carries criteria: the key is absent.
  assertEquals(criteriaJson(result, "none"), undefined);
});

Deno.test("reporter criteria: md section lists each criterion with its verifiers", () => {
  const req = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const tst = makeEntry("TST_0012", "Test", { type: "Test" });
  const result = makeResult([req, tst], [
    verifyLink("TST_0012", "REQ_0010", {
      locator: "Brake at 20 m",
      locatorResolved: true,
    }),
  ]);
  const output = report(result, { kind: "coverage", format: "md" });
  assertStringIncludes(
    output,
    [
      "## Criteria",
      "",
      "```text",
      "REQ_0010  Brake  1/2 criteria verified",
      "  ✓ Brake at 20 m           ← TST_0012",
      "  ✗ No braking beyond 40 m  ← no verifier",
      "```",
    ].join("\n"),
  );
});

Deno.test("reporter criteria: csv adds criteria totals", () => {
  const req = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const output = report(makeResult([req]), { kind: "coverage", format: "csv" });
  assertStringIncludes(output, "Criteria total,2\nCriteria verified,0");
});

Deno.test("reporter criteria: no criteria leaves coverage output unchanged", () => {
  const result = makeResult([makeEntry("REQ_001", "A")]);
  const json = JSON.parse(report(result, { kind: "coverage", format: "json" }));
  assertEquals("criteria" in json, false);
  const md = report(result, { kind: "coverage", format: "md" });
  assertEquals(md.includes("Criteria"), false);
  const csv = report(result, { kind: "coverage", format: "csv" });
  assertEquals(csv.includes("Criteria"), false);
});

Deno.test("reporter criteria: a verifier that is not a Test does not count", () => {
  const req = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const other = makeEntry("REQ_0011", "Other", { type: "Requirement" });
  const result = makeResult([req, other], [
    verifyLink("REQ_0011", "REQ_0010"),
  ]);
  assertEquals(criteriaJson(result).entries[0].state, "none");
  assertEquals(criteriaJson(result).verified, 0);
});

Deno.test("reporter criteria: an entry never verifies itself", () => {
  const self = withCriteria(
    makeEntry("TST_0020", "Self", { type: "Test" }),
    REQ_CRITERIA,
  );
  const result = makeResult([self], [verifyLink("TST_0020", "TST_0020")]);
  assertEquals(criteriaJson(result).entries[0].state, "none");
});

Deno.test("reporter criteria: upstream entries are not reported or counted", () => {
  const local = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const upstream = withUpstreamOrigin(
    withCriteria(makeEntry("REQ_0099", "Up"), REQ_CRITERIA),
    "org/up",
  );
  const c = criteriaJson(makeResult([local, upstream]));
  assertEquals(c.entries.map((e: Entry) => e.displayId), ["REQ_0010"]);
  assertEquals(c.total, 2);
});

Deno.test("reporter criteria: a ULID-form link end resolves to the display ID", () => {
  const req = {
    ...withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA),
    id: "01HGW2Q8MNP3RSTVWXYZABCDE0" as Entry["id"],
  };
  const tst = makeEntry("TST_0012", "Test", { type: "Test" });
  const result = makeResult([req, tst], [
    verifyLink("TST_0012", "01HGW2Q8MNP3RSTVWXYZABCDE0", {
      locator: "Brake at 20 m",
      locatorResolved: true,
    }),
  ]);
  assertEquals(criteriaJson(result).entries[0].criteria[0].verifiedBy, [
    "TST_0012",
  ]);
});

Deno.test("reporter criteria: a non-addressable scenario is covered only by a whole-entry Verifies", () => {
  const base = withCriteria(makeEntry("REQ_0010", "Brake"), ["Dup", "Dup"]);
  const req: Entry = {
    ...base,
    criteria: base.criteria!.map((c) => ({ ...c, addressable: false })),
  };
  const tst = makeEntry("TST_0012", "Test", { type: "Test" });
  const located = makeResult([req, tst], [
    verifyLink("TST_0012", "REQ_0010", {
      locator: "Dup",
      locatorResolved: true,
    }),
  ]);
  assertEquals(criteriaJson(located).entries[0].state, "none");
  const whole = makeResult([req, tst], [verifyLink("TST_0012", "REQ_0010")]);
  assertEquals(criteriaJson(whole).entries[0].state, "full");
});

Deno.test("reporter criteria: an untyped verifier does not count", () => {
  const req = withCriteria(makeEntry("REQ_0010", "Brake"), REQ_CRITERIA);
  const untyped = makeEntry("TST_0050", "Untyped");
  const result = makeResult([req, untyped], [
    verifyLink("TST_0050", "REQ_0010"),
  ]);
  assertEquals(criteriaJson(result).verified, 0);
});
