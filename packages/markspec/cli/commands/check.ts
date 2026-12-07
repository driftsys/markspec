/**
 * @module cli/commands/check
 *
 * `markspec check` — check broken refs, missing Ids, duplicates.
 */

import { extname, join, resolve as resolvePath } from "@std/path";
import { Command } from "@cliffy/command";
import {
  deriveUpstreamId,
  effectiveFrontMatterKeys,
  FEATURE_EXTENSIONS,
  loadConfig,
  loadToolConfig,
  MARKDOWN_EXTENSIONS,
  MARKSPEC_YAML_FILENAME,
  upstreamCacheRoot,
  validateMappings,
} from "../../core/mod.ts";
import type {
  CaptionConventions,
  DefaultAttributeSources,
  DeliveredDocument,
  Diagnostic,
  ListingFileContext,
  ToolConfig,
} from "../../core/mod.ts";
import {
  loadActiveProfile,
  loadMarkdownFormatterOrExit,
  loadProjectCorpus,
  readFile,
  renderDiagnosticLocation,
  resolveScope,
  type ScopeGroup,
} from "../helpers.ts";
import { defaultReadFile, loadAllMappings } from "./lock.ts";

export const checkCmd = new Command()
  .description("Check broken refs, missing Ids, duplicates")
  .option("--strict", "Promote warnings to errors")
  .option(
    "--format <format:string>",
    "Output format (json|text)",
    { default: "text" },
  )
  .arguments("[...files:string]")
  .action(
    async (
      options: { strict?: boolean; format?: string; quiet?: boolean },
      ...fileArgs: string[]
    ) => {
      const scope = await resolveScope(fileArgs, {
        verb: "checking",
        quiet: options.quiet === true || options.format === "json",
        silent: options.quiet === true,
      });
      const results: GroupCheckResult[] = [];
      for (const group of scope.groups) {
        results.push(
          await checkGroup(group, scope.projectWide, options.strict === true),
        );
      }
      const diagnostics = results.flatMap((r) => r.diagnostics);

      const hasErrors = diagnostics.some((d) => d.severity === "error");
      const hasWarnings = diagnostics.some((d) => d.severity === "warning");

      if (options.format === "json") {
        console.log(JSON.stringify(diagnostics, null, 2));
      } else {
        for (const { diagnostics: groupDiagnostics, corpusIndex } of results) {
          for (const d of groupDiagnostics) {
            const loc = renderDiagnosticLocation(d, corpusIndex);
            console.error(`${d.severity}[${d.code}]: ${loc} ${d.message}`);
          }
        }
      }

      if (hasErrors) {
        Deno.exit(1);
      } else if (hasWarnings) {
        Deno.exit(2);
      }
    },
  );

/** The diagnostics of one project group, with the delivered-corpus index
 * used to render their locations. */
interface GroupCheckResult {
  readonly diagnostics: readonly Diagnostic[];
  readonly corpusIndex: ReadonlyMap<string, DeliveredDocument>;
}

/**
 * Check the files of one project group against that project's profile and
 * `.markspec.yaml` tool config (#845). `projectWide` enables the
 * project-wide-only gates (bare invocation). `--strict` promotion is
 * applied here, because its exemptions depend on the group's corpus.
 */
