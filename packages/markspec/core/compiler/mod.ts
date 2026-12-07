/**
 * @module compiler
 *
 * Compiler pipeline. Takes file paths, parses all entries, validates them,
 * builds a bidirectional traceability graph, and returns the compiled model.
 */

import type {
  CaptionConventions,
  Diagnostic,
  DisplayId,
  Document,
  EffectiveProfile,
  Entry,
  EntryProperties,
  Link,
  SourceLocation,
} from "../model/mod.ts";
import {
  isUpstreamEntry,
  makeDisplayId,
  profileTypedKeys,
  relationLocatorMode,
  trimProfileTypedValues,
} from "../model/mod.ts";
import { disciplineDefaultForEntry } from "../model/default_attributes.ts";
import { buildCriteria, isCriteriaBearing } from "../criteria/scenarios.ts";
import { parseTraceValue, splitTraceValues } from "../refs/split.ts";
import { parseFile } from "../parser/mod.ts";
import { effectiveFrontMatterKeys } from "../config/markspec.ts";
import { frontMatterDefaults } from "../parser/frontmatter.ts";
import {
  applyDefaultAttributes,
  type DefaultAttributeSources,
} from "../defaults/mod.ts";
import {
  applyCorpusPostPass,
  classifyEntriesStage,
  runPipeline,
} from "../validator/mod.ts";
import { buildTypeRegistry, type TypeRegistry } from "../typl/mod.ts";
import { buildEffectiveDisciplineRegistry } from "../profile/discipline_registry.ts";
import { ATTR_TO_LINK_KIND } from "./constants.ts";
import {
  allocationTarget,
  entriesByUlid,
  withClassifiedDiscipline,
} from "./discipline_classifier.ts";
import { generateInverses } from "./inverses.ts";
import { checkLinkTargets } from "./link_target.ts";

/** Options for {@linkcode compile}. */
export interface CompileOptions {
  /** Project defaults and provenance paths. Use false for ID allocation. */
  readonly defaults?: Omit<DefaultAttributeSources, "documents"> | false;
  /** File reader function. Required — no default to avoid Deno dependency in library code. */
  readonly readFile: (path: string) => Promise<string>;
  /** Active profile for inverse attribute generation. Optional — when absent, inverses are skipped. */
  readonly profile?: EffectiveProfile;
  /**
   * Optional. Called once per source file to obtain its mtime.
   * Returns undefined when stat is unavailable (remote, test mock, etc.).
   * When absent, `entry.properties.file.mtime` is left undefined.
   */
  readonly statFile?: (
    path: string,
  ) => Promise<{ mtime: Date | null } | undefined>;
  /**
   * Optional. Called once per source file to obtain its version-control
   * history. Returns undefined when git is unavailable, the file is
   * untracked, or the host is non-Deno. When absent — or when it returns
   * undefined — `entry.properties.git` is left undefined.
   *
   * The callback keeps git I/O out of `core/` so the compiler stays
   * Node-safe. Contributor names are PII-adjacent (ADR-006) and only
   * retained when {@linkcode CompileOptions.withContributors} is true.
   */
  readonly gitFile?: (
    path: string,
  ) => Promise<
    {
      createdAt?: string;
      modifiedAt?: string;
      contributors?: readonly string[];
      revision?: string;
    } | undefined
  >;
  /**
   * Opt-in retention of `git.contributors`. Default false: contributor
   * names are dropped even when {@linkcode CompileOptions.gitFile}
   * returns them, because they are PII-adjacent (ADR-006). When true the
   * list is deduplicated and sorted for deterministic output.
   */
  readonly withContributors?: boolean;
  /**
   * Profile-delivered corpus entries (ADR-030), pre-loaded and
   * origin-stamped by `loadDeliveredCorpus`. Injected AHEAD of project
   * entries so first-entry-wins graph slots resolve to the corpus
   * deterministically. Optional — absent means no corpus.
   */
  readonly corpusEntries?: readonly Entry[];
  /**
   * Caption-position conventions from `.markspec.yaml`
   * (`ToolConfig.captionConventions`), passed to the validator pipeline
   * for MSL-C072. Optional — absent means the rule is inactive.
   */
  readonly captionConventions?: CaptionConventions;
  /** Effective extra front matter keys, optionally resolved per file. */
  readonly frontMatterKeys?:
    | readonly string[]
    | ((file: string) => readonly string[]);
  /**
   * Upstream ids declared in `project.yaml` `dependencies:` and
   * `references:` (derived with `deriveUpstreamId`). Passed to the
   * validator pipeline so a trace target that stays unresolved is
   * reported as MSL-T014 instead of MSL-L006. Optional — absent means
   * MSL-L006 is unchanged.
   */
  readonly declaredUpstreamIds?: readonly string[];
  /**
   * Scope of the validator pipeline. Defaults to `true`: the compiled path
   * set is the whole project, so MSL-L006 and MSL-T014 are reported. Pass
   * `false` when the paths are one file or a subset (`insert <file>`,
   * `doc build <file>`, `lint <file>`): a target in a file outside the set
   * cannot be told from a typo, so the project-wide trace and DSL codes are
   * suppressed, as in `check <file>` (ADR-027). `false` also suppresses the
   * cross-entry DSL codes TYPL-009, TYPL-010, TYPL-011, UXIL-016, UXIL-017
   * and UXIL-018 for the same reason.
   */
  readonly projectWide?: boolean;
}

