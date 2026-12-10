/**
 * @module lsp/project_context
 *
 * Per-project state for the LSP server (#840, #694).
 *
 * One {@linkcode ProjectContext} exists for each config root — a
 * directory that holds a `.markspec.yaml` (or, as a fallback, a
 * `project.yaml`, or the editor's workspace root when neither exists).
 * The context owns everything that used to be module-level state in
 * `server.ts`: the loaded `project.yaml` and `.markspec.yaml` tool
 * config, the effective profile, the `markspec.lock`, the workspace
 * index, the delivered and upstream corpus bookkeeping, the cached
 * cross-file diagnostics, and the watched-file reload state.
 *
 * All I/O and all connection-facing calls go through an injected
 * {@linkcode ProjectContextHost}, so the class is unit-testable without
 * a live LSP connection.
 */

import { basename, extname, isAbsolute, join, normalize } from "@std/path";
import {
  DEFAULT_PROJECT_CONFIG,
  DEFAULT_TOOL_CONFIG,
  deriveUpstreamId,
  type Diagnostic as CoreDiagnostic,
  discoverFiles,
  type DiscoveryDirEntry,
  type DisplayId,
  type DisplayIdPatternShape,
  displayIdScope,
  displayIdScopeFilter,
  displayIdScopesInUse,
  effectiveFrontMatterKeys,
  type EffectiveProfile,
  type Entry,
  extendsTransitively,
  FEATURE_EXTENSIONS,
  formatDisplayId,
  hasScopePlaceholder,
  inferDisplayIdScope,
  isDiscoverable,
  loadConfig,
  loadDeliveredCorpus,
  loadProfileForCommand,
  loadProjectUpstreams,
  loadToolConfig,
  type Lockfile,
  MARKDOWN_EXTENSIONS,
  MARKSPEC_YAML_FILENAME,
  parseDisplayIdPattern,
  parseLockfile,
  type ProjectConfig,
  scopeTemplateText,
  SOURCE_EXTENSIONS,
  substituteScope,
  type ToolConfig,
  validateDisplayIdPattern,
} from "../core/mod.ts";
import { WorkspaceIndex } from "./workspace.ts";
import {
  groupDiagnosticsByFile,
  type LspDiagnostic,
  toLspDiagnostic,
} from "./diagnostics.ts";
import { buildDiagnosticsHistogram } from "./diagnostics_histogram.ts";
import {
  buildProfileResponse,
  EMPTY_PROFILE_RESPONSE,
  type MarkspecProfileChangedParams,
  type MarkspecProfileResponse,
} from "./profile_request.ts";
import type { EntryTypeInfo } from "./completions.ts";
import { IdReservations } from "./id_reservations.ts";
import { debounce, type DebouncedFunction, pathToUri } from "./util.ts";
import type { EventFields, Level } from "./event_log.ts";
import { time, timeAsync } from "./timing.ts";
import { PROFILE_MANIFEST_FILENAME } from "./watched_files.ts";

/**
 * Cap on the number of distinct MSL codes the `kind=diagnostics`
 * histogram surfaces by name. Anything past the cap is summed into a
 * synthetic `other` field — see {@linkcode buildDiagnosticsHistogram}.
 * 20 keeps the event-log line under a couple hundred bytes even when
 * the project fires every catalogue rule.
 */
const DIAGNOSTICS_HISTOGRAM_TOP_N = 20;

/** Extensions the LSP walk indexes: the ones `isMarkspecFile` accepts
 * (Markdown, doc-comment source files, and `.feature` files). */
const LSP_EXTENSIONS: ReadonlySet<string> = new Set([
  ...MARKDOWN_EXTENSIONS,
  ...SOURCE_EXTENSIONS,
  ...FEATURE_EXTENSIONS,
]);

/** Number of files read and parsed at the same time during indexing. */
const INDEX_CONCURRENCY = 8;

/**
 * I/O and connection surface a {@linkcode ProjectContext} needs. The
 * server supplies Deno and `vscode-languageserver` implementations;
 * unit tests supply in-memory fakes.
 */
export interface ProjectContextHost {
  /** Read a file; resolves `undefined` when it does not exist. */
  readFile(path: string): Promise<string | undefined>;
  /** Resolve symbolic links (delivered-corpus loader). */
  realPath(path: string): Promise<string>;
  /** List a directory (project file discovery). */
  readDir(path: string): AsyncIterable<DiscoveryDirEntry>;
  /** Publish diagnostics for one document URI. */
  sendDiagnostics(uri: string, diagnostics: LspDiagnostic[]): void;
  /** Send a server-to-client notification. */
  sendNotification(method: string, params: unknown): void;
  /** Ask the client to re-request code lenses and inlay hints. */
  refreshLenses(): void;
  /** Write an informational line to the client's output channel. */
  log(message: string): void;
  /** Write a warning line to the client's output channel. */
  warn(message: string): void;
  /** Append an event to the LSP event log. */
  logEvent(level: Level, kind: string, fields: EventFields): void;
}

/**
 * The state and behaviour of one MarkSpec project inside the LSP server.
 */
export class ProjectContext {
  /** Absolute path of the config root this context represents. */
  readonly root: string;
  /** `project.yaml` org-schema fields. */
  config: ProjectConfig = DEFAULT_PROJECT_CONFIG;
  /** Markspec tool config (`exclude`, `caption-conventions`) from
   * `.markspec.yaml` — distinct from `config`, which holds
   * `project.yaml`'s org-schema fields. */
  toolConfig: ToolConfig = DEFAULT_TOOL_CONFIG;
  /** The effective profile, or `undefined` when none is loaded. */
  profile: EffectiveProfile | undefined;
  /** Cached `markspec/profile` response for this project. */
  profileResponse: MarkspecProfileResponse = EMPTY_PROFILE_RESPONSE;
  /** The loaded `markspec.lock`, or `undefined` when there is none. The
   * LSP never writes the lockfile; drift detection stays in the CLI. */
  lockfile: Lockfile | undefined;
  /** In-memory entry index for the files this project owns. */
  readonly index = new WorkspaceIndex();
  /** Display IDs that scaffold resolves in this project handed out and the
   * index does not hold yet. Kept per project, so a parse in another
   * project never releases them. */
  readonly reservations = new IdReservations();
  /** Cached cross-file validation result. Updated by
   * {@linkcode publishAllDiagnostics} and read by request handlers (e.g.
   * `markspec/entryRanges`) so they don't re-run `validateAll()` on every
   * keystroke. */
  lastDiagnostics: readonly CoreDiagnostic[] = [];
  private validatedByFile = new Map<string, Entry[]>();
  private validatedById = new Map<DisplayId, Entry>();
  private publishedDiagnosticsFiles = new Set<string>();
  private configDiagnostics: readonly CoreDiagnostic[] = [];
  private publishedConfigFiles = new Set<string>();
  private profileSources = new Set<string>();
  /** Exclusions used by the last project walk. */
  private indexedExclude: readonly string[] | undefined;
  /** The index replaces its key list only when the contents change, so reference comparison is safe. */
  private indexedFrontMatterKeys = this.index.frontMatterKeys;
  /** `true` once {@linkcode indexProject} has run. */
  indexed = false;
  /** `true` once {@linkcode dispose} has run. A disposed context was
   * replaced by a registry rebuild; it must never send diagnostics or
   * notifications again, or it would overwrite the new contexts' results
   * with the old profile and ownership. */
  private disposed = false;

