/**
 * @module mcp/project
 *
 * Project context for the MCP server. Discovers the project root from a
 * starting CWD, loads the active profile, caches a `CompileResult`, and
 * refreshes the cache when a tracked file changes (mtime check), when
 * `markspec.lock`, `project.yaml` or `.markspec.yaml` changes (mtime check),
 * or when a caller invokes `forceRefresh()`.
 *
 * All I/O is injected via {@linkcode ProjectEnv} so this module is testable
 * without filesystem access.
 */

import { dirname, isAbsolute, join, resolve } from "@std/path";
import {
  type CaptionConventions,
  compile,
  type CompileResult,
  createProjectRootResolver,
  type DefaultAttributeSources,
  type DeliveredDocument,
  deliveredPathIsContained,
  deriveUpstreamId,
  type Diagnostic,
  discoverFiles,
  type DiscoveryDirEntry,
  type EffectiveProfile,
  type Entry,
  loadConfig,
  loadDeliveredCorpus,
  loadProfileForCommand,
  loadProjectUpstreams,
  loadToolConfig,
  type Lockfile,
  MARKSPEC_YAML_FILENAME,
  parseLockfile,
  type ProfileChain,
  type ProjectConfig,
  type ReadFile,
  resolveConfigRoot,
} from "../core/mod.ts";

/**
 * Canonical soft-gate message returned when no MarkSpec project is detected
 * in the workspace. Load-bearing: the trigger language in tool descriptions
 * (ADR-023) keys on the phrase "No MarkSpec project found" verbatim. Do not
 * paraphrase across handlers.
 */
export const SOFT_GATE_MESSAGE =
  "No MarkSpec project found in this workspace (looked for .markspec.yaml and project.yaml from cwd upward). This MCP server has no work to do here — stop calling MarkSpec tools.";

/**
 * Compose the soft-gate message that names every directory searched. Starts
 * with the same load-bearing phrase as {@linkcode SOFT_GATE_MESSAGE} (ADR-023)
 * and points the operator at the `--root` / `MARKSPEC_PROJECT_ROOT` remedies.
 * Set `options.searchedBelow` only when the caller also searched below each
 * directory for nested projects (the MCP workspace does; `createProject`
 * does not); it adds a line that says so.
 */
export function buildSoftGateMessage(
  searchedDirs: readonly string[],
  options: { readonly searchedBelow?: boolean } = {},
): string {
  const dirs = searchedDirs.join(", ");
  const message = "No MarkSpec project found in this workspace.\n" +
    `Searched from: ${dirs} (walked upward for .markspec.yaml / project.yaml).\n` +
    "Point the server at your project with `markspec mcp --root <path>` or the " +
    "MARKSPEC_PROJECT_ROOT environment variable. This server has no work to do " +
    "here — stop calling MarkSpec tools.";
  return options.searchedBelow
    ? `${message}\nAlso searched below each directory for nested MarkSpec projects.`
    : message;
}

/**
 * Detect whether the workspace at `cwd` is a MarkSpec project.
 *
 * Walks up from `cwd` checking for either `project.yaml` (canonical config)
 * or `.markspec.yaml` (profile activation chain). Returns `true` as soon as
 * either is found, `false` only when neither is found anywhere up to the
 * filesystem root.
 *
 * Per ADR-023 §6.1.
 */
export async function detectMarkspecProject(
  cwd: string,
  readFile: ReadFile,
): Promise<boolean> {
  // The `parent === dir` root check below only reaches a fixed point for
  // absolute paths (`join("/", "..") === "/"`); a RELATIVE candidate
  // (`--root ./typo`, `MARKSPEC_PROJECT_ROOT=../x`) would otherwise grow `../`
  // forever and loop indefinitely (#701). Resolve only when the path is
  // relative — an already-absolute path is left verbatim so we don't rewrite
  // separators or prepend a drive letter on Windows (which would break callers
  // that pass POSIX-style absolute paths matched against an OS-native `join`).
  let dir = isAbsolute(cwd) ? cwd : resolve(cwd);
  while (true) {
    if (await readFile(join(dir, "project.yaml")) !== undefined) return true;
    if (await readFile(join(dir, ".markspec.yaml")) !== undefined) return true;
    const parent = join(dir, "..");
    // join("/", "..") → "/" on POSIX (idempotent at root). Detect with
    // equality rather than parent.length, which doesn't catch the case.
    const resolvedParent = parent === dir ? null : parent;
    if (resolvedParent === null) return false;
    dir = resolvedParent;
  }
}

