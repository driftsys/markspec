/**
 * @module reporter
 *
 * Output reporters. Transforms compiled traceability graph into
 * traceability matrices and coverage reports in md, json, or csv format.
 */

import type { CompileResult } from "../compiler/mod.ts";
import { ATTR_TO_LINK_KIND } from "../compiler/constants.ts";
import { formatInheritedSource } from "../defaults/mod.ts";
import type { DisplayId, EffectiveProfile, Entry } from "../model/mod.ts";
import { isTestEntry } from "../criteria/scenarios.ts";
import {
  formatEntryOrigin,
  isCorpusEntry,
  isUpstreamEntry,
} from "../model/mod.ts";

/** Supported report kinds. */
export type ReportKind = "traceability" | "coverage";

/** Supported output formats. */
export type ReportFormat = "md" | "json" | "csv";

/** Options for {@linkcode report}. */
export interface ReportOptions {
  /** Report kind. */
  readonly kind: ReportKind;
  /** Output format. */
  readonly format: ReportFormat;
  /** Filter entries by domain abbreviation in display ID. */
  readonly scope?: string;
  /** Filter entries by label value. */
  readonly label?: string;
  /**
   * Declared upstream ids from `project.yaml`'s `dependencies:` (federated
   * upstream, slice 4), derived via `deriveUpstreamId`. Used by the
   * `coverage` report to classify an upstream-origin entry: an id in this
   * set participates in coverage like a project entry (a `dependencies:`
   * upstream); an upstream-origin entry whose id is NOT in this set is a
   * `references:` leaf, excluded from the orphan/unsatisfied gap lists.
   * Defaults to empty — every upstream-origin entry is treated as a
   * reference leaf.
   */
  readonly dependencyUpstreamIds?: ReadonlySet<string>;
  /**
   * The active profile. The criterion coverage section counts a verifier
   * only when its type is, or extends, the core `Test` type; without a
   * profile, only core types are resolved.
   */
  readonly profile?: EffectiveProfile;
}

/**
 * Generate a report from compiled traceability graph.
 *
 * @param result - Compiled project
 * @param options - Report options
 * @returns Formatted report string
 */
export function report(result: CompileResult, options: ReportOptions): string {
  const entries = filterEntries(result, options.scope, options.label);

  if (options.kind === "traceability") {
    return formatTraceability(result, entries, options.format);
  }
  return formatCoverage(
    result,
    entries,
    options.format,
    options.dependencyUpstreamIds,
    options.profile,
  );
}

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------

/** Filter entries by scope (domain) and/or label. */
function filterEntries(
  result: CompileResult,
  scope?: string,
  label?: string,
): Entry[] {
  let entries = [...result.entries.values()];

  if (scope) {
    const scopeUpper = scope.toUpperCase();
    entries = entries.filter((e) => {
      const parts = e.displayId.split(/[_-]/);
      return parts.some((p) => p === scopeUpper);
    });
  }

  if (label) {
    entries = entries.filter((e) => {
      const labels = e.typedAttributes.get("Labels");
      return labels?.includes(label) ??
        e.rawAttributes.some((attr) =>
          attr.key === "Labels" &&
          attr.value.split(",").some((value) => value.trim() === label)
        );
    });
  }

  return entries;
}

// ---------------------------------------------------------------------------
// Traceability matrix
// ---------------------------------------------------------------------------

interface TraceRow {
  id: DisplayId;
  title: string;
  entryType: string;
  origin: string;
  satisfies: string;
  satisfiedBy: string;
  allocatedTo: string;
}

/**
 * Render an entry's provenance cell (ADR-030): `<profileId>@<profileVersion>`
 * for an entry injected from a profile-delivered corpus, `"project"` for a
 * project-authored entry. Shared by the traceability matrix builder so CSV,
 * Markdown, and JSON rows all agree on the same value.
 */
function originCell(entry: Entry): string {
  return isCorpusEntry(entry) ? formatEntryOrigin(entry.origin) : "project";
}

