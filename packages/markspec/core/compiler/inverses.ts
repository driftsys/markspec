/**
 * @module compiler/inverses
 *
 * Inverse attribute generation — walks forward link attributes that carry
 * an `inverse:` declaration and emits synthetic back-link values on target
 * entries.
 */

import type {
  Diagnostic,
  EffectiveProfile,
  Entry,
  InverseDecl,
  Link,
} from "../model/mod.ts";
import { ATTR_TO_LINK_KIND } from "./constants.ts";
import { parseTraceValue } from "../refs/split.ts";

/** Result of inverse generation. */
export interface GenerateInversesResult {
  readonly entries: readonly Entry[];
  readonly links: readonly Link[];
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Collected inverse declaration: the attribute name that carries forward
 * links, the inverse target attribute name, the category filter, and the
 * scope (type name or `null` for universal/shape scopes).
 */
interface InverseSpec {
  readonly attrName: string;
  readonly inverse: InverseDecl;
  /** Type scope this declaration belongs to, or `null` for universal/shape. */
  readonly sourceType: string | null;
}

/**
 * Generate inverse (back-link) attributes from forward link declarations.
 *
 * Reads `typedAttributes` on authored entries with an Id and follows values
 * whose profile declarations define an inverse. Resolves targets by ULID,
 * then by display ID. Each generated inverse value is the source entry's ULID.
 */
export function generateInverses(
  entries: readonly Entry[],
  profile: EffectiveProfile,
): GenerateInversesResult {
  if (entries.length === 0) {
    return { entries: [], links: [], diagnostics: [] };
  }

  // Step 1: Collect all inverse declarations from the profile
  const inverseSpecs = collectInverseSpecs(profile);
  if (inverseSpecs.length === 0) {
    return { entries: [...entries], links: [], diagnostics: [] };
  }

  // Step 2: Index entries by ULID and display ID.
  const byId = new Map<string, Entry>();
  const byDisplayId = new Map<string, Entry>();
  for (const e of entries) {
    if (e.id !== undefined && !byId.has(e.id)) {
      byId.set(e.id, e);
    }
    if (!byDisplayId.has(e.displayId)) {
      byDisplayId.set(e.displayId, e);
    }
  }

  const resolveTarget = (value: string): Entry | undefined =>
    byId.get(value) ?? byDisplayId.get(value);

  // Step 3–5: Walk entries, accumulate back-links
  // Map: targetId → Map<inverseAttrName, Set<sourceId>>
  const generated = new Map<string, Map<string, Set<string>>>();
  /** Keys of the generated edges already emitted. */
  const edgeKeys = new Set<string>();

  // Parallel list of raw generated-edge data for Link emission.
  const generatedEdges: Array<{
    targetUlid: string;
    sourceUlid: string;
    attrName: string;
    locator?: string;
  }> = [];

  for (const source of entries) {
    if (source.shape !== "Authored" || source.id === undefined) continue;

    const applicableSpecs = resolveApplicableSpecs(
      inverseSpecs,
      source.type,
    );

    for (const spec of applicableSpecs) {
      const forwardValues = source.typedAttributes.get(spec.attrName);
      if (!forwardValues) continue;

      for (const forwardValue of forwardValues) {
        // Split off the locator, resolve the target part, and keep the locator for the link.
        const { target: targetValue, locator } = parseTraceValue(forwardValue);
        const target = resolveTarget(targetValue);
        if (target?.id === undefined || target.type !== spec.inverse.category) {
          continue;
        }
        const targetId = target.id;

        let targetMap = generated.get(targetId);
        if (!targetMap) {
          targetMap = new Map();
          generated.set(targetId, targetMap);
        }
        let idSet = targetMap.get(spec.inverse.name);
        if (!idSet) {
          idSet = new Set();
          targetMap.set(spec.inverse.name, idSet);
        }
        idSet.add(source.id!);
        // One generated edge per (target, inverse, source, locator): two
        // locators from one source keep two edges.
        const edgeKey =
          `${targetId}\u0000${spec.inverse.name}\u0000${source.id}\u0000${
            locator === undefined ? "-" : `+${locator}`
          }`;
        const wasNew = !edgeKeys.has(edgeKey);
        edgeKeys.add(edgeKey);
        if (wasNew) {
          generatedEdges.push({
            targetUlid: targetId,
            sourceUlid: source.id!,
            attrName: spec.attrName,
            ...(locator !== undefined ? { locator } : {}),
          });
        }
      }
    }
  }

  // Step 6–7: Merge generated values into entries, emit diagnostics
  const diagnostics: Diagnostic[] = [];
  const result: Entry[] = [];

  for (const e of entries) {
    const targetInverses = e.id ? generated.get(e.id) : undefined;
    if (!targetInverses) {
      result.push(e);
      continue;
    }

    const newAttrs = new Map<string, readonly string[]>(
      e.typedAttributes,
    );
    let changed = false;

    for (const [inverseName, generatedIds] of targetInverses) {
      const generatedArr = [...generatedIds];
      const authored = e.typedAttributes.get(inverseName);

      if (authored && authored.length > 0) {
        const authoredIds = new Set(
          authored.map((value) => resolveTarget(value)?.id ?? value),
        );
        const match = authoredIds.size === generatedIds.size &&
          generatedArr.every((id) => authoredIds.has(id));

        if (!match) {
          diagnostics.push({
            code: "MSL-L005",
            severity: "warning",
            message:
              `authored "${inverseName}" on ${e.displayId} differs from generated inverse values`,
            location: e.location,
          });
          const missingIds = generatedArr.filter((id) => !authoredIds.has(id));
          const union = new Set([...authored, ...missingIds]);
          newAttrs.set(inverseName, [...union]);
          changed = true;
        }
        // If match, keep as-is
      } else {
        newAttrs.set(inverseName, generatedArr);
        changed = true;
      }
    }

    if (changed) {
      result.push({ ...e, typedAttributes: newAttrs });
    } else {
      result.push(e);
    }
  }

  // Resolve generated edges to displayId-based Link objects.
  const links: Link[] = [];
  for (
    const { targetUlid, sourceUlid, attrName, locator } of generatedEdges
  ) {
    const kind = ATTR_TO_LINK_KIND[attrName];
    if (!kind) continue;
    const target = byId.get(targetUlid);
    const source = byId.get(sourceUlid);
    if (!target || !source) continue;
    links.push({
      from: target.displayId,
      to: source.displayId,
      kind,
      location: source.location,
      origin: "generated",
      ...(locator !== undefined ? { locator } : {}),
    });
  }

  return { entries: result, links, diagnostics };
}

/** Collect all inverse-bearing attribute declarations from the profile. */
function collectInverseSpecs(profile: EffectiveProfile): InverseSpec[] {
  const specs: InverseSpec[] = [];

  // Universal scope
  for (const [, entry] of profile.attributes) {
    if (entry.value.inverse) {
      specs.push({
        attrName: entry.value.name,
        inverse: entry.value.inverse,
        sourceType: null,
      });
    }
  }

  // Type scopes
  for (const [typeName, typeEntry] of profile.types) {
    for (const [, attrEntry] of typeEntry.value.attributes) {
      if (attrEntry.value.inverse) {
        specs.push({
          attrName: attrEntry.value.name,
          inverse: attrEntry.value.inverse,
          sourceType: typeName,
        });
      }
    }
  }

  return specs;
}

/** Filter specs applicable to a source entry's type. */
function resolveApplicableSpecs(
  specs: readonly InverseSpec[],
  sourceType: string | undefined,
): readonly InverseSpec[] {
  return specs.filter((s) =>
    s.sourceType === null || s.sourceType === sourceType
  );
}