  /** Absolute paths of delivered-corpus (ADR-030) and locked-upstream
   * (federated-upstream slice 4) files currently seeded into the index.
   * Diagnostics for these files are never published and the files are
   * re-seeded, not watched. Shared by {@linkcode seedDeliveredCorpus} and
   * {@linkcode seedUpstreamCorpus} so every existing read-only guard
   * (diagnostics publish, buffer edit/open/close, rename, format) covers
   * both origins without change; each seeder also tracks its own files in
   * a private set (`upstreamFilePaths` for the latter) so one seeder's
   * clear pass never drops the other's entries — see
   * {@linkcode seedUpstreamCorpus}'s doc comment for why that matters. */
  private readonly corpusFilePaths = new Set<string>();

  /** Absolute paths of locked-upstream corpus files currently seeded into
   * the index (federated-upstream slice 4). Tracked separately from the
   * shared `corpusFilePaths` guard set so `seedUpstreamCorpus`'s own clear
   * pass never removes delivered-corpus (ADR-030) files that happen to
   * share the set — each file is still added to `corpusFilePaths` too, so
   * the existing read-only guards cover upstream files for free. */
  private readonly upstreamFilePaths = new Set<string>();

  /** Absolute paths of the project files that the last
   * {@linkcode indexProject} walk discovered and owns, plus the files that
   * {@linkcode closeFile} kept because the walk would include them. The set
   * is filled from the discovery list before parsing, and an open buffer is
   * parsed instead of the disk text. A closed editor buffer of one of these
   * files is parsed again from disk, because the buffer only overrode the
   * disk content while it was open (#938). A file in the set stays there
   * even if the discovery rules later exclude it. Corpus files are normally
   * not in this set, because discovery skips the cache directory;
   * `server.ts` also returns early for corpus files before it calls
   * {@linkcode closeFile}. */
  private readonly walkedFiles = new Set<string>();

  /** The ownership test and `.gitignore` inheritance that
   * {@linkcode indexProject} walked with, or `undefined` before it ran.
   * {@linkcode closeFile} applies the same rules to a file created after
   * the walk. */
  private walkScope:
    | {
      readonly owns: (path: string) => boolean;
      readonly inheritGitignoreFrom: string | undefined;
    }
    | undefined;

  /** `true` when a profile-affecting file changed since the last
   * watched-files reload ran.
   * Accumulates across the debounce window so a lock-only change
   * followed by a profile change escalates to the full reload. */
  private pendingProfileFileChange = false;
  /** `true` when any watched file of this project changed since the last
   * watched-files reload ran. */
  private pendingWatchedChange = false;

  private readonly host: ProjectContextHost;
  /** Debounced cross-file validation (1000ms). */
  private readonly debouncedValidateAll: DebouncedFunction<() => void>;

  /** Create an unloaded context with access to peers that may share a profile. */
  constructor(
    root: string,
    host: ProjectContextHost,
    private readonly diagnosticPeers: () => Iterable<ProjectContext> = () => [],
  ) {
    this.root = root;
    this.host = host;
    this.debouncedValidateAll = debounce(
      () => this.publishAllDiagnostics(),
      1000,
    );
  }

  // -------------------------------------------------------------------------
  // Loading
  // -------------------------------------------------------------------------

  /**
   * Load `project.yaml`, the `.markspec.yaml` tool config, the profile,
   * and `markspec.lock` for this root. Publish configuration diagnostics
   * even when a profile could not be loaded.
   */
  async load(): Promise<void> {
    if (this.disposed) return;
    const { host } = this;
    try {
      const configResult = await loadConfig(this.root, host.readFile);
      if (configResult) this.config = configResult.config;
    } catch {
      host.warn("Failed to load project.yaml");
    }

    await this.loadProfileConfiguration();

    // markspec.lock feeds the locked upstream corpus and the
    // markspec/version notification.
    if (!this.disposed) await this.reloadLockfile();
  }

  /** Load both sources of configuration diagnostics and publish their union. */
  private async loadProfileConfiguration(): Promise<boolean> {
    if (this.disposed) return false;
    const { host } = this;
    let toolDiagnostics: readonly CoreDiagnostic[] = [];
    let profileDiagnostics: readonly CoreDiagnostic[] = [];
    try {
      const toolConfigResult = await loadToolConfig(this.root, host.readFile);
      this.toolConfig = toolConfigResult.config;
      toolDiagnostics = toolConfigResult.diagnostics;
    } catch {
      if (!this.disposed) {
        host.warn("Failed to load .markspec.yaml tool config");
      }
    }

    if (this.disposed) return false;
    const profileSources = new Set<string>();
    try {
      const profileResult = await loadProfileForCommand(
        this.root,
        (path) => {
          if (basename(path) === PROFILE_MANIFEST_FILENAME) {
            profileSources.add(normalize(path));
          }
          return host.readFile(path);
        },
      );
      profileDiagnostics = profileResult.diagnostics;
      this.profile = profileResult.chain?.effective;
      const keys = effectiveFrontMatterKeys(this.toolConfig, this.profile);
      if (!sameStrings(this.index.frontMatterKeys, keys)) {
        this.index.frontMatterKeys = keys;
      }
      for (const tier of profileResult.chain?.tiers ?? []) {
        profileSources.add(normalize(tier.sourcePath));
      }
      this.profileResponse = buildProfileResponse(
        profileResult.chain,
        this.profile,
      );
      return true;
    } catch (err) {
      if (!this.disposed) host.warn(`Failed to load profile: ${err}`);
      return false;
    } finally {
      // Retain attempted manifest reads when the chain fails to load.
      this.profileSources = profileSources;
      this.configDiagnostics = mergeDiagnostics(
        profileDiagnostics,
        toolDiagnostics,
      );
      this.publishConfigDiagnostics();
    }
  }

