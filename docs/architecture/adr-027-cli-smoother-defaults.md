# ADR-027: CLI Smoother Defaults — Project-Scope Discovery and the Composite `check` Gate

## Status

Accepted (2026-06-12). Shipped on branch `feat/cli-smoother-defaults`.

## Context

Three pain points in daily and CI use of `markspec check` / `lint` / `fmt`:

1. All three verbs required explicit file arguments, forcing users to maintain
   complex glob patterns covering `.md` plus every source family (`.rs`, `.kt`,
   `.java`, …) in every hook, CI job, and shell alias.
2. The split between the three verbs was hard to map onto a CI/CD or dev-env
   flow — wiring a complete gate meant composing three commands with different
   argument and exit-code conventions.
3. File discovery ignored `.gitignore`: vendored, generated, and build output
   got scanned unless every consumer hand-maintained exclusions. The codebase
   had three independent walkers (LSP `walkDirectory`, `cli/commands/lock.ts`
   `collectEntries`/`walkMarkdown`, and an uncommitted WIP `walkRelevantFiles`
   in `cli/helpers.ts`), each with its own hardcoded skip list.

Guiding principle: **defaults serve the human; explicitness serves the script.**
Bare invocations do the obvious whole-project thing; scripts that want precise
scope pass explicit paths. Semantics are identical whether stdout is a TTY or
not — only output formatting adapts (clig.dev).

User-facing behavior (flags, exit codes, examples) is documented in
[`docs/guide/cli.md`](../guide/cli.md) and the CLI subcommands table in
[`AGENTS.md`](../../AGENTS.md); this ADR does not restate that reference.

## Decision

### Unified file discovery (`core/discovery/`)

A new `core/discovery/` module (`gitignore.ts` + `mod.ts`) is the single file-
discovery SSOT, replacing the three prior walkers. It is a pure-TypeScript
`.gitignore` matcher — no git-binary dependency, works in non-git directories,
Node-compatible by construction (`deno-lint` allows no `Deno.*` in `core/`).

I/O is injected via a `DiscoveryIO` interface (`readDir` + `readFile`), the same
convention as `ReadFile` elsewhere in `core/`; CLI and LSP entry points supply
the Deno implementation (`denoDiscoveryIO()` in `cli/helpers.ts`).

Skip precedence, in order:

