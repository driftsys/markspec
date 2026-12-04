/**
 * @module core/defaults
 *
 * Validate default declarations at their source and resolve effective entry
 * attributes before validation and graph construction.
 */

import { isAbsolute, relative, resolve } from "@std/path";
import {
  type AttrDecl,
  type Attribute,
  attributeSpec,
  CORE_KINDS,
  CORE_RELATION_KEYS,
  CORE_TYPE_SCOPED_ATTRS,
  type Diagnostic,
  type EffectiveProfile,
  type Entry,
  type InheritedAttribute,
  type InheritedSource,
  isCorpusEntry,
  isUpstreamEntry,
  LIST_VALUE_TYPES,
  type ProvenancedMapEntry,
  type TraceRule,
  URI_SCHEME_RE,
} from "../model/mod.ts";
import { parseTraceValue, traceTarget } from "../refs/split.ts";
import { effectiveScope } from "../validator/attributes.ts";
import {
  defaultLabelVocabulary,
  disciplineDefaultKey,
  forbiddenDefaultKeys,
} from "../model/default_attributes.ts";
import { normalizeListValues } from "../validator/normalize.ts";
import { matchesAnyTarget } from "../validator/traceability.ts";
import { traceTargetTypeMismatch } from "../validator/trace_types.ts";
import { classifyEntry } from "../validator/types.ts";
import type { DefaultAttributeValues } from "../util/default_attributes.ts";
import { validateDefaultValues } from "../util/value_types.ts";

export type { InheritedAttribute, InheritedSource } from "../model/mod.ts";

/** An authored or inherited attribute value ready for display. */
export interface EffectiveAttributeRow extends Attribute {
  /** Source of an inherited value. Absent for authored values. */
  readonly inherited?: InheritedSource;
}

/**
 * Return authored rows in source order, followed by inherited rows with their
 * sources. If the appended rows do not match, keep all raw rows as authored
 * and include only inherited Discipline, which is stored separately.
 */
export function effectiveAttributeRows(
  entry: Entry,
): readonly EffectiveAttributeRow[] {
  if (!entry.inheritedAttributes?.length) return entry.rawAttributes;

  const { rawAttributes } = entry;
  const inheritedRows = entry.inheritedAttributes.flatMap(
    ({ key, values, source }) =>
      values.map((value) => ({ key, value, inherited: source })),
  );
  const appendedRows = inheritedRows.filter(({ key }) => key !== "Discipline");
  const authoredCount = rawAttributes.length - appendedRows.length;
  const tailMatches = authoredCount >= 0 &&
    appendedRows.every(({ key, value }, index) => {
      const raw = rawAttributes[authoredCount + index];
      return raw.key === key && raw.value === value;
    });
  if (!tailMatches) {
    return [
      ...rawAttributes,
      ...inheritedRows.filter(({ key }) => key === "Discipline"),
    ];
  }
  return [...rawAttributes.slice(0, authoredCount), ...inheritedRows];
}

/** Return the source label, with the front-matter file path when requested. */
export function formatInheritedSource(
  source: InheritedSource,
  includeFrontMatterFile = false,
): string {
  switch (source.kind) {
    case "config":
      return ".markspec.yaml";
    case "front-matter":
      return includeFrontMatterFile
        ? source.file ?? "front matter"
        : "front matter";
    case "profile":
      return source.profile ? `profile ${source.profile}` : "profile";
  }
}

/** Project and document defaults available during entry resolution. */
export interface DefaultAttributeSources {
  /**
   * Root for relative provenance paths. When omitted, provenance paths are
   * relative to the working directory.
   */
  readonly projectRoot?: string;
  /** Base for relative source paths when the caller uses its working directory. */
  readonly sourceDirectory?: string;
  /** Defaults from the project's `.markspec.yaml` and the path to that file. */
  readonly project?: {
    readonly file: string;
    readonly values: DefaultAttributeValues;
  };
  /** Front-matter defaults per file, with document labels folded in. */
  readonly documents?: ReadonlyMap<string, DefaultAttributeValues>;
}