  /**
   * (Re-)load `markspec.lock` from disk. A missing file sets `lockfile`
   * to `undefined` — including on reload, so a deleted lockfile drops the
   * upstream corpus on the next {@linkcode seedUpstreamCorpus} call. A
   * malformed lockfile logs its parse diagnostics and leaves `lockfile`
   * at its previous value.
   */
  async reloadLockfile(): Promise<void> {
    try {
      const lockRaw = await this.host.readFile(`${this.root}/markspec.lock`);
      if (lockRaw === undefined) {
        this.lockfile = undefined;
        return;
      }
      const parsed = parseLockfile(lockRaw);
      if (parsed.lockfile) {
        this.lockfile = parsed.lockfile;
        this.host.log(
          `Loaded markspec.lock: ${this.lockfile.upstreams.length} upstreams, locked at ${this.lockfile.meta.lockedAt}`,
        );
      } else {
        for (const d of parsed.diagnostics) {
          this.host.warn(`Lockfile parse: ${d.code}: ${d.message}`);
        }
      }
    } catch {
      /* no lockfile is fine */
    }
  }

  // -------------------------------------------------------------------------
  // Corpus seeding
  // -------------------------------------------------------------------------

  /** `true` when `path` is a delivered-corpus or upstream-corpus file
   * seeded into this project's index. Such files are read-only. */
  isCorpusFile(path: string): boolean {
    return this.corpusFilePaths.has(path);
  }

  /**
   * (Re-)seed the index with the active profile's delivered corpus
   * (ADR-030). Removes any previously-seeded corpus files first so a
   * profile reload that drops or changes `delivers:` doesn't leave stale
   * corpus entries behind, then loads the current `profile.delivers` list
   * and indexes each corpus file under its own file path — entries carry
   * `Entry.origin` from {@linkcode loadDeliveredCorpus}, which
   * {@linkcode publishAllDiagnostics} and the rename handlers use to treat
   * corpus files/entries as read-only. Called before the project file walk
   * in {@linkcode indexProject} (so corpus display IDs win "first entry
   * wins" collisions deterministically) and again in
   * {@linkcode reloadProfile} after `profile` is reassigned.
   */
  async seedDeliveredCorpus(): Promise<void> {
    // Always drop the old corpus first — even if the reload below fails,
    // stale entries from a previous profile must not linger in the index.
    for (const path of this.corpusFilePaths) this.index.removeFile(path);
    this.corpusFilePaths.clear();
    const delivers = this.profile?.delivers ?? [];
    if (delivers.length === 0) return;
    try {
      const corpus = await loadDeliveredCorpus(
        delivers,
        this.host.readFile,
        (p) => this.host.realPath(p),
        this.index.frontMatterKeys,
      );
      for (const d of corpus.diagnostics) {
        this.host.warn(`${d.code}: ${d.message}`);
      }
      for (const [file, entries] of groupEntriesByFile(corpus.entries)) {
        this.index.updateFile(file, entries);
        this.corpusFilePaths.add(file);
      }
    } catch (err) {
      // Cold-cache soft-fail (design spec §4): the index proceeds without
      // corpus rather than aborting initialization or profile reload.
      this.host.warn(`Failed to load delivered corpus: ${err}`);
    }
  }

  /**
   * (Re-)seed the index with the locked upstream corpus
   * (federated-upstream slice 4; see ADR-031,
   * docs/architecture/adr-031-federated-upstream-resolution.md).
   * Mirrors {@linkcode seedDeliveredCorpus}: always drops the previously
   * seeded upstream files first (so a re-lock that drops or replaces an
   * upstream doesn't leave stale entries behind), then hydrates the loaded
   * `markspec.lock`'s snapshot-carrying upstream rows via the shared core
   * {@linkcode loadProjectUpstreams} (#771) — the same loader the CLI
   * compiler, `check`, and the MCP server use. Entries carry
   * `Entry.origin = { kind: "upstream", ... }`; adding their file to the
   * shared `corpusFilePaths` set makes every existing read-only guard
   * (diagnostics publish, buffer edit/open/close, rename, format) treat
   * them as read-only, same as delivered corpus.
   *
   * Called after `seedDeliveredCorpus()` at both call sites
   * ({@linkcode indexProject}, {@linkcode reloadProfile}) so upstream
   * entries lose "first entry wins" ties to delivered corpus but still win
   * over the project walk that follows.
   *
   * Clear/re-seed interaction with `seedDeliveredCorpus` (the subtle
   * part): `seedDeliveredCorpus` clears by iterating the *shared*
   * `corpusFilePaths` set, so its clear pass also calls
   * `index.removeFile` on any upstream file already tracked there —
   * transiently dropping upstream entries from the index. That is safe
   * only because `seedUpstreamCorpus` always runs immediately afterward
   * at both call sites and re-adds them. `seedUpstreamCorpus` itself
   * clears via its *own* `upstreamFilePaths` set, never the shared one,
   * so the reverse never happens: re-seeding upstream (e.g. on a
   * `markspec.lock`-only change) cannot remove delivered-corpus entries.
   */
  async seedUpstreamCorpus(): Promise<void> {
    // Always drop the previously-seeded upstream files first — even if
    // the reload below fails or the lockfile now declares no upstreams,
    // stale entries from a previous lockfile must not linger in the index.
    for (const path of this.upstreamFilePaths) {
      this.index.removeFile(path);
      this.corpusFilePaths.delete(path);
    }
    this.upstreamFilePaths.clear();
    try {
      const corpus = await loadProjectUpstreams(
        this.root,
        this.lockfile,
        this.host.readFile,
      );
      for (const d of corpus.diagnostics) {
        this.host.warn(`${d.code}: ${d.message}`);
      }
      for (const [file, entries] of groupEntriesByFile(corpus.entries)) {
        this.index.updateFile(file, entries);
        this.upstreamFilePaths.add(file);
        this.corpusFilePaths.add(file);
      }
    } catch (err) {
      // Cold-cache soft-fail, mirroring seedDeliveredCorpus: the index
      // proceeds without the upstream corpus rather than aborting
      // initialization or a profile/lockfile reload.
      this.host.warn(`Failed to load upstream corpus: ${err}`);
    }
  }

  // -------------------------------------------------------------------------
  // Indexing
  // -------------------------------------------------------------------------