1. **Built-in** — any directory whose name starts with `.` (covers `.git`,
   `.markspec`, `.worktrees`, `.claude` without enumerating every dotdir a
   consumer's environment might create). `.gitignore` _files_ are still read;
   hidden _files_ like `.hidden.md` are still yielded. This directory skip is
   unconditional: negations cannot re-include hidden directories.
2. **`.gitignore` files** (root + nested; standard semantics: `!` negation, `/`
   anchoring, trailing-`/` dir-only patterns, `**` cross-directory globs,
   last-match-wins).
3. **`exclude:` globs from `.markspec.yaml`** — the
   `ToolConfig.exclude: readonly string[]` field (gitignore syntax,
   project-root-relative; moved from `project.yaml` by #709). This escape hatch
   is required, not speculative: this repo's own `skills/` directory contains
   example entry blocks that are not real requirements and is not gitignored —
   previously hardcoded in the LSP walker's skip list, now
   `exclude: ["skills/"]` in the repo's own `.markspec.yaml`.

A second built-in skip covers the common build-output / dependency directories
`node_modules`, `target`, `dist`, and `build` (`BUILTIN_SKIP_DIRS` in
`core/discovery/mod.ts`). Unlike the hidden-dir skip it is **overridable**: it
is applied as the _lowest_-precedence rule layer (before `.gitignore` and
`exclude:`), so a negated `!target/` in either re-includes it under gitignore
last-match-wins. `exclude:` is applied after every `.gitignore` at every
directory level (see the #703 amendment below). This restores the guarantee the
pre-`core/discovery` walkers (LSP `walkDirectory`, lockfile `collectEntries`)
had via their hardcoded skip lists — without it, a consumer project that does
not list these in `.gitignore` recurses into build artifacts (duplicate-ID
noise, slow LSP indexing, spurious `MSL-L212` edge-hash entries). Added as a
follow-up (#661) after the merge review found the unconditional skip had been
dropped.

Three extension-set SSOTs live in `core/discovery/mod.ts`: `SOURCE_EXTENSIONS`
(tree-sitter-parseable source families), `MARKDOWN_EXTENSIONS` (`.md` only — the
`fmt` scope, since the formatter never rewrites source), and
`RELEVANT_EXTENSIONS` (their union — the `check`/`lint` scope). `lsp/context.ts`
imports `SOURCE_EXTENSIONS` from `core/mod.ts` rather than duplicating it.

### Default scope and argument handling

A shared `resolveScope(args, opts)` helper in `cli/helpers.ts` gives `check`,
`lint`, and `fmt` identical scope semantics:

- **No args** → discover the project root by walking up for `project.yaml`; run
  over every file `core/discovery` yields under it. No root found → error with a
  hint (`run 'markspec init' or pass explicit files`) — bare invocation never
  silently scans an arbitrary cwd.
- **Explicit args** → files taken as-is; directories expand recursively through
  `core/discovery`'s `.gitignore` and hidden-directory skip, but **not**
  `project.yaml` `exclude:` — `exclude:` governs only the whole- project default
  scope, not explicitly-named directories. Scope is exactly what was named.
  (Changed for directory arguments by the
  [#845 amendment](#amendment-2026-10-31-845) below.)
- A one-line scope header on **stderr** (`checking N file(s) under <root>`),
  suppressed by `-q` and in `--format json` mode.
- `lint`'s previously-required `<paths...>` became optional `[...paths]`; the
  WIP `--all` flag on `check` was dropped in favor of bare invocation.

### `check` as the composite gate

Bare `markspec check` runs, over one parsed corpus, in one process:

| Gate                                           | Source                      | Severity                       | Scope             |
| ---------------------------------------------- | --------------------------- | ------------------------------ | ----------------- |
| Parse + structure + attributes                 | existing pipeline           | as today                       | always            |
| Traceability incl. MSL-L006                    | existing                    | warning                        | project-wide only |
| Listing documents                              | existing                    | as today                       | always            |
| fmt drift (formatter)                          | `core/formatter`            | **error** — new `MSL-F010`     | project-wide only |
| fmt drift (reference canon)                    | `core/refs`                 | **error** — new `MSL-F011`     | project-wide only |
| Lockfile (parse + edge-ledger drift)           | `core/lock`                 | **error** — `MSL-L212`         | project-wide only |
| Profile sync mapping load and merge validation | `core/profile`, `core/sync` | **error** for invalid mappings | project-wide only |
| Prose lint (MSL-Q rules)                       | `core/lint`                 | **warning** (advisory)         | project-wide only |

All findings merge into one diagnostics stream: one text renderer, one
`--format json` array, one exit-code computation (0 clean / 1 any error / 2
warnings-only; `--strict` promotes warnings to errors, unchanged semantics).

**Refinement made during implementation — the extra gates are project-wide only,
not "the same gates scoped to files."** `markspec check <files>` (file-local)
runs structural/attribute/listing validation only — identical to pre-branch
behavior. The fmt-drift gates (`MSL-F010` formatter drift and `MSL-F011`
reference-canonicalization drift), the lockfile gate (`MSL-L212`), profile sync
mapping validation, the prose-lint gate (`MSL-Q`), and the `MSL-L006`
unresolved- trace-target warning do not fire when explicit file arguments are
given. This is gated on `scope.projectWide` in `cli/commands/check.ts`, not
suppressed per-gate ad hoc.

`MSL-F011` closes a gap in the original gate: `MSL-F010` compared only
`format().changed`, but `markspec fmt` additionally runs the `core/refs`
canonicalization/heal pass, so a file with a non-canonical-but-formatter-clean
reference (a ULID or stale display ID) passed `check` while `fmt --check` would
still rewrite it. The gate now runs the full
`format() → parse →
canonicalizeRefs` sequence — from the same exclude-aware
corpus `fmt` builds — so bare `check` and `fmt --check` never disagree.
Consciously accepted: bare `check` now hard-fails on reference-canon drift too;
the canonical `insert → fmt → check` loop runs `fmt` first, so the agent path is
unaffected.

The refinement exists because `core/formatter`'s `format()` lowercases modal
verbs and applies other normalisations. Running the fmt-drift check (error
severity) file-local against a single file's current-vs-formatted diff would
hard-fail on content that file-local `check` today treats as warning-level or
doesn't touch at all — turning the fast editor/per-file-hook path into a
surprise failure, and breaking the canonical `insert → fmt → check` agent write
loop where `fmt` hasn't necessarily run yet on a file mid-edit. Bare,
project-wide `check` is the CI/pre-push gate where the full corpus and the "must
already be formatted" bar both make sense; file-local `check` stays the fast
structural check the agent loop relies on. This is also consistent with
`MSL-L006` and the lockfile gate, which were already project-wide-only for the
same reason (a file-local subset cannot distinguish a typo from a valid
cross-file target).

`lint` and `fmt` remain focused verbs (`lint` = prose only; `fmt` = writes,
`fmt --check` = drift only). `check` never writes.

### Lock ↔ check edge-hash parity

`markspec lock`'s entry collection and `check`'s `MSL-L212` gate both walk the
file set via `core/discovery` with the same default `RELEVANT_EXTENSIONS` + the
same `exclude:` patterns. This is load-bearing: the lockfile gate recomputes the
canonical edge hash from the currently-discovered corpus and compares it to the
locked hash — if `lock` and `check` walked different file sets, the hash would
drift spuriously on every run. Unifying both on `core/discovery` (rather than
`lock.ts` keeping its own markdown-only `walkMarkdown`) is what makes the parity
hold; it also widened `lock`'s collection to include source-file entries (a
lockfile generated before this change needs one `markspec lock` refresh).

**One shared collector (#684).** The discover→parse walk is a single core
function — `collectProjectEntries(root, io, { exclude })` in `core/collect/` —
that `lock` (the pinner), `compile`, `fmt`, and `doctor` all call, so "the set
of files whose edges are hashed" has exactly one definition and cannot drift
between pinner and checkers. It relies on `discoverFiles`' default extension
set, so no caller pins the extensions independently (a pinned value would
re-open the divergence). `check` is the one deliberate exception: it needs each
file's raw content and per-file directives (the fmt-drift `mdContents` and
listing contexts), not just the flattened entries, so it keeps its
`resolveScope`-based loop — equivalent by construction (same discovery, same
`exclude:`, same default extensions). Before #684 the collector lived as a
private helper in `cli/commands/lock.ts` that `compile`/`fmt` reached into and
`doctor` re-rolled by hand — three copies that had to stay byte-identical.

**`doctor` shares the same comparison (#658).** The offline edge-hash comparison
`check`'s `MSL-L212` gate performs is factored into one pure helper —
`detectOfflineEdgeDrift(projectEntries, generatedCache)` in `core/lock/` — that
both `check` and `doctor` call, so the two can never disagree on what "drift"
means. `markspec doctor` runs it (when a parseable `markspec.lock` exists) and
reports drift as a non-blocking **warning** (`lockfile-edge-drift`, exit 2) —
the proactive onramp so a stale lockfile is surfaced before a bare
`markspec check` hard-fails on it in CI (`check` keeps the `MSL-L212` error,
exit 1; project policy forbids persistently demoting a real error). The `doctor`
code is non-`MSL` (like `toolchain-below-floor`), deliberately outside the
governed diagnostic catalogue and the ADR-012 migration.

### Known limitation

Bare invocation (`check`/`lint`/`fmt` with no file arguments) discovers the
project root via `discoverProjectRoot`, which walks up for `project.yaml` only
([`core/config/mod.ts`](../../packages/markspec/core/config/mod.ts)). A project
activated solely by `.markspec.yaml` with no `project.yaml` present (see
[ADR-008](./adr-008-profile-system.md)) is not recognized as a project root for
the no-args path, and bare invocation reports "no project root found" in that
case. This behavior is pre-existing across the whole CLI (`requireProjectConfig`
has the same gap) — explicit file arguments are unaffected.

**Resolution (#666):** the _message_ was the misleading part — it named
"project.yaml or .markspec.yaml", implying a lone `.markspec.yaml` would be
recognized. The chosen fix corrects the message (project.yaml is the required
root marker; a `.markspec.yaml` only activates a profile per ADR-008 and does
not mark a root) rather than widening discovery. Making no-args root discovery
honor a `.markspec.yaml`-only project remains deferred: it is a product call
affecting every command (and `project.yaml`'s required
`name`/`version`/`exclude` fields mean such commands would fail later anyway),
not scoped to this work.

> Changed by the [Amendment (2026-10-31, #845)](#amendment-2026-10-31-845) at
> the end of this record.

## Consequences

- `markspec check`, `markspec lint`, and `markspec fmt` invoked bare now operate
  on the whole project (gitignore + `exclude:` aware) instead of erroring on
  missing arguments.
- `markspec check` is now the composite CI/pre-push gate: existing
  `check <files>` hook users start seeing advisory prose-lint warnings when they
  move to bare invocation (exit 2 at most, non-blocking). Pre-1.0, no compat
  promise.
- `core/discovery` is a new Node-compatible core module and a new export surface
  off `core/mod.ts` (`discoverFiles`, `isIgnored`, `parseGitignore`,
  `MARKDOWN_EXTENSIONS`, `RELEVANT_EXTENSIONS`, `SOURCE_EXTENSIONS`, plus
  `DiscoverOptions` / `DiscoveryDirEntry` / `DiscoveryIO` / `GitignoreRule`
  types).
- `ProjectConfig` gained a required `exclude: readonly string[]` field (default
  `[]`); loading code and every literal `ProjectConfig` in test fixtures needed
  updating for the new required field.
- The LSP's file-indexing walker (`lsp/project_context.ts`
  `ProjectContext.indexProject`, one walk per project root from
  `lsp/project_registry.ts`) and the lockfile's entry collector
  (`cli/commands/lock.ts`) both moved onto `core/discovery`, retiring their own
  skip lists and honoring the project's `exclude:` (and `.gitignore`) for the
  first time.
- `markspec.lock` byte output can change for projects with source-file entries
  after the first `markspec lock` run post-upgrade (widened collection scope,
  described above). **Upgrade note (#663):** a project with trace attributes in
  source doc comments (e.g. the `demo-aeb-*` V-model repos) that runs bare
  `markspec check` in CI before re-running `markspec lock` gets a one-time
  `MSL-L212` error, because the pinned edge hash was computed from the narrower
  markdown-only corpus. This is expected; run `markspec lock` once to refresh
  the pin. Per the standing "no migration tooling until 1.0" decision, no
  migration is provided — the `MSL-L212` message names the source-file widening
  as a possible cause so the failure is self-explanatory. `markspec doctor`
  additionally surfaces this drift as a non-blocking warning (#658), so it can
  be spotted and cleared with `markspec lock` before `check` blocks on it.

## Alternatives considered

- **New umbrella command (`markspec ci` / `verify`)** — rejected: `check` is
  already the natural gate name for hooks and CI; a fourth verb adds the very
  surface-area confusion this work removes.
- **`check` orchestrates the other subcommands** (spawn or call each command's
  action and merge output) — rejected: three interleaved output formats, no
  unified JSON, exit-code juggling; equivalent to a `just` recipe, not an
  in-process gate.
- **`git ls-files` for discovery** — rejected: requires the git binary, diverges
  outside git repos, needs a fallback walker anyway (two code paths). A pure-TS
  matcher is one deterministic path independent of git being installed or the
  directory being a git repo.
- **Hardcoded skip list, user-extensible** — rejected: the exact half-measure
  this work replaces (three walkers, three hardcoded lists).
- **Fold `lint` into `check` entirely (remove the standalone verb)** — rejected:
  `lint` stays useful as a focused advisory verb; `check` includes its findings
  but does not replace the command.
- **TTY-dependent scope semantics** — rejected: scope must be deterministic
  regardless of stdout being a TTY; only output formatting adapts (clig.dev).
- **No `.markspecignore` file** — rejected as a non-feature: `.gitignore` +
  `.markspec.yaml` `exclude:` already cover the need.
- **Gate-selection flags on `check`** (`--only`, `--no-lint`) — rejected as a
  non-feature: use the focused verb (`lint`, `fmt --check`) instead of adding
  flag surface area to the composite gate.

## Follow-ups (accepted, non-blocking)

- **Done (#660).** `MSL-F010`, the new `MSL-F011` (reference-canonicalization
  drift), and the in-`check` `MSL-L212` are documented in the governed
  diagnostic-code catalogue (`docs/spec/language/language.md` Part 8 §8.9 /
  §8.10), and the `MSL-F` family is recorded in
  [ADR-012](./adr-012-diagnostic-code-scheme.md) via its ADR-027 amendment, per
  the phased-adoption process.
- `mcp/project.ts` still has its own, fourth, unrelated file-walker
  (`SKIP_DIRS`) not yet unified on `core/discovery` — out of scope here because
  the MCP read-surface doesn't feed the `MSL-L212` hash, so there is no parity
  requirement, but it is a consistency debt.
- `markspec init` writes a lockfile with an empty edge ledger; a bare
  `markspec check` run before the first `markspec lock` could false-positive
  `MSL-L212`. The canonical `init → author → lock → check` flow avoids this;
  tightening `init`'s initial lockfile is a candidate follow-up.

## References

- Working memory (spec + plan) archived at
  `docs/archive/specs/2026-06-12-cli-smoother-defaults-design.md` and
  `docs/archive/plans/2026-06-12-cli-smoother-defaults.md`.
- [ADR-008](./adr-008-profile-system.md) — profile manifest / `.markspec.yaml`
  activation; the known-limitation section above concerns its interaction with
  no-args project-root discovery.
- [ADR-012](./adr-012-diagnostic-code-scheme.md) — diagnostic-code catalogue
  governance; `MSL-F010` / `MSL-L212` catalogue entries are a follow-up under
  this ADR's phased-adoption process.
- [ADR-022](./adr-022-lockfile-and-external-sync.md) — lockfile format;
  `MSL-L212` is the existing edge-hash drift category this gate reuses offline
  (no upstream/network resolution, which stays in `markspec lock --check`).
- As-built: `packages/markspec/core/discovery/gitignore.ts`,
  `packages/markspec/core/discovery/mod.ts`, `packages/markspec/core/mod.ts`
  (re-exports), `packages/markspec/core/config/markspec.ts`
  (`ToolConfig.exclude` and `exclude:` parsing), `cli/helpers.ts`
  (`resolveScope`, `denoDiscoveryIO`), `cli/commands/check.ts` (composite
  gates), `cli/commands/fmt.ts`, `cli/commands/lint.ts`, `cli/commands/lock.ts`
  (`collectProjectEntries` via `core/collect/`), `lsp/project_context.ts` and
  `lsp/project_registry.ts` (per-project discovery), `lsp/context.ts`
  (`SOURCE_EXTENSIONS` import).

## Amendment (2026-10-31, #845)

This amendment changes the known limitation and its #666 resolution above. The
decision text above is kept as it was written.

- Bare invocation of `check`, `lint`, and `fmt` resolves the project root from
  the current directory with core `createProjectRootResolver`: the nearest
  `project.yaml`, else the nearest `.markspec.yaml`, except that a config hidden
  by an enclosing project is not a root (see below). A `.markspec.yaml`-only
  project is therefore a valid root for the whole-project run. When neither file
  is found, the error says that a `project.yaml` or `.markspec.yaml` marks a
  project root.
- Explicit file arguments resolve their project per file, from each file's own
  directory, with the same resolver. Files are grouped by project root, and each
  group is processed with its own profile and tool config.
- A config file in a folder that an enclosing project hides (its
  `.markspec.yaml` `exclude:`, a `.gitignore` entry, or a hidden folder) is not
  a project root, as in the LSP; the enclosing project owns the files there
  (core `createProjectRootResolver`). _Exception for separate git checkouts: see
  the
  [Amendment (2026-12-11, #1170)](#amendment-2026-12-11-1170-separate-git-checkouts)._
- A bare invocation processes each project nested below the root as its own
  group, with its own profile, `exclude:` list, and project-wide gates. The
  lockfile drift gate of a root still compares against every file the walk of
  that root finds, including the files of nested projects, because that is the
  set `markspec lock` pins. _Superseded by the
  [Amendment (2026-11-01, #860)](#amendment-2026-11-01-860-lock-and-sync) below:
  each lockfile now pins only its own project's files._
- A directory argument expands to the files the bare walk of its project finds
  below that directory, so `exclude:` applies to it.
- For any folder, this resolver gives the root the LSP server and the MCP server
  give when their workspace is the outermost project root above that folder. The
  other commands (`compile`, `lock`, `sync`, `show`, `export`, and so on) are
  unchanged: they still walk up from the current directory to the nearest
  `project.yaml`. _Superseded for `lock` and `sync` by the
  [Amendment (2026-11-01, #860)](#amendment-2026-11-01-860-lock-and-sync), and
  for `doc build`, `insert`, `create`, and `next-id` by the
  [Amendment (2026-12-07, #1151)](#amendment-2026-12-07-1151). The equivalence
  holds for a separate git checkout in the LSP; only the MCP server differs, for
  a checkout in a hidden or gitignored folder. See the
  [Amendment (2026-12-11, #1170)](#amendment-2026-12-11-1170-separate-git-checkouts)._

## Amendment (2026-11-01, `.gitignore` files of the enclosing project)

Since the 2026-10-31 amendment, a bare invocation walks each nested project from
its own root. That walk did not apply the `.gitignore` files of the folders
above the nested root, so a bare `fmt` formatted files inside a nested project
that the enclosing project's `.gitignore` ignores.

- The walk of a nested project also applies the `.gitignore` files of the
  folders from the outermost project root down to the parent of the nested root,
  each anchored to its own folder (`discoverFiles` option
  `inheritGitignoreFrom`). It therefore skips the files that those `.gitignore`
  files ignore. The `exclude:` lists of enclosing projects are not inherited;
  each project applies only its own. This works with or without git.
- No `.gitignore` file above the outermost project root is read (nor above the
  top of a separate git checkout; see the
  [Amendment (2026-12-11, #1170)](#amendment-2026-12-11-1170-separate-git-checkouts)).
  Walks of a single root, the MCP server, and `markspec lock` are unchanged.
  Since #874, the LSP applies the outermost project's `.gitignore` files to the
  walks of nested projects and to nested-root discovery. The walk of the LSP
  primary project does not inherit them, even when the workspace is opened at an
  inner project; the CLI walk of that project does.

## Amendment (2026-11-01, #860: `lock` and `sync`)

This amendment changes the 2026-10-31 amendment above (which root `lock` and
`sync` use, and which files a root's drift gate covers) and the 2026-11-01
`.gitignore` amendment (`markspec lock` no longer walks without the enclosing
`.gitignore` files).

- `markspec lock` and `markspec sync` resolve the project root from the current
  directory with core `createProjectRootResolver`, like a bare `check`. A
  `.markspec.yaml`-only project is locked with the default project config.
  Outside any project, both exit 1 with "no project root found" (`sync` used to
  print an empty result).
- A `markspec.lock` pins only the files of its own project. Files of a project
  nested below it are skipped (they belong to that project's lockfile), and the
  walk applies the `.gitignore` files from the outermost project root down. The
  lockfile drift gate (`MSL-L212`) of a bare `check`, `compile --frozen`,
  `doctor`, and the `fmt` reference index use the same file set (CLI helper
  `projectCollectOptions`, core `collectProjectEntries`), whatever the current
  directory. The earlier rule that a root's drift gate also covers the files of
  nested projects no longer holds. The nested roots of a project are the ones
  the resolver sees from the outermost project root, and a bare invocation
  inherits the `.gitignore` files from that outermost root even when it runs
  inside a nested project (except across a git checkout top; see the
  [Amendment (2026-12-11, #1170)](#amendment-2026-12-11-1170-separate-git-checkouts)).
- A nested project's sync mapping extends the inherited mapping for the same
  `system`. See the sync mapping amendment below.
- `compile --frozen` and `doctor` read `markspec.lock` at the root `lock` writes
  it. Otherwise `compile`, `show`, `export`, and the other commands still walk
  up from the current directory to the nearest `project.yaml`. _Superseded for
  `doc build`, `insert`, `create`, and `next-id` by the
  [Amendment (2026-12-07, #1151)](#amendment-2026-12-07-1151)._

## Amendment (2026-11-07, #703: discovery precedence)

The precedence list above applies at every directory level. Previously the
walker placed `exclude:` before the root and nested `.gitignore` files, so those
files could override it. The walker now carries exclusions separately from
inherited ignore rules and applies them last for both files and directories.
Negations can restore non-hidden gitignored and build-output directories. Hidden
directories remain unconditionally skipped. An ignored parent must be
re-included before a child can be visited; discovery still prunes ignored
directories.

The original `ProjectConfig.exclude` field moved to `.markspec.yaml`
`ToolConfig.exclude` in #709 (PR #881); `project.yaml` rejects the old key. The
original explicit-directory limitation was already superseded by #845 and #856:
a directory argument inside a project filters that project's bare walk,
including its `exclude:` list. Explicit files remain verbatim, and a directory
outside any project has no project exclusions to load.

All `discoverFiles` and `findNestedProjectRoots` callers that have project tool
configuration already pass the exclusion list: CLI scope helpers, shared
lockfile collection, dependency acquisition, LSP indexing and project-root
discovery (also used by MCP). Nested-root discovery first walks with the outer
project's exclusions, then filters the found roots using child-project
exclusions. A child's negation cannot restore a descendant pruned by that
initial walk; this pre-existing limitation is outside #703. MCP's separate
compile walker remains outside this contract, as recorded in the follow-ups
above.

**Later change (#885):** Each discovered project is now scanned with its own
`exclude:` list, so a child's negation can restore non-hidden descendants pruned
by the initial walk. See
[ADR-028 section 7](adr-028-mcp-project-discovery.md#7-downward-discovery-every-project-under-the-start-folder-is-answered).

## Amendment (2026-11-11, #873: sync mapping inheritance failures and logs)

Amended 2026-12-04 by #1098.

MarkSpec merges mappings by `system`. It applies files from the active profile
chain parent first, then reads `.markspec/sync/*.yaml` in every folder from the
outermost project root to the current project root, including folders without a
project config. More specific layers can override fields and replace or drop
attribute groups.

`lock` and `lock --check` first check project mapping files and the errors that
can be determined from the project-only merge. This pass runs `MSL-S020` on
complete project-only mappings. Missing sync directories are ignored. Other read
errors and invalid field shapes raise `MSL-S001`. These commands report any
errors from this pass to stderr and exit 1 before profile acquisition or any
writes. They then load the active profile chain and validate the merged
mappings. Errors from the second pass exit 1 before lockfile writes and
dependency or reference acquisition. Fetching a remote profile can populate its
cache and update `.gitignore` between the two passes.

`compile --frozen` uses the same mapping layers. It prints mapping read, parse,
and merge diagnostics, as well as bound-entry diagnostics such as `MSL-S021`,
and continues to its drift check with the mappings produced by the merge.
_Amended by #1112: it leaves out every layer read from a profile-delivered file
that reports `MSL-S006`; a folder layer is left out only when its file is also
that profile-delivered file._

`sync status` lists systems declared by the effective mappings. It reads only
local or cached profiles. On a profile cache miss, it prints a note and lists
systems declared in the project mapping files. A profile load error or a mapping
error, such as a duplicate system in one folder or MSL-S002, causes exit 1
before any listing.

Without a system argument, `sync log` reads the logs present under the current
project's `.markspec/sync/<system>/log.ndjson`. _Amended by #1117: it also lists
each system of the effective mappings, with no entries when the system has no
log file. With a system argument it does not load the mappings._

## Amendment (2026-12-07, #1151)

File arguments to `doc build`, `insert`, `create`, and `next-id` determine which
project supplies the compilation settings. This gives nested projects their own
settings even when the command runs from an enclosing project.

- **D1. Owning project.** Use the same project ownership rule as `check`, `fmt`,
  `lint`, and the LSP. Start in the argument directory if it exists and is a
  directory. For files and missing paths, start in the parent of the resolved
  path. Pass the resulting root to `compileProject` for its config, profile,
  defaults, lockfile, and render settings. Interpret and report relative file
  paths from the working directory. Keep the existing PDF output path rules.
  `insert` still refuses profile-delivered documents and uses the owner's
  entries for ID allocation. `create` uses the same root to look up default
  targets.
- **D2. Profile-only projects.** Resolve the nearest `project.yaml` first. When
  there is no `project.yaml` at or above the lookup directory, resolve the
  nearest `.markspec.yaml`. A `.markspec.yaml`-only root uses default metadata
  and its own settings.
- **D3. Paths without an owner.** Use the `project.yaml` found by walking up
  from the working directory. If it is missing, exit 1 with the existing
  `no project.yaml found` error. For an unowned target, `insert` loads that
  project's profile and counts only entries from the target file, the delivered
  corpus, and locked upstreams when allocating an ID. This preserves the ID
  allocation rule from #1047.
- **D4. Paths from several projects.** After applying the D3 fallback to each
  unowned path, `create` and `next-id` require one project root. With several
  roots, print one error on stderr that names the command and each root and asks
  for paths of one project. Exit 1 before writing stdout.
- **D5. Hidden configs.** An enclosing project owns paths whose candidate root
  it hides (not for a config inside a separate git checkout; see the
  [Amendment (2026-12-11, #1170)](#amendment-2026-12-11-1170-separate-git-checkouts)).
  Use the same warning as `check`, `fmt`, and `lint` once per hidden config.
  `doc build`, `create`, and `next-id` also warn for a directory argument in a
  hidden folder. `check` warns for explicit file arguments there and skips
  excluded directory arguments without that warning. Suppress this warning with
  `-q` or `--quiet`.
- **D6. Scope.** The decision applies to these four commands. The
  working-directory lookup still applies to `compile`, `show`, `context`,
  `dependents`, `report`, `export`, and `book build`.

### Alternatives considered

- **No project for unowned files.** Rejected because it would remove the project
  settings used to render a generated file outside the project.
- **Group paths by project for `create` and `next-id`.** Rejected because each
  command produces one ID. A separate run for each project gives an unambiguous
  result.

## Amendment (2026-12-11, #1170): separate git checkouts

A linked worktree (`git worktree add`), a submodule, or a clone can sit inside
another project, often in a hidden or gitignored folder. The rules above made
the enclosing project own such a checkout. This amendment changes the rules for
hidden configs (2026-10-31 amendment and D5 of #1151), for `.gitignore`
inheritance (2026-11-01 amendments), and for sync mapping layers (#873).

- **D1. Checkout top.** A folder is the top of a git checkout when it holds a
  `.git` file (linked worktree, submodule) or a `.git` folder (clone), as
  decided by `isGitCheckoutTop` in `core/discovery/`.
- **D2. Own config first.** `resolveConfigRoot` returns the nearest
  `project.yaml`, else the nearest `.markspec.yaml`, but a config inside the
  checkout that holds the start folder comes first. Only when the checkout holds
  neither file does the walk continue above it. The walk of
  `createProjectRootResolver` up to the outermost project stops when the next
  config root above lies outside the current checkout. A config in a checkout is
  therefore a project root even when the enclosing project hides the folder.
- **D3. Isolation from the enclosing project.** The `.gitignore` files of the
  folders above a checkout top do not apply inside the checkout, for inherited
  rules (`inheritGitignoreFrom`) and for rules collected while descending. The
  sync mapping layers of the enclosing project are not inherited either, because
  `syncMappingFolders` starts at the outermost root of the checkout. Built-in
  skips and the walking project's own `exclude:` still apply.
- **D4. LSP and MCP.** The LSP routes a document in a nested checkout to the
  checkout's own project through the CLI resolver, even when the workspace is
  the enclosing project. Nested-root discovery from the enclosing project still
  does not list a config in a hidden or gitignored folder, so the LSP creates
  that context when the first document of the checkout is opened. The MCP server
  lists projects by downward discovery from its start folder, so it does not
  list a checkout in a hidden or gitignored folder unless it starts inside it.
