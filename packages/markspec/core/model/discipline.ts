/**
 * @module core/model/discipline
 *
 * Discipline classification primitives per ADR-017 Invariants 1 and 2 and
 * ADR-018 R3. The discipline of an entry is one of a small set of "kinds"
 * (`software`, `hardware`, `system`, plus profile-declared extensions).
 *
 * The {@linkcode CORE_DISCIPLINE_REGISTRY} maps the six core SW/HW
 * Component, Interface and Unit subtypes to their kind. Profiles can
 * extend this registry with their own type to kind mappings.
 *
 * The classifier checks the authored override, the authored freeze, the
 * entry type and the allocation in that order. If none yields a kind, it
 * uses the inherited `Discipline` or `system`.
 */

/**
 * A discipline kind. `string` rather than a closed union because profiles
 * may register new kinds (e.g. `firmware`, `mechanical`, `avionics`) per
 * ADR-017 Invariant 2. Validity is enforced at registration time, not in
 * the type system.
 */
export type Discipline = string;

/**
 * The built-in kinds shipped by core. Profiles may add to this set via the
 * `kinds:` block in their manifest (Slice 2).
 */
export const CORE_KINDS: ReadonlySet<Discipline> = new Set<Discipline>([
  "system",
  "software",
  "hardware",
]);

/**
 * Sentinel value emitted by the classifier when channel 4 (allocation-based)
 * sees `Allocated-to` targets resolving to more than one distinct kind.
 * **Not** a registerable kind — `CORE_KINDS.has(MIXED_DISCIPLINE)` is
 * `false` by design. The validator (Slice 4) will surface this as an error
 * in flat profiles.
 */
export const MIXED_DISCIPLINE: Discipline = "mixed";

/**
 * A discipline registry: type-name → kind mapping. Read-only at the type
 * level; the core seed is frozen. Slice 2 will introduce a builder that
 * merges core seed + profile extensions into an effective registry.
 */
export type DisciplineRegistry = ReadonlyMap<string, Discipline>;

/**
 * The built-in core registry, seeded with the six SW/HW Component /
 * Interface / Unit subtypes from ADR-003 §Part 1. Parent types
 * (`Component`, `Interface`, `Unit`) are intentionally absent — they are
 * not discipline-bearing; the classifier walks `Allocated-to` to a
 * concrete subtype.
 */
export const CORE_DISCIPLINE_REGISTRY: DisciplineRegistry = new Map<
  string,
  Discipline
>([
  ["SoftwareComponent", "software"],
  ["HardwareComponent", "hardware"],
  ["SoftwareInterface", "software"],
  ["HardwareInterface", "hardware"],
  ["SoftwareUnit", "software"],
  ["HardwareUnit", "hardware"],
]);

/**
 * Parse a `Discipline-frozen:` value. Accepts `<kind>` or `<kind> @
 * <YYYY-MM-DD>` with optional whitespace around `@`. The date component,
 * when present, must be calendar-valid (rejects `2026-02-30`, etc.).
 *
 * Returns `{ kind }` on success or `undefined` when the value doesn't
 * match the grammar. The classifier and validators use this same grammar.
 */
export function parseFrozenValue(
  value: string,
): { readonly kind: string; readonly date?: string } | undefined {
  const m = /^([a-z][a-z0-9-]*)(?:\s*@\s*(\d{4}-\d{2}-\d{2}))?\s*$/.exec(
    value.trim(),
  );
  if (!m) return undefined;
  const kind = m[1];
  const date = m[2];
  if (date !== undefined) {
    // Calendar-validity round-trip: parsing and reformatting must yield
    // the exact same string. Rejects 2026-02-30 / 2026-13-99 / 2026-00-15.
    const d = new Date(`${date}T00:00:00Z`);
    if (isNaN(d.getTime())) return undefined;
    const round = d.toISOString().slice(0, 10);
    if (round !== date) return undefined;
  }
  return date !== undefined ? { kind, date } : { kind };
}
