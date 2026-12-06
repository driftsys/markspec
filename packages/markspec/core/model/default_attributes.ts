/** @module core/model/default_attributes */

import {
  type Attribute,
  ATTRIBUTE_CATALOG,
  type EffectiveProfile,
  type Entry,
  type InheritedAttribute,
  type InheritedSource,
  isCorpusEntry,
  type SourceLocation,
} from "./mod.ts";
import { relationKeys } from "./relation_keys.ts";

/** Identify a Discipline default candidate by its entry's source position. */
export function disciplineDefaultKey(location: SourceLocation): string {
  return `${location.file}:${location.line}:${location.column}`;
}

/** Look up a local authored entry's validated Discipline fallback. */
export function disciplineDefaultForEntry(
  entry: Entry,
  defaults?: ReadonlyMap<string, InheritedAttribute>,
): InheritedAttribute | undefined {
  if (isCorpusEntry(entry) || entry.shape !== "Authored") return undefined;
  return defaults?.get(disciplineDefaultKey(entry.location));
}

/** Entry attributes that cannot inherit defaults from any source. */
export function forbiddenDefaultKeys(
  profile: EffectiveProfile | null,
): ReadonlySet<string> {
  const keys = relationKeys(profile);
  keys.delete("Allocated-to");
  keys.add("Id");
  keys.add("Type");
  keys.add("Discipline-frozen");
  keys.add("Caused-by");
  for (const spec of ATTRIBUTE_CATALOG) {
    if (spec.origin === "generated") keys.add(spec.key);
  }
  if (profile) {
    const scopes = [
      profile.attributes,
      ...[...profile.types.values()].map(({ value }) => value.attributes),
    ];
    for (const attributes of scopes) {
      for (const { value } of attributes.values()) {
        if (value.inverse) keys.add(value.inverse.name);
      }
    }
  }
  return keys;
}

/** Labels declared by the effective profile, including flags and concern values. */
export function defaultLabelVocabulary(
  profile: EffectiveProfile | null,
): ReadonlySet<string> {
  const labels = new Set<string>();
  for (const { value } of profile?.labels.values() ?? []) {
    if (value.kind === "flag") labels.add(value.name);
    for (const label of value.values) labels.add(label.name);
  }
  return labels;
}

/** An authored or inherited attribute value with its provenance. */
export interface EffectiveAttributeRow extends Attribute {
  /** Source of an inherited value. Absent for authored values. */
  readonly inherited?: InheritedSource;
}

/**
 * The caller must pass compiled entries from a single file. The lookup keys
 * entries by line, checks the display ID, and performs no file check.
 */
export function effectiveEntryLookup(
  entries: readonly Entry[],
): (parsed: Entry) => Entry | undefined {
  const byLine = new Map(entries.map((entry) => [entry.location.line, entry]));
  return (parsed) => {
    const compiled = byLine.get(parsed.location.line);
    return compiled?.displayId === parsed.displayId ? compiled : undefined;
  };
}

/**
 * Return authored rows in source order, followed by inherited rows with their
 * sources. If the appended rows do not match, keep all raw rows as authored
 * and include only inherited Discipline, which is stored separately.
 */
export function effectiveAttributeRows(
  entry: Entry,
): readonly EffectiveAttributeRow[] {
  if (!entry.inheritedAttributes?.length) return entry.rawAttributes;

  const { rawAttributes } = entry;
  const inheritedRows = entry.inheritedAttributes.flatMap(
    ({ key, values, source }) =>
      values.map((value) => ({ key, value, inherited: source })),
  );
  const appendedRows = inheritedRows.filter(({ key }) => key !== "Discipline");
  const authoredCount = rawAttributes.length - appendedRows.length;
  const tailMatches = authoredCount >= 0 &&
    appendedRows.every(({ key, value }, index) => {
      const raw = rawAttributes[authoredCount + index];
      return raw.key === key && raw.value === value;
    });
  if (!tailMatches) {
    return [
      ...rawAttributes,
      ...inheritedRows.filter(({ key }) => key === "Discipline"),
    ];
  }
  return [...rawAttributes.slice(0, authoredCount), ...inheritedRows];
}
