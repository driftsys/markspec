/**
 * @module core/validator/attributes
 *
 * Validator Stage 3 — typed attribute validation.
 *
 * Runs after Stage 2 classification. For each entry, computes the effective
 * attribute scope (universal ∪ shape ∪ type) and checks:
 *   - Required presence (MSL-A001)
 *   - Cardinality (MSL-A002 upper / MSL-A003 lower)
 *   - Value-type conformance (MSL-A004, delegated to value_types.ts)
 *   - Unknown attributes (MSL-A005 warning)
 *   - Authored labels outside the profile vocabulary (MSL-A063 warning)
 */

import type {
  AttrDecl,
  Diagnostic,
  EffectiveProfile,
  Entry,
} from "../model/mod.ts";
import {
  CORE_RELATION_KEYS,
  isCorpusEntry,
  UNIVERSAL_ATTRIBUTE_KEYS,
} from "../model/mod.ts";
import { effectiveAttributeRows } from "../model/default_attributes.ts";
import { collateAttributes } from "../parser/attributes.ts";
import { validateValue } from "../util/value_types.ts";
import { traceTarget } from "../refs/split.ts";

/** Core-reserved attribute keys that are always permitted regardless of
 * profile: `Id`, `Type`, the universal keys and the trailer keys of the core
 * relations ({@linkcode CORE_RELATION_KEYS}, the set MSL-R010 exempts). */
const CORE_RESERVED_KEYS: ReadonlySet<string> = new Set([
  "Id",
  "Type",
  ...UNIVERSAL_ATTRIBUTE_KEYS,
  ...CORE_RELATION_KEYS,
]);

/**
 * Effective attribute declarations and required list for an entry, derived
 * from the profile's universal and (when classified) type scopes.
 *
 * Scope layering (outer → inner):
 *   universal → types.<T>
 *
 * Name collisions: inner scope wins. Required lists are concatenated in
 * scope order (universal first, type last) preserving duplicates across
 * tiers — consumers should treat them as a set.
 */
export interface EffectiveAttrScope {
  readonly required: readonly string[];
  readonly attributes: ReadonlyMap<string, AttrDecl>;
}

/**
 * Compute the effective attribute scope for a given entry against the
 * profile. Uses universal scope always; adds type scope only when
 * `entry.type` is set and the type is declared in the profile.
 */
export function effectiveScope(
  entry: Pick<Entry, "type">,
  profile: EffectiveProfile,
): EffectiveAttrScope {
  const required: string[] = [];
  const attributes = new Map<string, AttrDecl>();

  // Universal scope.
  for (const [name, attrEntry] of profile.attributes) {
    attributes.set(name, attrEntry.value);
  }

  // Type scope (only when classified).
  if (entry.type !== undefined) {
    const typeEntry = profile.types.get(entry.type);
    if (typeEntry !== undefined) {
      required.push(...typeEntry.value.required.value);
      for (const [name, e] of typeEntry.value.attributes) {
        attributes.set(name, e.value);
      }
    }
  }

  // Synthesize implicit id-list attribute declarations for trace rule link
  // names that aren't explicitly declared as attributes. A trace rule IS an
  // id-list attribute by definition — profile authors shouldn't have to
  // declare it in both places.
  if (entry.type !== undefined) {
    const typeEntry = profile.types.get(entry.type);
    if (typeEntry !== undefined) {
      for (const [name] of typeEntry.value.traceability) {
        if (!attributes.has(name)) {
          attributes.set(name, synthesizedLinkAttr(name));
        }
      }
    }
  }

  return { required, attributes };
}

/**
 * Build a synthesized `id-list` AttrDecl for a trace rule's link name when
 * the profile doesn't explicitly declare the attribute. This keeps Stage 2.5
 * (CSV normalization) and Stage 3 (unknown-attribute check) honest without
 * requiring profile authors to double-declare link attributes.
 *
 * Cardinality defaults to 0..N (unbounded list). Cardinality on the trace
 * rule itself is enforced by Stage 4 (traceability), which reads the rule
 * directly.
 */
function synthesizedLinkAttr(name: string): AttrDecl {
  return {
    name,
    type: "id-list",
    required: false,
    cardinality: { lower: 0, upper: Infinity },
  };
}

