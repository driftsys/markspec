/**
 * @module core/lint/runner
 *
 * Lint pipeline entry point. Filters entries to in-scope prose targets,
 * runs lexicon and structural rules, runs Q500 xref rules, runs
 * suppression hygiene on all Authored entries, applies suppression, and
 * returns the final diagnostics.
 */

import type { EffectiveProfile, Entry } from "../model/mod.ts";
import { CORE_TYPE_HIERARCHY, isCorpusEntry } from "../model/mod.ts";
import { resolvedCoreTypeWithProfile } from "../validator/types.ts";
import type { LintDiagnostic } from "./types.ts";
import { runLexiconRules } from "./rules/lexicon.ts";
import { runStructRules } from "./rules/struct.ts";
import {
  hasRationale,
  parseDisableValue,
  runSuppressionRules,
  runUnusedSuppressionCheck,
} from "./rules/suppression.ts";
import { buildGlossaryIndex } from "./glossary.ts";
import type { FileReader, GlossaryIndex } from "./glossary.ts";
import {
  buildIdentifierIndex,
  buildIsIdentifierHook,
  runXrefRules,
} from "./rules/xref.ts";
import { runEarsRules } from "./rules/ears.ts";
import { runModalSentenceRules } from "./rules/modal_sentence.ts";
import { runIncoseSentenceRules } from "./rules/incose_sentence.ts";
import { runPassiveRules } from "./rules/passive.ts";
import { type LexiconName, loadLexicon } from "../lexicons/mod.ts";
import { computeScoreRollup } from "./score.ts";
import type { ScoreRollup } from "./score.ts";

// ---------------------------------------------------------------------------
// In-scope predicate
// ---------------------------------------------------------------------------

/** Walk the CORE_TYPE_HIERARCHY parent chain to check ancestry. */
function isSpecificationDescendant(typeName: string): boolean {
  let cursor: string | null = typeName;
  while (cursor !== null) {
    if (cursor === "Specification") return true;
    cursor = CORE_TYPE_HIERARCHY[cursor]?.parent ?? null;
  }
  return false;
}

/**
 * Returns true when prose-analysis rules should run on this entry.
 *
 * In-scope: Authored shape AND resolved core type is Specification or
 * a direct subtype (Requirement, Test, Contract, Record, Risk).
 * Reference-shape entries are always excluded.
 *
 * `profile` is threaded into {@linkcode resolvedCoreTypeWithProfile} so an entry
 * classified purely by a profile type (via `Type:` or a profile
 * display-id pattern, e.g. `platform-component`) resolves to its core
 * ancestor through the profile's `extends:` chain. Without it (#675),
 * such entries never enter prose scope and are silently skipped.
 *
 * An entry with no `Entry.type` is classified with the profile first, so an
 * entry that only a profile display-ID pattern types is scoped too (#1039).
 * `markspec check` passes parsed, unclassified entries; `markspec lint`
 * passes entries that compilation already classified, which are not
 * classified again. Without a profile nothing is classified.
 */
export function isProseScope(
  entry: Entry,
  profile?: EffectiveProfile,
): boolean {
  if (entry.shape === "Reference") return false;
  const coreType = resolvedCoreTypeWithProfile(entry, profile);
  if (!coreType) return false;
  return isSpecificationDescendant(coreType);
}

// ---------------------------------------------------------------------------
// Pipeline types
// ---------------------------------------------------------------------------

export interface LintOptions {
  readonly entries: readonly Entry[];
  /**
   * Active profile, threaded into {@linkcode isProseScope} so entries
   * classified purely by a profile type enter prose scope (#675). Optional:
   * callers with no profile (e.g. file-local prose scoring) pass nothing and
   * only core-resolvable types are scoped.
   */
  readonly profile?: EffectiveProfile;
  /** The complete capitalized-allow lexicon for MSL-Q500. When absent, the
   * rule uses the core baseline plus the `prose.lexicons.capitalized-allow`
   * list of `profile` (see {@linkcode capitalizedAllowLexicon}). */
  readonly capitalizedAllow?: ReadonlySet<string>;
  /** Paths of the glossary files in scope (`isGlossaryDocument`); their H3
   * terms silence Q500. Read with {@linkcode LintOptions.readFile}. */
  readonly glossaryFilePaths?: readonly string[];
  /** File reader for glossary index construction. */
  readonly readFile?: FileReader;
}

