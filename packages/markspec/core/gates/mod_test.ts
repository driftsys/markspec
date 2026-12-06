/**
 * @module core/gates/mod_test
 *
 * Unit tests for the composite-`check` gate stages (#659). The gates are pure
 * functions over already-gathered inputs; these tests exercise each branch in
 * isolation. The end-to-end wiring (scope policy, merge order, `--strict`,
 * exit codes) is covered by `tests/e2e/check_project_test.ts`.
 */

import { assertEquals } from "@std/assert";
import { format } from "../formatter/mod.ts";
import { parseFile } from "../parser/mod.ts";
import {
  extractEdgeQuads,
  type GeneratedCache,
  hashCanonicalEdges,
  type Lockfile,
  parseLockfile,
  type ParseLockfileResult,
} from "../lock/mod.ts";
import { fmtDriftGate, lockfileDriftGate, proseLintGate } from "./mod.ts";

// ---------------------------------------------------------------------------
// fmtDriftGate
// ---------------------------------------------------------------------------

const CLEAN_REQ = `# Requirements

- [REQ-0001] Response time

  The system shall respond within 200 ms.

      Id: 01REQ000000000000000000001
      Type: Requirement
`;

Deno.test("fmtDriftGate: a formatter-clean file emits nothing", async () => {
  // Feed the formatter's own output back so it is clean by construction.
  const formatted = format(CLEAN_REQ, { file: "req.md" }).output;
  const parsed = await parseFile(formatted, { file: "req.md" });
  const diags = await fmtDriftGate(
    new Map([["req.md", formatted]]),
    parsed.entries,
    [],
    undefined,
  );
  assertEquals(diags, []);
});

Deno.test("fmtDriftGate: uses the same casing convention as format", async () => {
  const conventions = new Map([
    ["modal-keywords", {
      value: { name: "modal-keywords", settings: { casing: "preserve" } },
      origin: "@test/legacy",
    }],
  ]);
  const content = CLEAN_REQ.replace(
    "shall respond",
    "SHALL respond When asked",
  );
  const formatted = format(content, {
    file: "req.md",
    conventions,
  }).output;
  assertEquals(formatted.includes("SHALL respond When asked"), true);
  const parsed = await parseFile(formatted, { file: "req.md" });
  const inputs: ReadonlyMap<string, string> = new Map([["req.md", formatted]]);
  assertEquals(
    await fmtDriftGate(
      inputs,
      parsed.entries,
      [],
      undefined,
      undefined,
      conventions,
    ),
    [],
  );
  assertEquals(
    (await fmtDriftGate(inputs, parsed.entries, [], undefined))
      .some((diagnostic) => diagnostic.code === "MSL-F010"),
    true,
  );
});

Deno.test("fmtDriftGate: a file missing Id: fails with MSL-F010", async () => {
  const content = `# Doc

- [REQ-0002] Unformatted

  The system shall respond within 200 ms.

      Type: Requirement
`;
  const parsed = await parseFile(content, { file: "u.md" });
  const diags = await fmtDriftGate(
    new Map([["u.md", content]]),
    parsed.entries,
    [],
    undefined,
  );
  assertEquals(diags.some((d) => d.code === "MSL-F010"), true);
});

Deno.test("fmtDriftGate: a .feature header without an Id fails with MSL-F010 at line 1", async () => {
  const unstamped = [
    "Feature: F",
    "",
    "  # [SC_A_0001] Stop",
    "  Scenario: S",
    "    Then a",
    "",
  ].join("\n");
  const stamped = unstamped.replace(
    "  Scenario",
    "  #\n  # Id: 01REQ000000000000000000001\n  Scenario",
  );
  for (const [content, expected] of [[unstamped, 1], [stamped, 0]] as const) {
    const parsed = await parseFile(content, { file: "a.feature" });
    const diags = await fmtDriftGate(
      new Map([["a.feature", content]]),
      parsed.entries,
      [],
      undefined,
    );
    assertEquals(
      diags,
      expected === 0 ? [] : [{
        code: "MSL-F010",
        severity: "error",
        message: "file is not formatted (run `markspec fmt`)",
        location: { file: "a.feature", line: 1, column: 1 },
      }],
    );
  }
});

Deno.test("fmtDriftGate: a non-canonical ULID reference fails with MSL-F011, not F010", async () => {
  // REQ-0001 declares ULID 01REQ...001; SREQ-0001 references it *by ULID*.
  // The SREQ file is formatter-clean (no F010) but canonicalizeRefs would
  // rewrite the ULID to the display ID REQ-0001 (F011).
  const reqFormatted = format(CLEAN_REQ, { file: "req.md" }).output;
  const sreq = format(
    `# System Requirements

- [SREQ-0001] Derived response time

  The system shall forward responses within 100 ms.

      Id: 01SREQ00000000000000000001
      Type: Requirement
      Satisfies: 01REQ000000000000000000001
`,
    { file: "sreq.md" },
  ).output;

  const reqEntries = (await parseFile(reqFormatted, { file: "req.md" }))
    .entries;
  const sreqEntries = (await parseFile(sreq, { file: "sreq.md" })).entries;

  const diags = await fmtDriftGate(
    new Map([["sreq.md", sreq]]),
    [...reqEntries, ...sreqEntries],
    [],
    undefined,
  );
  assertEquals(diags.some((d) => d.code === "MSL-F011"), true);
  assertEquals(diags.some((d) => d.code === "MSL-F010"), false);
});