/**
 * Run Stage 3 structural + value-type checks for one entry. Returns all
 * diagnostics the entry produced.
 *
 * Task 6.2 ships required / cardinality / unknown checks. Task 6.6 wires in
 * value-type conformance (MSL-A004) through the value-types registry.
 * A validated Discipline default satisfies the required check without
 * becoming an authored override.
 */
export function validateAttributesForEntry(
  entry: Entry,
  profile: EffectiveProfile,
  hasDisciplineDefault = false,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const scope = effectiveScope(entry, profile);
  const present = entry.typedAttributes;

  // MSL-A001: required attribute missing.
  for (const name of scope.required) {
    if (
      !present.has(name) && !(name === "Discipline" && hasDisciplineDefault)
    ) {
      diagnostics.push({
        code: "MSL-A001",
        severity: "error",
        message: `${entry.displayId}: required attribute '${name}' is missing`,
        location: entry.location,
      });
    }
  }

  // Iterate attributes present on the entry.
  for (const [name, values] of present) {
    const decl = scope.attributes.get(name);

    if (decl === undefined) {
      // MSL-A005: unknown attribute (warn). Skip core-reserved keys,
      // which include the core relation keys (#971).
      if (!CORE_RESERVED_KEYS.has(name)) {
        diagnostics.push({
          code: "MSL-A005",
          severity: "warning",
          message:
            `${entry.displayId}: attribute '${name}' is not declared in the profile scope`,
          location: entry.location,
        });
      }
      continue;
    }

    // MSL-A002: upper cardinality.
    if (values.length > decl.cardinality.upper) {
      diagnostics.push({
        code: "MSL-A002",
        severity: "error",
        message:
          `${entry.displayId}: attribute '${name}' has ${values.length} values ` +
          `but max is ${formatUpper(decl.cardinality.upper)}`,
        location: entry.location,
      });
    }

    // MSL-A003: lower cardinality (only when attribute is present).
    if (values.length < decl.cardinality.lower) {
      diagnostics.push({
        code: "MSL-A003",
        severity: "error",
        message:
          `${entry.displayId}: attribute '${name}' has ${values.length} values ` +
          `but min is ${decl.cardinality.lower}`,
        location: entry.location,
      });
    }

    // MSL-A004: value-type conformance.
    // A bracket locator (`A [x]`) is not part of an id value.
    const isIdType = decl.type === "id" || decl.type === "id-list";
    for (const v of values) {
      const detail = validateValue(isIdType ? traceTarget(v) : v, decl);
      if (detail !== null) {
        diagnostics.push({
          code: "MSL-A004",
          severity: "error",
          message:
            `${entry.displayId}: attribute '${name}' has invalid value: ${detail}`,
          location: entry.location,
        });
        break; // one diagnostic per attribute is enough
      }
    }
  }

  return diagnostics;
}

function formatUpper(u: number): string {
  return u === Infinity ? "N" : String(u);
}

/**
 * Warn once per unknown authored label at its first trailer occurrence.
 * Run only when the profile vocabulary contains at least one label. Skip
 * entries from delivered corpora and upstream projects.
 */
export function validateAuthoredLabels(
  entry: Entry,
  vocabulary: ReadonlySet<string>,
): Diagnostic[] {
  if (vocabulary.size === 0 || isCorpusEntry(entry)) return [];

  const diagnostics: Diagnostic[] = [];
  const reported = new Set<string>();
  for (const [index, row] of effectiveAttributeRows(entry).entries()) {
    if (row.key !== "Labels" || row.inherited !== undefined) continue;

    const labels = collateAttributes([row]).get("Labels") ?? [];
    for (const label of labels) {
      if (vocabulary.has(label) || reported.has(label)) continue;
      reported.add(label);
      const line = entry.attributeLines?.[index];
      diagnostics.push({
        code: "MSL-A063",
        severity: "warning",
        message: `label '${label}' is not declared in the profile`,
        location: line === undefined
          ? entry.location
          : { file: entry.location.file, line, column: 1 },
      });
    }
  }
  return diagnostics;
}
