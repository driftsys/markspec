/**
 * @module core/sync/mapping
 *
 * Mapping schema, layer composition, and cross-system validation. Defines how an
 * external system (Jira, DOORS, Polarion, …) binds onto MarkSpec entries:
 * which attributes flow which direction, conflict-resolution policy,
 * cache TTL.
 *
 * Diagnostic family is `MSL-S###`:
 *   - MSL-S001 — malformed YAML, invalid structure (including drop rows),
 *     unsupported schema, duplicate system in one source, or incomplete lowest
 *     layer
 *   - MSL-S002 — locked + outbound contradiction
 *   - MSL-S003 — unknown conflict policy (newest-wins removed pre-1.0)
 *   - MSL-S004 — system ≠ identity.external-id-scheme
 *   - MSL-S005 — unparseable cache.ttl
 *   - MSL-S007 — warning for a drop with no matching inherited row
 *   - MSL-S020 — multi-system local-write conflict on same attribute
 */

import { parse as parseYaml } from "@std/yaml";
import type { Diagnostic } from "../model/mod.ts";

/** Sync flow direction. */
export type Direction = "outbound" | "inbound" | "bidirectional";

/** Conflict-resolution policy. `newest-wins` is intentionally absent. */
export type ConflictPolicy = "manual" | "local-wins" | "remote-wins";

/** One mapping row: MarkSpec attribute ↔ external attribute. */
export interface AttributeMapping {
  readonly markspec: string;
  readonly external: string;
  readonly direction: Direction;
  /** When true, the local MarkSpec attribute is read-only — external owns it. */
  readonly locked: boolean;
}

/** A fully validated mapping for one external system. */
export interface Mapping {
  readonly schema: number;
  readonly system: string;
  readonly direction: Direction;
  readonly identity: { readonly externalIdScheme: string };
  readonly attributes: readonly AttributeMapping[];
  readonly conflict: { readonly default: ConflictPolicy };
  readonly cache: { readonly ttlMs: number };
  /**
   * Path of the most specific mapping file. Per-layer diagnostics such as
   * MSL-S007 point at the file that declares the affected layer.
   */
  readonly sourcePath: string;
  /** Paths of contributing files in order of increasing priority. */
  readonly sources: readonly string[];
}

type AttributeMappingRow = Omit<AttributeMapping, "direction"> & {
  readonly direction?: Direction;
  readonly drop?: false;
};

/** An attribute mapping with an optional direction, or a request to drop inherited rows. */
export type AttributeMappingLayer =
  | AttributeMappingRow
  | { readonly markspec: string; readonly drop: true };

/** One parsed mapping file with optional top-level overrides. */
export interface MappingLayer {
  readonly schema: number;
  readonly system: string;
  readonly direction?: Mapping["direction"];
  readonly identity?: Mapping["identity"];
  readonly attributes: readonly AttributeMappingLayer[];
  readonly conflict?: Partial<Mapping["conflict"]>;
  readonly cache?: Partial<Mapping["cache"]>;
  /** Path of the file that declares this layer. */
  readonly sourcePath: string;
}

/** Outcome of {@linkcode parseMappingLayer}. */
export interface ParseMappingLayerResult {
  readonly layer?: MappingLayer;
  readonly diagnostics: readonly Diagnostic[];
}

/** Outcome of {@linkcode parseMapping}. */
export interface ParseMappingResult {
  readonly mapping?: Mapping;
  readonly diagnostics: readonly Diagnostic[];
}

/** Outcome of {@linkcode mergeMappingLayers}. */
export interface MergeMappingLayersResult {
  readonly mappings: Mapping[];
  readonly diagnostics: readonly Diagnostic[];
  /** Systems omitted from mappings because of errors. */
  readonly failedSystems: readonly string[];
}

const SUPPORTED_SCHEMA = 1;
const DEFAULT_TTL_MS = 15 * 60 * 1000;
const ALLOWED_POLICIES: ReadonlySet<string> = new Set([
  "manual",
  "local-wins",
  "remote-wins",
]);

/** Parse and merge one standalone mapping file as its own layer. */
export function parseMapping(
  yaml: string,
  sourcePath: string,
): ParseMappingResult {
  const parsed = parseMappingLayer(yaml, sourcePath);
  if (!parsed.layer) return { diagnostics: parsed.diagnostics };
  const { mappings: [mapping], diagnostics } = mergeMappingLayers([
    [parsed.layer],
  ]);
  return mapping ? { mapping, diagnostics } : { diagnostics };
}

/**
 * Parse one mapping file and validate its field shapes. Required effective
 * fields and checks that depend on the merged values are handled after parsing.
 */