function buildTraceRows(
  result: CompileResult,
  entries: Entry[],
): TraceRow[] {
  return entries.map((entry) => {
    const fwd = result.forward.get(entry.displayId) ?? [];
    const rev = result.reverse.get(entry.displayId) ?? [];

    return {
      id: entry.displayId,
      title: entry.title,
      entryType: entry.type ?? "",
      origin: originCell(entry),
      satisfies: fwd
        .filter((l) => l.kind === "satisfies")
        .map((link) => link.to)
        .join(", "),
      satisfiedBy: rev
        .filter((l) => l.kind === "satisfies")
        .map((link) => link.from)
        .join(", "),
      allocatedTo: fwd
        .filter((link) => link.kind === ATTR_TO_LINK_KIND["Allocated-to"])
        .map((link) =>
          link.inherited
            ? `${link.to} (inherited from ${
              formatInheritedSource(link.inherited, true)
            })`
            : link.to
        )
        .join(", "),
    };
  });
}

function formatTraceability(
  result: CompileResult,
  entries: Entry[],
  format: ReportFormat,
): string {
  const rows = buildTraceRows(result, entries);

  if (format === "json") {
    return JSON.stringify(rows, null, 2);
  }

  if (format === "csv") {
    const header = "ID,Title,Type,Origin,Satisfies,Satisfied-by,Allocated-to";
    const lines = rows.map((r) =>
      [
        r.id,
        csvEscape(r.title),
        r.entryType,
        csvEscape(r.origin),
        csvEscape(r.satisfies),
        csvEscape(r.satisfiedBy),
        csvEscape(r.allocatedTo),
      ].join(",")
    );
    return [header, ...lines].join("\n");
  }

  // Markdown table
  const header =
    "| ID | Title | Type | Origin | Satisfies | Satisfied-by | Allocated-to |";
  const sep =
    "| -- | ----- | ---- | ------ | --------- | ------------ | ------------ |";
  const lines = rows.map(
    (r) =>
      `| ${r.id} | ${r.title} | ${r.entryType} | ${r.origin} | ${
        r.satisfies || "\u2014"
      } | ${r.satisfiedBy || "\u2014"} | ${
        r.allocatedTo.replaceAll("|", "\\|")
      } |`,
  );
  return [header, sep, ...lines].join("\n");
}

// ---------------------------------------------------------------------------
// Coverage report
// ---------------------------------------------------------------------------

interface CoverageStats {
  total: number;
  byType: Record<string, number>;
  withSatisfies: number;
  withoutSatisfies: number;
  gaps: {
    orphans: DisplayId[];
    unsatisfied: DisplayId[];
  };
}

/** Options for {@linkcode computeCoverage}. */
interface ComputeCoverageOptions {
  /** See {@linkcode ReportOptions.dependencyUpstreamIds}. */
  readonly dependencyUpstreamIds?: ReadonlySet<string>;
}

function computeCoverage(
  result: CompileResult,
  entries: Entry[],
  opts: ComputeCoverageOptions = {},
): CoverageStats {
  const { dependencyUpstreamIds } = opts;
  const byType: Record<string, number> = {};
  const orphans: DisplayId[] = [];
  const unsatisfied: DisplayId[] = [];
  let withSatisfies = 0;
  let withoutSatisfies = 0;

  for (const entry of entries) {
    // Bucket by profile-declared type when available, fall back to shape.
    const t = entry.type ?? (entry.shape === "Reference" ? "ref" : "untyped");
    byType[t] = (byType[t] ?? 0) + 1;

    // Federated upstream (slice 4): a `references:` upstream entry is a
    // traceability leaf — no coverage expectation points at or from it, so
    // it is excluded from both gap lists below. A `dependencies:` upstream
    // entry (its upstreamId present in `dependencyUpstreamIds`) participates
    // like a project entry — this branch is inert until slice 3 loads
    // dependency entries, but the classification is exercised here so it's
    // ready when they do.
    const isReferenceLeaf = isUpstreamEntry(entry) &&
      !(dependencyUpstreamIds?.has(entry.origin.upstreamId) ?? false);

    const fwd = result.forward.get(entry.displayId) ?? [];
    const rev = result.reverse.get(entry.displayId) ?? [];
    const hasSatisfies = fwd.some((l) => l.kind === "satisfies");

    if (hasSatisfies && !isReferenceLeaf) {
      withSatisfies++;
    } else if (entry.shape === "Authored" && !isReferenceLeaf) {
      withoutSatisfies++;
      orphans.push(entry.displayId);
    }

    // Identified entries without downstream satisfiers are tentatively
    // orphaned. Which types count as "top-level unsatisfied" is
    // profile-specific; a profile-aware reporter layer refines this.
    const hasSatisfiedBy = rev.some((l) => l.kind === "satisfies");
    if (
      entry.type &&
      !hasSatisfiedBy &&
      !isReferenceLeaf
    ) {
      unsatisfied.push(entry.displayId);
    }
  }

  return {
    total: entries.length,
    byType,
    withSatisfies,
    withoutSatisfies,
    gaps: { orphans, unsatisfied },
  };
}