/** Trace target resolution options for {@linkcode applyDefaultAttributes}. */
export interface DefaultAttributeOptions {
  /** Upstreams to name when a default trace target does not resolve. */
  readonly declaredUpstreamIds?: readonly string[];
  /** Set to false when the entries cover only part of the project. */
  readonly projectWide?: boolean;
}

interface Scope {
  readonly attributes: ReadonlyMap<string, AttrDecl>;
  readonly allocation?: TraceRule;
}

interface DefaultCandidate {
  readonly attribute: InheritedAttribute;
  readonly allocations?: ReadonlyMap<Scope, readonly string[]>;
}

const ALLOCATION = "Allocated-to";

function coreDefaultDeclaration(key: string): AttrDecl | undefined {
  const spec = attributeSpec(key);
  if (!spec || !spec.shapes.includes("Authored")) return undefined;
  const list = LIST_VALUE_TYPES.has(spec.type) || spec.type === "external-id";
  return {
    name: key,
    type: spec.type,
    required: false,
    cardinality: { lower: 0, upper: list ? Infinity : 1 },
    values: spec.enumValues,
  };
}

function declaration(scope: Scope, key: string): AttrDecl | undefined {
  if (key === ALLOCATION && scope.allocation === undefined) return undefined;
  return scope.attributes.get(key) ?? coreDefaultDeclaration(key);
}

/**
 * Apply validated defaults to local authored entries. The input entries and
 * the arrays that identify authored trailer lines remain unchanged.
 * Discipline candidates are keyed by source position for validation and
 * classification.
 */