  /**
   * Seed the corpora, then discover and parse every project file this
   * context owns. `owns` decides ownership: a file under a nested
   * project's root belongs to that nested project, so this walk skips it
   * and no file is indexed by two contexts. `openText` returns the editor
   * buffer for a file that is open; that text is parsed instead of the
   * file on disk, so an unsaved edit is never replaced by stale disk
   * content. `inheritGitignoreFrom` applies the enclosing project's
   * `.gitignore` files to a nested context's walk, except those above the top
   * of a separate git checkout that holds the context's root.
   *
   * @returns The number of project files parsed.
   */
  async indexProject(
    owns: (path: string) => boolean,
    openText: (path: string) => string | undefined = () => undefined,
    inheritGitignoreFrom?: string,
  ): Promise<number> {
    // Seed the delivered corpus (ADR-030), then the locked upstream
    // corpus (federated-upstream slice 4), before the project walk so
    // corpus/upstream display IDs win "first entry wins" collisions
    // deterministically, regardless of project-file parse order.
    await this.seedDeliveredCorpus();
    await this.seedUpstreamCorpus();

    // Discover all relevant files (core/discovery: gitignore-aware,
    // honors .markspec.yaml `exclude:`).
    const files: string[] = [];
    this.walkScope = { owns, inheritGitignoreFrom };
    this.indexedExclude = this.toolConfig.exclude;
    this.indexedFrontMatterKeys = this.index.frontMatterKeys;
    for await (
      const path of discoverFiles(
        this.root,
        this.discoveryIO(),
        this.discoveryOptions(inheritGitignoreFrom),
      )
    ) {
      if (owns(path)) files.push(path);
    }
    this.walkedFiles.clear();
    for (const path of files) this.walkedFiles.add(path);

    // Parse all files with bounded concurrency. The serial loop spent
    // most of its wall time waiting on file I/O while CPU was idle —
    // overlapping reads + parses cuts cold-start dramatically. Side
    // effect: when duplicate display IDs exist across files, the
    // "first entry wins" tiebreak now resolves to whichever parse
    // finishes first (previously: alphabetical file order). The
    // validator still flags the duplicate in either case; the
    // diagnostic location is the only thing that becomes
    // nondeterministic.
    await timeAsync("onInitialized/parseAll", async () => {
      let cursor = 0;
      await Promise.all(
        Array.from({ length: INDEX_CONCURRENCY }, async () => {
          while (cursor < files.length) {
            const filePath = files[cursor++];
            const content = openText(filePath) ??
              await this.host.readFile(filePath);
            if (content === undefined) {
              this.host.warn(`Failed to parse: ${filePath}`);
              continue;
            }
            try {
              await timeAsync(
                "onInitialized/parseFile",
                () => this.index.parseAndUpdateFile(filePath, content),
              );
            } catch {
              this.host.warn(`Failed to parse: ${filePath}`);
            }
          }
        }),
      );
    });
    this.indexed = true;
    return files.length;
  }

  private discoveryIO() {
    return {
      readDir: (p: string) => this.host.readDir(p),
      readFile: this.host.readFile,
    };
  }

  /** The options of the project walk, shared by the walk and by the check
   * in {@linkcode closeFile}. */
  private discoveryOptions(inheritGitignoreFrom: string | undefined) {
    return {
      exclude: this.toolConfig.exclude,
      inheritGitignoreFrom,
      extensions: LSP_EXTENSIONS,
    };
  }

  /** `true` when the project walk would index `filePath` now: this context
   * owns it and the discovery rules include it. */
  private async walkWouldInclude(filePath: string): Promise<boolean> {
    const scope = this.walkScope;
    if (!scope || !scope.owns(filePath)) return false;
    return await isDiscoverable(
      filePath,
      this.root,
      this.discoveryIO(),
      this.discoveryOptions(scope.inheritGitignoreFrom),
    );
  }

  // -------------------------------------------------------------------------
  // Diagnostics
  // -------------------------------------------------------------------------

  /** Return validated entries for this file while they match its current parse. */
  getEffectiveEntriesForFile(path: string): readonly Entry[] {
    const parsed = this.index.getEntriesForFile(path);
    const validated = this.validatedByFile.get(path);
    // Pipeline transforms preserve the parsed location object.
    return validated?.length === parsed.length &&
        validated.every((entry, i) => entry.location === parsed[i].location)
      ? validated
      : parsed;
  }

  /** Resolve a display ID, using effective attributes from its current parse. */
  getEffectiveEntry(id: DisplayId): Entry | undefined {
    const parsed = this.index.getEntryByDisplayId(id);
    const validated = this.validatedById.get(id);
    return validated && validated.location === parsed?.location
      ? validated
      : parsed;
  }

  /** Run cross-file validation and publish diagnostics for all files. */
  publishAllDiagnostics(): void {
    if (this.disposed) return;
    const entryCount = this.index.getAllEntries().length;
    const { entries, diagnostics: allDiags } = time(
      `validateAll/${entryCount}`,
      () =>
        this.index.validateAll(this.profile ?? null, {
          captionConventions: this.toolConfig.captionConventions,
          projectRoot: this.root,
          projectDefaults: {
            file: join(this.root, MARKSPEC_YAML_FILENAME),
            values: this.toolConfig.defaultAttributes,
          },
          declaredUpstreamIds: this.declaredUpstreamIds(),
        }),
    );
    this.lastDiagnostics = allDiags;
    this.validatedByFile.clear();
    this.validatedById.clear();
    for (const entry of entries) {
      const file = entry.location.file;
      const inFile = this.validatedByFile.get(file) ?? [];
      inFile.push(entry);
      this.validatedByFile.set(file, inFile);
      if (!this.validatedById.has(entry.displayId)) {
        this.validatedById.set(entry.displayId, entry);
      }
    }

    // Emit a per-validateAll histogram of MSL codes that fired. Always
    // emitted (zero diagnostics is a valid analytics signal — "the
    // project validated cleanly"); the zero case carries just the
    // entry count.
    const histogram = buildDiagnosticsHistogram(
      allDiags,
      DIAGNOSTICS_HISTOGRAM_TOP_N,
    );
    this.host.logEvent("info", "diagnostics", {
      entries: entryCount,
      ...histogram,
    });

    // Parse diagnostics are not part of validateAll; add them so this
    // publish does not replace them with an empty list (#939).
    const grouped = groupDiagnosticsByFile(
      mergeDiagnostics(this.index.getAllParseDiagnostics(), allDiags),
    );

    // Send diagnostics for files that have issues. Delivered corpus files
    // (ADR-030) are never published — they are read-only, sourced from a
    // profile, not the author's own work.
    const previouslyPublished = this.publishedDiagnosticsFiles;
    this.publishedDiagnosticsFiles = new Set();
    for (const [file, diags] of grouped) {
      if (this.corpusFilePaths.has(file)) continue;
      this.sendFileDiagnosticsWithConfig(file, diags);
      this.publishedDiagnosticsFiles.add(file);
    }

    // Defaults can report diagnostics on config files outside the entry index.
    for (
      const file of new Set([
        ...this.index.getFilePaths(),
        ...previouslyPublished,
      ])
    ) {
      if (this.corpusFilePaths.has(file)) continue;
      if (!grouped.has(file)) {
        this.sendFileDiagnosticsWithConfig(file);
      }
    }

    // Cross-file validation just re-ran, so any already-open document's
    // "↑ N dependents" codeLens / "(N dependents)" inlay hint may now be
    // stale — the client only re-requests textDocument/codeLens|inlayHint
    // on its own document changing, never on a change to a *different*
    // file.
    this.host.refreshLenses();
  }

