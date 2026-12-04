/**
 * @module core/sync/locked_attributes
 *
 * Infers which MarkSpec attributes are upstream-owned (locally read-only)
 * for a single mapping. The merge assigns the effective top-level direction
 * to each row that omits its direction. Lock inference uses each row's
 * resulting direction and `locked` flag.
 *
 * Locking rule:
 *   - Per-attribute direction `outbound` → never locked
 *   - Per-attribute `locked: true` → locked
 *   - Per-attribute direction `inbound` → locked
 *   - Per-attribute direction `bidirectional` without `locked: true` → not locked
 */

import type { Mapping } from "./mapping.ts";

/** The set of MarkSpec attribute names locked for this mapping. */
export function inferLockedAttributes(mapping: Mapping): Set<string> {
  const locked = new Set<string>();
  for (const a of mapping.attributes) {
    if (a.direction === "outbound") continue;
    if (a.locked || a.direction === "inbound") {
      locked.add(a.markspec);
    }
  }
  return locked;
}
