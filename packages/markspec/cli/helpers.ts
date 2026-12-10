/**
 * @module cli/helpers
 *
 * Shared helpers for CLI command implementations: file I/O, config
 * loading, profile loading, and project compilation.
 *
 * All helpers use Deno APIs (allowed in CLI entry points) and dynamic
 * imports to preserve lazy loading — each command only loads the
 * modules it needs.
 */

import {
  ConfigError,
  CORE_SCHEMA_VERSION,
  corpusOriginLabel,
  discoverProjectRoot,
  effectiveFrontMatterKeys,
  resolveConfigRoot,
  UnreadableProjectFileError,
  VERSION,
} from "../core/mod.ts";
import type {
  CollectOptions,
  CompileResult,
  DefaultAttributeSources,
  DeliveredDocument,
  DeliveredText,
  Diagnostic,
  DiscoveryIO,
  EffectiveProfile,
  Entry,
  ProfileChain,
  ProjectConfig,
  ProjectRootResolver,
  ReadFile,
  ToolConfig,
} from "../core/mod.ts";
import { dirname, join, relative, resolve, SEPARATOR } from "@std/path";

export { CORE_SCHEMA_VERSION, VERSION };

/**
 * Refuse to operate on a profile-delivered document (ADR-030). Delivered
 * corpus/docs files are read-only — sourced from a profile package, not the
 * author's own work. A write command (`fmt`, `insert`) given an explicit path
 * that resolves to a delivered document must not overwrite the package's file
 * (#700); machine formats intentionally surface a corpus entry's real absolute
 * path, so it is easy to name one by accident. Compares each target's resolved
 * absolute path to the delivered index of every given chain (a delivered file
 * often lies outside the project whose profile delivers it, so the caller
 * passes every profile relevant to the run); on a match prints an error and
 * exits 1. No-op when no chain has delivered documents.
 */
export function assertNotDeliveredTarget(
  files: readonly string[],
  chains: Iterable<ProfileChain | null | undefined>,
): void {
  const delivers = [...chains].flatMap((chain) =>
    chain?.effective.delivers ?? []
  );
  if (delivers.length === 0) return;
  for (const file of files) {
    const abs = resolve(file);
    const doc = delivers.find((d) => d.absPath === abs);
    if (doc) {
      console.error(
        `error: ${file}: profile-delivered documents are read-only ` +
          `(delivered by ${corpusOriginLabel(doc)}); edit it in its profile ` +
          `package, not here`,
      );
      Deno.exit(1);
    }
  }
}

/** Print "not yet implemented" to stderr and exit 1. */
export function notImplemented(name: string): () => void {
  return () => {
    console.error(`markspec ${name}: not yet implemented`);
    Deno.exit(1);
  };
}

/** Deno-specific file reader for config discovery. */
export const readFile: ReadFile = async (path: string) => {
  try {
    return await Deno.readTextFile(path);
  } catch {
    return undefined;
  }
};

/**
 * Run a `project.yaml` load; on a {@linkcode ConfigError} (malformed
 * `project.yaml`), print the error and exit 1. Shared by
 * {@linkcode requireProjectConfig} and {@linkcode loadProjectConfigAt}.
 */
async function loadConfigOrExit<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`error: ${err.message}`);
      Deno.exit(1);
    }
    throw err;
  }
}

/** Collect project entries, or report an unreadable file and exit 1. */
export async function collectProjectEntriesOrExit(
  root: string,
  io: DiscoveryIO,
  opts: CollectOptions = {},
): Promise<Entry[]> {
  const { collectProjectEntries } = await import("../core/mod.ts");
  try {
    return await collectProjectEntries(root, io, opts);
  } catch (err) {
    if (err instanceof UnreadableProjectFileError) {
      console.error(`error: ${err.message}`);
      Deno.exit(1);
    }
    throw err;
  }
}

/**
 * Load project config or exit with an error.
 * Used by commands that require project context.
 */
export async function requireProjectConfig() {
  const { loadConfig } = await import("../core/mod.ts");
  const result = await loadConfigOrExit(() => loadConfig(Deno.cwd(), readFile));
  if (result === undefined) exitNoProjectConfig();
  return result;
}

function exitNoProjectConfig(): never {
  console.error(
    "error: no project.yaml found\n" +
      `  searched from ${Deno.cwd()} to filesystem root\n\n` +
      "  Create a project.yaml in your project root, or use\n" +
      "  markspec fmt <file> / markspec check <file>\n" +
      "  which work without project context.",
  );
  Deno.exit(1);
}

/**
 * Load the `project.yaml` of a project root that was already resolved
 * (see {@linkcode resolveScope}). A root without a `project.yaml` (a
 * `.markspec.yaml`-only project) and a `null` root (no project) yield the
 * default config. A malformed `project.yaml` prints an error and exits 1,
 * as in {@linkcode requireProjectConfig}.
 */
export async function loadProjectConfigAt(
  projectRoot: string | null,
): Promise<{ config: ProjectConfig; projectRoot: string | undefined }> {
  const { DEFAULT_PROJECT_CONFIG, loadConfig } = await import(
    "../core/mod.ts"
  );
  if (projectRoot === null) {
    return { config: DEFAULT_PROJECT_CONFIG, projectRoot: undefined };
  }
  const result = await loadConfigOrExit(() =>
    loadConfig(projectRoot, readFile)
  );
  return { config: result?.config ?? DEFAULT_PROJECT_CONFIG, projectRoot };
}

/**
 * Load the active profile chain (or null) for the current project and
 * surface any diagnostics. Shared by profile-aware subcommands so
 * `.markspec.yaml` errors are caught uniformly.
 */
