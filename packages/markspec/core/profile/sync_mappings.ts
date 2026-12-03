import type { ReadFile } from "../config/mod.ts";
import { collectSyncAttributeNames } from "../model/attribute_names.ts";
import type { Diagnostic, EffectiveProfile } from "../model/mod.ts";
import { type MappingLayer, parseMappingLayer } from "../sync/mapping.ts";
import { type RealPath, resolvedPathIsContained } from "../util/paths.ts";

/** Profile mapping layers and diagnostics collected while loading them. */
export interface LoadProfileSyncMappingsResult {
  /** One group per tier that delivers mappings, in parent-first order. */
  readonly groups: readonly (readonly MappingLayer[])[];
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Read profile mappings for `mergeMappingLayers`. With `realPath` supplied,
 * verify that the resolved mapping is inside the resolved profile package
 * before reading it. Check all rows against the effective profile. Successful
 * parses contribute layers even when a row has an undeclared attribute.
 */
export async function loadProfileSyncMappings(
  profile: EffectiveProfile,
  readFile: ReadFile,
  realPath?: RealPath,
): Promise<LoadProfileSyncMappingsResult> {
  const groups = new Map<string, MappingLayer[]>();
  const diagnostics: Diagnostic[] = [];
  const knownAttributes = collectSyncAttributeNames(profile);
  for (const mapping of profile.sync) {
    const { profileId, profileVersion, baseDir, absPath, path } = mapping;
    const tier = JSON.stringify([profileId, profileVersion, baseDir]);
    let layers = groups.get(tier);
    if (!layers) {
      layers = [];
      groups.set(tier, layers);
    }

    const origin = `${profileId}@${profileVersion}`;
    const location = { file: absPath, line: 1, column: 1 };
    const label = `sync mapping '${path}' declared by ${origin}`;
    let canRead = true;
    if (realPath) {
      const realBase = await realPath(baseDir).catch(() => undefined);
      if (realBase === undefined) {
        diagnostics.push({
          code: "PROFILE-SYNC-005",
          severity: "error",
          message: `${label} could not be read because the profile package ` +
            "root could not be resolved",
          location,
        });
        continue;
      }
      const realTarget = await realPath(absPath).catch(() => undefined);
      if (
        realTarget !== undefined &&
        !resolvedPathIsContained(realBase, realTarget)
      ) {
        diagnostics.push({
          code: "PROFILE-SYNC-005",
          severity: "error",
          message: `${label} resolves outside the profile package ` +
            "(symlink escape) and was not read",
          location,
        });
        continue;
      }
      canRead = realTarget !== undefined;
    }
    const content = canRead ? await readFile(absPath) : undefined;
    if (content === undefined) {
      diagnostics.push({
        code: "PROFILE-SYNC-001",
        severity: "error",
        message: `${label} is missing from the profile package`,
        location,
      });
      continue;
    }
    const parsed = parseMappingLayer(content, absPath);
    diagnostics.push(...parsed.diagnostics);
    if (!parsed.layer) continue;

    for (const row of parsed.layer.attributes) {
      if (knownAttributes.has(row.markspec)) continue;
      const attribute = `undeclared MarkSpec attribute '${row.markspec}'`;
      diagnostics.push({
        code: "MSL-S006",
        severity: "error",
        message: row.drop
          ? `${label} drops ${attribute}`
          : `${label} maps ${attribute} to external field '${row.external}'`,
        location,
      });
    }
    layers.push(parsed.layer);
  }
  return { groups: [...groups.values()], diagnostics };
}
