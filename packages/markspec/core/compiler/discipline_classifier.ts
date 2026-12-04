/**
 * @module core/compiler/discipline_classifier
 *
 * Pure-function classifier implementing the four-channel discipline
 * resolution from ADR-017 Invariant 1. If no channel yields a kind, the
 * classifier uses the inherited `Discipline` or `"system"`.
 * Channels in precedence order:
 *
 *   1. Override — `Discipline:` attribute (lenient; emits value verbatim)
 *   2. Freeze   — `Discipline-frozen:` attribute (strict; falls through
 *                 to channel 3 on parse failure)
 *   3. Type-based — `entry.type` looked up in the registry
 *   4. Allocation-based — `Allocated-to` targets' types looked up
 *
 * @see docs/architecture/adr-017-discipline-classification.md (Invariant 1)
 * @see docs/architecture/adr-018-core-discipline-ssot.md (R3)
 */

import {
  makeDisplayId,
  MIXED_DISCIPLINE,
  parseFrozenValue,
} from "../model/mod.ts";
import type {
  Discipline,
  DisciplineRegistry,
  DisplayId,
  Entry,
  InheritedAttribute,
} from "../model/mod.ts";
import { disciplineDefaultForEntry } from "../model/default_attributes.ts";

/**
 * Read the first non-empty value of a single-cardinality attribute from an
 * entry's raw attributes. Returns `undefined` when absent or empty. Used
 * by channels 1 and 2.
 */