export async function loadActiveProfile(projectRoot: string) {
  const { loadProfileForCommand } = await import("../core/mod.ts");
  const result = await loadProfileForCommand(projectRoot, readFile);
  reportProfileDiagnosticsOrExit(result.diagnostics);
  return result.chain;
}

/** Print profile diagnostics and exit on a profile error. */
export function reportProfileDiagnosticsOrExit(
  diagnostics: readonly Diagnostic[],
): void {
  let sawError = false;
  for (const diag of diagnostics) {
    const loc = diag.location
      ? `${diag.location.file}:${diag.location.line}`
      : "";
    console.error(`${diag.severity}[${diag.code}]: ${loc} ${diag.message}`);
    if (diag.severity === "error") sawError = true;
  }
  if (sawError) {
    Deno.exit(1);
  }
}

/**
 * Load the embedded dprint-markdown formatter, or print a clean CLI error
 * and exit 1. The plugin can fail to load (corrupt/missing WASM, a
 * restricted filesystem); a raw stack trace would be user-hostile. Shared
 * by `fmt` and `check`, which both need the formatter before their
 * write/gate loop — the load happens before any file is written. Lazily
 * imports core so subcommands that never format don't pull the plugin in.
 */
export async function loadMarkdownFormatterOrExit() {
  const { loadMarkdownFormatter } = await import("../core/mod.ts");
  try {
    return await loadMarkdownFormatter();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`error: could not load the Markdown formatter: ${msg}`);
    Deno.exit(1);
  }
}

/**
 * Run `git` with the given args and return non-empty, trimmed stdout
 * lines. Returns `[]` on any failure (non-zero exit, `git` absent,
 * permission denied) so callers degrade gracefully instead of throwing.
 * Keeping git I/O here keeps `core/` Node-safe.
 */
async function gitLines(args: string[]): Promise<string[]> {
  try {
    const { code, stdout } = await new Deno.Command("git", {
      args,
      stdout: "piped",
      stderr: "null",
    }).output();
    if (code !== 0) return [];
    return new TextDecoder()
      .decode(stdout)
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
  } catch {
    return [];
  }
}

/**
 * Build a `gitFile` callback for {@linkcode compileProject}. Reads a
 * file's git history with `git log --follow`. `createdAt` is the oldest
 * commit's author date, `modifiedAt` the newest, `revision` the short
 * SHA of the most recent commit (git logs newest-first by default).
 * Contributor names are fetched only when `withContributors` is true
 * (PII-adjacent, ADR-006); the compiler deduplicates and sorts them. An
 * untracked file or unavailable `git` yields undefined so
 * `properties.git` stays unset.
 */
export function makeGitFile(withContributors: boolean) {
  return async (path: string) => {
    const dates = await gitLines([
      "log",
      "--follow",
      "--format=%aI",
      "--",
      path,
    ]);
    if (dates.length === 0) return undefined;
    const modifiedAt = dates[0];
    const createdAt = dates[dates.length - 1];
    const revLine = await gitLines([
      "log",
      "--follow",
      "--format=%h",
      "-1",
      "--",
      path,
    ]);
    const revision = revLine[0];
    let contributors: readonly string[] | undefined;
    if (withContributors) {
      const names = await gitLines([
        "log",
        "--follow",
        "--format=%aN",
        "--",
        path,
      ]);
      if (names.length > 0) contributors = names;
    }
    return { createdAt, modifiedAt, revision, contributors };
  };
}

/**
 * Render a diagnostic's location for human-facing output. A location
 * inside a delivered corpus file is mapped to the stable
 * `<profile-id>@<version>:<relative-path>:<line>` form (ADR-030) instead
 * of the raw `.markspec/cache/...` (or local package) absolute path —
 * consumers should never see the cache layout. Locations outside the
 * corpus render as `<file>:<line>`, unchanged from prior behavior.
 */
export function renderDiagnosticLocation(
  diag: { location?: { file: string; line: number } },
  corpusIndex: ReadonlyMap<string, DeliveredDocument>,
): string {
  if (!diag.location) return "";
  const doc = corpusIndex.get(diag.location.file);
  if (doc) {
    return `${corpusOriginLabel(doc)}:${doc.path}:${diag.location.line}`;
  }
  return `${diag.location.file}:${diag.location.line}`;
}

/** The delivered corpus of an active profile chain, paired with the
 * path→document index CLI surfaces use to recognise corpus locations. */
export interface ProjectCorpus {
  readonly entries: readonly Entry[];
  /** The text of each corpus file that was read. */
  readonly documents: readonly DeliveredText[];
  readonly diagnostics: readonly Diagnostic[];
  readonly corpusIndex: ReadonlyMap<string, DeliveredDocument>;
}

/**
 * Load the active profile's delivered corpus (ADR-030) and build its
 * path→document index in a single pass. The one corpus-load site shared by
 * {@linkcode compileProject} and the `check` command's composite gate, so the
 * two never diverge on how the corpus is loaded or indexed. A `null` chain (no
 * active profile) yields an empty corpus and index.
 */
export async function loadProjectCorpus(
  chain: ProfileChain | null,
  frontMatterKeys: readonly string[],
): Promise<ProjectCorpus> {
  const { loadDeliveredCorpus, buildCorpusIndex } = await import(
    "../core/mod.ts"
  );
  const delivers = chain?.effective.delivers ?? [];
  const corpus = chain
    ? await loadDeliveredCorpus(
      delivers,
      readFile,
      (p) => Deno.realPath(p),
      frontMatterKeys,
    )
    : { entries: [], documents: [], diagnostics: [] };
  return {
    entries: corpus.entries,
    documents: corpus.documents,
    diagnostics: corpus.diagnostics,
    corpusIndex: buildCorpusIndex(delivers),
  };
}

