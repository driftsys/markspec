/** @module core/util/default_attributes */

/** Check the YAML shape shared by all authored attribute defaults. */
export function isStringOrStringList(
  value: unknown,
): value is string | readonly string[] {
  return typeof value === "string" ||
    (Array.isArray(value) && value.every((item) => typeof item === "string"));
}

/** Check the shape of the mapping used in project config and front matter. */
export function isDefaultAttributeMapping(
  value: unknown,
): value is Readonly<Record<string, string | readonly string[]>> {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null) &&
    Object.values(value).every(isStringOrStringList);
}

/** A YAML default value before cardinality validation. */
export type DefaultAttributeValue = string | readonly string[];

/** Defaults keyed by attribute name, preserving their YAML shape. */
export type DefaultAttributeValues = ReadonlyMap<string, DefaultAttributeValue>;