/**
 * Shape the raw git observations from {@linkcode CompileOptions.gitFile}
 * into an entry's `properties.git`. Enforces the PII gate (contributors
 * dropped unless `withContributors`) and makes the contributor list
 * deterministic (deduplicated + sorted). Returns undefined when there is
 * no git data, so absent history leaves `properties.git` unset rather
 * than emitting an empty object.
 */
function resolveGit(
  raw:
    | {
      createdAt?: string;
      modifiedAt?: string;
      contributors?: readonly string[];
      revision?: string;
    }
    | undefined,
  withContributors: boolean,
): NonNullable<EntryProperties["git"]> | undefined {
  if (!raw) return undefined;
  const git: {
    createdAt?: string;
    modifiedAt?: string;
    contributors?: readonly string[];
    revision?: string;
  } = {};
  if (raw.createdAt) git.createdAt = raw.createdAt;
  if (raw.modifiedAt) git.modifiedAt = raw.modifiedAt;
  if (raw.revision) git.revision = raw.revision;
  if (withContributors && raw.contributors && raw.contributors.length > 0) {
    git.contributors = [...new Set(raw.contributors)].sort();
  }
  return Object.keys(git).length > 0 ? git : undefined;
}

/**
 * Project `Entry.source` onto `EntryProperties.source`. Always returns a
 * non-empty object — every entry has a known source category. Markdown
 * entries get `{ type: "markdown" }`; doc-comment entries get the full
 * code-source fan-out (adapter, language, function, rule); `.feature`
 * header entries get `{ type: "feature-file", adapter: "gherkin", rule }`
 * where `rule` is the Gherkin node kind.
 */
function resolveSource(
  source: Entry["source"],
): NonNullable<EntryProperties["source"]> {
  if (source.kind === "markdown") {
    return { type: "markdown" };
  }
  if (source.kind === "doc-comment") {
    return {
      type: "code",
      adapter: "tree-sitter",
      language: source.language,
      function: source.function,
      rule: source.rule,
    };
  }
  if (source.kind === "feature-file") {
    // The Gherkin node the header stands above is the extractor rule.
    return { type: "feature-file", adapter: "gherkin", rule: source.node };
  }
  // Exhaustiveness check — adding a fourth EntrySource variant becomes a
  // compile-time error here, forcing a deliberate decision about its
  // properties.source projection rather than silently inheriting the
  // tree-sitter branch's defaults.
  const _exhaustive: never = source;
  throw new Error(`unhandled EntrySource: ${JSON.stringify(_exhaustive)}`);
}

