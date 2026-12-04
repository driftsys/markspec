/** @module core/model/relation_keys */

import { ATTRIBUTE_CATALOG } from "./attributes.ts";
import { CORE_RELATIONS } from "./relations.ts";
import type { EffectiveProfile } from "./profile.ts";

/** Value types whose values reference other entries. */
const REFERENCE_VALUE_TYPES: ReadonlySet<string> = new Set([
  "id",
  "id-list",
  "citation",
]);

/**
 * Trailer keys that are trace relations: the core relations, core
 * attributes whose values reference entries (such as `Verified-by`), and
 * the profile's reference-valued attributes and traceability links.
 */
export function relationKeys(profile: EffectiveProfile | null): Set<string> {
  const keys = new Set<string>(CORE_RELATIONS.map((r) => r.attr));
  const isRelation = (key: string, type: string | undefined) =>
    type !== undefined && REFERENCE_VALUE_TYPES.has(type) && keys.add(key);
  for (const spec of ATTRIBUTE_CATALOG) isRelation(spec.key, spec.type);
  if (profile === null) return keys;
  for (const [, a] of profile.attributes) {
    isRelation(a.value.name, a.value.type);
  }
  for (const [, t] of profile.types) {
    for (const [, a] of t.value.attributes) {
      isRelation(a.value.name, a.value.type);
    }
    for (const name of t.value.traceability.keys()) keys.add(name);
  }
  return keys;
}
