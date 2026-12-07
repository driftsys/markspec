/**
 * @module core/gates
 *
 * Composite-`check` gate stages (ADR-027). Each function is a pure,
 * independently-testable transformation from already-gathered inputs to a
 * `Diagnostic[]`; the CLI `check` command orchestrates them (gather inputs →
 * call stages → merge diagnostics → render) and owns the scope policy that
 * decides whether they run at all (project-wide only).
 *
 * Extracted from `cli/commands/check.ts` (#659) so the diagnostic-producing
 * logic lives in `core` — composable, unit-testable in isolation, and reusable
 * by future surfaces — rather than inline in the command body. The command
 * keeps the I/O it must do (loading the Markdown prose formatter, reading
 * `markspec.lock`) and feeds the results in.
 *
 * `gates` is a top-level composition layer: it depends on `formatter`,
 * `parser`, `refs`, `lock`, and `lint`, and nothing in those depends back on
 * it — no cycle.
 */

import type { Diagnostic, EffectiveProfile, Entry } from "../model/mod.ts";
import { isCorpusEntry } from "../model/mod.ts";
import { extname } from "@std/path";
import { format } from "../formatter/mod.ts";
import { formatFeatureText } from "../formatter/feature_file.ts";
import type { ProseFormatter } from "../formatter/dprint.ts";
import { parseFile } from "../parser/mod.ts";
import { buildRefIndex, canonicalizeRefs } from "../refs/mod.ts";
import {
  detectOfflineEdgeDrift,
  formatEdgeDriftMessage,
  type LockEdge,
  type ParseLockfileResult,
  type ReadFile as LockReadFile,
  verifyUpstreamCache,
} from "../lock/mod.ts";
import { type LintOptions, runLint } from "../lint/mod.ts";
import type { EditorConfigResolver } from "../config/editorconfig.ts";
import { MARKDOWN_EXTENSIONS } from "../discovery/mod.ts";
import { normalizeLineEndings } from "../util/line_endings.ts";

/**
 * Format-drift gate — the `MSL-F010` (formatter drift) and `MSL-F011`
 * (reference-canonicalization drift) findings.
 *
 * Runs the SAME `format() → parse → canonicalizeRefs` sequence `markspec fmt`
 * performs, from the same exclude-aware corpus, so bare `check` and
 * `fmt --check` never disagree on what "formatted" means. `MSL-F010` is pure
 * formatter drift; `MSL-F011` is reference-canonicalization drift (a ULID or
 * stale display ID `fmt` would rewrite) — kept distinct so the author knows
 * which fmt concern fired. Markdown and `.feature` files only — `markspec fmt`
 * never rewrites source files, so the caller passes only those file contents.
 *
 * @param mdContents Markdown file path → current on-disk content.
 * @param entries The full parsed entry set (project + corpus). Only
 *   project-owned entries (`!e.origin`) build the reference index
 *   `canonicalizeRefs` heals against — `markspec fmt` is corpus-blind (ADR-030).
 * @param ledger The lockfile's `[[edge]]` ULID ledger (`lockfile.edges`, or
 *   `[]` when there is no lockfile), threaded into `canonicalizeRefs`.
 * @param formatMarkdownProse The loaded ADR-029 whole-document Markdown
 *   formatter, or `undefined` to degrade to entry-only formatting.
 * @param resolveStyle Resolves the line width and line ending of a Markdown
 *   file from `.editorconfig`, the same resolver `markspec fmt` uses. When
 *   absent, the defaults apply (width 80, the file's own line ending).
 * @param conventions The profile conventions `markspec fmt` passes to
 *   `format()` (modal keyword casing).
 * @param typedProfileKeys The profile typed keys (`profileTypedKeys`) that
 *   `markspec fmt` passes to `format()`: their values are trimmed of all
 *   whitespace (#990).
 * @param frontMatterKeys Extra front matter keys accepted by the project.
 */