Deno.test("fmtDriftGate: a ULID reference to a delivered-corpus entry does not fire MSL-F011 (#698)", async () => {
  // SREQ-0001 (project) references REQ-0001 (delivered corpus) by raw ULID.
  // `markspec fmt` is corpus-blind — it never loads the delivered corpus, so
  // it cannot rewrite that ULID to a display ID. The gate must be corpus-blind
  // too; otherwise it reports MSL-F011 drift that `fmt` can never heal — a
  // permanently red gate for any project using a delivered corpus (ADR-030),
  // mirroring the `!e.origin` filter lockfileDriftGate already applies.
  const reqFormatted = format(CLEAN_REQ, { file: "req.md" }).output;
  const sreq = format(
    `# System Requirements

- [SREQ-0001] Derived response time

  The system shall forward responses within 100 ms.

      Id: 01SREQ00000000000000000001
      Type: Requirement
      Satisfies: 01REQ000000000000000000001
`,
    { file: "sreq.md" },
  ).output;

  const reqEntries = (await parseFile(reqFormatted, { file: "req.md" }))
    .entries;
  const sreqEntries = (await parseFile(sreq, { file: "sreq.md" })).entries;

  // Mark REQ-0001 as delivered corpus (ADR-030).
  const corpusOrigin = {
    kind: "profile",
    profileId: "@acme/platform",
    profileVersion: "1.0.0",
  } as const;
  const corpusEntries = reqEntries.map((e) => ({ ...e, origin: corpusOrigin }));

  const diags = await fmtDriftGate(
    new Map([["sreq.md", sreq]]),
    [...corpusEntries, ...sreqEntries],
    [],
    undefined,
  );
  assertEquals(diags.some((d) => d.code === "MSL-F011"), false);
});

// ---------------------------------------------------------------------------
// lockfileDriftGate
// ---------------------------------------------------------------------------

/** Minimal intact lockfile carrying only the fields the gate reads. */
function lockfileWithCache(cache: GeneratedCache): Lockfile {
  return {
    schema: 1,
    meta: { markspecSchema: 1, lockedAt: "2026-01-01T00:00:00Z" },
    upstreams: [],
    boundEntries: [],
    edges: [],
    generatedCache: cache,
  };
}

const SATISFIES_GRAPH = `# Requirements

- [REQ-0001] Response time

  The system shall respond within 200 ms.

      Id: 01REQ000000000000000000001
      Type: Requirement

- [SREQ-0001] Derived response time

  The system shall forward responses within 100 ms.

      Id: 01SREQ00000000000000000001
      Type: Requirement
      Satisfies: REQ-0001
`;

Deno.test("lockfileDriftGate: a malformed lockfile surfaces the parser's diagnostics", async () => {
  const lockParse = parseLockfile("this is not toml {{{");
  assertEquals(lockParse.lockfile, undefined);
  assertEquals(lockParse.diagnostics.length > 0, true);
  const diags = await lockfileDriftGate(lockParse, "/x/markspec.lock", []);
  assertEquals(diags, [...lockParse.diagnostics]);
});

Deno.test("lockfileDriftGate: an in-sync lockfile emits nothing", async () => {
  const parsed = await parseFile(SATISFIES_GRAPH, { file: "reqs.md" });
  const quads = extractEdgeQuads(parsed.entries);
  const edgesHash = await hashCanonicalEdges(quads);
  const lockParse: ParseLockfileResult = {
    lockfile: lockfileWithCache({ edgesHash, edgesCount: quads.length }),
    diagnostics: [],
  };
  const diags = await lockfileDriftGate(
    lockParse,
    "/x/markspec.lock",
    parsed.entries,
  );
  assertEquals(diags, []);
});

Deno.test("lockfileDriftGate: a stale edge hash fails with MSL-L212 at the lockfile location", async () => {
  const parsed = await parseFile(SATISFIES_GRAPH, { file: "reqs.md" });
  const lockPath = "/x/markspec.lock";
  const lockParse: ParseLockfileResult = {
    // A hash that cannot match the real graph → drift.
    lockfile: lockfileWithCache({ edgesHash: "0".repeat(64), edgesCount: 0 }),
    diagnostics: [],
  };
  const diags = await lockfileDriftGate(lockParse, lockPath, parsed.entries);
  assertEquals(diags.length, 1);
  assertEquals(diags[0].code, "MSL-L212");
  assertEquals(diags[0].location?.file, lockPath);
  assertEquals(
    diags[0].message,
    "traceability edges drifted from markspec.lock: locked 0 edge(s), current 1 — run `markspec lock` to refresh. (After upgrading MarkSpec this can also fire once because traceability inputs now include source-file doc comments; re-running `markspec lock` clears it.)",
  );
});