async function checkGroup(
  group: ScopeGroup,
  projectWide: boolean,
  strict: boolean,
): Promise<GroupCheckResult> {
  const { files, projectRoot } = group;

  const chain = projectRoot !== undefined
    ? await loadActiveProfile(projectRoot)
    : null;

  // Load the markspec tool config (.markspec.yaml) for config-driven
  // rules (e.g. MSL-C072 caption-position convention). Absent config →
  // defaults (rules inactive). A malformed .markspec.yaml IS surfaced —
  // a bad caption-conventions block silently disabling MSL-C072 would be
  // invisible debt (M-1 fix).
  let captionConventions: CaptionConventions = {};
  let toolConfig: ToolConfig | undefined;
  let projectDefaults: DefaultAttributeSources["project"];
  if (projectRoot !== undefined) {
    const toolConfigResult = await loadToolConfig(projectRoot, readFile);
    const toolConfigErrors = toolConfigResult.diagnostics.filter(
      (d) => d.severity === "error",
    );
    if (toolConfigErrors.length > 0) {
      for (const d of toolConfigErrors) {
        console.error(`error: ${d.message}`);
      }
      Deno.exit(1);
    }
    toolConfig = toolConfigResult.config;
    captionConventions = toolConfig.captionConventions;
    projectDefaults = {
      file: join(projectRoot, MARKSPEC_YAML_FILENAME),
      values: toolConfigResult.config.defaultAttributes,
    };
  }

  // Read + parse markspec.lock once, project-wide only, BEFORE
  // `allEntries` is finalized — its snapshot-carrying upstream rows
  // (federated upstream, slice 4) must join the graph ahead of
  // `runPipeline` so a cross-repo `Satisfies:` resolves. Reused
  // below by the fmt/lockfile drift gates so the file is read and
  // parsed exactly once. A file-local `check <file>` skips this the
  // same way it skips the corpus load below — it cannot distinguish
  // a valid cross-repo target from a typo any more than MSL-L006 could.
  const { loadProjectUpstreams, parseLockfile } = await import(
    "../../core/mod.ts"
  );
  let lockParse: ReturnType<typeof parseLockfile> | undefined;
  let lockPath: string | undefined;
  let cacheRoot: string | undefined;
  if (projectWide && projectRoot !== undefined) {
    lockPath = join(projectRoot, "markspec.lock");
    cacheRoot = upstreamCacheRoot(projectRoot);
    const lockRaw = await readFile(lockPath);
    if (lockRaw !== undefined) lockParse = parseLockfile(lockRaw);
  }

  // Load the delivered corpus (ADR-030) — project-wide only, matching
  // the other composite gates: a file-local `check <file>` cannot
  // distinguish a corpus target from a typo any more than MSL-L006
  // could, so the corpus stays out of scope there. `loadProjectCorpus`
  // is the same load + index `compileProject` uses (a `null` chain yields
  // an empty corpus + index), so the two surfaces stay in lockstep.
  const frontMatterKeys = effectiveFrontMatterKeys(
    toolConfig,
    chain?.effective,
  );
  const corpus = await loadProjectCorpus(
    projectWide ? chain : null,
    frontMatterKeys,
  );
  const corpusIndex = corpus.corpusIndex;

  // Load locked upstream snapshots (federated upstream, slice 4) —
  // project-wide only, same rationale as the corpus load above.
  // Soft-fail (mirrors `compileProject`): a stale or missing upstream
  // cache surfaces diagnostics but never aborts `check`.
  const upstreams = projectWide && projectRoot !== undefined
    ? await loadProjectUpstreams(projectRoot, lockParse?.lockfile, readFile)
    : { entries: [], diagnostics: [] };

  // Declared upstream ids (federated upstream, slice 4) — derived from
  // project.yaml's `dependencies:`/`references:` via `deriveUpstreamId`.
  // Stage 4 uses this to fire MSL-T014 (naming the searched upstream
  // set) instead of the generic MSL-L006 for a trace target unresolved
  // after federation. Project-wide only — file-local `check <file>`
  // already suppresses both codes regardless (Stage 4's projectWide
  // filter), so there is nothing to gain from computing this otherwise.
  let declaredUpstreamIds: string[] = [];
  if (projectWide && projectRoot !== undefined) {
    const projectConfig = await loadConfig(projectRoot, readFile);
    if (projectConfig) {
      declaredUpstreamIds = [
        ...projectConfig.config.dependencies,
        ...projectConfig.config.references,
      ]
        .map((ref) => deriveUpstreamId(ref))
        .filter((id): id is string => id !== undefined);
    }
  }

  const {
    applyDefaultAttributes,
    detectDirectives,
    frontMatterDefaults,
    parseFile,
    profileTypedKeys,
    runPipeline,
    trimProfileTypedValues,
    validateListingDocuments,
  } = await import("../../core/mod.ts");

  const allEntries = [];
  allEntries.push(...corpus.entries);
  allEntries.push(...upstreams.entries);
  const parseDiagnostics: Diagnostic[] = [];
  const listingContexts: (Omit<ListingFileContext, "entries"> & {
    start: number;
    end: number;
  })[] = [];
  const mdContents = new Map<string, string>();
  const documents = new Map<string, ReturnType<typeof frontMatterDefaults>>();
  // `check` deliberately does not use the shared `collectProjectEntries`
  // collector (`lock`/`compile`/`fmt`/`doctor` do): it needs each file's
  // raw content and per-file directives here (for the fmt-drift `mdContents`
  // and the listing contexts), not just the flattened entries. Its bare-mode
  // file set is equivalent by construction — `resolveScope` walks
  // `core/discovery` with the same `exclude:`, inherited `.gitignore` files,
  // nested-project skip and default `RELEVANT_EXTENSIONS` as
  // `projectCollectOptions` — so the MSL-L212 gate compares against exactly
  // the set `markspec lock` pinned.
  for (const filePath of files) {
    let content: string;
    try {
      content = await Deno.readTextFile(filePath);
    } catch {
      console.error(`error: ${filePath}: file not found`);
      Deno.exit(1);
    }
    if (
      MARKDOWN_EXTENSIONS.has(extname(filePath).toLowerCase()) ||
      FEATURE_EXTENSIONS.has(extname(filePath).toLowerCase())
    ) {
      mdContents.set(filePath, content);
    }
    const result = await parseFile(content, {
      file: filePath,
      frontMatterKeys,
    });
    const start = allEntries.length;
    allEntries.push(...result.entries);
    if (result.document) {
      const defaults = frontMatterDefaults(result.document.attributes);
      if (defaults.size > 0) documents.set(filePath, defaults);
    }
    parseDiagnostics.push(...result.diagnostics);
    listingContexts.push({
      file: filePath,
      content,
      start,
      end: allEntries.length,
      directives: detectDirectives(content, { file: filePath }),
    });
  }

  // projectWide reflects the resolved scope: a bare invocation checks the
  // whole project, including MSL-L006 ("link target does not resolve"),
  // TYPL-009/010/011 and UXIL-016/017/018. Explicit file arguments suppress
  // these cross-entry codes because a subset cannot distinguish an invalid
  // reference from a valid target in an unchecked file. Full checks remain
  // available via `markspec compile` or the LSP (which index all files).
  const profile = chain?.effective ?? null;
  const trimmedEntries = profile
    ? trimProfileTypedValues(allEntries, profileTypedKeys(profile))
    : allEntries;
  const validationScope = { projectWide, declaredUpstreamIds };
  const effective = applyDefaultAttributes(trimmedEntries, profile, {
    project: projectDefaults,
    projectRoot,
    sourceDirectory: Deno.cwd(),
    documents,
  }, validationScope);
  const result = runPipeline(
    effective.entries,
    profile,
    captionConventions,
    { ...validationScope, disciplineDefaults: effective.disciplineDefaults },
  );

  // Corpus-aware post-pass (ADR-030): a project entry re-declaring a
  // display ID already delivered by the corpus becomes MSL-R014 (not
  // the generic duplicate codes), and pipeline findings located inside
  // a corpus file are downgraded to attributed warnings — a consumer
  // build must not go red over an upstream bug it cannot fix. No-op
  // when no corpus was injected.
  const { applyCorpusPostPass } = await import("../../core/mod.ts");
  const pipelineDiagnostics = applyCorpusPostPass(
    result.diagnostics,
    effective.entries,
  );

  const listingDiagnostics = validateListingDocuments(
    listingContexts.map(({ start, end, ...context }) => ({
      ...context,
      entries: effective.entries.slice(start, end),
    })),
  );

  // Delivered glossaries (#1156): their terms silence Q500 below, and an
  // entry in one is MSL-L042, downgraded to an attributed warning because
  // the consumer cannot fix the file (ADR-030). The other listing checks
  // belong to the profile author. The relative path keeps the cache layout
  // out of the message.
  const {
    attributeCorpusDiagnostics,
    glossaryDocuments,
    isGlossaryDocument,
  } = await import(
    "../../core/mod.ts"
  );
  const deliveredGlossaries = glossaryDocuments(corpus.documents);
  const deliveredListingDiagnostics = attributeCorpusDiagnostics(
    validateListingDocuments(deliveredGlossaries.map((d) => ({
      ...d,
      file: corpusIndex.get(d.file)?.path ?? d.file,
      entries: corpus.entries.filter((e) => e.location.file === d.file),
    }))).filter((d) => d.code === "MSL-L042"),
    corpus.entries,
    new Set(),
  );

  // Project-wide-only gates (the composite `check` gate). A file-local
  // `check <file>` stays a fast structural check, and the canonical agent
  // path runs `fmt` before `check`. The diagnostic-producing computation
  // lives in `core/gates`; the command only gathers inputs (the loaded
  // Markdown formatter, the parsed lockfile) and calls the stages.
  let fmtDiagnostics: Diagnostic[] = [];
  let lockDiagnostics: Diagnostic[] = [];
  let mappingDiagnostics: Diagnostic[] = [];
  // MSL-L215 (design §4.4): unreleased-dependency-pin advisory, one
  // warning per `[[upstream.dependency]]` row not pinned to a tag.
  // Project-wide only, reusing the `lockParse` already read above — a
  // file-local `check <file>` cannot distinguish "no lockfile" from
  // "irrelevant to this file" any more than the other lockfile-backed
  // gates can, so it stays out of scope there. Below `--strict` this is
  // the gentle project-level advisory; `--strict` promotes it to an
  // error via the existing warning→error map below (it is deliberately
  // NOT added to `strictExempt` — an unreleased pin is the consumer's
  // own, fixable choice, unlike corpus-attributed findings).
  let pinDiagnostics: Diagnostic[] = [];
  if (projectWide) {
    const profile = chain?.effective;
    if (projectRoot !== undefined && profile && profile.sync.length > 0) {
      const { mappings, diagnostics } = await loadAllMappings(
        projectRoot,
        undefined,
        profile,
      );
      mappingDiagnostics = diagnostics;
      if (!diagnostics.some((d) => d.severity === "error")) {
        mappingDiagnostics.push(...validateMappings(mappings));
      }
    }

    const {
      createEditorConfigResolver,
      dependencyPinAssurance,
      fmtDriftGate,
      lockfileDriftGate,
      profileTypedKeys,
    } = await import("../../core/mod.ts");
    pinDiagnostics = dependencyPinAssurance(lockParse?.lockfile);

    const formatMarkdownProse = await loadMarkdownFormatterOrExit();

    // markspec.lock was already read + parsed above (before allEntries
    // was finalized, so upstream entries could join the graph); reuse
    // `lockParse`/`lockPath`/`cacheRoot` here rather than re-reading it.
    // Its edge ledger feeds reference healing (MSL-F011) and its cached
    // edge hash feeds the lockfile gate (MSL-L212).
    const ledger = lockParse?.lockfile?.edges ?? [];

    fmtDiagnostics = await fmtDriftGate(
      mdContents,
      effective.entries,
      ledger,
      formatMarkdownProse,
      // The same `.editorconfig` resolution as `markspec fmt` (#984).
      // Paths are made absolute here: core never reads the current directory.
      ((resolveStyle) => (path: string) => resolveStyle(resolvePath(path)))(
        createEditorConfigResolver(readFile),
      ),
      chain?.effective.conventions,
      // Profile typed values are trimmed, as `markspec fmt` trims them.
      chain ? profileTypedKeys(chain.effective) : undefined,
      frontMatterKeys,
    );

    if (
      lockParse !== undefined && lockPath !== undefined &&
      cacheRoot !== undefined
    ) {
      // `markspec lock` pins this project's files and builds the edge
      // ledger from authored trailers, before defaults are applied.
      lockDiagnostics = await lockfileDriftGate(
        lockParse,
        lockPath,
        allEntries,
        { cacheRoot, readFile: defaultReadFile },
      );
    }
  }

  // Gate: prose lint (project-wide only, advisory — warnings/info
  // unless --strict).
  let proseDiagnostics: Diagnostic[] = [];
  if (projectWide) {
    const { proseLintGate } = await import("../../core/mod.ts");
    // Glossary files of the checked scope silence Q500 for their terms
    // (#1137), and so do the delivered ones. Their content was read above.
    const deliveredTexts = new Map(
      deliveredGlossaries.map((d) => [d.file, d.content]),
    );
    proseDiagnostics = await proseLintGate(
      effective.entries,
      profile ?? undefined,
      {
        filePaths: [
          ...listingContexts
            .filter((c) =>
              extname(c.file).toLowerCase() === ".md" &&
              isGlossaryDocument(c.file, c.directives)
            )
            .map((c) => c.file),
          ...deliveredTexts.keys(),
        ],
        readFile: (file) => {
          const content = mdContents.get(file) ??
            deliveredTexts.get(file);
          return Promise.resolve(
            content === undefined ? undefined : { content, file },
          );
        },
      },
    );
  }

  // Merge upstream-load, parse-level (MSL-P0xx), corpus-load, pipeline,
  // listing, fmt-drift, lockfile-drift, mapping, pin-assurance, and prose-lint
  // diagnostics.
  const allDiagnostics = [
    ...upstreams.diagnostics,
    ...parseDiagnostics,
    ...corpus.diagnostics,
    ...effective.diagnostics,
    ...pipelineDiagnostics,
    ...listingDiagnostics,
    ...deliveredListingDiagnostics,
    ...fmtDiagnostics,
    ...lockDiagnostics,
    ...mappingDiagnostics,
    ...pinDiagnostics,
    ...proseDiagnostics,
  ];

  // Apply --strict: promote warnings to errors. Corpus-attributed
  // findings are exempt (ADR-030) — a consumer cannot fix upstream
  // content, so promoting them would create unfixable red builds.
  // Tracked by identity, not by message matching: everything the
  // corpus loader emitted (attributed parse findings + the docs-only
  // missing-file warning PROFILE-DELIVERS-002), plus every pipeline
  // finding located inside a delivered corpus file (the downgraded
  // attributed warnings from attributeCorpusDiagnostics).
  const strictExempt = new Set<Diagnostic>([
    ...corpus.diagnostics,
    ...deliveredListingDiagnostics,
  ]);
  for (const d of pipelineDiagnostics) {
    if (d.location && corpusIndex.has(d.location.file)) {
      strictExempt.add(d);
    }
  }
  const diagnostics = strict
    ? allDiagnostics.map((d) =>
      d.severity === "warning" && !strictExempt.has(d)
        ? { ...d, severity: "error" as const }
        : d
    )
    : allDiagnostics;

  return { diagnostics, corpusIndex };
}