  /** Publish one file's parse diagnostics together with cached diagnostics. */
  publishFileDiagnostics(
    file: string,
    parseDiagnostics: readonly CoreDiagnostic[],
  ): void {
    if (this.disposed || this.corpusFilePaths.has(file)) return;
    this.sendFileDiagnosticsWithConfig(
      file,
      parseDiagnostics.filter((diag) => diag.location?.file === file),
      this.lastDiagnostics.filter((diag) => diag.location?.file === file),
    );
  }

  /** Clear a file's entry diagnostics while keeping its config diagnostics. */
  clearFileEntryDiagnostics(file: string): void {
    if (this.disposed || this.corpusFilePaths.has(file)) return;
    this.sendFileDiagnosticsWithConfig(file);
  }

  private configDiagnosticsFor(file: string): CoreDiagnostic[] {
    return this.configDiagnostics.filter((diag) =>
      diag.location?.file === file
    );
  }

  private sendFileDiagnosticsWithConfig(
    file: string,
    ...entryDiagnostics: readonly (readonly CoreDiagnostic[])[]
  ): void {
    this.sendFileDiagnostics(
      file,
      ...entryDiagnostics,
      this.configDiagnosticsFor(file),
      ...this.peerConfigDiagnosticsFor(file),
    );
  }

  private sendFileDiagnostics(
    file: string,
    ...lists: readonly (readonly CoreDiagnostic[])[]
  ): void {
    const [first = [], ...remaining] = lists.filter((list) => list.length > 0);
    const diagnostics = remaining.length
      ? mergeDiagnostics(first, ...remaining)
      : first;
    this.host.sendDiagnostics(
      pathToUri(file),
      diagnostics.map(toLspDiagnostic),
    );
  }

  /** Config diagnostics already published by other contexts for this file. */
  private peerConfigDiagnosticsFor(file: string): CoreDiagnostic[][] {
    const lists: CoreDiagnostic[][] = [];
    for (const peer of this.diagnosticPeers()) {
      if (
        peer !== this && !peer.disposed && peer.publishedConfigFiles.has(file)
      ) {
        lists.push(peer.configDiagnosticsFor(file));
      }
    }
    return lists;
  }

  private publishConfigDiagnostics(): void {
    if (this.disposed) return;
    const files = new Set<string>();
    for (const diag of this.configDiagnostics) {
      if (diag.location && isAbsolute(diag.location.file)) {
        files.add(diag.location.file);
      } else if (diag.severity === "error") {
        this.host.warn(`${diag.code}: ${diag.message}`);
      }
    }
    for (const file of new Set([...files, ...this.publishedConfigFiles])) {
      this.sendFileDiagnosticsWithConfig(
        file,
        this.index.getParseDiagnostics(file),
        this.lastDiagnostics.filter((diag) => diag.location?.file === file),
      );
    }
    this.publishedConfigFiles = files;
  }

  /** Upstream ids declared in `project.yaml` `dependencies:` and
   * `references:`. Read from the current config on each call, so a
   * `project.yaml` reload is picked up by the next validation. */
  private declaredUpstreamIds(): string[] {
    return [...this.config.dependencies, ...this.config.references]
      .map((ref) => deriveUpstreamId(ref))
      .filter((id): id is string => id !== undefined);
  }

  /**
   * Handle the close of the editor buffer at `filePath`. Clear its entry
   * diagnostics, preserving config diagnostics. A file that exists
   * on disk and that the project walk indexed, or would index now, is parsed
   * again from disk and kept in the index, so links to its entries keep
   * resolving. This includes a file created after startup. Any other file,
   * such as one that no longer exists on disk or that the discovery rules
   * exclude, is removed from the index. Validation is scheduled afterwards.
   *
   * @param stillClosed Called after each await; when it returns `false` the
   *   buffer was opened again meanwhile, and the open buffer's own parse wins.
   *   The disk parse is stored only after the last check, with no await in
   *   between, so this method then leaves the index unchanged.
   */
  async closeFile(
    filePath: string,
    stillClosed: () => boolean = () => true,
  ): Promise<void> {
    if (this.disposed) return;
    this.clearFileEntryDiagnostics(filePath);
    const include = this.walkedFiles.has(filePath) ||
      await this.walkWouldInclude(filePath);
    // The discovery check awaited: a reopened buffer keeps its own entries.
    if (this.disposed || !stillClosed()) return;
    if (include) {
      const text = await this.host.readFile(filePath);
      if (this.disposed || !stillClosed()) return;
      if (text !== undefined) {
        const parsed = await this.index.parseOnly(filePath, text);
        if (this.disposed || !stillClosed()) return;
        // No await between the check and the store: a reopened buffer's own
        // parse is never overwritten by the disk text.
        this.index.applyParsed(filePath, parsed);
        this.walkedFiles.add(filePath);
        this.scheduleValidateAll();
        return;
      }
      this.walkedFiles.delete(filePath);
    }
    this.index.removeFile(filePath);
    this.scheduleValidateAll();
  }

  /** Schedule {@linkcode publishAllDiagnostics} after 1000ms of quiet. */
  scheduleValidateAll(): void {
    if (this.disposed) return;
    this.debouncedValidateAll();
  }

  /** Run {@linkcode publishAllDiagnostics} now, dropping any scheduled
   * run (used on save). */
  validateAllNow(): void {
    if (this.disposed) return;
    this.debouncedValidateAll.cancel();
    this.publishAllDiagnostics();
  }

