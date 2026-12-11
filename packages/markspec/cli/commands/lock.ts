/**
 * @module cli/commands/lock
 *
 * `markspec lock` — generate or refresh `markspec.lock`.
 *
 * Flags:
 *   --check              CI mode: never writes markspec.lock, exit 1 on drift
 *   --format json        Machine-readable output (default: human-readable)
 *   --update[=<id>]      Force re-resolve all upstreams, or one by id/slug
 */

import { Command } from "@cliffy/command";
import { dirname, fromFileUrl, join, normalize } from "@std/path";
import {
  checkDrift,
  compileAcquiredTree,
  defaultAppendFile,
  type DeliveredSyncMapping,
  deriveUpstreamId,
  type Diagnostic,
  type EffectiveProfile,
  ensureCacheGitignored,
  type GitIO,
  loadProfileSyncMappings,
  type Lockfile,
  LOCKFILE_SCHEMA_VERSION,
  type Mapping,
  type MappingLayer,
  mergeMappingLayers,
  parseLockfile,
  parseLsRemote,
  parseMappingLayer,
  type ParseMappingLayerResult,
  type ProjectRootResolver,
  resolveProjectDependencies,
  resolveProjectReferences,
  resolveUpstreams,
  serializeLockfile,
  upstreamCacheRoot,
  type UpstreamDependency,
  type UpstreamRegistry,
  validateMappings,
  VERSION,
} from "../../core/mod.ts";
import {
  cliProjectRootResolver,
  collectProjectEntriesOrExit,
  denoDiscoveryIO,
  loadActiveProfile,
  loadProjectConfigAt,
  projectCollectOptions,
  requireCwdProjectRoot,
  syncMappingFolders,
} from "../helpers.ts";

/**
 * Reject a git URL that git could parse as an option rather than a remote.
 * A URL beginning with `-` is read by git as a flag (e.g.
 * `--upload-pack=sh -c '…'` → argument-injection RCE); an empty URL is
 * meaningless. Returns an error string when unsafe, `undefined` when the
 * URL is safe to hand to git. The complementary `ext::`/`fd::`
 * transport-helper RCE class is blocked separately by `GIT_ALLOW_PROTOCOL`
 * in {@linkcode runGit}. Both guards target `dependencies[].url` values
 * that arrive from an untrusted `project.yaml`.
 */
function unsafeGitUrl(url: string): string | undefined {
  if (url === "" || url.startsWith("-")) {
    return "refusing unsafe git URL (leading '-' could be parsed as a git option)";
  }
  return undefined;
}

/**
 * Env vars that would let an ambient git (e.g. the pre-push hook that runs
 * the test suite, which exports GIT_DIR/GIT_WORK_TREE) or a hostile parent
 * env redirect our dependency-acquisition subprocess away from its temp dir.
 * Two classes are scrubbed:
 *
 *   1. Repo-discovery / object-store vars — redirect where git thinks its
 *      working tree, index, and objects live.
 *   2. Config-injection vars — `GIT_CONFIG*` would let the parent env inject
 *      arbitrary config (e.g. a `core.fsmonitor`/`core.hooksPath` hook) into
 *      our subprocess. Dropping `GIT_CONFIG_COUNT` neutralizes the paired
 *      `GIT_CONFIG_KEY_<n>`/`GIT_CONFIG_VALUE_<n>` entries.
 *
 * The user's real `~/.gitconfig` and `/etc/gitconfig` (credential helpers,
 * proxies) are deliberately NOT disturbed — `runGit` keeps HOME/PATH so real
 * https/ssh remotes still authenticate; only these override hooks are removed.
 */
const GIT_SCRUBBED_ENV_VARS = [
  // 1. Repo discovery / object store.
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CEILING_DIRECTORIES",
  "GIT_PREFIX",
  "GIT_NAMESPACE",
  // 2. Config injection.
  "GIT_CONFIG",
  "GIT_CONFIG_GLOBAL",
  "GIT_CONFIG_SYSTEM",
  "GIT_CONFIG_COUNT",
  "GIT_CONFIG_PARAMETERS",
] as const;

