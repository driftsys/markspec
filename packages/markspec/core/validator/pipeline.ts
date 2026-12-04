/**
 * @module core/validator/pipeline
 *
 * Validator pipeline. Composes Stage 1 (core hygiene — existing
 * `validate`), Stage 2 (type classification — {@linkcode classifyEntriesStage}),
 * Stage 2.5 (list-value normalization — {@linkcode normalizeListValues}),
 * Stage 3 (typed attribute validation via {@linkcode validateAttributesForEntry}
 * and authored label checks against the profile label vocabulary),
 * Stage 4 (traceability rules — {@linkcode validateTraceabilityForEntry}),
 * then the Gherkin checks: Stage 4.4 (MSL-B062), Stage 4.5 (scenario
 * locators), Stage 4.6 (procedure steps, MSL-B063) and Stage 4.7 (block
 * roles, MSL-B064 to MSL-B068).
 */

import type {
  CaptionConventions,
  Diagnostic,
  EffectiveProfile,
  Entry,
  InheritedAttribute,
} from "../model/mod.ts";
import { CORE_DISCIPLINE_REGISTRY, emittableEntries } from "../model/mod.ts";
import {
  defaultLabelVocabulary,
  disciplineDefaultForEntry,
} from "../model/default_attributes.ts";
import { validate } from "./mod.ts";
import {
  classifyEntriesStage,
  inferTypeFromDisplayIdShape,
  inferTypeFromLateStageChain,
  validateCoreTypeAttribute,
} from "./types.ts";
import { validateBodyBlocks } from "./body_blocks.ts";
import { validateCaptions } from "./captions.ts";
import { validateModalKeywords } from "./modal_keywords.ts";
import { validatePerTypeAttributes } from "./per_type_attrs.ts";
import { validateTraceTargetTypes } from "./trace_types.ts";
import {
  effectiveScope,
  validateAttributesForEntry,
  validateAuthoredLabels,
} from "./attributes.ts";
import { normalizeListValues } from "./normalize.ts";
import { validateTraceabilityForEntry } from "./traceability.ts";
import { validateFeatureAc } from "./feature_ac.ts";
import { validateCaptionConvention } from "./caption_convention.ts";
import { entriesByUlid } from "../compiler/discipline_classifier.ts";
import { validateDiscipline } from "./discipline.ts";
import { buildEffectiveDisciplineRegistry } from "../profile/discipline_registry.ts";
import { validateUxilFamily } from "./uxil_family.ts";
import { validateLocators } from "./locators.ts";
import { checkBlockRoles } from "./block_role.ts";
import { checkProcedureSteps } from "./procedure.ts";
import { checkFeatureParse } from "./feature_parse.ts";

/** Cross-entry DSL codes suppressed under file-local scope: a
 * subset registry cannot distinguish a dangling reference from an
 * unchecked file — the same false-positive class the MSL-L006 filter
 * guards. Suppress these even when the cause is inside the subset,
 * matching uxil's scope policy. Parser diagnostics are unaffected. */
const FILE_LOCAL_SUPPRESSED_DSL: ReadonlySet<string> = new Set([
  "TYPL-009",
  "TYPL-010",
  "TYPL-011",
  "UXIL-016",
  "UXIL-017",
  "UXIL-018",
]);

/** Result of running the full validator pipeline. */
export interface PipelineResult {
  /** Entries after classification — `type` set on those that classified. */
  readonly entries: readonly Entry[];
  readonly diagnostics: readonly Diagnostic[];
  /** `true` when no error-severity diagnostics were emitted. */
  readonly valid: boolean;
}

/** Options for {@linkcode runPipeline}. */
export interface PipelineOptions {
  /**
   * When `false`, suppress cross-entry TYPL-009/010/011 from Stage 1,
   * UXIL-016/017/018 from Stage 5, and MSL-L006 ("link target does not
   * resolve") from Stage 4.
   * Use this when the validator is running against a subset
   * of the project's files (e.g. `markspec check <file>`): file-local scope
   * cannot distinguish a typo from a valid cross-file target. MSL-L006 is
   * only meaningful when the full entry set is available (LSP, `compile`).
   * Defaults to `true` (full-project scope — emit these codes normally).
   */
  readonly projectWide?: boolean;