/** Compiled project output with resolved traceability graph. */
export interface CompileResult {
  /** All entries keyed by display ID. */
  readonly entries: ReadonlyMap<DisplayId, Entry>;
  /** All traceability links. */
  readonly links: readonly Link[];
  /** Outgoing links per entry (entry → targets). */
  readonly forward: ReadonlyMap<DisplayId, readonly Link[]>;
  /** Incoming links per entry (entry → sources pointing to it). */
  readonly reverse: ReadonlyMap<DisplayId, readonly Link[]>;
  /** Documents keyed by file path. A file appears here only when it carried YAML front matter per ADR-007. */
  readonly documents: ReadonlyMap<string, Document>;
  /** Diagnostics from parsing and validation. */
  readonly diagnostics: readonly Diagnostic[];
  /**
   * Diagnostics about default attributes in this compile: those produced
   * while applying default attributes, and the parser's `MSL-A065` for front
   * matter that sets both `labels` and `default-attributes.Labels`. These
   * diagnostics are also included in `diagnostics`. This list is empty when
   * `options.defaults` is `false`.
   */
  readonly defaultDiagnostics: readonly Diagnostic[];
  /**
   * Corpus-wide index of typl bindings and typedefs across all entries.
   * See ADR-019. Built by validateTypl during compile.
   */
  readonly typeRegistry: TypeRegistry;
}

/**
 * Semaphore for bounded concurrency — limits simultaneous file reads to
 * avoid exhausting OS file-descriptor limits on large projects.
 *
 * Private to this module; not exported.
 */