function formatCoverage(
  result: CompileResult,
  entries: Entry[],
  format: ReportFormat,
  dependencyUpstreamIds?: ReadonlySet<string>,
  profile?: EffectiveProfile,
): string {
  const stats = computeCoverage(result, entries, { dependencyUpstreamIds });
  // Absent when no reported entry has criteria, so coverage output for a
  // project without feature blocks stays unchanged.
  const criteria = computeCriterionCoverage(result, entries, profile);

  if (format === "json") {
    return JSON.stringify(criteria ? { ...stats, criteria } : stats, null, 2);
  }

  if (format === "csv") {
    const lines = [
      "Metric,Value",
      `Total entries,${stats.total}`,
      ...Object.entries(stats.byType).map(([t, n]) => `Type ${t},${n}`),
      `With Satisfies,${stats.withSatisfies}`,
      `Without Satisfies,${stats.withoutSatisfies}`,
      `Orphans,${stats.gaps.orphans.length}`,
      `Unsatisfied parents,${stats.gaps.unsatisfied.length}`,
    ];
    if (criteria) {
      lines.push(
        `Criteria total,${criteria.total}`,
        `Criteria verified,${criteria.verified}`,
      );
    }
    return lines.join("\n");
  }

  // Markdown
  const lines = [
    "# Coverage Report",
    "",
    `**Total entries:** ${stats.total}`,
    "",
    "## By Type",
    "",
    ...Object.entries(stats.byType).map(([t, n]) => `- **${t}:** ${n}`),
    "",
    "## Coverage",
    "",
    `- With Satisfies: ${stats.withSatisfies}`,
    `- Without Satisfies (orphans): ${stats.withoutSatisfies}`,
    "",
  ];

  if (stats.gaps.orphans.length > 0) {
    lines.push(
      "## Orphan entries (no Satisfies)",
      "",
      ...stats.gaps.orphans.map((id) => `- ${id}`),
      "",
    );
  }

  if (stats.gaps.unsatisfied.length > 0) {
    lines.push(
      "## Unsatisfied parents (STK/SYS with no children)",
      "",
      ...stats.gaps.unsatisfied.map((id) => `- ${id}`),
      "",
    );
  }

  if (criteria) lines.push(...formatCriteriaMarkdown(criteria));

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Criterion-level coverage
// ---------------------------------------------------------------------------

/** Verification state of one criterion. */
interface CriterionCoverageRow {
  name: string;
  addressable: boolean;
  /** Display IDs of the verifying entries, sorted. */
  verifiedBy: DisplayId[];
}

/** Verification state of the criteria of one entry. */
interface EntryCriterionCoverage {
  displayId: DisplayId;
  title: string;
  /** `full`: every criterion verified; `partial`: some verified;
   * `none`: no criterion verified. */
  state: "full" | "partial" | "none";
  verified: number;
  total: number;
  criteria: CriterionCoverageRow[];
}

/** The `criteria` section of the coverage report. */
interface CriterionCoverage {
  total: number;
  verified: number;
  entries: EntryCriterionCoverage[];
}

/**
 * Compute per-criterion verification for the reported entries that carry
 * criteria. Returns `undefined` when none does.
 *
 * Only `verifies` links count, and only when the verifier's type is, or
 * extends, the core `Test` type; an entry never verifies itself. A link
 * without a locator verifies every criterion of its target. A link with a
 * locator verifies the named criterion only when `locatorResolved` is
 * `true`. A generated inverse runs from the target to the verifier; the
 * verifier set removes the duplicate it makes of the authored link.
 * Upstream (federated) entries are not reported.
 */
function computeCriterionCoverage(
  result: CompileResult,
  entries: Entry[],
  profile: EffectiveProfile | undefined,
): CriterionCoverage | undefined {
  const withCriteria = entries.filter((e) =>
    (e.criteria?.length ?? 0) > 0 && !isUpstreamEntry(e)
  );
  if (withCriteria.length === 0) return undefined;

  // A link end may be written as a ULID; report display IDs.
  const byUlid = new Map<string, Entry>();
  for (const e of result.entries.values()) if (e.id) byUlid.set(e.id, e);
  const resolve = (id: DisplayId): Entry | undefined =>
    result.entries.get(id) ?? byUlid.get(id);

  // Target display ID → criterion name ("" for whole entry) → verifiers.
  const verifiers = new Map<DisplayId, Map<string, Set<DisplayId>>>();
  for (const link of result.links) {
    if (link.kind !== "verifies") continue;
    if (link.locator !== undefined && link.locatorResolved !== true) continue;
    const generated = link.origin === "generated";
    const targetEntry = resolve(generated ? link.from : link.to);
    const verifierEntry = resolve(generated ? link.to : link.from);
    if (!targetEntry || !verifierEntry) continue;
    if (targetEntry.displayId === verifierEntry.displayId) continue;
    if (!isTestEntry(verifierEntry, profile)) continue;
    const target = targetEntry.displayId;
    const verifier = verifierEntry.displayId;
    let byName = verifiers.get(target);
    if (!byName) {
      byName = new Map();
      verifiers.set(target, byName);
    }
    const key = link.locator ?? "";
    let set = byName.get(key);
    if (!set) {
      set = new Set();
      byName.set(key, set);
    }
    set.add(verifier);
  }

  let total = 0;
  let verified = 0;
  const rows = withCriteria.map((entry): EntryCriterionCoverage => {
    const byName = verifiers.get(entry.displayId);
    const whole = byName?.get("") ?? new Set<DisplayId>();
    const criteria = entry.criteria!.map((c): CriterionCoverageRow => {
      const named = c.addressable ? byName?.get(c.name) : undefined;
      const all = new Set<DisplayId>([...whole, ...(named ?? [])]);
      return {
        name: c.name,
        addressable: c.addressable,
        verifiedBy: [...all].sort(),
      };
    });
    const entryVerified = criteria.filter((c) => c.verifiedBy.length > 0)
      .length;
    total += criteria.length;
    verified += entryVerified;
    return {
      displayId: entry.displayId,
      title: entry.title,
      state: entryVerified === criteria.length
        ? "full"
        : entryVerified === 0
        ? "none"
        : "partial",
      verified: entryVerified,
      total: criteria.length,
      criteria,
    };
  });
  return { total, verified, entries: rows };
}

/** Render the `## Criteria` Markdown section, one text block per entry. */
function formatCriteriaMarkdown(criteria: CriterionCoverage): string[] {
  const lines = ["## Criteria", ""];
  for (const entry of criteria.entries) {
    const width = Math.max(...entry.criteria.map((c) => c.name.length));
    lines.push(
      "```text",
      `${entry.displayId}  ${entry.title}  ${entry.verified}/${entry.total} criteria verified`,
      ...entry.criteria.map((c) => {
        const mark = c.verifiedBy.length > 0 ? "\u2713" : "\u2717";
        const by = c.verifiedBy.length > 0
          ? c.verifiedBy.join(", ")
          : "no verifier";
        return `  ${mark} ${c.name.padEnd(width)}  \u2190 ${by}`;
      }),
      "```",
      "",
    );
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Escape a value for CSV. */
function csvEscape(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}