export function applyDefaultAttributes(
  entries: readonly Entry[],
  profile: EffectiveProfile | null,
  sources: DefaultAttributeSources,
  opts: DefaultAttributeOptions = {},
): {
  entries: Entry[];
  diagnostics: Diagnostic[];
  disciplineDefaults: ReadonlyMap<string, InheritedAttribute>;
} {
  const disciplineDefaults = new Map<string, InheritedAttribute>();
  const diagnostics: Diagnostic[] = [];
  const hasDefaults = (attributes: EffectiveProfile["attributes"]) =>
    [...attributes.values()].some(({ value }) => value.default !== undefined);
  if (
    !sources.project?.values.size &&
    ![...sources.documents?.values() ?? []].some((values) => values.size > 0) &&
    (!profile ||
      (!hasDefaults(profile.attributes) &&
        ![...profile.types.values()].some(({ value }) =>
          hasDefaults(value.attributes)
        )))
  ) {
    return { entries: entries.slice(), diagnostics, disciplineDefaults };
  }

  const declarations = new Map<string | undefined, Scope>();
  declarations.set(undefined, {
    attributes: profile ? effectiveScope({}, profile).attributes : new Map(),
  });
  const forbidden = forbiddenDefaultKeys(profile);
  if (profile) {
    for (const [type, { value }] of profile.types) {
      const attributes = effectiveScope({ type }, profile).attributes;
      declarations.set(type, {
        attributes,
        allocation: value.traceability.get(ALLOCATION)?.value,
      });
    }
  }
  const allScopes = [...declarations.values()];
  const universalScope = declarations.get(undefined)!;
  const documentScopes = new Map<string, Set<Scope>>();
  const types = new Map<Entry, string | undefined>();
  const byDisplayId = new Map<string, Entry>();
  const byId = new Map<string, Entry>();
  for (const entry of entries) {
    const type = profile && !isUpstreamEntry(entry)
      ? classifyEntry(entry, profile).type ?? entry.type
      : entry.type;
    types.set(entry, type);
    const file = entry.location.file;
    if (
      entry.shape === "Authored" && !isCorpusEntry(entry) &&
      sources.documents?.has(file)
    ) {
      const scopes = documentScopes.get(file) ?? new Set<Scope>();
      scopes.add(declarations.get(type) ?? universalScope);
      documentScopes.set(file, scopes);
    }
    const target = type === entry.type ? entry : { ...entry, type };
    if (!byDisplayId.has(entry.displayId)) {
      byDisplayId.set(entry.displayId, target);
    }
    if (entry.id && !byId.has(entry.id)) byId.set(entry.id, target);
  }

  const labels = defaultLabelVocabulary(profile);

  function validateSource(
    key: string,
    values: readonly string[],
    source: InheritedSource,
    scopes: readonly Scope[],
    yamlList = false,
  ): DefaultCandidate | undefined {
    function report(
      code: string,
      detail: string,
      severity: Diagnostic["severity"] = "error",
    ) {
      diagnostics.push({
        code,
        severity,
        message: `default '${key}': ${detail}`,
        location: {
          file: source.file ?? source.profile ?? "<profile>",
          line: 1,
          column: 1,
        },
      });
      return undefined;
    }

    const core = attributeSpec(key);
    if (forbidden.has(key)) {
      return report("MSL-A060", "this attribute cannot have a default");
    }
    const declared = scopes.some((scope) => scope.attributes.has(key)) ||
      core !== undefined || CORE_RELATION_KEYS.has(key) ||
      CORE_TYPE_SCOPED_ATTRS.has(key);
    if (!declared) return report("MSL-A061", "the attribute is not declared");

    const applicable = scopes.filter((scope) =>
      declaration(scope, key) !== undefined
    );
    if (applicable.length === 0) {
      return profile
        ? report("MSL-A064", "the default applies to no type", "warning")
        : undefined;
    }
    const coreDecl = coreDefaultDeclaration(key);
    const constraints = new Set(
      applicable.map((scope) => scope.attributes.get(key)),
    );
    constraints.add(coreDecl);
    if (
      yamlList &&
      [...constraints].some((decl) =>
        decl !== undefined && decl.cardinality.upper <= 1
      )
    ) {
      return report(
        "MSL-A062",
        "a single-value attribute requires a scalar default",
      );
    }
    if (values.length === 0) return undefined;
    for (const decl of key === ALLOCATION ? [coreDecl] : constraints) {
      if (!decl) continue;
      const detail = validateDefaultValues(values, decl);
      if (detail !== null) return report("MSL-A062", detail);
    }

    if (key === "Discipline") {
      const kind = values[0].trim();
      if (!CORE_KINDS.has(kind) && !profile?.kinds.has(kind)) {
        return report("MSL-A062", `'${kind}' is not a known discipline kind`);
      }
      values = [kind];
    }
    if (key === "Labels" && labels.size > 0) {
      const unknown = values.find((value) => !labels.has(value));
      if (unknown !== undefined) {
        return report(
          "MSL-A063",
          `label '${unknown}' is not declared in the profile`,
          "warning",
        );
      }
    }
    const file = source.file === undefined
      ? undefined
      : provenancePath(source.file, source.kind);
    const inheritedSource: InheritedSource = {
      kind: source.kind,
      ...(source.profile === undefined ? {} : { profile: source.profile }),
      ...(file === undefined ? {} : { file }),
    };
    if (key === ALLOCATION) {
      const candidates = new Map<
        Scope,
        { value: string; unresolved: boolean }[]
      >();
      for (const value of values) {
        const { target: id, locator } = parseTraceValue(value);
        if (locator !== undefined) {
          return report("MSL-A062", "an allocation cannot have a locator");
        }
        const target = byId.get(id) ?? byDisplayId.get(id);
        const unresolved = target === undefined && !URI_SCHEME_RE.test(id);
        if (unresolved && opts.projectWide !== false) {
          const upstreams = opts.declaredUpstreamIds ?? [];
          return upstreams.length > 0
            ? report(
              "MSL-T014",
              `target '${id}' not found in project or upstreams: ${
                upstreams.join(", ")
              }`,
              "warning",
            )
            : report(
              "MSL-L006",
              `target '${id}' does not resolve to any entry`,
              "warning",
            );
        }
        const mismatch = target &&
          traceTargetTypeMismatch(key, target, profile ?? undefined);
        if (mismatch) return report("MSL-R083", `target '${id}' ${mismatch}`);
        const matchingScopes = target && !isUpstreamEntry(target)
          ? applicable.filter(({ allocation }) =>
            allocation && matchesAnyTarget(target, allocation.target)
          )
          : applicable;
        if (matchingScopes.length === 0) {
          return report(
            "MSL-R083",
            `target '${id}' is not accepted by any applicable allocation rule`,
          );
        }
        for (const scope of matchingScopes) {
          const targets = candidates.get(scope) ?? [];
          targets.push({ value, unresolved });
          candidates.set(scope, targets);
        }
      }
      const allocations = new Map<Scope, readonly string[]>();
      for (const [scope, targets] of candidates) {
        const known = targets.filter((target) => !target.unresolved)
          .map(({ value }) => value);
        const decl = scope.attributes.get(key);
        const detail = decl && validateDefaultValues(known, decl);
        if (detail) return report("MSL-A062", detail);

        const upper = scope.allocation?.cardinality?.upper ?? Infinity;
        if (known.length > upper) {
          return report(
            "MSL-A062",
            `has ${known.length} targets but max is ${upper}`,
          );
        }
        // A partial check cannot classify missing targets. Use them only
        // provisionally, with any capacity left by targets that are known.
        let remaining = Math.min(upper, decl?.cardinality.upper ?? Infinity) -
          known.length;
        const eligible = targets.flatMap(({ value, unresolved }) => {
          if (!unresolved) return [value];
          if (
            remaining <= 0 || (decl && validateDefaultValues([value], decl))
          ) {
            return [];
          }
          remaining--;
          return [value];
        });
        if (eligible.length > 0) allocations.set(scope, eligible);
      }
      return {
        attribute: { key, values, source: inheritedSource },
        allocations,
      };
    }
    return { attribute: { key, values, source: inheritedSource } };
  }

  function provenancePath(
    file: string,
    kind: InheritedSource["kind"],
  ): string | undefined {
    const root = sources.projectRoot ?? ".";
    const sourceBase = sources.sourceDirectory ?? root;
    const path = relative(root, resolve(sourceBase, file)).replaceAll(
      "\\",
      "/",
    );
    if (isAbsolute(path)) return undefined;
    // External profiles are identified by their tier. Cache paths are local
    // to the machine and do not belong in serialized provenance.
    if (
      kind === "profile" &&
      (file.startsWith("<bundled:") || path === ".." ||
        path.startsWith("../"))
    ) {
      return undefined;
    }
    return path;
  }

  function prepare(
    values: DefaultAttributeValues,
    source: InheritedSource,
    fileScopes: readonly Scope[] = [],
  ) {
    const defaults = new Map<string, DefaultCandidate>();
    for (const [key, valuesForKey] of values) {
      // Prefer the declarations in the document. An unused default still
      // needs checking against the profile's declarations.
      const scopes = fileScopes.some((scope) => declaration(scope, key))
        ? fileScopes
        : allScopes;
      const scalar = typeof valuesForKey === "string";
      const candidate = validateSource(
        key,
        scalar ? [valuesForKey] : valuesForKey,
        source,
        scopes,
        !scalar,
      );
      if (candidate) defaults.set(key, candidate);
    }
    return defaults;
  }

  const project = sources.project && prepare(
    sources.project.values,
    { kind: "config", file: sources.project.file },
  );
  const documents = new Map<string, ReadonlyMap<string, DefaultCandidate>>();
  for (const [file, values] of sources.documents ?? []) {
    documents.set(
      file,
      prepare(values, { kind: "front-matter", file }, [
        ...documentScopes.get(file) ?? [],
      ]),
    );
  }

  function validateProfileDefault(
    key: string,
    { value, origin }: ProvenancedMapEntry<AttrDecl>,
    scopes: readonly Scope[],
  ): DefaultCandidate | undefined {
    if (value.default === undefined) return undefined;
    // The profile merge already reports unknown default labels.
    if (
      key === "Labels" && labels.size > 0 &&
      value.default.some((label) => !labels.has(label))
    ) return undefined;
    const tier = value.defaultOrigin ?? origin;
    const file = profile?.sourcePaths?.get(tier);
    return validateSource(
      key,
      value.default,
      {
        kind: "profile",
        profile: tier,
        ...(file === undefined ? {} : { file }),
      },
      scopes,
    );
  }

  const typeDefaults = new Map<string, Map<string, DefaultCandidate>>();
  for (const [type, scope] of declarations) {
    if (type === undefined) continue;
    const defaults = new Map<string, DefaultCandidate>();
    for (
      const [key, attribute] of profile?.types.get(type)?.value.attributes ?? []
    ) {
      const candidate = validateProfileDefault(key, attribute, [scope]);
      if (candidate) defaults.set(key, candidate);
    }
    typeDefaults.set(type, defaults);
  }

  const profileDefaults = new Map<string, DefaultCandidate>();
  for (const [key, attribute] of profile?.attributes ?? []) {
    if (attribute.value.default === undefined) continue;
    const scopes = [...declarations].flatMap(([type, scope]) =>
      type !== undefined && typeDefaults.get(type)?.has(key) ? [] : [scope]
    );
    const candidate = validateProfileDefault(key, attribute, scopes);
    if (candidate) profileDefaults.set(key, candidate);
  }
  for (const [type, defaults] of typeDefaults) {
    typeDefaults.set(type, new Map([...profileDefaults, ...defaults]));
  }

  return {
    entries: entries.map((entry) => {
      if (isCorpusEntry(entry) || entry.shape !== "Authored") return entry;
      const type = types.get(entry);
      const layers = [
        (type === undefined ? undefined : typeDefaults.get(type)) ??
          profileDefaults,
        project,
        documents.get(entry.location.file),
      ];
      if (!layers.some((layer) => layer && layer.size > 0)) return entry;

      const scope = declarations.get(type) ?? universalScope;
      const own = profile
        ? normalizeListValues({ ...entry, type }, profile).typedAttributes
        : entry.typedAttributes;
      return inherit(entry, own, scope, layers, disciplineDefaults);
    }),
    diagnostics,
    disciplineDefaults,
  };
}