export function parseMappingLayer(
  yaml: string,
  sourcePath: string,
): ParseMappingLayerResult {
  let raw: unknown;
  try {
    raw = parseYaml(yaml);
  } catch (e) {
    return fail(
      "MSL-S001",
      `Malformed mapping.yaml: ${(e as Error).message}`,
      sourcePath,
    );
  }

  if (raw === null || raw === undefined) {
    return fail(
      "MSL-S001",
      "Mapping YAML is empty or null",
      sourcePath,
    );
  }

  if (!isRecord(raw)) {
    return fail("MSL-S001", "Mapping YAML must be an object", sourcePath);
  }

  const schema = raw.schema;
  if (typeof schema !== "number") {
    return fail("MSL-S001", "Missing or non-number `schema` field", sourcePath);
  }
  if (schema !== SUPPORTED_SCHEMA) {
    return fail(
      "MSL-S001",
      `Unsupported mapping schema: ${schema} (expected ${SUPPORTED_SCHEMA})`,
      sourcePath,
    );
  }

  const system = typeof raw.system === "string" ? raw.system : undefined;
  if (system === undefined) {
    return fail(
      "MSL-S001",
      "Missing or non-string `system` field",
      sourcePath,
    );
  }

  const direction = readDirection(raw.direction);
  if (raw.direction !== undefined && typeof raw.direction !== "string") {
    return fail(
      "MSL-S001",
      "Non-string `direction` field",
      sourcePath,
    );
  }
  if (typeof raw.direction === "string" && direction === undefined) {
    return fail(
      "MSL-S001",
      `Invalid top-level direction '${raw.direction}' (expected outbound/inbound/bidirectional)`,
      sourcePath,
    );
  }

  const identity = raw.identity;
  if (identity !== undefined && !isRecord(identity)) {
    return fail(
      "MSL-S001",
      "Non-object `identity` field",
      sourcePath,
    );
  }
  const scheme = identity?.["external-id-scheme"];
  if (identity !== undefined && typeof scheme !== "string") {
    return fail(
      "MSL-S001",
      "Missing identity.external-id-scheme",
      sourcePath,
    );
  }

  const conflict = raw.conflict;
  if (conflict !== undefined && !isRecord(conflict)) {
    return fail("MSL-S001", "Non-object `conflict` field", sourcePath);
  }
  const policy = conflict?.default;
  if (policy !== undefined && typeof policy !== "string") {
    return fail("MSL-S001", "Non-string conflict.default", sourcePath);
  }
  if (policy !== undefined && !ALLOWED_POLICIES.has(policy)) {
    return fail(
      "MSL-S003",
      `Unknown conflict policy '${policy}' (allowed: manual, local-wins, remote-wins; newest-wins removed pre-1.0)`,
      sourcePath,
    );
  }

  const cacheRaw = raw.cache;
  if (cacheRaw !== undefined && !isRecord(cacheRaw)) {
    return fail("MSL-S001", "Non-object `cache` field", sourcePath);
  }
  const ttlStr = cacheRaw?.ttl;
  if (ttlStr !== undefined && typeof ttlStr !== "string") {
    return fail("MSL-S001", "Non-string cache.ttl", sourcePath);
  }
  const ttlMs = ttlStr === undefined ? undefined : parseDurationMs(ttlStr);
  if (ttlMs === null) {
    return fail(
      "MSL-S005",
      `Unparseable cache.ttl '${ttlStr}' (expected: 15m, 1h, 7d etc.)`,
      sourcePath,
    );
  }

  const attrsRaw = raw.attributes === undefined ? [] : raw.attributes;
  if (!Array.isArray(attrsRaw)) {
    return fail("MSL-S001", "Non-array `attributes` field", sourcePath);
  }
  const attributes: AttributeMappingLayer[] = [];
  for (const a of attrsRaw) {
    if (
      !isRecord(a) || typeof a.markspec !== "string" ||
      (a.drop !== undefined && typeof a.drop !== "boolean")
    ) {
      return fail(
        "MSL-S001",
        "Each attribute row requires an object with a string 'markspec' and a boolean 'drop' when present",
        sourcePath,
      );
    }
    if (a.drop === true) {
      if (Object.keys(a).some((key) => key !== "markspec" && key !== "drop")) {
        return fail(
          "MSL-S001",
          `Drop row for '${a.markspec}' can contain only 'markspec' and 'drop'`,
          sourcePath,
        );
      }
      attributes.push({ markspec: a.markspec, drop: true });
      continue;
    }
    if (typeof a.external !== "string") {
      return fail(
        "MSL-S001",
        "Each attribute mapping requires a string 'external' field",
        sourcePath,
      );
    }
    if (
      (a.direction !== undefined && typeof a.direction !== "string") ||
      (a.locked !== undefined && typeof a.locked !== "boolean")
    ) {
      return fail(
        "MSL-S001",
        "Attribute mapping requires a string 'direction' and boolean 'locked' when present",
        sourcePath,
      );
    }
    attributes.push({
      markspec: a.markspec,
      external: a.external,
      direction: readDirection(a.direction),
      locked: a.locked === true,
    });
  }

  return {
    layer: {
      schema,
      system,
      direction,
      identity: typeof scheme === "string"
        ? { externalIdScheme: scheme }
        : undefined,
      attributes,
      conflict: conflict === undefined
        ? undefined
        : { default: policy as ConflictPolicy | undefined },
      cache: cacheRaw === undefined ? undefined : { ttlMs },
      sourcePath,
    },
    diagnostics: [],
  };
}