/**
 * Compile project files and return the result alongside the loaded profile
 * chain and the delivered-corpus index.
 * Shared helper for commands that need the compiled graph.
 *
 * Loads the active profile's delivered corpus (ADR-030) and injects it into
 * `compile()` so every graph-consuming command (`show`, `context`,
 * `dependents`, `report`, `export`) resolves trace targets that live in a
 * profile-delivered document. A corpus-load error (e.g. a declared corpus
 * file missing from the profile package) is fatal — silently compiling with
 * a partial corpus would hide a broken profile package. The returned
 * `corpusIndex` lets callers render corpus locations without rebuilding it.
 *
 * The compile diagnostics come from the validator pipeline, the same call
 * bare `check` makes, so they include MSL-L006 and the other traceability
 * rules. `captionConventions` (from `.markspec.yaml`) and
 * `declaredUpstreamIds` (from `project.yaml` `dependencies:` and
 * `references:`) are loaded here and passed to `compile()` the way `check`
 * passes them. The diagnostics never change the exit code of the callers.
 *
 * Also loads locked upstream snapshots (federated upstream, slice 4) via
 * the shared core `loadProjectUpstreams` (#771) and injects them into the same
 * `corpusEntries` bucket passed to `compile()` — both delivered-profile
 * corpus and hydrated upstream entries are origin-carrying, read-only, and
 * injected ahead of project entries, so `compile()`'s Phase-5 corpus
 * post-pass (gated on a non-empty `corpusEntries`) covers both without a
 * compiler signature change. Unlike the corpus load, a failed upstream load
 * is soft-fail: a stale or missing `.markspec/cache/upstreams/` must not
 * abort `show`/`compile`/etc., so its diagnostics are surfaced but never
 * trigger `Deno.exit`.
 *
 * The returned `config` is the `project.yaml` this compile already loaded —
 * callers that need org-schema fields (e.g. `report`'s `dependencies:`) use
 * it instead of re-loading the file. Without `opts.projectRoot` it is the
 * `project.yaml` found from the current directory
 * ({@linkcode requireProjectConfig}, which exits 1 when there is none). With
 * `opts.projectRoot` it is the `project.yaml` of that root, or the default
 * config when that root has none or `opts.projectRoot` is `null`.
 */
