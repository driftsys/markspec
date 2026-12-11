import { normalize } from "@std/path";
import type { ReadFile } from "../config/mod.ts";
import { collectSyncAttributeNames } from "../model/attribute_names.ts";
import type {
  DeliveredSyncMapping,
  Diagnostic,
  EffectiveProfile,
} from "../model/mod.ts";
import {
  type MappingLayer,
  parseMappingLayer,
  type ParseMappingLayerResult,
} from "../sync/mapping.ts";
import { type RealPath, resolvedPathIsContained } from "../util/paths.ts";

/** Profile mapping layers and diagnostics collected while loading them. */
export interface LoadProfileSyncMappingsResult {
  /** One group per tier that delivers mappings, in parent-first order. */
  readonly groups: readonly (readonly MappingLayer[])[];
  readonly diagnostics: readonly Diagnostic[];
  /** Path (after `normalize`) of the file each returned layer was read from. */
  readonly layerFiles: ReadonlyMap<MappingLayer, string>;
  /** Paths (after `normalize`) of the files that reported `MSL-S006`. */
  readonly undeclaredFiles: ReadonlySet<string>;
}

/**
 * Read profile mappings for `mergeMappingLayers`. With `realPath` supplied,
 * verify that the resolved mapping is inside the resolved profile package
 * before reading it. Check all rows against the effective profile. Successful
 * parses contribute layers even when a row has an undeclared attribute.
 * A missing target and other resolution failures report distinct messages.
 * `sourceLabel` controls the source recorded on layers and diagnostics.
 * File access always uses the declared absolute path. `alreadyParsed` holds
 * the results for files that the project folder layers already read, keyed by
 * absolute path after `normalize` (no symlink resolution). A mapping found there is not read or parsed again,
 * and its read and parse diagnostics are not reported a second time; its layer
 * is reused with this profile's source path.
 */
export async function loadProfileSyncMappings(
  profile: EffectiveProfile,
  readFile: ReadFile,
  realPath?: RealPath,
  sourceLabel: (mapping: DeliveredSyncMapping) => string = (mapping) =>
    mapping.absPath,
  alreadyParsed: ReadonlyMap<string, ParseMappingLayerResult> = new Map(),
): Promise<LoadProfileSyncMappingsResult> {
  const groups = new Map<string, MappingLayer[]>();
  const diagnostics: Diagnostic[] = [];
  const layerFiles = new Map<MappingLayer, string>();
  const undeclaredFiles = new Set<string>();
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
    const source = sourceLabel(mapping);
    const location = { file: source, line: 1, column: 1 };
    const label = `sync mapping '${path}' declared by ${origin}`;
    const diagnoseUndeclaredRows = (layer: MappingLayer) => {
      for (const row of layer.attributes) {
        if (knownAttributes.has(row.markspec)) continue;
        undeclaredFiles.add(normalize(absPath));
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
    };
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
      let realTarget: string;
      try {
        realTarget = await realPath(absPath);
      } catch (error) {
        const missing = error instanceof Error &&
          (error.name === "NotFound" ||
            ("code" in error && error.code === "ENOENT"));
        diagnostics.push({
          code: "PROFILE-SYNC-001",
          severity: "error",
          message: missing
            ? `${label} is missing from the profile package`
            : `${label} could not be resolved: ${error}`,
          location,
        });
        continue;
      }
      if (!resolvedPathIsContained(realBase, realTarget)) {
        diagnostics.push({
          code: "PROFILE-SYNC-005",
          severity: "error",
          message: `${label} resolves outside the profile package ` +
            "(symlink escape) and was not read",
          location,
        });
        continue;
      }
    }
    const shared = alreadyParsed.get(normalize(absPath));
    if (shared) {
      if (shared.layer) {
        diagnoseUndeclaredRows(shared.layer);
        const reused = { ...shared.layer, sourcePath: source };
        layerFiles.set(reused, normalize(absPath));
        layers.push(reused);
      }
      continue;
    }
    const content = await readFile(absPath);
    if (content === undefined) {
      diagnostics.push({
        code: "PROFILE-SYNC-001",
        severity: "error",
        message: `${label} is missing from the profile package`,
        location,
      });
      continue;
    }
    const parsed = parseMappingLayer(content, source);
    diagnostics.push(...parsed.diagnostics);
    if (!parsed.layer) continue;

    diagnoseUndeclaredRows(parsed.layer);
    layerFiles.set(parsed.layer, normalize(absPath));
    layers.push(parsed.layer);
  }
  return {
    groups: [...groups.values()],
    diagnostics,
    layerFiles,
    undeclaredFiles,
  };
}