function inherit(
  entry: Entry,
  own: Entry["typedAttributes"],
  scope: Scope,
  layers: readonly (ReadonlyMap<string, DefaultCandidate> | undefined)[],
  disciplineDefaults: Map<string, InheritedAttribute>,
): Entry {
  const keys = new Set(
    layers.flatMap((layer) => layer ? [...layer.keys()] : []),
  );
  const inheritedAttributes: InheritedAttribute[] = [];
  const rawAttributes = [...entry.rawAttributes];
  const typedAttributes = new Map(entry.typedAttributes);
  let mergedValues = false;
  for (const key of keys) {
    const decl = declaration(scope, key);
    if (!decl) continue;

    const merge = key !== ALLOCATION && key !== "Discipline" &&
      (LIST_VALUE_TYPES.has(decl.type) || decl.type === "external-id" ||
        decl.cardinality.upper > 1);
    if (
      !merge &&
      (entry.typedAttributes.has(key) ||
        entry.rawAttributes.some((attr) => attr.key === key))
    ) {
      continue;
    }

    const candidates = layers.flatMap((layer) => {
      const candidate = layer?.get(key);
      if (!candidate) return [];
      const { attribute, allocations } = candidate;
      if (!allocations) return [attribute];
      const values = allocations.get(scope);
      return values ? [{ ...attribute, values }] : [];
    });
    if (candidates.length === 0) continue;
    if (key === "Discipline") {
      // The classifier records provenance only when it selects this fallback.
      disciplineDefaults.set(
        disciplineDefaultKey(entry.location),
        candidates[candidates.length - 1],
      );
      continue;
    }

    const authored = new Set(own.get(key));
    // Keep source order for the effective list, even when a value is authored.
    const contributed = new Set<string>();
    for (const candidate of merge ? candidates : candidates.slice(-1)) {
      const values = candidate.values.filter((value) => {
        if (key === ALLOCATION) {
          const target = traceTarget(value);
          if (target === entry.displayId || target === entry.id) return false;
        }
        if (contributed.has(value)) return false;
        contributed.add(value);
        return !authored.has(value);
      });
      if (values.length > 0) {
        inheritedAttributes.push({ ...candidate, values });
        for (const value of values) rawAttributes.push({ key, value });
      }
    }
    if (contributed.size === 0) continue;

    mergedValues = true;
    typedAttributes.set(key, [...new Set([...contributed, ...authored])]);
  }
  if (!mergedValues) return entry;
  return {
    ...entry,
    rawAttributes,
    typedAttributes,
    ...(inheritedAttributes.length > 0 ? { inheritedAttributes } : {}),
  };
}