  /**
   * Declared upstream ids (federated upstream, slice 4) — derived from
   * `project.yaml`'s `dependencies:`/`references:` via `deriveUpstreamId`.
   * When non-empty, Stage 4 fires `MSL-T014` (warning), naming the
   * searched upstream set, instead of `MSL-L006` for an otherwise-
   * unresolved trace target. Defaults to empty — `MSL-L006` unchanged.
   * Scope-gated identically to `MSL-L006` (see `projectWide` above).
   */
  readonly declaredUpstreamIds?: readonly string[];
  /** Validated Discipline defaults keyed by source position. */
  readonly disciplineDefaults?: ReadonlyMap<string, InheritedAttribute>;
}

/**
 * Run the validator pipeline.
 *
 * - Stage 1 (always): core hygiene via {@linkcode validate}.
 * - Stage 2 (when `profile` is non-null): entry classification via
 *   {@linkcode classifyEntriesStage}.
 *
 * When `profile` is `null`, entries pass through unchanged (no `type`
 * assignments).
 *
 * Pass entries with any inherited attributes already resolved.
 *
 * @param captionConventions - Optional project-configured caption-position
 *   conventions (from `.markspec.yaml` `caption-conventions:`, via
 *   `ToolConfig.captionConventions`). When supplied
 *   and non-empty, MSL-C072 is checked for each entry. Defaults to no
 *   conventions (rule inactive).
 * @param opts - Pipeline options. Pass `{ projectWide: false }` when
 *   validating a file-local subset to suppress cross-entry diagnostics.
 */