/**
 * Merge groups of mapping layers in order of increasing priority. Each group
 * contains files from one source, such as a profile tier or project folder.
 * A system with an error is omitted from the effective mappings.
 * With `deferIncomplete`, check contradictions in the directions and identity
 * determined by the supplied layers even when the lowest layer lacks a
 * direction or identity. Omit those mappings until a lower-priority source
 * can be loaded.
 */
export function mergeMappingLayers(
  groups: readonly (readonly MappingLayer[])[],
  { deferIncomplete = false }: { readonly deferIncomplete?: boolean } = {},
): MergeMappingLayersResult {
  const layersBySystem = new Map<string, MappingLayer[]>();
  const failedSystems = new Set<string>();
  const diagnostics: Diagnostic[] = [];
  for (const group of groups) {
    const seen = new Set<string>();
    for (const layer of group) {
      const { system, sourcePath } = layer;
      if (seen.has(system)) {
        diagnostics.push(mappingDiagnostic(
          "MSL-S001",
          `System '${system}' has more than one mapping in this source`,
          sourcePath,
        ));
        failedSystems.add(system);
        continue;
      }
      seen.add(system);
      const layers = layersBySystem.get(system);
      if (layers) layers.push(layer);
      else layersBySystem.set(system, [layer]);
    }
  }

  const mappings: Mapping[] = [];
  for (const [system, layers] of layersBySystem) {
    if (failedSystems.has(system)) continue;
    const lowest = layers[0];
    const deferred = deferIncomplete &&
      (lowest.direction === undefined || lowest.identity === undefined);
    const mostSpecific = layers[layers.length - 1];
    let { direction, identity } = lowest;
    let conflictDefault: ConflictPolicy | undefined;
    let ttlMs: number | undefined;
    const rowsByName = new Map<string, AttributeMappingRow[]>();
    for (const layer of layers) {
      direction = layer.direction ?? direction;
      identity = layer.identity ?? identity;
      conflictDefault = layer.conflict?.default ?? conflictDefault;
      ttlMs = layer.cache?.ttlMs ?? ttlMs;

      // Apply drops to inherited groups before adding this layer's groups.
      const layerRows = new Map<string, AttributeMappingRow[]>();
      for (const row of layer.attributes) {
        if (row.drop) {
          if (!rowsByName.delete(row.markspec) && !deferred) {
            diagnostics.push(unmatchedDrop(row.markspec, layer.sourcePath));
          }
          continue;
        }
        const rows = layerRows.get(row.markspec);
        if (rows) rows.push(row);
        else layerRows.set(row.markspec, [row]);
      }
      // Setting an existing name preserves its position. New names append.
      for (const [name, rows] of layerRows) {
        rowsByName.set(name, rows);
      }
    }

    const rows = [...rowsByName.values()].flat();
    if (deferred) {
      const { sourcePath } = mostSpecific;
      const diagnosticCount = diagnostics.length;
      const mismatch = identityMismatch(system, identity, sourcePath);
      if (mismatch) diagnostics.push(mismatch);
      for (const row of rows) {
        const contradiction = lockedOutbound(
          row,
          row.direction ?? direction,
          sourcePath,
        );
        if (contradiction) diagnostics.push(contradiction);
      }
      if (diagnostics.length > diagnosticCount) failedSystems.add(system);
      continue;
    }

    const result = finalizeMapping(
      {
        ...mostSpecific,
        direction,
        identity,
        conflict: { default: conflictDefault },
        cache: { ttlMs },
      },
      rows,
      layers.map((layer) => layer.sourcePath),
      lowest,
    );
    diagnostics.push(...result.diagnostics);
    if (result.mapping) mappings.push(result.mapping);
    else failedSystems.add(system);
  }
  return { mappings, diagnostics, failedSystems: [...failedSystems] };
}