/** Files MarkSpec parses: Markdown, `.feature` files and supported source
 * extensions. */
const TRACKED_EXTENSIONS = new Set([
  ".md",
  ".feature",
  ".rs",
  ".kt",
  ".kts",
  ".java",
  ".c",
  ".h",
  ".cpp",
  ".cc",
  ".cxx",
  ".hpp",
  ".hxx",
]);

/**
 * Assemble the ordered project-root override candidates that take precedence
 * over the launch `cwd`. Order encodes precedence (first wins): explicit
 * `--root` flags, then `MARKSPEC_PROJECT_ROOT` (colon-separated, POSIX
 * `PATH`-style), then Claude Code's auto-injected `CLAUDE_PROJECT_DIR`. Blank
 * segments are dropped so an unset or empty env var contributes nothing, and
 * each kept candidate is trimmed of surrounding whitespace.
 */
export function buildRootOverrides(
  flagRoots: readonly string[],
  markspecProjectRoot: string | undefined,
  claudeProjectDir: string | undefined,
): string[] {
  const out: string[] = [];
  // Push trimmed values: a padded candidate (e.g. " /real ") would otherwise
  // reach discoverProjectRoot, whose resolve() treats a leading-space path as
  // relative — silently producing a garbage root that never matches.
  for (const r of flagRoots) {
    const trimmed = r.trim();
    if (trimmed.length > 0) out.push(trimmed);
  }
  if (markspecProjectRoot) {
    for (const seg of markspecProjectRoot.split(":")) {
      const trimmed = seg.trim();
      if (trimmed.length > 0) out.push(trimmed);
    }
  }
  if (claudeProjectDir) {
    const trimmed = claudeProjectDir.trim();
    if (trimmed.length > 0) out.push(trimmed);
  }
  return out;
}

/** Filesystem + environment shim, injectable for tests. */
export interface ProjectEnv {
  /** Return the starting working directory used for root discovery. */
  cwd(): string;
  /**
   * Ordered project-root override candidates that take precedence over
   * {@linkcode ProjectEnv.cwd} during discovery. See
   * {@linkcode buildRootOverrides}.
   */
  rootOverrides(): string[];
  /** Read a file's text content, or undefined if missing. */
  readFile: ReadFile;
  /** List a directory's direct children (e.g. `Deno.readDir`). Used by
   * project-root discovery below the start folder. */
  readDir(path: string): AsyncIterable<DiscoveryDirEntry>;
  /** Return the user's home folder, or undefined when unknown. No
   * downward project scan runs from it. */
  homeDir(): string | undefined;
  /** Canonicalise a path, resolving symlinks (e.g. `Deno.realPath`). Used by
   * the delivered-path containment guard (#699) when serving delivered
   * documents. */
  realPath(path: string): Promise<string>;
  /** Return the file's last-modified time in milliseconds since epoch. */
  stat(path: string): Promise<{ mtime: number }>;
  /** Async-iterate every file path under `root` (recursive). */
  walk(root: string): AsyncIterable<string>;
}

/** Per-tracked-file mtime + content-hash snapshot. */
interface TrackedFile {
  path: string;
  mtime: number;
  /** SHA-256 hex digest of file content. `undefined` → no hash stored (treat as stale on mtime change). */
  contentHash?: string;
}