export interface LintResult {
  readonly diagnostics: readonly LintDiagnostic[];
  readonly score: ScoreRollup;
}

// ---------------------------------------------------------------------------
// Suppression application
// ---------------------------------------------------------------------------

/** Parse the Markspec-disable list for an entry into a Set of codes/slugs. */
function disabledCodes(entry: Entry): ReadonlySet<string> {
  for (const attr of entry.rawAttributes) {
    if (attr.key === "Markspec-disable") {
      return new Set(parseDisableValue(attr.value));
    }
  }
  return new Set();
}

/**
 * The lexicon `name` for a lint run: the core baseline plus the
 * `prose.lexicons.<name>` list of `profile`. The profile list already holds
 * the words of every tier of the profile chain (list-additive merge).
 * Returns the baseline when there is no profile or the list is empty.
 */
function profileLexicon(
  name: LexiconName,
  profile?: EffectiveProfile,
): ReadonlySet<string> {
  const baseline = loadLexicon(name);
  const profileWords = profile?.prose.lexicons[name].value ?? [];
  if (profileWords.length === 0) return baseline;
  return new Set([...baseline, ...profileWords]);
}

/**
 * The capitalized-allow lexicon that MSL-Q500 uses: the core baseline plus
 * the `prose.lexicons.capitalized-allow` list of `profile`.
 */
export function capitalizedAllowLexicon(
  profile?: EffectiveProfile,
): ReadonlySet<string> {
  return profileLexicon("capitalized-allow", profile);
}

/**
 * The sentence-abbrev lexicon that the sentence segmenter uses in the EARS,
 * modal, INCOSE and passive-voice rules: the core baseline plus the
 * `prose.lexicons.sentence-abbrev` list of `profile`.
 */
export function sentenceAbbrevLexicon(
  profile?: EffectiveProfile,
): ReadonlySet<string> {
  return profileLexicon("sentence-abbrev", profile);
}

// ---------------------------------------------------------------------------
// runLint
// ---------------------------------------------------------------------------

/**
 * Run the lint pipeline on a set of entries.
 *
 * Corpus handling (ADR-030 §D4): the glossary and `$Identifier` indexes are
 * built from the FULL `entries` set — including delivered-corpus entries — so a
 * term or `$Identifier` defined only in a corpus document still silences Q500
 * in project prose (the additive-enrichment invariant). Prose *diagnostics*,
 * suppression hygiene, and the score roll-up run only on project entries
 * (`entry.origin === undefined`): a consumer cannot fix an upstream profile's
 * prose, so corpus findings are never emitted and never skew the score. Callers
 * therefore pass the merged project + corpus set, not a pre-filtered one.
 *
 * Pipeline:
 *   1. Filter to in-scope entries (Specification subtypes, Authored shape,
 *      non-corpus).
 *   2. Build glossary index from DefinitionList nodes and glossary files.
 *   3. Run lexicon rules on each in-scope entry's prose blocks.
 *   4. Run structural rules on each in-scope entry.
 *   5. Run Q500 xref rules on each in-scope entry.
 *   6. Run EARS rules (Q100–Q104) on each in-scope entry.
 *   7. Run modal sentence rules (Q200–Q201) on each in-scope entry.
 *   8. Run INCOSE sentence rules (Q306–Q312, Q402) on each in-scope entry.
 *   9. Run passive-voice rules (Q300–Q301) on each in-scope entry.
 *  10. Run suppression hygiene on ALL Authored entries.
 *  11. Apply suppression: drop in-scope diagnostics where the entry's
 *      Markspec-disable list includes the rule's code and the entry
 *      has a Rationale. Track which codes were actually suppressed.
 *      Suppression-hygiene diagnostics (Q900/Q901/Q902) are never
 *      suppressed.
 *  12. Run Q902 (disable-unused): emit one info diagnostic per disabled
 *      code that did not match any diagnostic this run (stale escape hatch).
 *  13. Compute score roll-up (per-entry scores, band-counts, mean).
 *  14. Return diagnostics and score.
 */