  /**
   * Remove every non-corpus file that `owns` rejects from the index and
   * clear its published diagnostics. Used when a nested root is discovered
   * after a file under it was already indexed here.
   *
   * @returns The evicted file paths.
   */
  evictForeignFiles(owns: (path: string) => boolean): string[] {
    const evicted: string[] = [];
    for (const file of this.index.getFilePaths()) {
      if (this.corpusFilePaths.has(file) || owns(file)) continue;
      this.index.removeFile(file);
      this.publishedDiagnosticsFiles.delete(file);
      this.clearFileEntryDiagnostics(file);
      evicted.push(file);
    }
    return evicted;
  }

  /** Clear this context's diagnostics before disposal. Keep findings from
   * other projects that share a configuration file. */
  clearPublishedDiagnostics(): void {
    if (this.disposed) return;
    for (
      const file of new Set([
        ...this.index.getFilePaths(),
        ...this.publishedDiagnosticsFiles,
        ...this.publishedConfigFiles,
      ])
    ) {
      if (
        this.publishedConfigFiles.has(file) || !this.corpusFilePaths.has(file)
      ) {
        this.sendFileDiagnostics(file, ...this.peerConfigDiagnosticsFor(file));
      }
    }
    this.publishedConfigFiles.clear();
  }

  /** Cancel the scheduled validation and stop all further diagnostics
   * and notifications from this context. Called on shutdown and when the
   * context is discarded by a registry rebuild. */
  dispose(): void {
    this.disposed = true;
    this.debouncedValidateAll.cancel();
  }

  /** `true` once {@linkcode dispose} has run. */
  get isDisposed(): boolean {
    return this.disposed;
  }

  /** The `markspec/profileChanged` payload for this project. */
  profileChangedParams(): MarkspecProfileChangedParams {
    return { ...this.profileResponse, root: pathToUri(this.root) };
  }

  // -------------------------------------------------------------------------
  // Watched-file reloads
  // -------------------------------------------------------------------------

  /** Whether a profile read or configuration diagnostic identifies this path. */
  readsProfileFile(path: string): boolean {
    const normalized = normalize(path);
    return this.profileSources.has(normalized) ||
      this.configDiagnostics.some((diag) =>
        diag.location && normalize(diag.location.file) === normalized
      );
  }

  /**
   * Record that a watched file of this project changed. `lockOnly` is
   * `true` for a `markspec.lock` change and `false` for a
   * profile or project config change. The reload itself runs
   * later, in {@linkcode reloadWatchedFiles}.
   */
  markWatchedChange(lockOnly: boolean): void {
    this.pendingWatchedChange = true;
    if (!lockOnly) this.pendingProfileFileChange = true;
  }

  /** `true` when {@linkcode markWatchedChange} was called since the last
   * {@linkcode reloadWatchedFiles}. */
  hasPendingWatchedChange(): boolean {
    return this.pendingWatchedChange;
  }

  /**
   * Run the reload for the watched-file changes recorded since the last
   * run. A window that saw any profile-file change runs the full
   * {@linkcode reloadProfile} (which also reloads the lockfile and
   * re-seeds both corpora and reparses indexed Markdown when the front
   * matter keys change). A `markspec.lock`-only window (#771: a bare
   * `markspec lock` re-run) skips the profile re-resolve, the
   * delivered-corpus re-seed, and the `markspec/profileChanged` push — it
   * refreshes the lockfile, re-seeds the upstream corpus, and republishes
   * diagnostics.
   *
   * @returns `true` when the project's `exclude:` list changed, so the
   *   caller must re-discover and re-index (files and nested roots may
   *   have left or joined this project).
   */
  async reloadWatchedFiles(
    openText?: (path: string) => string | undefined,
  ): Promise<boolean> {
    if (this.disposed || !this.pendingWatchedChange) return false;
    this.pendingWatchedChange = false;
    const profileChanged = this.pendingProfileFileChange;
    this.pendingProfileFileChange = false;
    if (profileChanged) {
      const result = await this.reloadProfile(openText);
      if (!result.ok) {
        // Keep the escalation pending: the next watched event for THIS
        // project, of any kind (including a lock-only one), retries the
        // full reload, restoring the pre-#797 self-healing property.
        this.pendingProfileFileChange = true;
      }
      return result.excludeChanged;
    }
    await this.reloadLockfile();
    await this.seedUpstreamCorpus();
    this.publishAllDiagnostics();
    return false;
  }

  /**
   * Re-load `project.yaml` and the `.markspec.yaml` tool config,
   * re-resolve the profile, push `markspec/profileChanged`, reload the
   * lockfile, re-seed the delivered and upstream corpora, reparse indexed
   * project Markdown when the front matter keys change, and republish diagnostics.
   *
   * @returns `ok: true` on success; `ok: false` when the reload failed
   *   and the caller should keep the profile-change flag pending so the
   *   next watched event for this project (of any kind) retries the full
   *   reload (#797 review: consuming the flag before a failed reload used
   *   to strand the editor on stale profile state until the next
   *   profile-file save). `excludeChanged` is `true` when the
   *   `.markspec.yaml` `exclude:` list differs from the one used for indexing.
   */
  async reloadProfile(
    openText: (path: string) => string | undefined = () => undefined,
  ): Promise<{ ok: boolean; excludeChanged: boolean }> {
    if (this.disposed) return { ok: true, excludeChanged: false };
    const previousExclude = this.indexedExclude ?? this.toolConfig.exclude;
    // project.yaml and the tool config live in the same watched files as
    // the profile, so a change to either arrives through the same event;
    // reload them together. Each soft-fails on its own, as in load(): a
    // malformed project.yaml must not block the profile reload.
    try {
      const configResult = await loadConfig(this.root, this.host.readFile);
      this.config = configResult?.config ?? DEFAULT_PROJECT_CONFIG;
    } catch {
      this.host.warn("Failed to reload project.yaml");
    }
    const ok = await this.loadProfileConfiguration();
    const excludeChanged = !sameStrings(
      previousExclude,
      this.toolConfig.exclude,
    );
    if (this.disposed || !ok) return { ok, excludeChanged };
    try {
      this.host.sendNotification(
        "markspec/profileChanged",
        this.profileChangedParams(),
      );
      // The watched-file change that triggered this reload may be to
      // markspec.lock itself (a re-lock) rather than the profile —
      // refresh the lockfile before re-seeding the upstream corpus.
      await this.reloadLockfile();
      // Re-seed the delivered corpus (ADR-030) before republishing — the
      // new profile may change, add, or drop `delivers:` entirely.
      await this.seedDeliveredCorpus();
      // Re-seed the locked upstream corpus (federated-upstream slice 4)
      // after the delivered corpus — see seedUpstreamCorpus()'s doc
      // comment for why the ordering is load-bearing.
      await this.seedUpstreamCorpus();
      // Front matter diagnostics are stored at parse time. Reparse indexed
      // Markdown files using the current editor text when available.
      if (this.indexedFrontMatterKeys !== this.index.frontMatterKeys) {
        for (const path of this.index.getFilePaths()) {
          if (
            !MARKDOWN_EXTENSIONS.has(extname(path).toLowerCase()) ||
            this.isCorpusFile(path)
          ) continue;
          const buffer = openText(path);
          const text = buffer ?? await this.host.readFile(path);
          if (text === undefined) continue;
          const parsed = await this.index.parseOnly(path, text);
          // A newer editor event owns this file if its buffer changed.
          if (!this.disposed && openText(path) === buffer) {
            this.index.applyParsed(path, parsed);
          }
        }
        this.indexedFrontMatterKeys = this.index.frontMatterKeys;
      }
      // Profile changes can flip MSL-R010 suppression and other
      // attribute-validity decisions — republish cross-file diagnostics.
      this.publishAllDiagnostics();
      return { ok: true, excludeChanged };
    } catch (err) {
      this.host.warn(`Failed to reload profile: ${err}`);
      return { ok: false, excludeChanged };
    }
  }