function finalizeMapping(
  effective: Omit<MappingLayer, "attributes">,
  rows: readonly AttributeMappingRow[],
  sources: readonly string[],
  lowest: MappingLayer,
): ParseMappingResult {
  const { schema, system, sourcePath, direction, identity } = effective;
  if (direction === undefined || lowest.direction === undefined) {
    return fail(
      "MSL-S001",
      "The lowest mapping layer requires a 'direction' field",
      sourcePath,
    );
  }
  if (identity === undefined || lowest.identity === undefined) {
    return fail(
      "MSL-S001",
      "The lowest mapping layer requires an 'identity' field",
      sourcePath,
    );
  }
  const mismatch = identityMismatch(system, identity, sourcePath);
  if (mismatch) return { diagnostics: [mismatch] };

  const attributes: AttributeMapping[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const row of rows) {
    const rowDirection = row.direction ?? direction;
    const contradiction = lockedOutbound(row, rowDirection, sourcePath);
    if (contradiction) {
      diagnostics.push(contradiction);
      continue;
    }
    attributes.push({
      markspec: row.markspec,
      external: row.external,
      direction: rowDirection,
      locked: row.locked,
    });
  }
  if (diagnostics.length > 0) return { diagnostics };

  const mapping: Mapping = {
    schema,
    system,
    direction,
    identity,
    attributes,
    conflict: { default: effective.conflict?.default ?? "manual" },
    cache: { ttlMs: effective.cache?.ttlMs ?? DEFAULT_TTL_MS },
    sourcePath,
    sources,
  };
  return { mapping, diagnostics };
}

function identityMismatch(
  system: string,
  identity: MappingLayer["identity"],
  sourcePath: string,
): Diagnostic | undefined {
  if (identity === undefined || identity.externalIdScheme === system) return;
  return mappingDiagnostic(
    "MSL-S004",
    `system '${system}' does not match identity.external-id-scheme '${identity.externalIdScheme}'`,
    sourcePath,
  );
}

function lockedOutbound(
  row: AttributeMappingRow,
  direction: Direction | undefined,
  sourcePath: string,
): Diagnostic | undefined {
  if (!row.locked || direction !== "outbound") return;
  return mappingDiagnostic(
    "MSL-S002",
    `Attribute '${row.markspec}': locked: true contradicts direction: outbound`,
    sourcePath,
  );
}

function readDirection(value: unknown): Direction | undefined {
  if (
    value === "outbound" || value === "inbound" || value === "bidirectional"
  ) {
    return value;
  }
  return undefined;
}

/** Whether a YAML value is a plain mapping rather than a scalar or sequence. */
function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Cross-system validation: at most one system writes locally per attribute.
 * "Writes locally" = direction is `inbound` or `bidirectional`. Multiple
 * outbound writers on the same attribute are allowed (all push the same
 * local value). Multiple rows in one system count as one local writer.
 */
export function validateMappings(mappings: readonly Mapping[]): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const writersByAttr = new Map<string, Set<string>>();
  for (const m of mappings) {
    for (const a of m.attributes) {
      const writesLocally = a.direction === "inbound" ||
        a.direction === "bidirectional";
      if (!writesLocally) continue;
      const systems = writersByAttr.get(a.markspec) ?? new Set<string>();
      systems.add(m.system);
      writersByAttr.set(a.markspec, systems);
    }
  }
  for (const [attr, systems] of writersByAttr) {
    if (systems.size > 1) {
      diagnostics.push({
        code: "MSL-S020",
        severity: "error",
        message:
          `Multi-system local-write conflict on attribute '${attr}': systems ${
            [...systems].join(", ")
          } all write locally. At most one system may write any attribute locally.`,
        location: undefined,
      });
    }
  }
  return diagnostics;
}

/** Build a single-diagnostic failure result with file-level location. */
function fail(
  code: string,
  message: string,
  sourcePath: string,
): { diagnostics: readonly Diagnostic[] } {
  return {
    diagnostics: [mappingDiagnostic(code, message, sourcePath)],
  };
}

function unmatchedDrop(markspec: string, sourcePath: string): Diagnostic {
  return mappingDiagnostic(
    "MSL-S007",
    `No inherited mapping row for '${markspec}' to drop`,
    sourcePath,
    "warning",
  );
}

function mappingDiagnostic(
  code: string,
  message: string,
  sourcePath: string,
  severity: "error" | "warning" = "error",
): Diagnostic {
  return {
    code,
    severity,
    message,
    location: { file: sourcePath, line: 1, column: 1 },
  };
}

/** Parse a duration suffix string (15m, 1h, 7d, 500ms) → milliseconds. */
function parseDurationMs(s: string): number | null {
  const m = s.match(/^(\d+)(ms|s|m|h|d)$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  switch (m[2]) {
    case "ms":
      return n;
    case "s":
      return n * 1000;
    case "m":
      return n * 60 * 1000;
    case "h":
      return n * 60 * 60 * 1000;
    case "d":
      return n * 24 * 60 * 60 * 1000;
    default:
      return null;
  }
}