export async function compileProject(
  paths: string[],
  opts: {
    withContributors?: boolean;
    /** Skip entry defaults when compiling for ID allocation. */
    applyDefaults?: boolean;
    /** Print compiler diagnostics and nested-project warnings to stderr (default true). */
    printDiagnostics?: boolean;
    /** Print default-resolution diagnostics with other compiler diagnostics (default true). */
    printDefaultDiagnostics?: boolean;
    /**
     * The project root to compile against. Omitted: the `project.yaml`
     * found from the current directory, which must exist. A string: that
     * root (its `project.yaml` is optional, as in a `.markspec.yaml`-only
     * project). `null`: no project — no profile, no upstreams, default
     * config (#845).
     */
    projectRoot?: string | null;
    /** Reuse the invocation's resolver for directory expansion. */
    resolver?: ProjectRootResolver;
    /**
     * Pipeline scope, forwarded to `compile()`. Default `true`. Pass `false`
     * when `paths` is one file or a subset, so MSL-L006 and MSL-T014 are not
     * reported for targets outside it (D8, #950).
     */
    projectWide?: boolean;
  } = {},
): Promise<{
  result: CompileResult;
  chain: ProfileChain | null;
  corpusIndex: ReadonlyMap<string, DeliveredDocument>;
  /** Delivered and locked upstream entries before compilation. */
  corpusEntries: readonly Entry[];
  /** The text of each delivered corpus file. */
  corpusDocuments: readonly DeliveredText[];
  config: ProjectConfig;
  /** Project defaults available to callers, even when compilation skips them. */
  defaults: Omit<DefaultAttributeSources, "documents"> | undefined;
  /** Tool settings for the project used in this compile. */
  toolConfig: ToolConfig | undefined;
  /** The files that were compiled, after directory arguments expanded. */
  files: string[];
}> {
  const configResult = opts.projectRoot === undefined
    ? await requireProjectConfig()
    : await loadProjectConfigAt(opts.projectRoot);
  const projectRoot = configResult.projectRoot;
  // Load the profile first so its diagnostics appear before discovery messages.
  // Discovery reads its own configuration. When both steps complete, only
  // the order of stderr lines depends on which step runs first.
  const chain = projectRoot !== undefined
    ? await loadActiveProfile(projectRoot)
    : null;
  const resolver = opts.resolver ?? await cliProjectRootResolver();
  const files = await expandPathArguments(
    paths,
    projectRoot,
    opts.printDiagnostics !== false,
    resolver,
  );
  const {
    compile,
    deriveUpstreamId,
    loadProfileForCommand,
    loadProjectUpstreams,
    loadToolConfig,
    MARKSPEC_YAML_FILENAME,
    parseLockfile,
  } = await import("../core/mod.ts");
  const toolConfig = projectRoot !== undefined
    ? (await loadToolConfig(projectRoot, readFile)).config
    : undefined;
  const projectKeys = effectiveFrontMatterKeys(toolConfig, chain?.effective);
  const corpus = await loadProjectCorpus(chain, projectKeys);
  const corpusIndex = corpus.corpusIndex;
  let corpusError = false;
  for (const diag of corpus.diagnostics) {
    console.error(
      `${diag.severity}[${diag.code}]: ` +
        `${renderDiagnosticLocation(diag, corpusIndex)} ${diag.message}`,
    );
    if (diag.severity === "error") corpusError = true;
  }
  if (corpusError) Deno.exit(1);

  // Federated upstream (slice 4): read markspec.lock and hydrate its
  // locked upstream snapshots. Soft-fail — no corpusError-style guard;
  // a missing/malformed lockfile or a cold/stale upstream cache must
  // never abort `show`/`compile`/etc.
  const lockRaw = projectRoot !== undefined
    ? await readFile(join(projectRoot, "markspec.lock"))
    : undefined;
  const lockfile = lockRaw !== undefined
    ? parseLockfile(lockRaw).lockfile
    : undefined;
  const upstreams = projectRoot !== undefined
    ? await loadProjectUpstreams(projectRoot, lockfile, readFile)
    : { entries: [], diagnostics: [] };
  for (const diag of upstreams.diagnostics) {
    console.error(
      `${diag.severity}[${diag.code}]: ` +
        `${renderDiagnosticLocation(diag, corpusIndex)} ${diag.message}`,
    );
  }

  // Validator inputs, loaded the way bare `check` loads them. A malformed
  // `.markspec.yaml` yields the default tool config here (caption
  // conventions inactive); `check` is the command that reports it.
  const defaults = toolConfig && projectRoot !== undefined
    ? {
      projectRoot,
      sourceDirectory: Deno.cwd(),
      project: {
        file: join(projectRoot, MARKSPEC_YAML_FILENAME),
        values: toolConfig.defaultAttributes,
      },
    }
    : undefined;
  const declaredUpstreamIds = [
    ...configResult.config.dependencies,
    ...configResult.config.references,
  ]
    .map((ref) => deriveUpstreamId(ref))
    .filter((id): id is string => id !== undefined);

  // Explicit file arguments can name files of another project even when
  // directory expansion is restricted to the compilation project.
  const keysByRoot = new Map<string, readonly string[]>();
  if (projectRoot !== undefined) {
    keysByRoot.set(resolve(projectRoot), projectKeys);
  }
  const keysByFile = new Map<string, readonly string[]>();
  for (const file of files) {
    const root = await resolver.ownerOf(dirname(resolve(file)));
    if (root === undefined) continue;
    let keys = keysByRoot.get(root);
    if (keys === undefined) {
      // Profile diagnostics belong to commands run for that project.
      const profile = await loadProfileForCommand(root, readFile).catch(() =>
        undefined
      );
      keys = effectiveFrontMatterKeys(
        (await loadToolConfig(root, readFile)).config,
        profile?.diagnostics.some(({ severity }) => severity === "error")
          ? undefined
          : profile?.chain?.effective,
      );
      keysByRoot.set(root, keys);
    }
    keysByFile.set(file, keys);
  }

  const withContributors = opts.withContributors ?? false;
  const corpusEntries = [...corpus.entries, ...upstreams.entries];
  const result = await compile(files, {
    captionConventions: toolConfig?.captionConventions,
    frontMatterKeys: (file) => keysByFile.get(file) ?? [],
    defaults: opts.applyDefaults === false ? false : defaults,
    declaredUpstreamIds,
    projectWide: opts.projectWide,
    readFile: (p) => Deno.readTextFile(p),
    profile: chain?.effective ?? undefined,
    statFile: (p) =>
      Deno.stat(p).then((s) => ({ mtime: s.mtime })).catch(() => undefined),
    gitFile: makeGitFile(withContributors),
    withContributors,
    corpusEntries,
  });

  if (opts.printDiagnostics !== false) {
    for (const diag of result.diagnostics) {
      if (
        opts.printDefaultDiagnostics === false &&
        result.defaultDiagnostics.some((source) =>
          source.code === diag.code && source.location === diag.location
        )
      ) continue;
      console.error(
        `${diag.severity}[${diag.code}]: ${
          renderDiagnosticLocation(diag, corpusIndex)
        } ${diag.message}`,
      );
    }
  }

  // A path that could not be read ends the command: a command that reads
  // fewer files than it was given, such as `next-id`, would otherwise give
  // an answer based on partial input.
  if (hasUnreadablePath(result.diagnostics)) {
    if (opts.printDiagnostics === false) {
      for (const { message } of result.diagnostics.filter(isUnreadablePath)) {
        console.error(`error: ${message}`);
      }
    }
    Deno.exit(1);
  }

  // Merge the corpus-load and upstream-load diagnostics into the returned
  // result so serialized artifacts (`export`/`compile --format json`)
  // surface them too — otherwise a machine consumer parsing the JSON would
  // believe the corpus/upstream state is healthy while other surfaces
  // (`check`, MCP) flag it (#674 f4). Only warning/info corpus diagnostics
  // reach here: error-severity ones already exited above; upstream
  // diagnostics reach here regardless of severity (soft-fail). Prepended so
  // they read as load-time findings, ahead of the compiler's own
  // diagnostics. The printDiagnostics option only controls stderr output.
  const merged: CompileResult = {
    ...result,
    diagnostics: [
      ...corpus.diagnostics,
      ...upstreams.diagnostics,
      ...result.diagnostics,
    ],
  };

  return {
    result: merged,
    chain,
    corpusIndex,
    corpusEntries,
    corpusDocuments: corpus.documents,
    config: configResult.config,
    defaults,
    toolConfig,
    files,
  };
}