Deno.test("lockfileDriftGate: no `cache` option means no upstream-cache check runs (backward compatible)", async () => {
  const parsed = await parseFile(SATISFIES_GRAPH, { file: "reqs.md" });
  const quads = extractEdgeQuads(parsed.entries);
  const edgesHash = await hashCanonicalEdges(quads);
  const lockfile = lockfileWithCache({ edgesHash, edgesCount: quads.length });
  const lockParse: ParseLockfileResult = {
    lockfile: {
      ...lockfile,
      upstreams: [{
        kind: "registry",
        id: "refhub",
        api: "https://x.example/refhub",
        resolvedManifestHash: "sha256:0",
        markspecSchema: 1,
        snapshot: "sha256:deadbeef", // would fail if ever checked
        lockedAt: "2026-01-01T00:00:00Z",
      }],
    },
    diagnostics: [],
  };
  const diags = await lockfileDriftGate(
    lockParse,
    "/x/markspec.lock",
    parsed.entries,
  );
  assertEquals(diags, []);
});

Deno.test("lockfileDriftGate: a `cache` option appends MSL-L212 for a broken upstream cache", async () => {
  const parsed = await parseFile(SATISFIES_GRAPH, { file: "reqs.md" });
  const quads = extractEdgeQuads(parsed.entries);
  const edgesHash = await hashCanonicalEdges(quads);
  const lockfile = lockfileWithCache({ edgesHash, edgesCount: quads.length });
  const lockParse: ParseLockfileResult = {
    lockfile: {
      ...lockfile,
      upstreams: [{
        kind: "registry",
        id: "refhub",
        api: "https://x.example/refhub",
        resolvedManifestHash: "sha256:0",
        markspecSchema: 1,
        snapshot: "sha256:deadbeef",
        lockedAt: "2026-01-01T00:00:00Z",
      }],
    },
    diagnostics: [],
  };
  const lockPath = "/x/markspec.lock";
  const diags = await lockfileDriftGate(
    lockParse,
    lockPath,
    parsed.entries,
    {
      cacheRoot: "/x/.markspec/cache/upstreams",
      readFile: () => Promise.resolve({ error: "not found" }),
    },
  );
  assertEquals(diags.length, 1);
  assertEquals(diags[0].code, "MSL-L212");
  assertEquals(diags[0].message.includes("refhub"), true);
  assertEquals(diags[0].location?.file, lockPath);
});

// ---------------------------------------------------------------------------
// proseLintGate
// ---------------------------------------------------------------------------

Deno.test("proseLintGate: a vague requirement emits MSL-Q with the projected schema", async () => {
  // "as appropriate" is a vague quantifier — a Requirement-typed authored
  // entry is prose-scoped without a profile.
  const content = `# Doc

- [REQ-0003] Vague requirement

  The system shall respond as appropriate.

      Id: 01REQ000000000000000000003
      Type: Requirement
`;
  const parsed = await parseFile(content, { file: "vague.md" });
  const diags = await proseLintGate(parsed.entries, undefined);
  const q = diags.find((d) => d.code.startsWith("MSL-Q"));
  assertEquals(q !== undefined, true);
  // LintDiagnostic extras must not leak into the projected Diagnostic.
  assertEquals("slug" in q!, false);
  assertEquals("group" in q!, false);
  assertEquals("scoreContribution" in q!, false);
});

Deno.test("proseLintGate: a glossary file's H3 term silences Q500 (#1137)", async () => {
  const content = `- [REQ-0004] Brake response

  The BrakeController shall apply pressure within 200 ms.

      Id: 01REQ000000000000000000004
      Type: Requirement
`;
  const parsed = await parseFile(content, { file: "req.md" });
  const q500 = (diags: Awaited<ReturnType<typeof proseLintGate>>) =>
    diags.filter((d) => d.code === "MSL-Q500");
  assertEquals(q500(await proseLintGate(parsed.entries, undefined)).length, 1);
  const glossary = "# Glossary\n\n### BrakeController\n\nThe brake ECU.\n";
  const diags = await proseLintGate(parsed.entries, undefined, {
    filePaths: ["glossary.md"],
    readFile: (file) =>
      Promise.resolve(
        file === "glossary.md" ? { content: glossary, file } : undefined,
      ),
  });
  assertEquals(q500(diags), []);
});

Deno.test("fmtDriftGate: casing rfc8174 reports drift for lowercase shall and none for SHALL", async () => {
  const conventions = new Map([
    ["modal-keywords", {
      value: { name: "modal-keywords", settings: { casing: "rfc8174" } },
      origin: "@test/rfc8174",
    }],
  ]);
  const run = async (content: string) => {
    const parsed = await parseFile(content, { file: "req.md" });
    return await fmtDriftGate(
      new Map([["req.md", content]]),
      parsed.entries,
      [],
      undefined,
      undefined,
      conventions,
    );
  };
  const lower = CLEAN_REQ.replace("shall respond", "shall respond and may");
  assertEquals((await run(lower)).some((d) => d.code === "MSL-F010"), true);
  const upper = CLEAN_REQ.replace("shall respond", "SHALL respond and may");
  assertEquals((await run(upper)).some((d) => d.code === "MSL-F010"), false);
});