  // -------------------------------------------------------------------------
  // Profile-derived helpers
  // -------------------------------------------------------------------------

  /**
   * Build the {@linkcode EntryTypeInfo} list for scaffold completions from
   * this project's profile.
   *
   * A numbered type whose pattern has a `{scope}` placeholder (#1038) gives
   * one item per scope already used in the index, with the scope in its
   * prefix and the next number in that scope, plus one fill-in template
   * (`scopeTemplate`). When `partial`, the text typed after `- [`, holds a
   * full scope slot (`SRS_BRK_` or `SRS_BRK_00` for `SRS_{scope}_{n:04d}`),
   * the type gives only the item of that scope, used or not, and no
   * template. A `{scope}` after the counter (`R-{n:03d}-{scope}`) has no
   * scope in the ID prefix, so a partial never selects a scope for it; it
   * always gets its per-scope items and the template (`R-NNN-SCOPE`).
   * An ID that `displayIdScope` reads under another scope never raises the
   * next number of a scope ({@linkcode scopeFilter}). The next number of
   * every numbered item (per scope or without a scope) skips a number whose
   * display ID is already indexed, which such an ID can be when nothing
   * separates `{scope}` from the counter (#1041). The scope template and
   * named types carry no number.
   *
   * @param partial - The display-ID text typed so far, for the mid-typed
   *   trigger. Omit it for the bare `- [` trigger.
   */
  getEntryTypes(partial?: string): EntryTypeInfo[] {
    const profile = this.profile;
    if (!profile) return [];
    const mode = profile.disciplineMode.value;
    const types: EntryTypeInfo[] = [];
    for (const [name, typeDef] of profile.types) {
      const pattern = typeDef.value.displayIdPattern.value;
      if (!pattern) continue;

      // ADR-017 Slice 5: mark mode-relevant types as recommended. Shared
      // by both the numbered and named branches below.
      const isRequirementShaped = extendsTransitively(
        name,
        "Requirement",
        profile,
      );
      const hasDiscipline = typeDef.value.discipline.value !== undefined;
      const modeRecommended = (mode === "tiered" && hasDiscipline) ||
        (mode === "flat" && isRequirementShaped && !hasDiscipline) ||
        (mode === "none" && isRequirementShaped);

      // Numbered pattern: parse the `{n:Nd}` placeholder. Width and suffix
      // flow through the snippet so profiles using non-4-digit IDs
      // (`{n:6d}`) or a trailing literal don't produce mis-formatted
      // scaffolds.
      const shape = parseDisplayIdPattern(pattern);
      // A `{scope}` pattern (#1038): never offer the literal `{scope}`.
      if (shape && hasScopePlaceholder(pattern)) {
        const inferred = partial === undefined
          ? undefined
          : inferDisplayIdScope(pattern, partial);
        const scopes = inferred !== undefined
          ? [inferred]
          : displayIdScopesInUse(pattern, this.index.getAllEntries());
        for (const scope of scopes) {
          const scoped = parseDisplayIdPattern(substituteScope(pattern, scope));
          if (!scoped) continue;
          types.push({
            name,
            prefix: scoped.prefix,
            width: scoped.width,
            suffix: scoped.suffix,
            nextNumber: this.index.getNextFreeDisplayIdNumber(
              scoped,
              undefined,
              displayIdScopeFilter(pattern, scope),
            ),
            modeRecommended,
            scope,
          });
        }
        const template = scopeTemplateText(pattern);
        if (template && inferred === undefined) {
          types.push({
            name,
            prefix: template.anchor,
            width: shape.width,
            suffix: shape.suffix,
            nextNumber: 0,
            modeRecommended,
            scopeTemplate: {
              beforeScope: template.beforeScope,
              afterScope: template.afterScope,
            },
          });
        }
        continue;
      }
      if (shape) {
        const { prefix, width, suffix } = shape;
        const nextNumber = this.index.getNextFreeDisplayIdNumber(shape);
        types.push({
          name,
          prefix,
          width,
          suffix,
          nextNumber,
          modeRecommended,
        });
        continue;
      }

      // Named (counter-less) type (ADR-025, #598): not mintable, but still
      // offer a `${1:NAME}` scaffold. The literal anchor is everything
      // before the first placeholder. A malformed pattern is skipped —
      // profile-load (#597) already rejects those via PROFILE-TYPE-008.
      if (!validateDisplayIdPattern(pattern).ok) continue;
      const firstBrace = pattern.indexOf("{");
      const prefix = firstBrace >= 0 ? pattern.slice(0, firstBrace) : pattern;
      types.push({
        name,
        prefix,
        width: 0,
        suffix: "",
        nextNumber: 0,
        named: true,
        modeRecommended,
      });
    }
    return types;
  }

  /**
   * Mint and reserve the number of a numbered scaffold of the profile type
   * `typeName` whose pattern, with any `{scope}` substituted, is `shape`.
   * The scaffold-completion resolve handler calls it. For a `{scope}`
   * pattern, IDs of other scopes never count ({@linkcode scopeFilter},
   * #1038). The number's display ID is neither indexed nor reserved by a
   * resolve under another prefix, which can format the same ID for a glued
   * `{scope}` pattern (#1041). The number and its display ID are reserved in
   * this project's {@linkcode reservations}.
   */
  mintScaffoldNumber(
    typeName: string,
    scope: string | undefined,
    shape: DisplayIdPatternShape,
  ): number {
    const accept = this.scopeFilter(typeName, scope);
    return this.reservations.mintReservedNumber(
      shape.prefix,
      shape.suffix,
      (reserved) =>
        this.index.getNextFreeDisplayIdNumber(
          shape,
          reserved,
          accept,
          (id) => this.reservations.isDisplayIdReserved(id),
        ),
      (n) => formatDisplayId(shape, n),
    );
  }