export async function fmtDriftGate(
  mdContents: ReadonlyMap<string, string>,
  entries: readonly Entry[],
  ledger: readonly LockEdge[],
  formatMarkdownProse: ProseFormatter | undefined,
  resolveStyle?: EditorConfigResolver,
  conventions?: EffectiveProfile["conventions"],
  typedProfileKeys?: ReadonlySet<string>,
  frontMatterKeys?: readonly string[],
): Promise<Diagnostic[]> {
  const diagnostics: Diagnostic[] = [];
  // Corpus-blind by design (ADR-030): `markspec fmt` never loads the delivered
  // corpus, so it can only canonicalize references into project-owned entries.
  // Building the heal index over the full set (including corpus) would flag an
  // MSL-F011 drift that `fmt` can never fix — a permanently red gate for any
  // consumer using a delivered corpus. Filter to `!e.origin`, mirroring
  // lockfileDriftGate — deliberately BROADER than the validators'
  // `emittableEntries` (upstream-only, #771); do not "unify" it.
  const refIndex = buildRefIndex(entries.filter((e) => !isCorpusEntry(e)));
  for (const [filePath, content] of mdContents) {
    // A `.feature` file only drifts when a headed entry lacks its Id. It has
    // no prose pass and no reference canonicalisation.
    if (extname(filePath).toLowerCase() === ".feature") {
      if ((await formatFeatureText(content, filePath)).changed) {
        diagnostics.push({
          code: "MSL-F010",
          severity: "error",
          message: "file is not formatted (run `markspec fmt`)",
          location: { file: filePath, line: 1, column: 1 },
        });
      }
      continue;
    }
    const style = resolveStyle && MARKDOWN_EXTENSIONS.has(
        extname(filePath).toLowerCase(),
      )
      ? await resolveStyle(filePath)
      : undefined;
    const formatted = format(content, {
      file: filePath,
      formatMarkdownProse,
      lineWidth: style?.lineWidth,
      endOfLine: style?.endOfLine,
      conventions,
      typedProfileKeys,
      frontMatterKeys,
    });
    if (formatted.changed) {
      // Say so when only the line endings differ: the file looks formatted
      // in an editor, so the generic message would not explain the drift.
      const endingsOnly = normalizeLineEndings(formatted.output) ===
        normalizeLineEndings(content);
      diagnostics.push({
        code: "MSL-F010",
        severity: "error",
        message: !endingsOnly
          ? "file is not formatted (run `markspec fmt`)"
          : style?.endOfLineSet
          ? "file has line endings that differ from the `end_of_line` " +
            "set in .editorconfig (run `markspec fmt`)"
          : "file does not use LF line endings; `markspec fmt` writes LF " +
            "unless .editorconfig sets `end_of_line = crlf` (run `markspec fmt`)",
        location: { file: filePath, line: 1, column: 1 },
      });
    }
    const parsed = await parseFile(formatted.output, {
      file: filePath,
      frontMatterKeys,
    });
    const refResult = canonicalizeRefs(
      formatted.output,
      parsed.entries,
      refIndex,
      ledger,
      formatted.preservedRanges,
    );
    if (refResult.changed) {
      diagnostics.push({
        code: "MSL-F011",
        severity: "error",
        message: "references are not canonical (run `markspec fmt`)",
        location: { file: filePath, line: 1, column: 1 },
      });
    }
  }
  return diagnostics;
}