class Semaphore {
  private queue: Array<() => void> = [];
  constructor(private maxConcurrent: number) {}
  async acquire(): Promise<void> {
    if (this.maxConcurrent > 0) {
      this.maxConcurrent--;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
  }
  release(): void {
    const next = this.queue.shift();
    if (next) {
      next();
    } else {
      this.maxConcurrent++;
    }
  }
}

/**
 * Compile MarkSpec files from the given paths into a resolved
 * traceability graph.
 *
 * The returned diagnostics combine parse diagnostics, the validator
 * pipeline's diagnostics, inverse-generation diagnostics and MSL-T013. The
 * pipeline call is the same `runPipeline` call that bare `markspec check`
 * and the LSP make, with project-wide scope by default
 * (`options.projectWide`), so MSL-L006 and the other traceability rules are
 * included. The diagnostics do not include fmt drift, lockfile drift or prose
 * lint.
 *
 * @param paths - File paths to compile
 * @param options - Compile options
 * @returns Compiled entries, links, and diagnostics
 */
export async function compile(
  paths: readonly string[],
  options: CompileOptions,
): Promise<CompileResult> {
  const read = options.readFile;
  const frontMatterKeys = options.frontMatterKeys ??
    effectiveFrontMatterKeys(undefined, options.profile);
  const allEntries: Entry[] = [...(options.corpusEntries ?? [])];
  const parseDiagnostics: Diagnostic[] = [];
  const documents = new Map<string, Document>();

  // Phase 1: Read and parse all files with bounded concurrency (16 slots).
  // Using Promise.all avoids sequential I/O latency on large projects while
  // the semaphore prevents exhausting OS file-descriptor limits.
  const sem = new Semaphore(16);

  type FileResult = {
    filePath: string;
    entries: Entry[];
    diagnostics: Diagnostic[];
    document: Document | undefined;
  } | null;

  const fileResults = await Promise.all(
    [...paths].map(async (filePath): Promise<FileResult> => {
      await sem.acquire();
      try {
        let content: string;
        try {
          content = await read(filePath);
        } catch {
          return {
            filePath,
            entries: [],
            diagnostics: [{
              code: "MSL-E000",
              severity: "error",
              message: `failed to read file: ${filePath}`,
              location: undefined,
            }],
            document: undefined,
          };
        }
        const result = await parseFile(content, {
          file: filePath,
          readDefaultAttributes: options.defaults !== false,
          frontMatterKeys: typeof frontMatterKeys === "function"
            ? frontMatterKeys(filePath)
            : frontMatterKeys,
        });
        const stat = options.statFile
          ? await options.statFile(filePath)
          : undefined;
        const mtimeStr = stat?.mtime ? stat.mtime.toISOString() : undefined;
        const git = resolveGit(
          options.gitFile ? await options.gitFile(filePath) : undefined,
          options.withContributors ?? false,
        );
        const annotatedEntries = result.entries.map((entry) => ({
          ...entry,
          properties: {
            ...entry.properties,
            file: {
              path: filePath,
              line: entry.location.line,
              column: entry.location.column,
              mtime: mtimeStr,
            },
            ...(git ? { git } : {}),
            source: resolveSource(entry.source), // NEW — always set
          },
        }));
        return {
          filePath,
          entries: annotatedEntries,
          diagnostics: [...result.diagnostics],
          document: result.document,
        };
      } finally {
        sem.release();
      }
    }),
  );

  for (const res of fileResults) {
    if (!res) continue;
    allEntries.push(...res.entries);
    parseDiagnostics.push(...res.diagnostics);
    if (res.document) documents.set(res.filePath, res.document);
  }

  // Phase 1.5: Trim the value of every profile attribute whose type is not
  // `text`, as a typed core value is trimmed (#990). The graph and the JSON
  // output below are built from these entries.
  const trimmedEntries = options.profile
    ? trimProfileTypedValues(allEntries, profileTypedKeys(options.profile))
    : allEntries;

  const validationScope = {
    projectWide: options.projectWide ?? true,
    declaredUpstreamIds: options.declaredUpstreamIds ?? [],
  };
  const documentDefaults = new Map<
    string,
    ReturnType<typeof frontMatterDefaults>
  >();
  if (options.defaults !== false) {
    for (const [file, doc] of documents) {
      const defaults = frontMatterDefaults(doc.attributes);
      if (defaults.size > 0) documentDefaults.set(file, defaults);
    }
  }
  const effective = options.defaults === false
    ? undefined
    : applyDefaultAttributes(trimmedEntries, options.profile ?? null, {
      ...options.defaults,
      documents: documentDefaults,
    }, validationScope);
  const effectiveEntries = effective?.entries ?? trimmedEntries;
  // The parser reports MSL-A065 (front matter sets both `labels` and
  // `default-attributes.Labels`). That code exists only for a default source,
  // so it is listed with the default diagnostics; it is already in
  // `parseDiagnostics`.
  const defaultDiagnostics = effective
    ? [
      ...parseDiagnostics.filter((d) => d.code === "MSL-A065"),
      ...effective.diagnostics,
    ]
    : [];
  if (effective) parseDiagnostics.push(...effective.diagnostics);

  // Phase 2: Validate all entries with the same validator pipeline that
  // bare `markspec check` and the LSP run (`runPipeline`): core hygiene,
  // classification, typed attributes, traceability (MSL-L006, MSL-T014),
  // Gherkin checks and the uxil family. By default the requested path set is
  // the whole project, so project-wide scope applies (`options.projectWide`).
  // Only the pipeline's diagnostics are used. The graph below is built from
  // compile's own classification, so the compiled graph does not depend on
  // the pipeline. CLI-only gates (fmt drift, lock drift, prose lint) are
  // not part of compile.
  const pipelineDiagnostics = runPipeline(
    effectiveEntries,
    options.profile ?? null,
    options.captionConventions ?? {},
    { ...validationScope, disciplineDefaults: effective?.disciplineDefaults },
  ).diagnostics;

  // Phase 2.5: Classify entries when a profile is loaded. The
  // classification diagnostics are already part of the pipeline result.
  let classifiedEntries: readonly Entry[] = effectiveEntries;
  if (options.profile) {
    classifiedEntries = classifyEntriesStage(effectiveEntries, options.profile)
      .entries;
  }

  // Phase 3: Build traceability graph.
  // Keep first occurrence of each display ID (validator catches duplicates).
  const entries = new Map<DisplayId, Entry>();
  for (const entry of classifiedEntries) {
    if (!entries.has(entry.displayId)) {
      entries.set(entry.displayId, entry);
    }
  }

  // Phase 3.5: Generate inverse attributes from profile declarations.
  let generatedLinks: readonly Link[] = [];
  if (options.profile) {
    const inverseResult = generateInverses(
      [...entries.values()],
      options.profile,
    );
    parseDiagnostics.push(...inverseResult.diagnostics);
    generatedLinks = inverseResult.links;
    entries.clear();
    for (const entry of inverseResult.entries) {
      if (!entries.has(entry.displayId)) {
        entries.set(entry.displayId, entry);
      }
    }
  }

  const byUlid = entriesByUlid(entries.values());

  // Phase 4: Classify each entry's discipline per ADR-017 Invariant 1
  // (override, freeze, type, allocation, then the inherited Discipline or system).
  // The effective registry is built once per compile() from the active
  // profile chain; null falls back to the core seed.
  {
    const registry = buildEffectiveDisciplineRegistry(options.profile ?? null);
    const classified: Entry[] = [];
    for (const entry of entries.values()) {
      classified.push(withClassifiedDiscipline(
        entry,
        entries,
        registry,
        disciplineDefaultForEntry(entry, effective?.disciplineDefaults),
        byUlid,
      ));
    }
    entries.clear();
    for (const entry of classified) {
      entries.set(entry.displayId, entry);
    }
  }

  // Phase 4.5: Attach criteria (scenario names of fenced feature blocks)
  // to Requirement and Contract entries, then resolve link locators
  // against them (epic #915).
  attachCriteria(entries, options.profile);

  const authoredLinks = extractLinks(entries, byUlid);
  const links = resolveLocators(
    [...authoredLinks, ...generatedLinks],
    entries,
    options.profile,
  );

  // MSL-T013: check link targets for draft/retired state.
  const linkTargetDiags = checkLinkTargets(entries, links);

  const forward = buildAdjacency(links, (l) => l.from);
  const reverse = buildAdjacency(links, (l) => l.to);

  // Build the corpus typl registry directly — the pipeline (called above)
  // already ran the full validateTypl pass (citation resolution, TYPL-009,
  // etc.) for its diagnostics; re-running it here just to get `.registry`
  // would redo that work a second time per compile/show/context/report/
  // export/MCP call.
  const typeRegistry = buildTypeRegistry([...entries.values()]);

  let diagnostics: Diagnostic[] = [
    ...parseDiagnostics,
    ...pipelineDiagnostics,
    ...linkTargetDiags,
  ];

  // Phase 5: Corpus-aware diagnostic post-pass (ADR-030). A project entry
  // that reuses a display ID or Id already delivered by a corpus is
  // MSL-R014, not the generic MSL-R005/R006/I007/I008 duplicate codes —
  // and findings located inside a corpus file are downgraded to
  // attributed warnings so consumer builds don't go red over upstream
  // bugs they cannot fix. No-op (and zero allocation beyond the spread
  // above) when no corpus was injected.
  if (options.corpusEntries && options.corpusEntries.length > 0) {
    diagnostics = applyCorpusPostPass(diagnostics, allEntries);
  }

  return {
    entries,
    links,
    forward,
    reverse,
    documents,
    diagnostics,
    defaultDiagnostics,
    typeRegistry,
  };
}

/** Extract traceability links from entry attributes. */
function extractLinks(
  entries: ReadonlyMap<DisplayId, Entry>,
  byUlid: ReadonlyMap<string, Entry>,
): Link[] {
  const links: Link[] = [];

  for (const entry of entries.values()) {
    for (const attr of entry.rawAttributes) {
      const extracted = extractLinksFromAttribute(
        entry.displayId,
        attr.key,
        attr.value,
        entry.location,
      );
      const inherited = entry.inheritedAttributes?.find((value) =>
        value.key === attr.key && value.values.includes(attr.value)
      )?.source;
      for (const link of extracted) {
        links.push(
          inherited
            ? {
              ...link,
              to: allocationTarget(link.to, entries, byUlid)?.displayId ??
                link.to,
              inherited,
            }
            : link,
        );
      }
    }
  }

  return links;
}

/**
 * Attributes whose value is `slug + optional free-text locator` per
 * ADR-002 §2.6 (citation type + legacy Derived-from tolerance). Without a
 * bracket locator, the link target is the leading non-whitespace token.
 */
const LEADING_TOKEN_ATTRS: ReadonlySet<string> = new Set([
  "Derived-from",
  "References",
]);

/** The link target of one comma-separated part without a locator, as
 * before scenario locators: the leading token for
 * {@linkcode LEADING_TOKEN_ATTRS}, else the whole trimmed part. */
function plainTarget(key: string, part: string): string {
  const trimmed = part.trim();
  return LEADING_TOKEN_ATTRS.has(key) ? trimmed.split(/\s/)[0] : trimmed;
}

/** Map an attribute key+value to zero or more links. The value is split
 * with {@linkcode splitTraceValues}. A part with a bracket locator
 * (`A [x]`) yields a link to `A` that keeps the normalized locator. Any
 * other part is read as before scenario locators existed
 * ({@linkcode plainTarget}). */
function extractLinksFromAttribute(
  from: DisplayId,
  key: string,
  value: string,
  location: SourceLocation,
): Link[] {
  const kind = ATTR_TO_LINK_KIND[key];
  if (!kind) return [];
  return splitTraceValues(value).map((part): Link => {
    const { target, locator } = parseTraceValue(part);
    if (locator !== undefined) {
      return { from, to: makeDisplayId(target), kind, location, locator };
    }
    return { from, to: makeDisplayId(plainTarget(key, part)), kind, location };
  });
}

/** Attach `criteria` to every criteria-bearing, non-upstream entry that
 * has at least one scenario. Entries without scenarios are left unchanged, so compiled
 * output for projects without feature blocks does not change. */
function attachCriteria(
  entries: Map<DisplayId, Entry>,
  profile: EffectiveProfile | undefined,
): void {
  for (const [id, entry] of entries) {
    // Upstream (federated) entries are read-only references: no criteria.
    if (isUpstreamEntry(entry)) continue;
    if (!isCriteriaBearing(entry, profile)) continue;
    const criteria = buildCriteria(entry);
    if (criteria.length > 0) entries.set(id, { ...entry, criteria });
  }
}

/**
 * Set `locatorResolved` on every link whose locator is on a `"criterion"`
 * relation and whose target resolves to a criteria-bearing entry. For a
 * generated inverse the target of the authored relation is `link.from`.
 */
function resolveLocators(
  links: readonly Link[],
  entries: ReadonlyMap<DisplayId, Entry>,
  profile: EffectiveProfile | undefined,
): Link[] {
  // A target may be written as a display ID or as a ULID.
  const byUlid = new Map<string, Entry>();
  for (const e of entries.values()) if (e.id) byUlid.set(e.id, e);
  return links.map((link) => {
    if (link.locator === undefined) return link;
    if (relationLocatorMode(LINK_KIND_TO_ATTR[link.kind]) !== "criterion") {
      return link;
    }
    const targetId = link.origin === "generated" ? link.from : link.to;
    const target = entries.get(targetId) ?? byUlid.get(targetId);
    if (!target || !isCriteriaBearing(target, profile)) return link;
    const resolved = (target.criteria ?? []).some((c) =>
      c.addressable && c.name === link.locator
    );
    return { ...link, locatorResolved: resolved };
  });
}

/** Reverse of {@linkcode ATTR_TO_LINK_KIND}: each link kind has one
 * attribute. */
const LINK_KIND_TO_ATTR: Readonly<Record<string, string>> = Object
  .fromEntries(
    Object.entries(ATTR_TO_LINK_KIND).map(([attr, kind]) => [kind, attr]),
  );

/** Build an adjacency map from links using a key selector. */
function buildAdjacency(
  links: readonly Link[],
  keyFn: (link: Link) => DisplayId,
): Map<DisplayId, Link[]> {
  const map = new Map<DisplayId, Link[]>();
  for (const link of links) {
    const key = keyFn(link);
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(link);
  }
  return map;
}

// Re-export serialization helper.
export { serializeCompileResult } from "./schema.ts";
export type {
  SerializedCompileResult,
  SerializedEntry,
  SerializedTypeRegistry,
} from "./schema.ts";

// Re-export inverse generation.
export { generateInverses } from "./inverses.ts";
export type { GenerateInversesResult } from "./inverses.ts";