  /**
   * The test a display ID must pass to count toward the next number of
   * `scope` for the profile type `typeName`: `undefined` when `scope` is
   * absent, or the type has no `{scope}` pattern or is unknown. The resolve
   * handler passes it to
   * {@linkcode WorkspaceIndex.getNextFreeDisplayIdNumber}, as
   * {@linkcode getEntryTypes} does (#1038).
   */
  scopeFilter(
    typeName: string,
    scope: string | undefined,
  ): ((displayId: string) => boolean) | undefined {
    if (scope === undefined) return undefined;
    const pattern = this.profile?.types.get(typeName)?.value.displayIdPattern
      .value;
    if (!pattern || !hasScopePlaceholder(pattern)) return undefined;
    return displayIdScopeFilter(pattern, scope);
  }

  /**
   * Lean `(prefix, suffix)` pairs for every profile type with a parseable
   * `display-id-pattern`. Unlike {@linkcode getEntryTypes} this skips the
   * per-type `getNextFreeDisplayIdNumber` scan —
   * {@linkcode releaseObservedReservations} only needs the literal affixes
   * to decompose a display ID, and it runs on every debounced parse. A
   * pattern with a `{scope}` placeholder also carries the `pattern`, so the
   * affixes of each display ID are computed from its own scope (#1038).
   */
  private getScaffoldPatterns(): ScaffoldPattern[] {
    if (!this.profile) return [];
    const out: ScaffoldPattern[] = [];
    for (const [, typeDef] of this.profile.types) {
      const pattern = typeDef.value.displayIdPattern.value;
      if (!pattern) continue;
      const shape = parseDisplayIdPattern(pattern);
      if (!shape) continue;
      out.push({
        prefix: shape.prefix,
        suffix: shape.suffix,
        scopedPattern: hasScopePlaceholder(pattern) ? pattern : undefined,
      });
    }
    return out;
  }

  /**
   * The `(prefix, suffix)` of `displayId` under one scaffold pattern: the
   * pattern's own affixes, or for a `{scope}` pattern the affixes with the
   * scope that `displayIdScope` reads from `displayId`. `undefined` when the
   * display ID does not match the `{scope}` pattern.
   */
  private affixesFor(
    pattern: ScaffoldPattern,
    displayId: string,
  ): { prefix: string; suffix: string } | undefined {
    if (pattern.scopedPattern === undefined) return pattern;
    const scope = displayIdScope(pattern.scopedPattern, displayId);
    if (scope === undefined) return undefined;
    return parseDisplayIdPattern(
      substituteScope(pattern.scopedPattern, scope),
    );
  }

  /**
   * Release any display-ID reservation now satisfied by a freshly-parsed
   * file. The resolve handler reserves a number the instant it hands one
   * out; once the inserted entry reaches the index (after the debounced
   * parse) the reservation is redundant and must be dropped so the number
   * is not blocked. Each entry's display ID is decomposed against this
   * project's profile type affixes to recover the `(prefix, suffix,
   * number)` triple. Each entry's display ID is also released by itself
   * (`releaseDisplayId`), which drops the number reservation of the prefix
   * that minted it: with nothing between `{scope}` and the counter, that
   * prefix can differ from the decomposed one (#1041). Nothing changes
   * when nothing is reserved for the file's IDs — cheap because
   * reservation buckets are typically empty.
   *
   * Only this project's {@linkcode reservations} are released: a file of
   * another project that holds the same display ID never drops them.
   */
  releaseObservedReservations(filePath: string): void {
    const entries = this.index.getEntriesForFile(filePath);
    // A minted ID releases the number reservation of the prefix that minted
    // it, even when the ID decomposes under another scope below (#1041).
    for (const entry of entries) {
      this.reservations.releaseDisplayId(entry.displayId);
    }
    const patterns = this.getScaffoldPatterns();
    if (patterns.length === 0) return;
    for (const entry of entries) {
      const id = entry.displayId as string;
      for (const pattern of patterns) {
        const affixes = this.affixesFor(pattern, id);
        if (!affixes) continue;
        const { prefix, suffix } = affixes;
        if (!id.startsWith(prefix)) continue;
        if (suffix && !id.endsWith(suffix)) continue;
        const numberPart = id.slice(prefix.length, id.length - suffix.length);
        if (!/^\d+$/.test(numberPart)) continue;
        this.reservations.release(prefix, suffix, parseInt(numberPart, 10));
        break; // one pattern matched this entry; move on
      }
    }
  }
}

/** The display-ID affixes of one profile type, for reservation release. */
interface ScaffoldPattern {
  /** Literal text before the counter; holds `{scope}` for a scoped type. */
  readonly prefix: string;
  /** Literal text after the counter. */
  readonly suffix: string;
  /** The whole pattern, set only when it has a `{scope}` placeholder. */
  readonly scopedPattern?: string;
}

/**
 * Concatenate diagnostic lists, dropping any diagnostic equal to one in an
 * earlier list (same code, file, position and message). Equal diagnostics
 * within one list are all kept.
 */
export function mergeDiagnostics(
  ...lists: readonly (readonly CoreDiagnostic[])[]
): CoreDiagnostic[] {
  const seen = new Set<string>();
  const out: CoreDiagnostic[] = [];
  for (const list of lists) {
    // Keys of this list join `seen` only after the list is done, so two
    // equal diagnostics within one list are both kept.
    const keys = new Set<string>();
    for (const d of list) {
      const key = [
        d.code,
        d.location?.file,
        d.location?.line,
        d.location?.column,
        d.message,
      ].join("\u0000");
      if (seen.has(key)) continue;
      keys.add(key);
      out.push(d);
    }
    for (const key of keys) seen.add(key);
  }
  return out;
}

/** `true` when both lists hold the same strings in the same order. */
function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Group entries by `location.file`, preserving order. */
function groupEntriesByFile(entries: readonly Entry[]): Map<string, Entry[]> {
  const byFile = new Map<string, Entry[]>();
  for (const e of entries) {
    const list = byFile.get(e.location.file) ?? [];
    list.push(e);
    byFile.set(e.location.file, list);
  }
  return byFile;
}