/**
 * Lockfile-drift gate — the `MSL-L212` offline traceability-edge drift finding.
 *
 * A malformed lockfile surfaces the parser's own diagnostics unchanged. An
 * intact lockfile is compared against the current graph's canonical edge hash.
 * Offline by design — upstream resolution (network) stays in
 * `markspec lock --check`.
 *
 * Corpus-blind by design: the lockfile is not corpus-aware yet (ADR-030 defers
 * lockfile integration), so `markspec lock` never counts corpus edges. Counting
 * them here would raise an `MSL-L212` drift error that `markspec lock` can never
 * fix — a consumer gate must not fail on upstream content the consumer cannot
 * re-lock. The gate therefore filters to project-owned entries (`!e.origin`),
 * mirroring `markspec lock`.
 *
 * Also carries the MSL-L212 offline cache-drift case (Task 9): when `cache`
 * is supplied and the lockfile parsed, every snapshot-carrying upstream row
 * is verified against its on-disk cache under `cache.cacheRoot` and any
 * cache-drift diagnostics are appended to the edge-drift result. Offline by
 * design, like the edge-drift check — no network fetch.
 *
 * @param lockParse The parsed `markspec.lock` (already read from disk).
 * @param lockPath Absolute path to `markspec.lock`, used as the diagnostic
 *   location so JSON consumers that group by `location.file` keep the finding.
 * @param entries The full parsed entry set; corpus entries are filtered out.
 * @param cache Optional upstream cache-verification inputs. Omitted →
 *   backward-compatible with callers that only want the edge-drift case.
 */
export async function lockfileDriftGate(
  lockParse: ParseLockfileResult,
  lockPath: string,
  entries: readonly Entry[],
  cache?: { readonly cacheRoot: string; readonly readFile: LockReadFile },
): Promise<Diagnostic[]> {
  if (!lockParse.lockfile) {
    return [...lockParse.diagnostics];
  }
  // `!e.origin` (project-owned only) — deliberately BROADER than the
  // validators' `emittableEntries` partition (upstream-only, #771): the
  // edge ledger records only edges the project authors.
  const projectEntries = entries.filter((e) => !isCorpusEntry(e));
  const drift = await detectOfflineEdgeDrift(
    projectEntries,
    lockParse.lockfile.generatedCache,
  );
  const diagnostics: Diagnostic[] = drift.drifted
    ? [{
      code: "MSL-L212",
      severity: "error",
      message: formatEdgeDriftMessage(drift.lockedCount, drift.currentCount),
      location: { file: lockPath, line: 1, column: 1 },
    }]
    : [];
  if (cache !== undefined) {
    const cacheDiags = await verifyUpstreamCache(
      lockParse.lockfile.upstreams,
      cache.cacheRoot,
      cache.readFile,
    );
    // verifyUpstreamCache is a reusable, lockfile-path-agnostic probe and
    // emits `location: undefined` (see cache_check.ts). Stamp the same
    // lockfile location the sibling edge-drift MSL-L212 above uses, so both
    // findings from the same `markspec.lock` group under one file for a
    // JSON consumer keyed on `location.file`.
    for (const d of cacheDiags) {
      diagnostics.push({
        ...d,
        location: { file: lockPath, line: 1, column: 1 },
      });
    }
  }
  return diagnostics;
}

/**
 * Prose-lint gate — the advisory `MSL-Q` prose-analysis findings, projected to
 * plain {@linkcode Diagnostic}s.
 *
 * Pass the FULL entry set (project + corpus) and the active profile.
 * {@linkcode runLint} excludes corpus entries from its output but keeps them in
 * the glossary / `$Identifier` indexes, so a corpus-defined term still silences
 * Q500 in project prose (ADR-030 §D4). The profile threads into `isProseScope`
 * so profile-typed entries are scoped (#675).
 *
 * `runLint`'s {@linkcode LintDiagnostic} carries `slug`/`group`/`score` fields
 * that must not leak into `check`'s stable JSON schema — the result is projected
 * to plain {@linkcode Diagnostic}. The H3 terms of the glossary files in
 * `glossary` also silence Q500 (#1137).
 *
 * @param glossary - The glossary files of the checked scope, and a reader
 *   for their content. Omit it when the scope has none.
 */
export async function proseLintGate(
  entries: readonly Entry[],
  profile: EffectiveProfile | undefined,
  glossary?: {
    readonly filePaths: readonly string[];
    readonly readFile: NonNullable<LintOptions["readFile"]>;
  },
): Promise<Diagnostic[]> {
  const lintResult = await runLint({
    entries,
    profile,
    glossaryFilePaths: glossary?.filePaths,
    readFile: glossary?.readFile,
  });
  return lintResult.diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    message: d.message,
    location: d.location,
  }));
}