/**
 * The curated env every git subprocess runs under, computed once. Starts
 * from a COPY of the full parent env so PATH, HOME, SSH_AUTH_SOCK, proxy
 * vars, and credential-helper config survive (real https/ssh remotes need
 * them), strips {@linkcode GIT_SCRUBBED_ENV_VARS}, and adds the protocol
 * allowlist. Recomputing this per git call (≈5× per dependency) is wasted
 * work — the process env does not change mid-lock.
 */
let curatedGitEnvCache: Record<string, string> | undefined;
function curatedGitEnv(): Record<string, string> {
  if (curatedGitEnvCache) return curatedGitEnvCache;
  const env = { ...Deno.env.toObject() };
  for (const key of GIT_SCRUBBED_ENV_VARS) delete env[key];
  // Protocol allowlist — git will only speak these transports, blocking the
  // `ext::`/`fd::` transport-helper RCE reachable from a `dependencies[].url`
  // in an untrusted project.yaml. `file` is required: the e2e fixtures
  // acquire from local bare-repo paths (git's `file` transport).
  env.GIT_ALLOW_PROTOCOL = "https:ssh:git:file";
  curatedGitEnvCache = env;
  return env;
}

/** Run a git subprocess, returning stdout or `{ error }`. Never throws. */
async function runGit(
  args: string[],
): Promise<{ stdout: string } | { error: string }> {
  try {
    // `clearEnv: true` makes ONLY the curated env reach git — the scrubbed
    // vars can't leak back in.
    const cmd = new Deno.Command("git", {
      args,
      stdout: "piped",
      stderr: "piped",
      env: curatedGitEnv(),
      clearEnv: true,
    });
    const out = await cmd.output();
    if (!out.code) return { stdout: new TextDecoder().decode(out.stdout) };
    return {
      error: new TextDecoder().decode(out.stderr).trim() ||
        `git exit ${out.code}`,
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

const denoGitIO: GitIO = {
  async lsRemote(url) {
    const bad = unsafeGitUrl(url);
    if (bad) return { error: bad };
    const r = await runGit(["ls-remote", "--symref", url]);
    return "error" in r ? r : parseLsRemote(r.stdout);
  },
  async acquireTree(url, sha, destDir) {
    const bad = unsafeGitUrl(url);
    if (bad) return { error: bad };
    // Shallow fetch-by-sha (one commit, no history), fetching from the URL
    // directly — no named remote is needed because we detach at FETCH_HEAD
    // and never fetch again. (Requires the remote to allow reachable-sha
    // fetches — GitHub/GitLab do; the e2e bare-repo fixture sets
    // uploadpack.allowReachableSHA1InWant.)
    //
    // No `--filter=blob:none`: `compileAcquiredTree` reads the *entire* tree,
    // so `checkout` would fetch every filtered blob back immediately anyway —
    // the filter saves nothing here, and dropping it also drops the promisor
    // remote it needs to lazily backfill (which is why `remote add origin`
    // is gone too). The `url` is validated by `unsafeGitUrl` above.
    for (
      const args of [
        ["-C", destDir, "init", "-q"],
        ["-C", destDir, "fetch", "-q", "--depth", "1", url, sha],
        ["-C", destDir, "checkout", "-q", "FETCH_HEAD"],
      ]
    ) {
      const r = await runGit(args);
      if ("error" in r) return { error: r.error };
    }
    // Drop the .git directory so it never enters discovery or lingers on disk.
    try {
      await Deno.remove(`${destDir}/.git`, { recursive: true });
    } catch { /* best-effort */ }
    return {};
  },
};

/** Compile an acquired tree with Deno-backed IO. */
function denoCompileTree(treeRoot: string) {
  return compileAcquiredTree(treeRoot, {
    readFile: readFileOrUndefined,
    readText: (p) => Deno.readTextFile(p),
    discovery: denoDiscoveryIO(),
  }, VERSION);
}

interface LockOptions {
  check?: boolean;
  format?: string;
  update?: string | true;
}

export const lockCmd = new Command()
  .description("Generate or refresh markspec.lock")
  .option("--check", "CI mode: never writes markspec.lock, exit 1 on drift")
  .option("--format <format:string>", "Output format: json")
  .option(
    "--update [id:string]",
    "Force re-resolve all upstreams, or one by id/slug",
  )
  .action(async (options: LockOptions) => {
    await runLock(options);
  });

/** Resolve and validate the inputs before checking or writing the lockfile. */
async function runLock(options: LockOptions): Promise<void> {
  if (options.update !== undefined) {
    const target = typeof options.update === "string"
      ? options.update
      : "(all upstreams)";
    console.error(`updating: ${target}`);
  }

  // The same root a bare `check` uses (#860): the nearest `project.yaml`,
  // else the nearest `.markspec.yaml`, unless an enclosing project hides it.
  const resolver = await cliProjectRootResolver();
  const projectRoot = await requireCwdProjectRoot(resolver);

  // A `.markspec.yaml`-only project has no `project.yaml`: lock it with the
  // default config (no dependencies or references).
  const { config } = await loadProjectConfigAt(projectRoot);

  // Reject project errors before profile acquisition can write its cache or
  // .gitignore (#873). Check contradictions in explicit project fields even
  // when a lower-priority profile layer must complete the mapping.
  const folders = await loadFolderMappingLayers(projectRoot, resolver);
  if (reportMappingDiagnostics(folders.diagnostics)) Deno.exit(1);
  const projectMappings = mergeMappingLayers(folders.groups, {
    deferIncomplete: true,
  });
  if (
    reportMappingDiagnostics([
      ...projectMappings.diagnostics.filter((d) => d.severity === "error"),
      ...validateMappings(projectMappings.mappings),
    ])
  ) Deno.exit(1);

  // Recheck with the profile layers before any lockfile write. Invalid
  // mappings in a remote profile can only be detected after it is fetched.
  const chain = await loadActiveProfile(projectRoot);
  const { mappings, diagnostics } = await mergeProjectMappings(
    folders.groups,
    chain?.effective,
    undefined,
    false,
    folders.parsedFiles,
  );
  if (reportMappingDiagnostics(diagnostics)) Deno.exit(1);
  if (reportMappingDiagnostics(validateMappings(mappings))) Deno.exit(1);

  // Only this project's files: nested projects have their own lockfile.
  const entries = await collectProjectEntriesOrExit(
    projectRoot,
    denoDiscoveryIO(),
    await projectCollectOptions(projectRoot, resolver, chain?.effective),
  );
  // Parse the existing lockfile up front — missing or malformed becomes
  // an empty registry row set. `--check` (below) still errors on a
  // missing/malformed lockfile (CI gate); the write path below treats
  // either case as "first lock" and regenerates.
  const lockPath = join(projectRoot, "markspec.lock");
  const tomlRaw = await readFileOrUndefined(lockPath);
  let existingLockfile: Lockfile | undefined;
  let existingParseDiagnostics: readonly Diagnostic[] = [];
  if (tomlRaw !== undefined) {
    const parsed = parseLockfile(tomlRaw);
    existingLockfile = parsed.lockfile;
    existingParseDiagnostics = parsed.diagnostics;
  }

  const declaredReferenceIds = config.references
    .map((ref) => deriveUpstreamId(ref))
    .filter((id): id is string => id !== undefined);

  const resolved = await resolveUpstreams({
    entries,
    profileChain: chain ?? [],
    config,
    mappings,
    fetchUrl: defaultFetchUrl,
    readFile: defaultReadFile,
  });

  if (options.check) {
    if (tomlRaw === undefined) {
      console.error(
        "error: MSL-L201: markspec.lock is missing under --check (run `markspec lock` to generate)",
      );
      Deno.exit(1);
    }
    if (!existingLockfile) {
      for (const d of existingParseDiagnostics) {
        console.error(`${d.severity}: ${d.code}: ${d.message}`);
      }
      Deno.exit(1);
    }
    const driftDiags = checkDrift(
      existingLockfile,
      resolved,
      declaredReferenceIds,
    );
    for (const d of driftDiags) {
      console.error(`${d.severity}: ${d.code}: ${d.message}`);
    }
    if (options.format === "json") {
      console.log(JSON.stringify({
        command: "lock-check",
        drift: driftDiags.length > 0,
        diagnostics: driftDiags.map((d) => ({
          code: d.code,
          severity: d.severity,
          message: d.message,
        })),
      }));
    } else if (driftDiags.length === 0) {
      console.error("ok: markspec.lock is in sync with current state");
    }
    Deno.exit(driftDiags.length > 0 ? 1 : 0);
  }

  for (const d of resolved.diagnostics) {
    console.error(`${d.severity}: ${d.code}: ${d.message}`);
  }

  // Idempotent — no-op once `.markspec/cache/` is already ignored.
  await ensureCacheGitignored(
    projectRoot,
    readFileOrUndefined,
    defaultAppendFile,
  );

  const existingRegistries = (existingLockfile?.upstreams ?? [])
    .filter((u): u is UpstreamRegistry => u.kind === "registry");

  const refResult = await resolveProjectReferences({
    references: config.references,
    existing: existingRegistries,
    cacheRoot: upstreamCacheRoot(projectRoot),
    update: options.update ?? false,
    io: {
      fetchUrl: defaultFetchUrl,
      readFile: defaultReadFile,
      writeFile: defaultWriteFile,
    },
    lockedAt: resolved.lockedAt,
  });

  for (const d of refResult.diagnostics) {
    console.error(`${d.severity}: ${d.code}: ${d.message}`);
  }

  const existingDependencies = (existingLockfile?.upstreams ?? [])
    .filter((u): u is UpstreamDependency => u.kind === "dependency");

  const depResult = await resolveProjectDependencies({
    dependencies: config.dependencies,
    existing: existingDependencies,
    cacheRoot: upstreamCacheRoot(projectRoot),
    update: options.update ?? false,
    // Cross-kind dedup: a `dependencies:` entry deriving an id already
    // claimed by a `references:` entry is skipped (MSL-L216) so the two
    // never clobber the shared `.markspec/cache/upstreams/<id>` namespace.
    reservedIds: new Set(declaredReferenceIds),
    io: {
      git: denoGitIO,
      compileTree: denoCompileTree,
      readFile: defaultReadFile,
      writeFile: defaultWriteFile,
      makeTempDir: () => Deno.makeTempDir({ prefix: "markspec-dep-" }),
      removeDir: (p) => Deno.remove(p, { recursive: true }).catch(() => {}),
    },
    lockedAt: resolved.lockedAt,
  });
  for (const d of depResult.diagnostics) {
    console.error(`${d.severity}: ${d.code}: ${d.message}`);
  }

  const lockfile: Lockfile = {
    schema: LOCKFILE_SCHEMA_VERSION,
    meta: {
      markspecSchema: LOCKFILE_SCHEMA_VERSION,
      lockedAt: resolved.lockedAt,
    },
    upstreams: [
      ...resolved.references.map((r) => r.upstream),
      ...resolved.profiles.map((p) => p.upstream),
      ...refResult.registries,
      ...depResult.dependencies,
    ],
    boundEntries: resolved.boundEntries.map((b) => b.boundEntry),
    edges: resolved.edges,
    generatedCache: {
      edgesHash: resolved.canonicalEdgeHash,
      edgesCount: resolved.canonicalEdgeCount,
    },
  };

  const toml = serializeLockfile(lockfile);
  await Deno.writeTextFile(lockPath, toml);

  // Every upstream diagnostic across the three resolvers — the reference /
  // profile resolution (`resolved`), the published `references:` acquirer
  // (`refResult`), and the git `dependencies:` acquirer (`depResult`). The
  // JSON `diagnostics` field and the exit code both key on this combined
  // set so a `references:`/`dependencies:` warning is neither hidden from
  // agents consuming `--format json` nor swallowed at exit.
  const allUpstreamDiags = [
    ...resolved.diagnostics,
    ...refResult.diagnostics,
    ...depResult.diagnostics,
  ];

  if (options.format === "json") {
    // JSON to stdout (machine-readable); diagnostics already emitted to stderr.
    console.log(
      JSON.stringify({
        command: "lock",
        wrote: true,
        lockfile: "markspec.lock",
        summary: {
          references: { resolved: resolved.references.length },
          profiles: { resolved: resolved.profiles.length },
          registries: { resolved: refResult.registries.length },
          dependencies: { resolved: depResult.dependencies.length },
          "bound-entries": { resolved: resolved.boundEntries.length },
          "canonical-edges": { count: resolved.canonicalEdgeCount },
          "ledger-edges": { count: resolved.edges.length },
        },
        diagnostics: allUpstreamDiags.map((d) => ({
          code: d.code,
          severity: d.severity,
          message: d.message,
        })),
      }),
    );
  } else {
    console.error(
      `wrote markspec.lock (${resolved.references.length} references, ${resolved.profiles.length} profiles, ${refResult.registries.length} registries, ${depResult.dependencies.length} dependencies, ${resolved.boundEntries.length} bound entries, ${resolved.canonicalEdgeCount} edges, ${resolved.edges.length} ledger edges)`,
    );
  }

  // Exit contract (clig.dev: "1 for errors, 2 for warnings only"). The
  // lockfile is written in every non-fatal case (warn-and-write, decision
  // 1); the exit code signals whether resolution was clean:
  //   - any hard error → 1 (as before);
  //   - else an upstream *acquisition* warning — a `references:`/
  //     `dependencies:` pin that was dropped or bypassed (MSL-L213/L214/
  //     L216, from `refResult`/`depResult`) → 2, so CI running a bare
  //     `markspec lock` sees the dropped pin.
  // Benign resolution advisories in `resolved.diagnostics` (e.g. MSL-L102
  // "recording identity-only hash" when a non-bundled profile manifest
  // cannot be read) are surfaced in output but deliberately do NOT gate the
  // exit code — they are not a locking failure.
  const hasError = allUpstreamDiags.some((d) => d.severity === "error");
  const upstreamAcquisitionWarned =
    refResult.diagnostics.some((d) => d.severity === "warning") ||
    depResult.diagnostics.some((d) => d.severity === "warning");
  Deno.exit(hasError ? 1 : upstreamAcquisitionWarned ? 2 : 0);
}

async function readFileOrUndefined(path: string): Promise<string | undefined> {
  try {
    return await Deno.readTextFile(path);
  } catch {
    return undefined;
  }
}

/** `true` when `path` exists and is not a directory. */
async function isNonDirectory(path: string): Promise<boolean> {
  try {
    return !(await Deno.stat(path)).isDirectory;
  } catch {
    return false;
  }
}

/** Read and parse each folder as one layer group and collect diagnostics. */
async function loadFolderMappingLayers(
  root: string,
  resolver?: ProjectRootResolver,
  sourceLabel: (path: string) => string = (path) => path,
): Promise<{
  groups: MappingLayer[][];
  diagnostics: Diagnostic[];
  /** Result of reading and parsing each file, keyed by path after `normalize`. */
  parsedFiles: Map<string, ParseMappingLayerResult>;
}> {
  const groups: MappingLayer[][] = [];
  const parsedFiles = new Map<string, ParseMappingLayerResult>();
  const diagnostics: Diagnostic[] = [];
  for (const folder of await syncMappingFolders(root, resolver)) {
    const dir = join(folder, ".markspec", "sync");
    const layers: MappingLayer[] = [];
    groups.push(layers);
    let files: Deno.DirEntry[];
    try {
      files = await Array.fromAsync(Deno.readDir(dir));
    } catch (error) {
      // Windows reports NotFound, not NotADirectory, when `.markspec` is a
      // file. Check both path components before treating the folder as absent.
      if (
        error instanceof Deno.errors.NotFound &&
        !(await isNonDirectory(join(folder, ".markspec"))) &&
        !(await isNonDirectory(dir))
      ) continue;
      diagnostics.push({
        severity: "error",
        code: "MSL-S001",
        message: `Cannot read sync mappings: ${
          error instanceof Error ? error.message : String(error)
        }`,
        location: { file: sourceLabel(dir), line: 1, column: 1 },
      });
      continue;
    }
    for (
      const file of files.sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0
      )
    ) {
      if (!file.isFile || !file.name.endsWith(".yaml")) continue;
      const path = join(dir, file.name);
      const key = normalize(path);
      const source = sourceLabel(path);
      let yaml: string;
      try {
        yaml = await Deno.readTextFile(path);
      } catch (error) {
        const readError: Diagnostic = {
          severity: "error",
          code: "MSL-S001",
          message: `Cannot read mapping: ${
            error instanceof Error ? error.message : String(error)
          }`,
          location: { file: source, line: 1, column: 1 },
        };
        diagnostics.push(readError);
        parsedFiles.set(key, { diagnostics: [readError] });
        continue;
      }
      const parsed = parseMappingLayer(yaml, source);
      parsedFiles.set(key, parsed);
      if (parsed.layer) layers.push(parsed.layer);
      diagnostics.push(...parsed.diagnostics);
    }
  }
  return { groups, diagnostics, parsedFiles };
}

/** Print each mapping diagnostic once and report whether any are errors. */
function reportMappingDiagnostics(diagnostics: readonly Diagnostic[]): boolean {
  let invalid = false;
  for (const { severity, code, location, message } of diagnostics) {
    const path = location ? `${location.file}: ` : "";
    console.error(`${severity}: ${code}: ${path}${message}`);
    if (severity === "error") invalid = true;
  }
  return invalid;
}

/** Merge profile tiers before the already parsed folder layers. */
async function mergeProjectMappings(
  folderGroups: readonly (readonly MappingLayer[])[],
  profile?: EffectiveProfile,
  sourceLabel?: (mapping: DeliveredSyncMapping) => string,
  deferIncomplete = false,
  folderParsedFiles?: ReadonlyMap<string, ParseMappingLayerResult>,
  dropUndeclaredLayers = false,
): Promise<{ mappings: Mapping[]; diagnostics: Diagnostic[] }> {
  const profileLayers = profile
    ? await loadProfileSyncMappings(
      profile,
      readFileOrUndefined,
      Deno.realPath,
      sourceLabel,
      folderParsedFiles,
    )
    : {
      groups: [],
      diagnostics: [],
      layerFiles: new Map<MappingLayer, string>(),
      undeclaredFiles: new Set<string>(),
    };
  // A profile-delivered file that reports an undeclared attribute (MSL-S006)
  // is invalid, and `lock` rejects it. With `dropUndeclaredLayers` (opt-in;
  // only `compile --frozen` sets it, `doctor` and bare `check` keep the
  // layers) every layer read from such a file is left out. A folder layer is
  // left out only when its file is also that profile-delivered file. Paths are
  // compared after `normalize`; symlinks are not resolved.
  const invalid = profileLayers.undeclaredFiles;
  const folderFileOf = new Map<MappingLayer, string>();
  for (const [path, result] of folderParsedFiles ?? []) {
    if (result.layer) folderFileOf.set(result.layer, path);
  }
  const keep = (layer: MappingLayer) =>
    !dropUndeclaredLayers || !invalid.has(
      profileLayers.layerFiles.get(layer) ?? folderFileOf.get(layer) ?? "",
    );
  const profileGroups = profileLayers.groups.map((g) => g.filter(keep));
  const keptFolderGroups = folderGroups.map((g) => g.filter(keep));
  const { mappings, diagnostics } = mergeMappingLayers([
    ...profileGroups,
    ...keptFolderGroups,
  ], { deferIncomplete });
  return {
    mappings,
    diagnostics: [...profileLayers.diagnostics, ...diagnostics],
  };
}

/**
 * Load effective mappings for a project. Merge the profile tiers parent first,
 * followed by the sync folders from the outermost project through `root`.
 * Return read, parse and merge diagnostics for the calling command to report.
 * When supplied, source labels follow each layer through the merge. Set
 * `deferIncomplete` when the profile could not be read (cache miss): a folder
 * layer that needs a profile base is then not reported as incomplete. Set
 * `dropUndeclaredLayers` to leave out every layer read from a profile-delivered
 * file that reports `MSL-S006`, including a folder layer of the same file
 * (opt-in: `compile --frozen` only).
 */
async function loadAllMappings(
  root: string,
  resolver?: ProjectRootResolver,
  profile?: EffectiveProfile,
  sourceLabels?: {
    folder: (path: string) => string;
    profile: (mapping: DeliveredSyncMapping) => string;
  },
  deferIncomplete = false,
  dropUndeclaredLayers = false,
): Promise<{ mappings: Mapping[]; diagnostics: Diagnostic[] }> {
  const folders = await loadFolderMappingLayers(
    root,
    resolver,
    sourceLabels?.folder,
  );
  const merged = await mergeProjectMappings(
    folders.groups,
    profile,
    sourceLabels?.profile,
    deferIncomplete,
    folders.parsedFiles,
    dropUndeclaredLayers,
  );
  return {
    mappings: merged.mappings,
    diagnostics: [...folders.diagnostics, ...merged.diagnostics],
  };
}

/**
 * Default fetcher: file:// → Deno.readFile; everything else → fetch().
 * Never throws — every recoverable failure returns `{ error }`.
 */
async function defaultFetchUrl(
  url: string,
): Promise<Uint8Array | { error: string }> {
  try {
    if (url.startsWith("file://")) {
      // Map the file URL to a native path via the std helper so a Windows
      // `file:///C:/…` URL becomes `C:\…` (a plain `file://` strip would
      // leave a leading-slash-before-drive path Deno.readFile can't open).
      const path = fromFileUrl(url);
      return await Deno.readFile(path);
    }
    const res = await fetch(url);
    if (!res.ok) return { error: `HTTP ${res.status}` };
    return new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Default profile-manifest reader: direct filesystem read.
 * Never throws — failures return `{ error }`.
 */
async function defaultReadFile(
  path: string,
): Promise<Uint8Array | { error: string }> {
  try {
    return await Deno.readFile(path);
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Default cache writer: creates parent directories, then writes bytes.
 * Never throws — every recoverable failure returns `{ error }`.
 */
export async function defaultWriteFile(
  path: string,
  bytes: Uint8Array,
): Promise<{ error?: string }> {
  try {
    await Deno.mkdir(dirname(path), { recursive: true });
    await Deno.writeFile(path, bytes);
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

// ---------------------------------------------------------------------------
// Exported helpers for frozen compile, sync status and doctor
// ---------------------------------------------------------------------------

export {
  defaultFetchUrl,
  defaultReadFile,
  loadAllMappings,
  loadFolderMappingLayers,
  readFileOrUndefined,
  reportMappingDiagnostics,
};