/**
 * `true` when a diagnostic reports a file that could not be read
 * (`MSL-E000`).
 */
export function hasUnreadablePath(
  diagnostics: readonly { code: string; severity: string }[],
): boolean {
  return diagnostics.some(isUnreadablePath);
}

function isUnreadablePath(
  { code, severity }: { code: string; severity: string },
): boolean {
  return code === "MSL-E000" && severity === "error";
}

async function isDirectoryArgument(path: string): Promise<boolean> {
  try {
    return (await Deno.stat(path)).isDirectory;
  } catch {
    // A path that cannot be examined is reported by the compiler.
    return false;
  }
}

/**
 * Replace each directory in `paths` with the files below it, as a directory
 * argument of `check`, `lint` and `fmt` expands (`resolveScope`): gitignore,
 * hidden-directory skips and `.markspec.yaml` `exclude:` apply. Other
 * arguments, including a path that does not exist or that cannot be read
 * with `stat`, stay as they are, so the compiler reports an unreadable one.
 *
 * Files of a nested project, one with its own `.markspec.yaml` or
 * `project.yaml`, are skipped: they belong to another profile than the one
 * the caller compiles with. By default, one warning on standard error names
 * each skipped nested project. A file is kept once, even when two arguments
 * name it differently (`docs/a.md` and `./docs/a.md`).
 *
 * @param projectRoot - The project root the caller compiles for.
 * @param warnOnNestedProjects - Whether to warn when skipping nested projects.
 * @param resolver - The invocation's project resolver, if already created.
 */
export async function expandPathArguments(
  paths: readonly string[],
  projectRoot?: string,
  warnOnNestedProjects = true,
  resolver?: ProjectRootResolver,
): Promise<string[]> {
  const out = new Map<string, string>();
  const add = (file: string) => {
    const key = resolve(file);
    if (!out.has(key)) out.set(key, file);
  };
  const warned = new Set<string>();
  for (const arg of paths) {
    if (!await isDirectoryArgument(arg)) {
      add(arg);
      continue;
    }
    const scope = await resolveScope([arg], {
      verb: "reading",
      quiet: true,
      silent: true,
    }, resolver);
    for (const group of scope.groups) {
      const root = group.projectRoot;
      if (
        projectRoot !== undefined && root !== undefined &&
        resolve(root) !== resolve(projectRoot)
      ) {
        if (warnOnNestedProjects && !warned.has(root)) {
          warned.add(root);
          console.error(
            `warning: skipped the files of the nested project at ${root}: ` +
              `they belong to that project, not to ${projectRoot}`,
          );
        }
        continue;
      }
      for (const file of group.files) add(file);
    }
  }
  return [...out.values()];
}

/**
 * RFC-4180 quoting: surround with double quotes when the value contains
 * a comma, a double quote, a carriage return, or a newline; double any
 * embedded quotes inside.
 */
