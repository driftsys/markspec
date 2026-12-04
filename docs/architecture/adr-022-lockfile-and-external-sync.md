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
`inbound` or `bidirectional` row. Multiple `outbound` rows across systems are
allowed. The cross-system check reports `MSL-S020` on the effective mappings,
regardless of which systems an entry binds to.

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
groups in an inherited mapping. An existing lockfile that pinned the edges of
nested projects reports `MSL-L212` once, until `markspec lock` is run again.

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
parse, and merge diagnostics, then continues its drift check with the mappings
produced by the merge.

`markspec sync status` lists the systems declared by the effective mappings
using local or cached profiles. If a remote profile tier is unavailable in the
cache, it prints a note and lists systems declared in the project mapping files.
A profile load error or a mapping error, such as a duplicate system in one
folder or MSL-S002, causes exit 1 before any listing.

Without a system argument, `markspec sync log` discovers systems from `.yaml`
mapping filenames in the same folder walk and lists each system once. This
includes inherited mappings and mappings in folders without a project config.
Logs remain local to the current project:
`<project-root>/.markspec/sync/<system>/log.ndjson`. Logs from enclosing folders
are not read.

## Addendum (2026-11-15): the snapshot hash excludes diagnostics (#963)

The `snapshot` hash of an `[[upstream.dependency]]` row covers the compiled
entries, links, forward and reverse link maps, and type registry of the acquired
tree. It does not cover the validator diagnostics of that tree, and the stored
`compiled.json` does not contain them. A change to the validator therefore does
not change a pin. This moves existing dependency `snapshot` hashes once, and
`markspec lock --update` re-pins them. No migration is provided (the pre-1.0
no-back-compat rule in ADR-031).
