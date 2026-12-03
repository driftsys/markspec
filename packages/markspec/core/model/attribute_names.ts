import { UNIVERSAL_ATTRIBUTE_KEYS } from "./attributes.ts";
import type { EffectiveProfile } from "./profile.ts";
import { CORE_RELATION_KEYS } from "./relations.ts";
import { CORE_TYPE_SCOPED_ATTRS } from "./type_hierarchy.ts";

/** Core trailer names exempt from the unknown-attribute warning MSL-R010. */
export const CORE_TRAILER_ATTRIBUTE_NAMES: ReadonlySet<string> = new Set([
  ...UNIVERSAL_ATTRIBUTE_KEYS,
  "Type",
  ...CORE_RELATION_KEYS,
  ...CORE_TYPE_SCOPED_ATTRS,
]);

/** Collect all fields that a profile sync mapping can address. */
export function collectSyncAttributeNames(
  profile: EffectiveProfile,
): ReadonlySet<string> {
  // Title is a core entry field supplied by the heading.
  const names = new Set([...CORE_TRAILER_ATTRIBUTE_NAMES, "Title"]);
  for (const name of profile.attributes.keys()) names.add(name);
  for (const { value: type } of profile.types.values()) {
    for (const name of type.attributes.keys()) names.add(name);
    for (const name of type.traceability.keys()) names.add(name);
  }
  return names;
}