export function runPipeline(
  entries: readonly Entry[],
  profile: EffectiveProfile | null,
  captionConventions: CaptionConventions = {},
  opts: PipelineOptions = {},
): PipelineResult {
  const diagnostics: Diagnostic[] = [];
  const projectWide = opts.projectWide !== false;
  // Partition per orchestrator (#771): emit loops here iterate
  // `emittable` / `finalEmittable`; resolution maps build from the full
  // lists so upstream entries stay live link targets (ADR-031 §4.7).
  // `validate()` (Stage 1) and `validateTypl` derive their own partitions
  // for their standalone callers — the guarantee is convention plus the
  // upstream-silence anchor test, not a distinct type. A new stage added
  // to this pipeline must loop over the emittable list.
  const emittable = emittableEntries(entries);

  // Stage 1 — core hygiene. When a profile is loaded, suppress MSL-R010
  // warnings for attributes the profile actually declares (Stage 3's scope
  // validates them directly — the core-only R010 check would be noise).
  const stage1 = validate(entries);
  diagnostics.push(
    ...suppressDeclaredAttrR010(stage1.diagnostics, entries, profile),
  );

  // Stage 1.5 — core type-attribute check. Runs always (core-only mode
  // included) so unknown `Type:` values fail fast regardless of profile.
  // Also covers late-stage display-ID-shape inference (step 8 → MSL-T021)
  // and caption-adjacency rules (§2.6 → MSL-C070).
  for (const entry of emittable) {
    diagnostics.push(...validateCoreTypeAttribute(entry, profile));
    diagnostics.push(...inferTypeFromDisplayIdShape(entry));
    diagnostics.push(...validateCaptions(entry));
    diagnostics.push(...validateCaptionConvention(entry, captionConventions));
    diagnostics.push(...validateBodyBlocks(entry));
    diagnostics.push(...validateFeatureAc(entry));
    diagnostics.push(
      ...validateModalKeywords(
        entry,
        profile?.conventions,
        profile ?? undefined,
      ),
    );
  }

  // Stage 1.6 — cross-file trace target-type compatibility (MSL-R083).
  // Runs project-wide because targets may live in any entry; needs the
  // whole batch indexed (resolution side) while emitting only from the
  // partition.
  diagnostics.push(...validateTraceTargetTypes(emittable, entries));

  // Stage 2 — classification (only when a profile is loaded).
  // classifyEntriesStage handles upstream itself (pass-through, never
  // re-classified) — it is a transform, not an emit loop; see types.ts.
  let finalEntries: readonly Entry[] = entries;
  if (profile !== null) {
    const stage2 = classifyEntriesStage(entries, profile);
    finalEntries = stage2.entries;
    diagnostics.push(...stage2.diagnostics);
  }

  // Stage 2.3 — discipline validation uses classified types. Keep ULIDs
  // separate so a default never changes how an authored allocation resolves.
  const disciplineRegistry = profile !== null
    ? buildEffectiveDisciplineRegistry(profile)
    : CORE_DISCIPLINE_REGISTRY;
  const classifiedEmittable = emittableEntries(finalEntries);
  diagnostics.push(...validateDiscipline(
    classifiedEmittable,
    new Map(finalEntries.map((entry) => [entry.displayId, entry])),
    disciplineRegistry,
    projectWide,
    opts.disciplineDefaults,
    classifiedEmittable.some((entry) =>
        entry.inheritedAttributes?.some(({ key }) => key === "Allocated-to")
      )
      ? entriesByUlid(finalEntries)
      : undefined,
  ));

  // Stage 2.4 — late-stage inference warnings (MSL-T021 for steps 5/6)
  // and per-type attribute compatibility (MSL-T022 / MSL-T024). Both run
  // after Stage 2 so that a profile-classified `entry.type` (display-ID
  // pattern match, no explicit `Type:`) resolves to its `extends:` core
  // type — run before classification, MSL-T024 fired on every
  // pattern-classified entry carrying `Satisfies:`/`Derived-from:`. In
  // core-only mode `finalEntries === entries` and `entry.type` is always
  // undefined, so this stage produces the same diagnostics regardless of
  // mode. Partitions inline: `finalEmittable` below is derived from the
  // post-normalization generation, which does not exist yet at this point.
  for (const entry of classifiedEmittable) {
    diagnostics.push(...inferTypeFromLateStageChain(entry));
    diagnostics.push(...validatePerTypeAttributes(entry, profile ?? undefined));
  }

  // Stage 2.5 — normalize profile-declared attribute values. Splits
  // comma-separated values for `id-list`/`tag-list` attributes the core parser
  // did not see, and trims each value that the entry's scope declares with
  // a type other than `text`, so that Stage 3 sees split, trimmed values.
  if (profile !== null) {
    finalEntries = finalEntries.map((e) => normalizeListValues(e, profile));
  }

  // Final generation reached — Stages 2 and 2.5 both produced new Entry
  // objects, so the emit partition for Stages 3/4 is derived here, once.
  const finalEmittable = emittableEntries(finalEntries);

  // Stage 3 — typed attributes (only when a profile is loaded). Upstream
  // entries are validation-exempt (design §4.7) — outside the emit
  // partition, but they remain in `finalEntries` for Stage 4's resolution
  // maps below.
  if (profile !== null) {
    const labelVocabulary = defaultLabelVocabulary(profile);
    for (const entry of finalEmittable) {
      const stage3 = validateAttributesForEntry(
        entry,
        profile,
        disciplineDefaultForEntry(entry, opts.disciplineDefaults) !== undefined,
      );
      diagnostics.push(
        ...stage3,
        ...validateAuthoredLabels(entry, labelVocabulary),
      );
    }
  }

  // Stage 4 — traceability rules (only when a profile is loaded). Builds two
  // indexes: by `entry.id` (ULID) and by `entry.displayId`, so trace values
  // resolve in either form (issue #593). Upstream entries MUST stay in both
  // indexes — a project entry's link targeting an upstream entry must still
  // resolve (design §4.7) — so this map-building loop is never filtered.
  if (profile !== null) {
    const graph = new Map<string, Entry>();
    const byDisplayId = new Map<string, Entry>();
    for (const e of finalEntries) {
      if (e.id && !graph.has(e.id)) graph.set(e.id, e);
      if (!byDisplayId.has(e.displayId)) byDisplayId.set(e.displayId, e);
    }
    // Upstream entries are validation-exempt emitters (design §4.7): trace
    // rules FROM an upstream entry are never checked. They remain
    // resolution targets via the maps built above.
    for (const entry of finalEmittable) {
      const stage4 = validateTraceabilityForEntry(
        entry,
        profile,
        graph,
        byDisplayId,
        opts.declaredUpstreamIds,
      );
      // Suppress MSL-L006 ("link target does not resolve") and its
      // federated-upstream replacement MSL-T014 when running file-locally:
      // the checked subset cannot distinguish a typo from a valid
      // cross-file/upstream target. Only emit when the full entry set is
      // present.
      diagnostics.push(
        ...projectWide
          ? stage4
          : stage4.filter((d) =>
            d.code !== "MSL-L006" && d.code !== "MSL-T014"
          ),
      );
    }
  }

  // Stage 4.4 — Gherkin blocks that do not parse (MSL-B062, epic #915).
  diagnostics.push(...checkFeatureParse(entries));

  // Stage 4.5 — scenario locators and scenario names (epic #915). Runs
  // on the classified entries so criteria-bearing types resolve; targets
  // resolve against the full list, diagnostics come from the emittable
  // entries only. An unresolved target raises MSL-L006 (Stage 4), never
  // MSL-L007, so no file-local filter is needed here.
  diagnostics.push(...validateLocators(finalEntries, profile));

  // Stage 4.6 — Gherkin procedure steps with no expected result (MSL-B063).
  // Only Test entries are checked; unclassified entries are classified first.
  diagnostics.push(...checkProcedureSteps(finalEntries, profile));

  // Stage 4.7 — Gherkin block roles (MSL-B064 warning, MSL-B065..B068 info).
  // Unclassified entries are classified first, as in Stage 4.6.
  diagnostics.push(...checkBlockRoles(finalEntries, profile));

  // Stage 5 — uxil diagnostics family (S9 #727). Inert unless some profile
  // tier designates a declaring type (`declares: ux-surface`). Receives the
  // FULL classified list on purpose: the family derives its own #771
  // partition and its own declaring/citing split — registry scope is the
  // module's contract, not this orchestrator's (mirrors validateTypl).
  const uxilDiagnostics = validateUxilFamily(finalEntries, profile);
  diagnostics.push(...uxilDiagnostics);

  // Apply the same scope policy to Stage 1's typl and Stage 5's uxil.
  const scopedDiagnostics = projectWide ? diagnostics : diagnostics.filter(
    (d) => !FILE_LOCAL_SUPPRESSED_DSL.has(d.code),
  );
  const valid = !scopedDiagnostics.some((d) => d.severity === "error");
  return { entries: finalEntries, diagnostics: scopedDiagnostics, valid };
}