function singleAttrValue(entry: Entry, key: string): string | undefined {
  for (const attr of entry.rawAttributes) {
    if (attr.key === key) {
      const trimmed = attr.value.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return undefined;
}

/**
 * Resolve an entry's type, falling back to the `Type:` raw attribute when
 * the profile classifier hasn't populated `entry.type`. This keeps the
 * discipline classifier working when `compile()` runs without a profile
 * (e.g., bare `markspec compile` against a minimal `project.yaml`). The
 * profile classifier (compiler Phase 2.5) is the authoritative source
 * when a profile is loaded; this fallback only kicks in when it didn't
 * run.
 */
function resolvedType(entry: Entry): string | undefined {
  if (entry.type) return entry.type;
  for (const attr of entry.rawAttributes) {
    if (attr.key === "Type") {
      const trimmed = attr.value.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return undefined;
}

/**
 * Resolve the discipline of `entry` against `registry`, using all four
 * channels in precedence order (1 override > 2 freeze > 3 type-based >
 * 4 allocation-based). If no channel yields a kind, return `"system"`.
 *
 * @param entry The entry to classify.
 * @param entriesByDisplayId Lookup map used by channel 4 to resolve
 *   `Allocated-to` targets. Pass the compiler's Phase 3 entries map.
 * @param registry The discipline registry to consult for type → kind
 *   lookups. Pass {@linkcode CORE_DISCIPLINE_REGISTRY} unless a Slice 2+
 *   profile-extended registry is available.
 * @param entriesById ULID lookup for inherited allocations.
 */
export function classifyDiscipline(
  entry: Entry,
  entriesByDisplayId: ReadonlyMap<DisplayId, Entry>,
  registry: DisciplineRegistry,
  entriesById?: ReadonlyMap<string, Entry>,
): Discipline {
  return winningDiscipline(entry, entriesByDisplayId, registry, entriesById) ??
    "system";
}

/**
 * Set the compiled discipline and record the source only when the default wins.
 */
export function withClassifiedDiscipline(
  entry: Entry,
  entriesByDisplayId: ReadonlyMap<DisplayId, Entry>,
  registry: DisciplineRegistry,
  fallback: InheritedAttribute | undefined,
  entriesById: ReadonlyMap<string, Entry>,
): Entry {
  if (fallback === undefined) {
    return {
      ...entry,
      derivedDiscipline: classifyDiscipline(
        entry,
        entriesByDisplayId,
        registry,
        entriesById,
      ),
    };
  }
  const kind = winningDiscipline(
    entry,
    entriesByDisplayId,
    registry,
    entriesById,
  );
  if (kind !== undefined) return { ...entry, derivedDiscipline: kind };
  return {
    ...entry,
    derivedDiscipline: fallback.values[0],
    inheritedAttributes: [...entry.inheritedAttributes ?? [], fallback],
  };
}

/** Classify entries with a Discipline default and record the fallbacks used. */
export function classifyDisciplineDefaults(
  entries: readonly Entry[],
  defaults: ReadonlyMap<string, InheritedAttribute>,
  registry: DisciplineRegistry,
): readonly Entry[] {
  if (defaults.size === 0) return entries;
  const byDisplayId = new Map(entries.map((entry) => [entry.displayId, entry]));
  const byUlid = entriesByUlid(entries);
  return entries.map((entry) => {
    const fallback = disciplineDefaultForEntry(entry, defaults);
    return fallback
      ? withClassifiedDiscipline(entry, byDisplayId, registry, fallback, byUlid)
      : entry;
  });
}

/** Resolve an allocation target, with ULID lookup for inherited values only. */
export function allocationTarget(
  token: string,
  entriesByDisplayId: ReadonlyMap<DisplayId, Entry>,
  inheritedTargets?: ReadonlyMap<string, Entry>,
): Entry | undefined {
  return inheritedTargets?.get(token) ??
    entriesByDisplayId.get(makeDisplayId(token));
}

/** Index the first entry for each ULID, matching default validation. */
export function entriesByUlid(
  entries: Iterable<Entry>,
): ReadonlyMap<string, Entry> {
  const byId = new Map<string, Entry>();
  for (const entry of entries) {
    if (entry.id && !byId.has(entry.id)) byId.set(entry.id, entry);
  }
  return byId;
}

function winningDiscipline(
  entry: Entry,
  entriesByDisplayId: ReadonlyMap<DisplayId, Entry>,
  registry: DisciplineRegistry,
  entriesById?: ReadonlyMap<string, Entry>,
): Discipline | undefined {
  // Channel 1: override (lenient on unknown kinds — emit verbatim).
  const override = singleAttrValue(entry, "Discipline");
  if (override !== undefined) return override;

  // Channel 2: freeze. The validator reports malformed values separately.
  const frozen = singleAttrValue(entry, "Discipline-frozen");
  if (frozen !== undefined) {
    const parsed = parseFrozenValue(frozen);
    if (parsed !== undefined) return parsed.kind;
  }

  return derivationKind(entry, entriesByDisplayId, registry, entriesById);
}

/**
 * Derive discipline for freeze diagnostics, bypassing override and freeze.
 * The current derivation includes a fallback even when the freeze wins.
 */
export function classifyDerivationOnly(
  entry: Entry,
  entriesByDisplayId: ReadonlyMap<DisplayId, Entry>,
  registry: DisciplineRegistry,
  fallback?: Discipline,
  inheritedTargets?: ReadonlyMap<string, Entry>,
): Discipline {
  return derivationKind(
    entry,
    entriesByDisplayId,
    registry,
    inheritedTargets,
  ) ??
    fallback ?? "system";
}

function derivationKind(
  entry: Entry,
  entriesByDisplayId: ReadonlyMap<DisplayId, Entry>,
  registry: DisciplineRegistry,
  entriesById?: ReadonlyMap<string, Entry>,
): Discipline | undefined {
  // Channel 3: type-based.
  const type = resolvedType(entry);
  if (type !== undefined) {
    const kind = registry.get(type);
    if (kind !== undefined) return kind;
  }

  // Channel 4: allocation-based.
  const inheritedTargets =
    entry.inheritedAttributes?.some(({ key }) => key === "Allocated-to")
      ? entriesById
      : undefined;
  const seen = new Set<Discipline>();
  for (const attr of entry.rawAttributes) {
    if (attr.key !== "Allocated-to") continue;
    for (const raw of attr.value.split(",")) {
      const token = raw.trim();
      if (token.length === 0) continue;
      const target = allocationTarget(
        token,
        entriesByDisplayId,
        inheritedTargets,
      );
      if (!target) continue;
      const targetType = resolvedType(target);
      if (targetType === undefined) continue;
      const kind = registry.get(targetType);
      if (kind !== undefined) seen.add(kind);
    }
  }
  if (seen.size === 1) {
    for (const kind of seen) return kind;
  }
  if (seen.size > 1) return MIXED_DISCIPLINE;

  return undefined;
}
