# ADR-022 — Lockfile and external sync — design decisions for v1.0

Status: Accepted (2026-05-25)\
Supersedes: none\
Related: [ADR-002 (entry model)], [ADR-006 (property model)], [ADR-012
(diagnostic codes)], specs `markspec-lockfile.md` and
`markspec-external-sync-model.md`.

## Context

The v1.0 cycle ships the lockfile and external-sync-model specs together in one
PR (they unlock each other's value; standalone lockfile pins near-nothing for
current users, and sync §4 requires the lockfile's bound-entry record). The two
specs carried 10 open questions (5 each) between them. This ADR records the
architectural calls — the rationale lives here so it isn't lost when the specs
themselves get further edited.

## Decisions

### 1. Canonical edge model, not file bytes (lockfile OQ4)

The `generated-cache.edges-hash` records sha256 of a canonical edge projection —
sorted `(source, relation, target, provenance)` quadruples, RFC-8785-style
canonical JSON — **not** the bytes of compile-output's `edges.ndjson` artifact.
This decouples lockfile churn from any future compile-output serialization
changes. The NDJSON is one projection of the edge graph; the hash represents the
content.

### 2. Shared resolution layer `resolveUpstreams`

Both `markspec lock` and `markspec compile` consume the same
`resolveUpstreams()` function (in `core/lock/resolve.ts`). One resolution
pipeline, three call-sites (`lock`, `compile --frozen` for drift check,
`compile` no-flag for federated registry pinning). Callbacks (`fetchUrl`, `now`)
make the function unit-testable without network.

### 3. Pin exactly, do not auto-discover (lockfile OQ1)

`markspec lock` records what the author wrote (`urn:iso:…:ed-2` → pin `ed-2`,
hash the bytes if `Reference-url:` is set). Per-scheme discovery (chasing
iso.org for latest editions) is registry territory, out of scope.
`markspec lock --update` is the explicit "move the pin" verb.

### 4. Defer per-scheme hash canonicalization (lockfile OQ2)

MVP hashes raw fetched bytes. HTTP re-render → false-positive drift is a known
limitation documented in CHANGELOG. Per-scheme canonicalizers (PDF text-extract,
HTML DOM normalize, purl tarball) ship as separate ADRs when concrete consumers
materialize. The vendor-mirror path (also deferred) sidesteps this for archival
projects.

### 5. `Reference-url:` promoted to core universal attribute

Required for `markspec lock` to work universally regardless of which profile a
project uses. Small language-spec amendment (§2.3 Reference entries); other
Reference convenience attributes (`Reference-document:`, `License:`) stay
profile-declared.

### 6. Supported conflict policies (sync OQ2)

Mapping files accept `manual`, `local-wins`, and `remote-wins`. The default is
`manual` for every direction. MarkSpec rejects `newest-wins` with `MSL-S003`
because external timestamps can be affected by clock skew and batched updates.

### 7. Multi-system binding: at most one local writer per attribute (sync OQ5)

At most one system can write a given MarkSpec attribute locally through an
`inbound` or `bidirectional` row. Multiple `outbound` rows across systems can
push the same local value. The cross-system check reports `MSL-S020` on the
effective mappings, regardless of which systems an entry binds to. This
validation catches conflicts before a sync operation.

### 8. Sync log: append-only, never rotated by MarkSpec (sync OQ4)

`.markspec/sync/<system>/log.ndjson` is the evidentiary record. Rotation defeats
audit. External tools (logrotate, journald, cron) handle volume control when
needed. No `retention:` field in mapping schema. Revisit post-1.0 only if a
consumer with a regulator-approved rotation policy demands it.

### 9. Vendoring deferred post-1.0 (lockfile OQ3)

`markspec lock --vendor` and `.markspec/vendor/` mirroring are deferred out of
the v1.0 cycle entirely. The lockfile format reserves no field for vendoring;
when added post-1.0, a schema bump records the addition.

## Consequences

- Reviewer surface: ~3350 LoC PR (largest of the cycle but coherent value story)
- New diagnostic surface: `MSL-L###` + `MSL-S###` (catalogued in ADR-012)
- Two spec amendments are formally breaking (drop `newest-wins`, promote
  `Reference-url:`) — documented in CHANGELOG `### Breaking`
- Standalone lockfile remains near-empty for non-compliance pre-1.0 projects;
  combined-with-sync value justifies the engineering cost

---

## Addendum (2026-05-27): `[meta.toolchain]` section

Slice B of the install/upgrade devex epic adds an optional `[meta.toolchain]`
table to `markspec.lock` carrying a single field:

```toml
[meta.toolchain]
min-version = "0.6"
```

`min-version` is a **floor** at minor granularity (not a strict pin). Compared
as `(major, minor)` against the running CLI's `VERSION`; the patch component of
the running binary is ignored. The field is optional; absence means the project
declares no toolchain floor.

### Why a floor, not a strict pin

Markspec's output is diagnostics, not build artifacts. Forward-compatible skew
is acceptable; ancient skew is not. Mirrors npm's `engines.node` semantics.
Strict pinning would create a bump treadmill for no behavioural win.

### Why minor granularity

Minor bumps in pre-1.0 semver are the natural granularity for "the project
started using newer features." Patch bumps don't move the behavioural surface
meaningfully. Major bumps are caught separately via the existing
`meta.markspec-schema` field.

### Diagnostic codes (new)

| Code     | Meaning                                                    |
| -------- | ---------------------------------------------------------- |
| MSL-L030 | `min-version` value does not match the MAJOR.MINOR grammar |
| MSL-L031 | `min-version` value is not a TOML string                   |
| MSL-L032 | `meta.toolchain` is a scalar instead of a table            |

Unknown sub-keys under `[meta.toolchain]` are silently ignored — forward-compat
path for future fields (`installSource`, `signature`, etc.). Older CLIs will
parse newer lockfiles without error.

### Consumer surfaces

Slice B is foundation-only. Downstream consumers:

- **Slice C** — VS Code extension reads `meta.toolchain.minVersion` and surfaces
  skew via the status bar.
- **Slice F** — `markspec doctor` reports skew between the project floor and the
  running CLI's `VERSION`.
- **Slice G** — `markspec init` stamps the field with `MAJOR.MINOR` of the
  version of `markspec` running `init`.

The SSOT comparison function is `isBelowFloor(actual, floor)` exported from
`core/lock/`.

## Addendum (2026-07-05): `[[upstream.dependency]]` row + widened `[[upstream.registry]]`

[ADR-031](./adr-031-federated-upstream-resolution.md) (federated upstream
resolution) extends `markspec.lock`'s upstream tables with a new
`[[upstream.dependency]]` row kind (pinning a `project.yaml` `dependencies:` git
repository — `id`, `url`, `intent`, `resolved`, `sha`, `snapshot`, `locked-at`)
and widens the existing `[[upstream.registry]]` row to also cover `references:`
entries, alongside its pre-existing identity-only Reference use. The full row
shapes, resolution flow, and rationale live in ADR-031; this addendum only
records that the lockfile schema itself changed, so a reader of this ADR knows
to look there for the current upstream-table shape rather than assuming the
registry-only model this ADR originally described is still complete.

## Addendum (2026-11-01): one project per lockfile (#860)

The `generated-cache.edges-hash` covers the entries of one project: the files
below the project root, minus the files of projects nested below it, which have
their own `markspec.lock`. `markspec lock` finds the project root the way a bare
`markspec check` does (ADR-027, 2026-11-01 amendment), so `markspec lock` run
from a subfolder writes the lockfile at the project root. The `External-id:`
bindings recorded in a lockfile are those of the same entries. MarkSpec merges
sync mappings by `system`, starting with the active profile chain in
parent-first order. It then applies `.markspec/sync/` from every folder from the
outermost project root to the current project root, including folders without a
project config. A nested project can override individual fields and attribute
groups in an inherited mapping. The inheritance stops at the top of a separate
git checkout (a folder with a `.git` file or folder), so a worktree, submodule
or clone inside another project does not inherit its mappings (#1170). An
existing lockfile that pinned the edges of nested projects reports `MSL-L212`
once, until `markspec lock` is run again.

## Addendum (2026-11-11): sync mapping inheritance failures and logs (#873)

Amended 2026-12-04 by #1098.

`markspec lock` and `markspec lock --check` read and parse all project layers
and validate the project-only merge before acquiring profiles. This pass runs
`MSL-S020` on complete project-only mappings. Both commands ignore missing sync
directories. Other project read errors and invalid field shapes raise
`MSL-S001`. An incomplete overlay can await fields from a profile base. The
first pass still reports `MSL-S002` when a retained locked row is outbound,
either explicitly or by inheritance from a project layer, and `MSL-S004` when
the effective project identity conflicts with `system`. Errors in this pass exit
1 before any writes.

After loading the profile chain, both commands merge all layers and validate the
effective mappings. Errors exit 1 before lockfile writes and before acquiring
dependencies and references. Remote profile acquisition can populate the profile
cache and update `.gitignore` before this validation.

`compile --frozen` uses the same layer precedence. It prints mapping read,
parse, and merge diagnostics and bound-entry diagnostics such as `MSL-S021`. It
continues its drift check with the mappings produced by the merge. _Amended by
#1112: it leaves out every layer read from a profile-delivered file that reports
`MSL-S006`, because `lock` rejects such a file. A folder layer is left out only
when its file is also that profile-delivered file; other folder layers stay._

`markspec sync status` lists the systems declared by the effective mappings
using local or cached profiles. If a remote profile tier is unavailable in the
cache, it prints a note and lists systems declared in the project mapping files.
A profile load error or a mapping error, such as a duplicate system in one
folder or MSL-S002, causes exit 1 before any listing.

Without a system argument, `markspec sync log` discovers systems from the log
files present at `<project-root>/.markspec/sync/<system>/log.ndjson`. _Amended
by #1117: it also lists each system of the effective mappings, with no entries
when the system has no log file. With a system argument it does not load the
mappings._

## Addendum (2026-12-04): profile-delivered sync mappings (#1098)

A profile can ship sync mappings, and a project mapping for the same `system`
holds only its differences. The format and merge rules are in the
[external sync model](../spec/internal/markspec-external-sync-model.md) §3 and
the [profile manifest annex](../spec/model/annex-profile-schema.md). The
decisions below bind the implementation.

- **Manifest key.** `profile.sync:` is a list of `path` (required, relative to
  the profile root) and `description` (optional) items, a sibling of
  `profile.delivers:` (ADR-030). `PROFILE-LOAD-003` reports invalid declaration
  shapes. `PROFILE-SYNC-003` reports unsafe paths, including absolute paths and
  paths with `..` segments. `PROFILE-SYNC-001` reports missing or unreadable
  files. `PROFILE-SYNC-005` reports a path that resolves outside the package or
  a package root that cannot be resolved. The effective profile merges it as an
  additive union keyed by `(profileId, path)`, parent tier first.
- **Layers.** The effective mapping of a `system` merges, lowest first: the
  profile chain tiers (parent first), the `.markspec/sync/` folders of the
  enclosing projects (outermost first), then the project's own folder.
- **Merge rule: extend.** The most specific value of `direction`, `identity`,
  `conflict.default` and `cache.ttl` wins. Rows with the same `markspec` name
  form a group, and a later group replaces the inherited group in place. A
  `drop: true` row removes the inherited group (`MSL-S007` warns when nothing
  matches). A row without `direction` takes the merged top-level `direction`.
- **Partial overlays.** A layer that has an inherited mapping may omit
  `direction` and `identity`. The lowest layer of a system must be complete.
  Whole-mapping checks (`MSL-S002`, `MSL-S004`, missing fields) run on the
  merged result and are located at the most specific layer's file. Because
  `lock` validates project layers before profile acquisition (see the #873
  addendum), an incomplete overlay gets an early check of explicit `MSL-S002`
  and `MSL-S004` conditions, and of `MSL-S002` for locked rows whose direction
  comes from a project layer's top-level `direction`. The complete check runs
  after the profile chain loads.
- **One system per source.** Two files declaring the same `system` in one
  folder, or two `sync:` items of one profile tier doing so, are `MSL-S001`
  errors, because the merge order between them would be undefined. This replaces
  the earlier rule that kept both; no migration (pre-1.0).
- **Profile checks.** A profile mapping row whose `markspec` attribute is
  neither a core attribute nor declared by the effective profile is `MSL-S006`,
  located at the profile mapping file. Project rows are not checked. `MSL-S020`
  runs on the effective mappings.
- **Spec corrections.** Two passages that disagreed with the code were changed
  to describe the code. The external sync model's §9 table now allows
  bidirectional with outbound, matching its own paragraph. §5 and §11 of that
  model, and §6 of this ADR, now say the default conflict policy is `manual` for
  every direction and that `newest-wins` is rejected with `MSL-S003`; they
  previously stated per-direction defaults (`inbound` → `remote-wins`,
  `outbound` → `local-wins`) that `core/sync/mapping.ts` never applied. Whether
  per-direction defaults should be implemented is tracked in #1115.
- **Placement.** Merge and finalize logic is pure and lives in `core/sync/`. The
  profile loader is `core/profile/sync_mappings.ts`. Folder reading stays in the
  CLI as a thin adapter. `Mapping.sources` lists the layer origins, lowest
  first; `sourcePath` stays the most specific file.
- **Consumers.** `lock`, `lock --check`, `compile --frozen` and `sync status`
  use the effective mappings. `sync log` uses them to list systems without a log
  only when no system argument is given (#1117). Bare `check` validates the
  merged mappings when the active profile delivers mappings. `doctor` lists each
  effective mapping with its layers (`syncMappings` in JSON output). LSP and MCP
  do not read mappings and are unchanged.
- **Write guarantee.** `markspec.lock` is never written when a mapping is
  invalid. The guarantee is narrower than "fail before any write": a remote
  profile can be fetched into a cold cache, and `.gitignore` updated, before the
  profile's own delivered mapping is rejected.

Alternatives considered:

- Replace by `system`, the earlier nested-project rule. It is simpler, but a
  project that changes one row copies the whole file, and the copies drift
  again. That drift is the problem #1098 solves. Rejected.

Out of scope: connector code, project-only data such as lookup tables, and
attribute defaults (#1097, which may reuse the layer and merge rules).

## Addendum (2026-11-15): the snapshot hash excludes diagnostics (#963)

The `snapshot` hash of an `[[upstream.dependency]]` row covers the compiled
entries, links, forward and reverse link maps, and type registry of the acquired
tree. It does not cover the validator diagnostics of that tree, and the stored
`compiled.json` does not contain them. A change to the validator therefore does
not change a pin. This moves existing dependency `snapshot` hashes once, and
`markspec lock --update` re-pins them. No migration is provided (the pre-1.0
no-back-compat rule in ADR-031).

## Addendum (2026-12-07): toolchain diagnostic codes renumbered (#1146)

The codes `MSL-L030`, `MSL-L031` and `MSL-L032` of `[meta.toolchain]` are now
`MSL-L330`, `MSL-L331` and `MSL-L332`. The listing directives also used the old
codes. The #1146 amendment of
[ADR-012](./adr-012-diagnostic-code-scheme.md#amendment-1146-lockfile-codes-renumbered-to-msl-l3xx)
lists every renumbered lockfile code.
