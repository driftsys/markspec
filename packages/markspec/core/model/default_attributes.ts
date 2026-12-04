/** @module core/model/default_attributes */

import {
  ATTRIBUTE_CATALOG,
  type EffectiveProfile,
  type Entry,
  type InheritedAttribute,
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