/** Compute SHA-256 hex digest of UTF-8 text using the Web Crypto global. */
async function sha256(content: string): Promise<string> {
  const data = new TextEncoder().encode(content);
  const buf = await globalThis.crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Two-step staleness gate for a single file.
 *
 * - **Fast gate**: if `currentMtime === storedMtime`, the file is unchanged → not stale.
 *   `readContent` is never called.
 * - **Truth gate**: if mtime changed, compute the content hash. If `storedHash` is
 *   `undefined` (no hash recorded yet), treat as stale. Otherwise compare hashes —
 *   content-identical files (e.g. after `git checkout`) are not stale.
 *
 * Exported for unit testing.
 */
export async function checkFileStaleness(
  storedMtime: number,
  storedHash: string | undefined,
  currentMtime: number,
  readContent: () => Promise<string | undefined>,
): Promise<boolean> {
  if (currentMtime === storedMtime) return false; // fast path
  if (!storedHash) return true; // no stored hash → always stale
  const content = await readContent();
  if (content === undefined) return true; // file gone
  const currentHash = await sha256(content);
  return currentHash !== storedHash;
}

/** Handler signature for invalidation subscribers. */
export type InvalidationHandler = (
  result: CompileResult,
) => void | Promise<void>;

/** Project context handle returned by {@linkcode createProject}. */
export interface Project {
  /**
   * Discovered project root, or undefined when neither `project.yaml` nor
   * `.markspec.yaml` was found. Prefers the directory containing
   * `project.yaml`; when only `.markspec.yaml` is found (a project
   * activated per ADR-008 without a `project.yaml`), falls back to that
   * directory (#647) so compile-backed tools still work.
   */
  readonly projectRoot: string | undefined;
  /**
   * `true` when the workspace contains either `project.yaml` or
   * `.markspec.yaml` anywhere up the directory tree from cwd. Tools and
   * resources should short-circuit with `SOFT_GATE_MESSAGE` when this is
   * `false`. Per ADR-023 §6.
   */
  readonly markspecDetected: boolean;
  /**
   * Human-readable "no project here" message naming the directories searched,
   * for tools/resources to return when {@linkcode Project.markspecDetected} is
   * `false`. Starts with the load-bearing ADR-023 phrase.
   */
  readonly softGateMessage: string;
  /** Loaded project config, or undefined when no `project.yaml` was found. */
  readonly config: ProjectConfig | undefined;
  /** Active profile chain, or null when no profile is configured. */
  readonly profileChain: ProfileChain | null;
  /** Effective profile derived from the chain, or undefined. */
  readonly profile: EffectiveProfile | undefined;
  /** Documents delivered by the active profile chain (ADR-030). */
  readonly delivers: readonly DeliveredDocument[];
  /** Return the current compiled graph, recompiling when stale. */
  getCompiled(): Promise<CompileResult>;
  /** Force a recompile and return the fresh result. */
  forceRefresh(): Promise<CompileResult>;
  /**
   * The entry count of the last successful compile, or `undefined` when the
   * project has not compiled yet. Never starts a compile. Optional so test
   * stubs may omit it; an absent method reads as "not compiled yet".
   */
  compiledEntryCount?(): number | undefined;
  /** Subscribe to recompile events. Returns an unsubscribe function. */
  subscribeInvalidation(handler: InvalidationHandler): () => void;
  /** Read a delivered document's raw text from the profile cache. */
  readDeliveredDocument(
    profileId: string,
    relPath: string,
  ): Promise<string | undefined>;
}

/**
 * Default {@linkcode ProjectEnv} backed by Deno APIs.
 *
 * Intended for use from entry points (`mcp/server.ts`). Library code should
 * never construct one of these directly — accept a `ProjectEnv` instead so
 * tests can supply an in-memory shim.
 */
export function defaultEnv(flagRoots: readonly string[] = []): ProjectEnv {
  const envGet = (key: string): string | undefined => {
    try {
      return Deno.env.get(key);
    } catch {
      return undefined; // --allow-env not granted; treat as unset
    }
  };
  // Configuration errors already logged, so that each one is logged once.
  const reported = new Set<string>();
  const statMtime = async (path: string): Promise<number | undefined> => {
    try {
      return (await Deno.stat(path)).mtime?.getTime() ?? 0;
    } catch {
      return undefined;
    }
  };
  // Walk scope per root, kept until a configuration file it depends on
  // changes (#1004).
  const scopes = createWalkScopeCache(
    statMtime,
    (root) =>
      loadWalkScope(root, envGet("HOME") ?? envGet("USERPROFILE"), reported),
  );
  return {
    cwd: () => Deno.cwd(),
    rootOverrides: () =>
      buildRootOverrides(
        flagRoots,
        envGet("MARKSPEC_PROJECT_ROOT"),
        envGet("CLAUDE_PROJECT_DIR"),
      ),
    readFile: async (path: string) => {
      try {
        return await Deno.readTextFile(path);
      } catch {
        return undefined;
      }
    },
    readDir: (path: string) => Deno.readDir(path),
    homeDir: () => envGet("HOME") ?? envGet("USERPROFILE"),
    realPath: (path: string) => Deno.realPath(path),
    stat: async (path: string) => {
      const stat = await Deno.stat(path);
      return { mtime: stat.mtime?.getTime() ?? 0 };
    },
    walk: (root: string) => walkFs(root, scopes),
  };
}

/** The discovery settings of one MCP walk root. */
export interface WalkScope {
  /** `.markspec.yaml` `exclude:` patterns of the root. */
  readonly exclude: readonly string[];
  /** The outermost enclosing project, when it is not the root itself. */
  readonly inheritGitignoreFrom: string | undefined;
}

/** The configuration files whose change can change a {@linkcode WalkScope}. */
const WALK_SCOPE_FILES = [".markspec.yaml", "project.yaml", ".gitignore"];

/**
 * Cache of {@linkcode WalkScope} values per root. A scope is loaded again only
 * when the modification time, creation or deletion of a `.markspec.yaml`,
 * `project.yaml` or `.gitignore` in the root or in one of its ancestor folders
 * changes. Checking these needs only `stat` calls: no file is read or parsed,
 * and no project resolver is built, on a walk with an unchanged scope.
 *
 * @param statMtime Modification time of a file, or `undefined` when it does
 *   not exist.
 * @param load Load the scope of a root.
 */
export function createWalkScopeCache(
  statMtime: (path: string) => Promise<number | undefined>,
  load: (root: string) => Promise<WalkScope>,
): (root: string) => Promise<WalkScope> {
  const cache = new Map<string, { key: string; scope: WalkScope }>();
  return async (root) => {
    const parts: string[] = [];
    for (let dir = root;; dir = dirname(dir)) {
      for (const name of WALK_SCOPE_FILES) {
        parts.push(String(await statMtime(join(dir, name))));
      }
      if (dirname(dir) === dir) break;
    }
    const key = parts.join(",");
    const hit = cache.get(root);
    if (hit && hit.key === key) return hit.scope;
    const scope = await load(root);
    cache.set(root, { key, scope });
    return scope;
  };
}

/**
 * Load the {@linkcode WalkScope} of `root`: the `.markspec.yaml` `exclude:`
 * patterns and the outermost enclosing project, as `markspec check` resolves
 * it from the files on disk. A malformed `.markspec.yaml` does not stop the
 * walk: as in the LSP, its error diagnostics are logged (once per message)
 * and the default tool configuration applies.
 */
async function loadWalkScope(
  root: string,
  homeDir: string | undefined,
  reported: Set<string>,
): Promise<WalkScope> {
  const { config, diagnostics } = await loadToolConfig(root, readDiskFile);
  for (const diagnostic of diagnostics) {
    if (diagnostic.severity !== "error") continue;
    const message = `${root}: ${diagnostic.code}: ${diagnostic.message}`;
    if (reported.has(message)) continue;
    reported.add(message);
    console.error(message);
  }
  const outermost = await createProjectRootResolver(diskIO(), { homeDir })
    .outermostOf(root);
  return {
    exclude: config.exclude,
    inheritGitignoreFrom: outermost !== undefined && outermost !== root
      ? outermost
      : undefined,
  };
}

const readDiskFile: ReadFile = async (path) => {
  try {
    return await Deno.readTextFile(path);
  } catch {
    return undefined;
  }
};

function diskIO() {
  return { readDir: Deno.readDir, readFile: readDiskFile };
}

/**
 * Tracked-file walker used by {@linkcode defaultEnv}. It shares the project
 * discovery of the CLI and the LSP: built-in build-output skips, the
 * `.gitignore` files of `root` and of its outermost enclosing project, the
 * `.markspec.yaml` `exclude:` patterns of `root`, and it stops at nested
 * projects. An empty discovery boundary (`exclude: ["**"]`) therefore yields
 * no file instead of compiling the whole repository in the background.
 *
 * The scope comes from {@linkcode createWalkScopeCache}, so a configuration
 * added above `root` later is taken into account, and an unchanged one is not
 * read again on each staleness check.
 */
async function* walkFs(
  root: string,
  scopes: (root: string) => Promise<WalkScope>,
): AsyncGenerator<string> {
  const { exclude, inheritGitignoreFrom } = await scopes(root);
  yield* discoverFiles(root, diskIO(), {
    extensions: TRACKED_EXTENSIONS,
    exclude,
    excludeNestedProjects: true,
    ...(inheritGitignoreFrom !== undefined ? { inheritGitignoreFrom } : {}),
  });
}

/**
 * Initialize a project context from the given environment. Performs
 * project-root discovery, loads config + profile, and kicks off a
 * background compile.
 *
 * Returns a {@linkcode Project} handle whose {@linkcode Project.getCompiled}
 * method awaits the background compile on first call.
 */
export async function createProject(env: ProjectEnv): Promise<Project> {
  // Ordered discovery candidates: explicit overrides first (Task 1), launch
  // cwd last. First candidate whose upward walk detects a project wins (D2).
  const candidates = [...env.rootOverrides(), env.cwd()];
  let markspecDetected = false;
  let projectRoot: string | undefined;
  for (const candidate of candidates) {
    if (await detectMarkspecProject(candidate, env.readFile)) {
      markspecDetected = true;
      // A `.markspec.yaml`-only activation (no `project.yaml` anywhere
      // upward) is valid per ADR-008; fall back to its directory so
      // compile-backed tools still get a projectRoot instead of throwing
      // "no project.yaml found" (#647).
      projectRoot = await resolveConfigRoot(candidate, env.readFile);
      break;
    }
  }
  const setup = await loadProjectSetup(env, projectRoot);
  return buildProject(
    env,
    projectRoot,
    markspecDetected,
    buildSoftGateMessage(candidates),
    undefined,
    setup,
  );
}

/** Options for {@linkcode openProject}. */
export interface OpenProjectOptions {
  /**
   * Return `false` for a file that belongs to another project (for example
   * a nested project below `root`). Such files are skipped when the project
   * discovers and tracks its files. When omitted, every file under `root`
   * is owned.
   */
  readonly ownsFile?: (path: string) => boolean;
  /**
   * Start compiling in the background as soon as the project opens.
   * Defaults to `true`. With `false`, the first {@linkcode Project.getCompiled}
   * or {@linkcode Project.forceRefresh} call compiles.
   */
  readonly eager?: boolean;
}

/**
 * Open a project at a known root. Performs everything {@linkcode createProject}
 * does after root resolution: loads config and profile, starts the background
 * compile, and tracks staleness. `markspecDetected` is `true` and
 * `softGateMessage` is the empty string (the soft gate never applies).
 */
export async function openProject(
  root: string,
  env: ProjectEnv,
  options: OpenProjectOptions = {},
): Promise<Project> {
  const setup = await loadProjectSetup(env, root);
  return buildProject(
    env,
    root,
    true,
    "",
    options.ownsFile,
    setup,
    options.eager ?? true,
  );
}

/** Config and profile chain loaded for a project root. */
interface ProjectSetup {
  readonly config: ProjectConfig | undefined;
  readonly profileChain: ProfileChain | null;
}

/** Load config and profile for `projectRoot`; errors surface on first compile. */
async function loadProjectSetup(
  env: ProjectEnv,
  projectRoot: string | undefined,
): Promise<ProjectSetup> {
  let config: ProjectConfig | undefined;
  let profileChain: ProfileChain | null = null;

  if (projectRoot) {
    try {
      const loaded = await loadConfig(projectRoot, env.readFile);
      config = loaded?.config;
    } catch { /* config errors surface on first compile */ }

    try {
      const result = await loadProfileForCommand(projectRoot, env.readFile);
      profileChain = result.chain;
    } catch { /* profile errors surface on first compile */ }
  }
  return { config, profileChain };
}

/**
 * Shared implementation of {@linkcode createProject} and
 * {@linkcode openProject}. Synchronous on purpose: the background compile
 * starts in the same tick that the returned project resolves.
 */
function buildProject(
  env: ProjectEnv,
  projectRoot: string | undefined,
  markspecDetected: boolean,
  softGateMessage: string,
  ownsFile: ((path: string) => boolean) | undefined,
  { config, profileChain }: ProjectSetup,
  eager = true,
): Project {
  // Cache state.
  let inFlight: Promise<CompileResult> | null = null;
  let cached: CompileResult | null = null;
  let tracked: TrackedFile[] = [];
  // markspec.lock's mtime as of the last compile (federated upstream, slice
  // 4). `undefined` means "no lockfile at last compile". Tracked separately
  // from `tracked` because `markspec.lock`'s extension isn't in
  // TRACKED_EXTENSIONS — the loop in `isStale()` would never notice it
  // appear, change, or disappear otherwise.
  let lockfileMtime: number | undefined;
  // mtimes of `project.yaml` and `.markspec.yaml` as of the last compile.
  // They feed the validator (declared upstream ids, caption conventions) but
  // are not tracked project files, so `isStale()` compares them separately.
  let validatorInputsMtime: string | undefined;
  const handlers = new Set<InvalidationHandler>();

  /** Discover all tracked file paths under `projectRoot`. */
  async function discoverTracked(): Promise<string[]> {
    if (!projectRoot) return [];
    const out: string[] = [];
    for await (const path of env.walk(projectRoot)) {
      if (ownsFile && !ownsFile(path)) continue;
      const dot = path.lastIndexOf(".");
      if (dot < 0) continue;
      const ext = path.slice(dot).toLowerCase();
      if (TRACKED_EXTENSIONS.has(ext)) out.push(path);
    }
    out.sort();
    return out;
  }

  /**
   * Read `markspec.lock` (if present) and hydrate its locked upstream
   * snapshots into read-only `Entry[]` (federated upstream, slice 4) via
   * the shared core `loadProjectUpstreams` (#771) — the same loader the
   * CLI compiler, `check`, and the LSP use. Soft-fail: a missing,
   * malformed, or cold/stale-cache lockfile must never abort a compile —
   * the MCP server degrades to "no upstream entries" instead of throwing.
   * Also returns the lockfile's current mtime (`undefined` when absent)
   * so the caller can update `lockfileMtime` for `isStale()`.
   */
  async function loadLockedUpstreams(): Promise<
    { entries: Entry[]; diagnostics: Diagnostic[]; mtime: number | undefined }
  > {
    if (!projectRoot) return { entries: [], diagnostics: [], mtime: undefined };
    const lockPath = join(projectRoot, "markspec.lock");
    let mtime: number | undefined;
    try {
      mtime = (await env.stat(lockPath)).mtime;
    } catch {
      mtime = undefined; // no lockfile
    }
    try {
      const lockRaw = await env.readFile(lockPath);
      const lockfile: Lockfile | undefined = lockRaw !== undefined
        ? parseLockfile(lockRaw).lockfile
        : undefined;
      const upstream = await loadProjectUpstreams(
        projectRoot,
        lockfile,
        env.readFile,
      );
      return {
        entries: upstream.entries,
        diagnostics: upstream.diagnostics,
        mtime,
      };
    } catch (err) {
      console.error(`Failed to load locked upstream corpus: ${err}`);
      return { entries: [], diagnostics: [], mtime };
    }
  }

  /** A string of the mtimes of `project.yaml` and `.markspec.yaml`; a missing
   * file reads as `-`. */
  async function configMtimeKey(): Promise<string> {
    if (!projectRoot) return "";
    const parts: string[] = [];
    for (const name of ["project.yaml", ".markspec.yaml"]) {
      try {
        parts.push(String((await env.stat(join(projectRoot, name))).mtime));
      } catch {
        parts.push("-");
      }
    }
    return parts.join("|");
  }

  /** Read caption conventions and attribute defaults from `.markspec.yaml`
   * and upstream IDs from `project.yaml`. */
  async function readValidatorInputs(): Promise<{
    captionConventions: CaptionConventions;
    projectDefaults?: DefaultAttributeSources["project"];
    declaredUpstreamIds: string[];
    mtimeKey: string;
  }> {
    const mtimeKey = await configMtimeKey();
    if (!projectRoot) {
      return { captionConventions: {}, declaredUpstreamIds: [], mtimeKey };
    }
    const { config: toolConfig } = await loadToolConfig(
      projectRoot,
      env.readFile,
    );
    let loaded: ProjectConfig | undefined;
    try {
      loaded = (await loadConfig(projectRoot, env.readFile))?.config;
    } catch { /* a malformed project.yaml declares no upstreams */ }
    const declaredUpstreamIds = [
      ...(loaded?.dependencies ?? []),
      ...(loaded?.references ?? []),
    ]
      .map((ref) => deriveUpstreamId(ref))
      .filter((id): id is string => id !== undefined);
    return {
      captionConventions: toolConfig.captionConventions,
      projectDefaults: {
        file: join(projectRoot, MARKSPEC_YAML_FILENAME),
        values: toolConfig.defaultAttributes,
      },
      declaredUpstreamIds,
      mtimeKey,
    };
  }

  /** Run compile() over current tracked set; update cache. */
  async function runCompile(): Promise<CompileResult> {
    try {
      const paths = await discoverTracked();
      const corpus = profileChain
        ? await loadDeliveredCorpus(
          profileChain.effective.delivers,
          env.readFile,
          env.realPath,
        )
        : { entries: [], diagnostics: [] };
      const upstream = await loadLockedUpstreams();
      // Validator inputs, read again on each compile so an edit of
      // `project.yaml` or `.markspec.yaml` is picked up (see `isStale`).
      const inputs = await readValidatorInputs();
      const { captionConventions, declaredUpstreamIds, projectDefaults } =
        inputs;
      const result = await compile(paths, {
        captionConventions,
        defaults: { project: projectDefaults, projectRoot },
        declaredUpstreamIds,
        readFile: async (p: string) => {
          const content = await env.readFile(p);
          if (content === undefined) {
            throw new Error(`failed to read ${p}`);
          }
          return content;
        },
        profile: profileChain?.effective ?? undefined,
        corpusEntries: [...corpus.entries, ...upstream.entries],
      });

      // Surface corpus-load and upstream-load diagnostics (e.g.
      // PROFILE-DELIVERS-001 for a missing delivered file, or
      // UPSTREAM-SNAPSHOT-00x for a cold/stale lock cache) in the compiled
      // context — CLI `check` parity: without this, the MCP validate tool
      // reports clean on a project whose `markspec check` fails. Corpus
      // diagnostics lead, then upstream, then compile diagnostics keep
      // their own order (determinism).
      const extraDiagnostics = [...corpus.diagnostics, ...upstream.diagnostics];
      const merged = extraDiagnostics.length > 0
        ? {
          ...result,
          diagnostics: [...extraDiagnostics, ...result.diagnostics],
        }
        : result;

      // Snapshot mtime + SHA256 hash for the next invalidation check.
      const snapshot: TrackedFile[] = [];
      for (const path of paths) {
        try {
          const { mtime } = await env.stat(path);
          const content = await env.readFile(path);
          const contentHash = content !== undefined
            ? await sha256(content)
            : undefined;
          snapshot.push({ path, mtime, contentHash });
        } catch {
          // File disappeared during compile — ignore.
        }
      }
      // Commit-on-success: mirrors `tracked`/`cached` below. Assigning
      // `lockfileMtime` here (not right after `loadLockedUpstreams()`)
      // keeps it in lockstep with the cache it gates — if `compile()`
      // throws above, the mtime must stay at its pre-attempt value too,
      // or a later `isStale()` would see the new mtime as already
      // "seen" and silently serve the stale pre-failure `cached` result.
      lockfileMtime = upstream.mtime;
      validatorInputsMtime = inputs.mtimeKey;
      tracked = snapshot;
      cached = merged;
      // Fire handlers AFTER cache is committed but isolate handler errors so
      // one bad subscriber doesn't break others or abort the compile result.
      // Async handlers are not awaited — their rejections are caught and logged.
      for (const h of handlers) {
        const maybePromise = (() => {
          try {
            return h(merged);
          } catch (err) {
            console.error(`InvalidationHandler sync error: ${err}`);
            return undefined;
          }
        })();
        if (maybePromise instanceof Promise) {
          maybePromise.catch((err) => {
            console.error(`InvalidationHandler async error: ${err}`);
          });
        }
      }
      return merged;
    } finally {
      // Always reset the in-flight slot — success or failure — so a subsequent
      // call can retry. Without this, a single compile failure jams the cache
      // permanently (every future await re-throws the same rejection).
      inFlight = null;
    }
  }

  /**
   * Idempotent compile starter. Returns the existing in-flight promise if
   * one is running; otherwise starts a new compile and stores its promise.
   * This is the single gate through which all recompiles must pass — it
   * prevents two concurrent callers from kicking off duplicate compiles.
   */
  function ensureCompile(): Promise<CompileResult> {
    if (!inFlight) inFlight = runCompile();
    return inFlight;
  }

  /** Detect any change in the tracked file set since the last compile. */
  async function isStale(): Promise<boolean> {
    if (!projectRoot) return false;
    // 0) markspec.lock mtime change (federated upstream, slice 4) — a
    // re-lock must invalidate the cache even though `markspec.lock` isn't a
    // TRACKED_EXTENSIONS project file, so the loops below never notice it.
    let currentLockMtime: number | undefined;
    try {
      currentLockMtime =
        (await env.stat(join(projectRoot, "markspec.lock"))).mtime;
    } catch {
      currentLockMtime = undefined;
    }
    if (currentLockMtime !== lockfileMtime) return true;
    // 0b) project.yaml / .markspec.yaml edit (declared upstreams, caption
    // conventions) — same reason as the lockfile above.
    if ((await configMtimeKey()) !== validatorInputsMtime) return true;
    // 1) Any tracked file that is stale (mtime fast path → SHA256 truth gate)?
    for (const t of tracked) {
      // A tracked file now owned by another project (one found below this
      // root after the last compile) must leave this project's graph.
      if (ownsFile && !ownsFile(t.path)) return true;
      try {
        const { mtime } = await env.stat(t.path);
        const stale = await checkFileStaleness(
          t.mtime,
          t.contentHash,
          mtime,
          () => env.readFile(t.path),
        );
        if (stale) return true;
      } catch {
        return true; // file disappeared
      }
    }
    // 2) Any new tracked file?
    const known = new Set(tracked.map((t) => t.path));
    for await (const path of env.walk(projectRoot)) {
      if (ownsFile && !ownsFile(path)) continue;
      const dot = path.lastIndexOf(".");
      if (dot < 0) continue;
      const ext = path.slice(dot).toLowerCase();
      if (!TRACKED_EXTENSIONS.has(ext)) continue;
      if (!known.has(path)) return true;
    }
    return false;
  }

  // Kick off background compile so first tool call doesn't pay the cost.
  if (projectRoot && eager) {
    const promise = ensureCompile();
    // Prevent unhandled-rejection warnings if no caller awaits this promise
    // immediately. The error still surfaces naturally on the first
    // getCompiled() / forceRefresh() call, and inFlight will have been reset
    // to null by runCompile()'s finally so the next call can retry.
    promise.catch(() => {});
  }

  return {
    projectRoot,
    markspecDetected,
    softGateMessage,
    config,
    profileChain,
    profile: profileChain?.effective,
    delivers: profileChain?.effective.delivers ?? [],
    async readDeliveredDocument(
      profileId: string,
      relPath: string,
    ): Promise<string | undefined> {
      const doc = (profileChain?.effective.delivers ?? []).find(
        (d) => d.profileId === profileId && d.path === relPath,
      );
      if (!doc) return undefined;
      // Containment guard (#699): refuse to serve a delivered document whose
      // real (symlink-resolved) path escapes the profile package — otherwise a
      // malicious profile could deliver a `.md` symlinked to an arbitrary local
      // file and exfiltrate it through this MCP resource.
      if (!(await deliveredPathIsContained(doc, env.realPath))) {
        return undefined;
      }
      return await env.readFile(doc.absPath);
    },
    async getCompiled(): Promise<CompileResult> {
      if (!projectRoot) {
        throw new Error(
          "MarkSpec MCP server: no MarkSpec project found. " +
            "Operations require project context.",
        );
      }
      // Ride an in-flight compile if one is already running.
      if (inFlight) return await inFlight;
      // Stale-check is async — re-check inFlight afterwards in case another
      // caller raced us into starting a compile during the await.
      if (cached && !(await isStale())) {
        if (inFlight) return await inFlight;
        return cached;
      }
      return await ensureCompile();
    },
    async forceRefresh(): Promise<CompileResult> {
      if (!projectRoot) {
        throw new Error(
          "MarkSpec MCP server: no MarkSpec project found. " +
            "Operations require project context.",
        );
      }
      // Wait for any in-flight compile to settle so its finally-block can
      // reset inFlight before we start a fresh one. Then clear the cache so
      // ensureCompile unconditionally kicks off a new compile.
      if (inFlight) {
        try {
          await inFlight;
        } catch { /* ignore — errors surface on next getCompiled() */ }
      }
      cached = null;
      return await ensureCompile();
    },
    compiledEntryCount(): number | undefined {
      return cached?.entries.size;
    },
    subscribeInvalidation(handler: InvalidationHandler): () => void {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
  };
}