export function csvQuote(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

/** Deno-backed I/O implementation for `core/discovery`. CLI entry
 * points are allowed to use `Deno.*` APIs. */
export function denoDiscoveryIO(): DiscoveryIO {
  return {
    readDir: (path: string) => Deno.readDir(path),
    readFile: async (path: string) => {
      try {
        return await Deno.readTextFile(path);
      } catch {
        return undefined;
      }
    },
  };
}

/** Files of one invocation that belong to the same project. */
export interface ScopeGroup {
  /** The project root of these files, as the LSP resolves it (see
   * {@linkcode resolveScope}), or `undefined` when no config file is above
   * them. */
  readonly projectRoot: string | undefined;
  /** Files to operate on (absolute for discovered, verbatim for explicit).
   * In a bare `check`, this is also the file set `markspec lock` pins for
   * this root ({@linkcode projectCollectOptions}), so the lockfile drift
   * gate (MSL-L212) compares against it. (A bare `fmt` walks Markdown
   * files only.) */
  readonly files: string[];
}

/** Resolved invocation scope for a file-consuming verb. */
export interface ResolvedScope {
  /**
   * The files grouped by project root. Explicit arguments: in the order the
   * first file of each group appeared, at least one group. Bare invocation:
   * the project root of the current directory first, then each project
   * nested below it, sorted by path. Each group is validated with its own
   * profile and tool config (#845).
   */
  readonly groups: readonly ScopeGroup[];
  /** True when no args were given — the whole-project case. Drives
   * project-wide-only gates (MSL-L006, lockfile drift). */
  readonly projectWide: boolean;
}

/** Load the tool settings of `root`, or print its configuration errors and exit. */
async function loadToolConfigOrExit(root: string): Promise<ToolConfig> {
  const { loadToolConfig } = await import("../core/mod.ts");
  // A malformed .markspec.yaml IS surfaced — silently falling back to "no
  // excludes" would widen file discovery in a way the author never
  // intended, matching the prior ConfigError-is-fatal posture.
  const toolConfigResult = await loadToolConfig(root, readFile);
  const toolConfigErrors = toolConfigResult.diagnostics.filter(
    (d) => d.severity === "error",
  );
  if (toolConfigErrors.length > 0) {
    for (const d of toolConfigErrors) {
      console.error(`error: ${d.message}`);
    }
    Deno.exit(1);
  }
  return toolConfigResult.config;
}

/** The user's home folder, or `undefined` when it is unknown or the
 * environment cannot be read (no `--allow-env`). */
function homeDir(): string | undefined {
  try {
    return Deno.env.get("HOME") ?? Deno.env.get("USERPROFILE");
  } catch {
    return undefined;
  }
}

/** The {@linkcode ProjectRootResolver} the CLI uses: real file system, and
 * the user's home folder as the upper limit of the walk up. */
export async function cliProjectRootResolver(): Promise<ProjectRootResolver> {
  const { createProjectRootResolver } = await import("../core/mod.ts");
  return createProjectRootResolver(denoDiscoveryIO(), { homeDir: homeDir() });
}

/**
 * Resolve one compilation project for explicit paths with the same ownership
 * rule as {@linkcode resolveScope}. Look up a directory from itself and any
 * other path from its parent. An unowned path uses the nearest `project.yaml`
 * at or above the working directory. Exits 1 when that fallback is missing
 * or when the paths resolve to different projects.
 */
export async function resolvePathProject(
  command: string,
  paths: readonly string[],
  silent = false,
): Promise<{ projectRoot: string; resolver: ProjectRootResolver }> {
  const resolver = await cliProjectRootResolver();
  const warnHiddenConfig = hiddenConfigReporter(silent);
  const roots = new Set<string>();
  let fallback: string | undefined;
  for (const path of paths) {
    const absolute = resolve(path);
    const dir = await isDirectoryArgument(path) ? absolute : dirname(absolute);
    const owner = await resolver.ownerOf(dir);
    await warnHiddenConfig(path, dir, owner);
    if (owner !== undefined) {
      roots.add(owner);
    } else {
      fallback ??= await discoverProjectRoot(Deno.cwd(), readFile);
      if (fallback === undefined) exitNoProjectConfig();
      roots.add(fallback);
    }
  }
  if (roots.size > 1) {
    console.error(
      `error: ${command}: paths resolve to different project roots: ` +
        `${[...roots].join(", ")}. Please pass paths of one project.`,
    );
    Deno.exit(1);
  }
  const [projectRoot] = roots;
  return { projectRoot, resolver };
}

/**
 * The project root of the current folder, resolved like a bare `check`
 * ({@linkcode cliProjectRootResolver}). When no `project.yaml` or
 * `.markspec.yaml` is at or above the current folder, prints an error and
 * exits 1. Used by `lock`, `sync` and `compile --frozen`.
 */
export async function requireCwdProjectRoot(
  resolver?: ProjectRootResolver,
): Promise<string> {
  const projectResolver = resolver ?? await cliProjectRootResolver();
  const root = await projectResolver.ownerOf(Deno.cwd());
  if (root === undefined) {
    exitNoProjectRoot("run 'markspec init' to create one");
  }
  return root;
}

/** Print the "no project root found" error with a last `hint` line, and
 * exit 1. */
function exitNoProjectRoot(hint: string): never {
  console.error("error: no project root found");
  console.error(`  searched from ${Deno.cwd()} to filesystem root`);
  console.error("  a project.yaml or .markspec.yaml marks a project root");
  console.error(`  ${hint}`);
  Deno.exit(1);
}

/**
 * The project roots nested below `root`, as the resolver sees them from
 * the outermost project root above `root`: a config that the outermost
 * project or an intermediate one hides is not a root. Computing them from
 * `root` alone would apply only `root`'s own `exclude:` list. A config inside
 * a separate git checkout is not hidden this way (#1170).
 */
async function nestedRootsBelow(
  root: string,
  resolver: ProjectRootResolver,
): Promise<string[]> {
  const { isWithin } = await import("../core/mod.ts");
  const outermost = await resolver.outermostOf(root) ?? root;
  const all = [outermost, ...await resolver.nestedRoots(outermost)];
  return all.filter((r) => r !== root && isWithin(root, r));
}

/**
 * List folders from the outermost enclosing project root down to `root`,
 * including folders without a project config. If the outermost root is
 * unknown or is not an ancestor, return only `root`. The outermost root stops
 * at a git checkout top (#1170), so the layers of an enclosing project are not
 * included for a project in a separate checkout.
 */
export async function syncMappingFolders(
  root: string,
  resolver?: ProjectRootResolver,
): Promise<string[]> {
  const projectResolver = resolver ?? await cliProjectRootResolver();
  const outermost = await projectResolver.outermostOf(root);
  const folders = [root];
  if (outermost === root) return folders;
  let current = root;
  while (outermost !== undefined) {
    const parent = dirname(current);
    if (parent === current) break;
    folders.push(parent);
    if (parent === outermost) return folders.reverse();
    current = parent;
  }
  return [root];
}

/**
 * The walk options that define the files of the project at `root`: its own
 * `.markspec.yaml` `exclude:` list, the `.gitignore` files from the
 * outermost project root above it down to `root` (when `root` is nested and
 * in the same git checkout; the `.gitignore` files above a checkout top do not
 * apply, #1170), and the roots of the projects nested below it, whose files are skipped.
 * `markspec lock` pins the entries of exactly these files, and its
 * checkers (`check` MSL-L212, `compile --frozen`, `doctor`, the `fmt`
 * reference index) use the same set, whatever the current folder.
 */
export async function projectCollectOptions(
  root: string,
  resolver?: ProjectRootResolver,
  profile?: EffectiveProfile | null,
): Promise<CollectOptions> {
  const projectResolver = resolver ?? await cliProjectRootResolver();
  const outermost = await projectResolver.outermostOf(root);
  const toolConfig = await loadToolConfigOrExit(root);
  return {
    exclude: toolConfig.exclude,
    frontMatterKeys: effectiveFrontMatterKeys(toolConfig, profile),
    inheritGitignoreFrom: outermost !== undefined && outermost !== root
      ? outermost
      : undefined,
    nestedRoots: await nestedRootsBelow(root, projectResolver),
  };
}

/**
 * The parsed entries of every file of the project that owns `filePath`.
 * The resolver finds the owner from the file's parent directory. The walk
 * uses {@linkcode projectCollectOptions} for `.gitignore`, `.markspec.yaml`
 * `exclude:`, and nested project boundaries. Returns an empty list when no
 * `project.yaml` or `.markspec.yaml` is at or above the file's folder.
 * `insert` adds these entries before it mints a display ID (#1047). Parse
 * diagnostics are not printed. Exits 1 when a discovered file cannot be
 * read or the project's `.markspec.yaml` is malformed.
 */
export async function owningProjectEntries(
  filePath: string,
  resolver?: ProjectRootResolver,
  profile?: EffectiveProfile,
): Promise<Entry[]> {
  const projectResolver = resolver ?? await cliProjectRootResolver();
  const root = await projectResolver.ownerOf(dirname(resolve(filePath)));
  if (root === undefined) return [];
  return await collectProjectEntriesOrExit(
    root,
    denoDiscoveryIO(),
    await projectCollectOptions(root, projectResolver, profile),
  );
}

/**
 * Walk `root` and every project nested below it (the nested roots the
 * resolver sees from the outermost project root above `root`) the way the
 * LSP indexes a
 * workspace opened at `root`: each project root is walked with its own
 * `.markspec.yaml` `exclude:` list and the `.gitignore` files of the
 * outermost project above it, and a file belongs to the nearest project
 * root above it. Returns one group per project root, `root` first, then the
 * nested roots sorted by path.
 */
async function walkProjects(
  root: string,
  resolver: ProjectRootResolver,
  extensions: ReadonlySet<string>,
): Promise<ScopeGroup[]> {
  const { discoverFiles, nearestRoot } = await import("../core/mod.ts");
  const io = denoDiscoveryIO();
  const roots = [root, ...await nestedRootsBelow(root, resolver)];
  // Inherit from the outermost project, not from `root`: a bare invocation
  // inside a nested project then walks it as one from the parent does.
  const outermost = await resolver.outermostOf(root) ?? root;
  const groups: ScopeGroup[] = [];
  for (const projectRoot of roots) {
    const { exclude } = await loadToolConfigOrExit(projectRoot);
    const files: string[] = [];
    // A nested project's walk also applies the `.gitignore` files between
    // the outermost root and its own root (not the enclosing `exclude:`
    // lists), so it skips the files those `.gitignore` files ignore. The
    // walk itself drops the files of folders above a git checkout top.
    const inheritGitignoreFrom = projectRoot === outermost
      ? undefined
      : outermost;
    for await (
      const f of discoverFiles(projectRoot, io, {
        extensions,
        exclude,
        inheritGitignoreFrom,
      })
    ) {
      if (nearestRoot(dirname(f), roots) === projectRoot) files.push(f);
    }
    groups.push({ projectRoot, files });
  }
  return groups;
}

/**
 * The warning for an explicit file whose nearest `project.yaml` or
 * `.markspec.yaml` is hidden by an enclosing project (#845).
 *
 * An excluded or gitignored folder can be re-included with `exclude:`
 * negations in the enclosing project's `.markspec.yaml`. A hidden folder
 * (a path segment starting with `.`) is not a project root, whatever the
 * negations, unless it is inside a separate git checkout (#1170): the
 * warning suggests renaming it instead.
 */
export function hiddenConfigWarning(
  file: string,
  hiddenRoot: string,
  owner: string,
): string {
  const rel = (path: string) =>
    relative(Deno.cwd(), path).split(SEPARATOR).join("/");
  const dir = (path: string) => rel(path) === "" ? "." : `${rel(path)}/`;
  const where = rel(owner) === "" ? "the current directory" : `${rel(owner)}/`;
  const config = rel(owner) === ""
    ? ".markspec.yaml"
    : `${rel(owner)}/.markspec.yaml`;
  const folder = relative(owner, hiddenRoot).split(SEPARATOR).join("/");
  const hiddenSegment = folder.split("/").find((part) => part.startsWith("."));
  const head = `warning: ${file}: the project config in ${dir(hiddenRoot)} ` +
    `is ignored, because the enclosing project (${where}) hides that folder ` +
    "(its .markspec.yaml exclude:, a .gitignore entry, a built-in skip such " +
    "as build/, or a hidden folder). The file is processed with the profile " +
    "and configuration of that project. ";
  if (hiddenSegment !== undefined) {
    return head +
      `To keep ${dir(hiddenRoot)} a project, rename the hidden folder ` +
      `"${hiddenSegment}": a folder whose name starts with "." is never a ` +
      "project root, even when exclude: re-includes it.";
  }
  // Re-include every folder on the way: an excluded parent stays excluded
  // otherwise (exclude: ["**"] hides a/ as well as a/b/).
  const segments = folder.split("/");
  const negations = [
    ...segments.map((_, i) => `"!${segments.slice(0, i + 1).join("/")}/"`),
    `"!${folder}/**"`,
  ];
  return head +
    `To keep ${dir(hiddenRoot)} a project, re-include it in the exclude: ` +
    `list of ${config}, for example ${negations.slice(0, -1).join(", ")} ` +
    `and ${negations[negations.length - 1]}.`;
}

/** Warn once per hidden config for the explicit paths in an invocation. */
function hiddenConfigReporter(silent = false) {
  const warned = new Set<string>();
  const nearestConfigs = new Map<string, string | undefined>();
  return async (path: string, dir: string, owner: string | undefined) => {
    if (silent || owner === undefined) return;
    let nearest = nearestConfigs.get(dir);
    if (!nearestConfigs.has(dir)) {
      nearest = await resolveConfigRoot(dir, readFile);
      nearestConfigs.set(dir, nearest);
    }
    if (nearest !== undefined && nearest !== owner && !warned.has(nearest)) {
      warned.add(nearest);
      console.error(hiddenConfigWarning(path, nearest, owner));
    }
  };
}

/**
 * Shared scope resolution for `check` / `lint` / `fmt`. Project roots are
 * resolved the way the LSP and the MCP server resolve them (#845), so the
 * same file is checked with the same project, profile and `markspec.lock`
 * on every surface:
 *
 *   - no args  → whole project via gitignore-aware discovery, with a
 *     one-line scope header on stderr. The project root is the owner of the
 *     current directory, found the same way as for explicit arguments
 *     ({@linkcode createProjectRootResolver}). Projects nested below it (found as the LSP finds them
 *     from the outermost project root: configs in hidden, gitignored or
 *     excluded folders do not count) form
 *     their own groups; each project's `.markspec.yaml` `exclude:` list
 *     applies to its own walk;
 *   - explicit args → files verbatim; a directory expands to the files of
 *     the bare walk of its project that lie below it (so `check .` at a
 *     project root checks the bare file set), or to every relevant file
 *     below it when no project is above it. Each file's project root is
 *     resolved from the file's own directory, not from the current
 *     directory: the nearest config root, unless an enclosing project
 *     hides that config, in which case the enclosing project owns the file
 *     ({@linkcode createProjectRootResolver}). Files are grouped by that
 *     root.
 *
 * Exits 1 (with a hint) when no args are given and no project root is
 * found, when a `.markspec.yaml` is malformed, or when an explicit path
 * does not exist.
 *
 * @param resolver - The invocation's project resolver, if already created.
 */
export async function resolveScope(
  args: string[],
  opts: {
    /** Header verb, e.g. "checking" / "formatting" / "linting". */
    verb: string;
    /** Extension filter; defaults to RELEVANT_EXTENSIONS. */
    extensions?: ReadonlySet<string>;
    /** Suppress the scope header (set for -q and --format json). */
    quiet?: boolean;
    /**
     * Suppress warnings on standard error (set for -q only: a warning on
     * standard error does not disturb --format json).
     */
    silent?: boolean;
  },
  resolver?: ProjectRootResolver,
): Promise<ResolvedScope> {
  const {
    discoverFiles,
    isWithin,
    RELEVANT_EXTENSIONS,
  } = await import("../core/mod.ts");
  const extensions = opts.extensions ?? RELEVANT_EXTENSIONS;
  const io = denoDiscoveryIO();
  resolver ??= await cliProjectRootResolver();

  if (args.length === 0) {
    const projectRoot = await resolver.ownerOf(Deno.cwd());
    if (projectRoot === undefined) {
      exitNoProjectRoot(
        "run 'markspec init' to create one, or pass explicit files",
      );
    }
    const groups = await walkProjects(projectRoot, resolver, extensions);
    if (!opts.quiet) {
      const total = groups.reduce((n, g) => n + g.files.length, 0);
      const projects = groups.length > 1 ? ` (${groups.length} projects)` : "";
      console.error(
        `${opts.verb} ${total} file(s) under ${projectRoot}${projects}`,
      );
    }
    return { groups, projectWide: true };
  }

  const files: string[] = [];
  // The bare walk of each project, reused by every directory argument of
  // that project.
  const walks = new Map<string, string[]>();
  let firstArgDir: string | undefined;
  for (const arg of args) {
    let info: Deno.FileInfo;
    try {
      info = await Deno.stat(arg);
    } catch {
      console.error(`error: ${arg}: no such file or directory`);
      Deno.exit(1);
    }
    const argDir = info.isDirectory ? resolve(arg) : dirname(resolve(arg));
    firstArgDir ??= argDir;
    if (!info.isDirectory) {
      files.push(arg);
      continue;
    }
    const owner = await resolver.ownerOf(argDir);
    if (owner === undefined) {
      for await (const f of discoverFiles(arg, io, { extensions })) {
        files.push(f);
      }
      continue;
    }
    let walked = walks.get(owner);
    if (walked === undefined) {
      walked = (await walkProjects(owner, resolver, extensions))
        .flatMap((g) => g.files);
      walks.set(owner, walked);
    }
    // Keep the path form of the argument (relative stays relative), as the
    // plain directory walk does.
    for (const f of walked) {
      if (isWithin(argDir, f)) files.push(join(arg, relative(argDir, f)));
    }
  }

  // No file to operate on: keep one group rooted at the project of the
  // first argument, so the command still loads (and reports on) the
  // profile of the folder it was asked about.
  if (files.length === 0) {
    const projectRoot = firstArgDir === undefined
      ? undefined
      : await resolver.ownerOf(firstArgDir);
    return { groups: [{ projectRoot, files }], projectWide: false };
  }

  // Group the files by the project root that owns each file. The resolver
  // caches its answer per directory: files of one folder share one lookup.
  const groups = new Map<string | undefined, string[]>();
  const warnHiddenConfig = hiddenConfigReporter(opts.silent);
  for (const file of files) {
    const dir = dirname(resolve(file));
    const root = await resolver.ownerOf(dir);
    await warnHiddenConfig(file, dir, root);
    const group = groups.get(root);
    if (group) group.push(file);
    else groups.set(root, [file]);
  }
  return {
    groups: [...groups].map(([projectRoot, groupFiles]) => ({
      projectRoot,
      files: groupFiles,
    })),
    projectWide: false,
  };
}