export async function runLint(options: LintOptions): Promise<LintResult> {
  const { entries, profile } = options;
  const allow = options.capitalizedAllow ?? capitalizedAllowLexicon(profile);
  const abbrevs = sentenceAbbrevLexicon(profile);
  // Glossary + $Identifier indexes see the FULL entry set (corpus included) so
  // corpus-defined terms/identifiers silence Q500 additively (ADR-030 §D4).
  const glossary: GlossaryIndex = await buildGlossaryIndex(
    entries,
    options.readFile ?? (() => Promise.resolve(undefined)),
    options.glossaryFilePaths ?? [],
  );
  // Corpus-scan resolver leg (issue #502, ADR-021 Decision 1). Built once
  // per invocation; reused across every in-scope entry. Honors the
  // additive-enrichment invariant — Q500 fires *less* as the resolver
  // grows, never *more*.
  const isIdHook = buildIsIdentifierHook(buildIdentifierIndex(entries));

  // Steps 1–9: collect diagnostics keyed by entry. Delivered-corpus entries
  // (`entry.origin`) are excluded from rule execution — a consumer cannot fix
  // upstream prose (ADR-030 §D4) — even though they contribute to the indexes
  // above. Deliberately BROADER than the validators' `emittableEntries`
  // partition (upstream-only, #771): profile corpus stays structurally
  // validated but is never prose-linted — do not "unify" this filter.
  const inScopeDiags = new Map<Entry, LintDiagnostic[]>();
  for (const entry of entries) {
    if (isCorpusEntry(entry)) continue;
    if (!isProseScope(entry, profile)) continue;
    const diags: LintDiagnostic[] = [];
    // Step 3: lexicon rules
    diags.push(...runLexiconRules(entry));
    // Step 4: structural rules
    diags.push(...runStructRules(entry));
    // Step 5: xref rules (Q500)
    diags.push(...runXrefRules(entry, glossary, allow, isIdHook));
    // Step 6: EARS rules (Q100–Q104)
    diags.push(...runEarsRules(entry, abbrevs));
    // Step 7: modal sentence rules (Q200–Q201); the profile classifies
    // profile subtypes of Requirement for Q201 (#1039).
    diags.push(...runModalSentenceRules(entry, profile, abbrevs));
    // Step 8: INCOSE sentence rules (Q306–Q312, Q402)
    diags.push(...runIncoseSentenceRules(entry, abbrevs));
    // Step 9: passive-voice rules (Q300–Q301)
    diags.push(...runPassiveRules(entry, abbrevs));
    inScopeDiags.set(entry, diags);
  }

  // Step 10: suppression hygiene on all Authored project entries. Corpus
  // entries are skipped for the same reason as rule execution — hygiene
  // findings located in a corpus file are unfixable by the consumer.
  const hygieneDiags: LintDiagnostic[] = [];
  for (const entry of entries) {
    if (entry.shape !== "Authored") continue;
    if (isCorpusEntry(entry)) continue;
    hygieneDiags.push(...runSuppressionRules(entry));
  }

  // Step 11: apply suppression to in-scope diagnostics; track matched codes
  // per entry so Step 12 can detect unused suppressions (Q902).
  const out: LintDiagnostic[] = [];
  for (const [entry, diags] of inScopeDiags) {
    const disabled = disabledCodes(entry);
    const entryHasRationale = hasRationale(entry);
    const matched = new Set<string>();
    for (const diag of diags) {
      // Suppression requires both a matching code AND a Rationale.
      if (entryHasRationale && disabled.has(diag.code)) {
        matched.add(diag.code);
        continue;
      }
      out.push(diag);
    }
    // Step 12: Q902 — emit one info diagnostic per disabled code that
    // did not suppress any diagnostic during this run.
    if (disabled.size > 0) {
      out.push(
        ...runUnusedSuppressionCheck({
          entry,
          disabledCodes: disabled,
          matchedCodes: matched,
        }),
      );
    }
  }

  // Append hygiene diagnostics (Q900/Q901 — never suppressed)
  out.push(...hygieneDiags);

  // Step 13: compute score roll-up across project entries (including 0-score
  // ones). Corpus entries are excluded — counting them would skew band-counts
  // and the mean on prose a consumer cannot act on (ADR-030 §D4). A no-op when
  // no corpus is present.
  const score = computeScoreRollup(
    out,
    entries.filter((e) => !isCorpusEntry(e)),
  );

  return { diagnostics: out, score };
}