/**
 * Drop core Stage 1 `MSL-R010` ("unknown attribute") warnings for attributes
 * the loaded profile declares — Stage 3 validates those directly, so the
 * core-only check would be noise. Returns `diagnostics` unchanged when no
 * profile is loaded.
 *
 * Used by {@linkcode runPipeline} Stage 1 only.
 */
function suppressDeclaredAttrR010(
  diagnostics: readonly Diagnostic[],
  entries: readonly Entry[],
  profile: EffectiveProfile | null,
): readonly Diagnostic[] {
  if (profile === null) return diagnostics;
  const declared = collectAllProfileAttributes(entries, profile);
  return diagnostics.filter((d) => {
    if (d.code !== "MSL-R010") return true;
    const match = /attribute '([^']+)'/.exec(d.message);
    if (!match) return true;
    return !declared.has(match[1]);
  });
}

/**
 * Union of all attribute names declared by the profile's effective scope
 * across all entries. Used to suppress core Stage 1 MSL-R010 warnings for
 * attributes that Stage 3 already validates.
 *
 * Computed per-entry because the effective scope for an entry depends on
 * its shape and (when classified) type. Stage 1 runs before classification,
 * so we pre-classify by iterating; entries without `type` still contribute
 * their universal+shape scope.
 */
function collectAllProfileAttributes(
  entries: readonly Entry[],
  profile: EffectiveProfile,
): Set<string> {
  const out = new Set<string>();
  for (const entry of entries) {
    const scope = effectiveScope(entry, profile);
    for (const name of scope.attributes.keys()) out.add(name);
  }
  // Also include every type-scoped attribute in the profile, since an entry
  // may have declared attributes before Stage 2 classification runs.
  for (const [, typeEntry] of profile.types) {
    for (const name of typeEntry.value.attributes.keys()) out.add(name);
    // Trace rule link names are implicitly id-list attributes — include them
    // so Stage 1's MSL-R010 doesn't flag them before Stage 2 classifies.
    for (const name of typeEntry.value.traceability.keys()) out.add(name);
  }
  return out;
}
