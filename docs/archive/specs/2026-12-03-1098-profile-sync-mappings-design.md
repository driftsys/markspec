# Profile-delivered sync mappings (#1098) — design

Status: decided 2026-12-03 (decisions taken on the user's behalf, recorded in
the #1098 PR description).

## Goal

A profile can ship sync mappings (`.markspec/sync/<system>.yaml` schema,
external sync model §3). A project uses them, and its own mapping for the same
`system` holds only its differences.

## Decisions

### D1 — Manifest key

```yaml
profile:
  sync:
    - path: sync/codebeamer.yaml
      description: Codebeamer field binding # optional
```

- Allowed item keys: `path` (required), `description` (optional). Unknown key,
  missing `path`, a non-list or a non-mapping item: `PROFILE-LOAD-003`, as for
  `delivers:`.
- `path` is relative to the profile root. An absolute path or a `..` segment:
  `PROFILE-SYNC-003` (mirrors `PROFILE-DELIVERS-003`). A duplicate path in one
  manifest: `PROFILE-LOAD-003`.
- `schemas/profile/v1.json` gains the key.

### D2 — Effective profile

`EffectiveProfile.sync: DeliveredSyncMapping[]` (profileId, profileVersion,
path, absPath, baseDir, description), built like `delivers`: parent tier first,
then manifest order; additive union keyed by `(profileId, path)`.

### D3 — Layers and precedence

The effective mapping of a `system` is the merge of these layers, lowest first:

1. profile chain tiers, parent first (the most derived profile last);
2. `.markspec/sync/` of the enclosing projects, outermost first;
3. `.markspec/sync/` of the project.

### D4 — Merge rule: extend (the issue's proposal)

- The most specific value set for `direction`, `identity`, `conflict.default`,
  or `cache.ttl` wins. Empty `conflict` and `cache` objects inherit lower-layer
  values. After all layers are merged, unset keys default to `manual` and `15m`,
  respectively.
- Rows with the same `markspec` name in a layer form a group. A later group
  replaces all inherited rows of that name at the position of the first
  inherited row. New groups are appended in order of their first row in the
  file. Each group keeps its rows in file order. A row with `drop: true` removes
  the inherited group. If the same layer also supplies rows for that name, they
  form a new group at the end, in file order with other new groups.
- A row with `drop: true` needs only `markspec`; any other key on it is
  `MSL-S001`. A `drop: true` row that matches no inherited row is warning
  `MSL-S007` (catches a stale drop after a profile release renames a row).
- A replacing or new row requires `markspec` and `external`. The merged mapping
  validates every retained row, including rows that share a `markspec` name.
- A row with no `direction` takes the **merged** top-level `direction` (resolved
  after the merge, not per layer).

Alternative considered — replace by `system` (the current nested-project rule):
simpler, but a project that changes one row copies the whole file and the copies
drift again, which is the problem #1098 solves. Rejected.

### D5 — Overlay layers may be partial

A layer that has an inherited mapping for its `system` is an overlay: only
`schema` and `system` are required; `direction` and `identity` may be omitted.
The lowest layer of a system must be complete, as today. All whole-mapping
checks (`MSL-S002` locked + outbound, `MSL-S004` system vs
`identity.external-id-scheme`, a missing `direction` / `identity`) run on the
merged result and are located at the most specific layer's file.

### D6 — One system per source

Two files that declare the same `system` in one folder, or two `sync:` items of
one profile tier that declare the same `system`, are `MSL-S001` errors (the
merge order between them would be undefined). This changes the current rule,
which kept both; pre-1.0, no migration.

### D7 — Profile checks

- A profile mapping file is read and parsed by a core loader
  (`loadProfileSyncMappings`, injected `readFile`, `realPath` containment guard
  like `loadDeliveredCorpus`). A missing file: `PROFILE-SYNC-001` error. A
  symlink escape: `PROFILE-SYNC-005` error. Parse errors: the existing
  `MSL-S###` codes, located at the profile mapping file. Each problem is
  reported once per command run.
- A profile mapping row whose `markspec` attribute the effective profile does
  not declare (and is not a core attribute — same known-attribute set as
  `MSL-R010`) is error `MSL-S006`, at the profile mapping file. Project rows are
  not checked (project data; out of scope).
- `MSL-S020` runs on the effective (merged) mappings.

### D8 — Consumers

- `markspec lock`, `lock --check`, `compile --frozen`: use the effective
  mappings. An invalid profile mapping makes `lock` fail before any write, as an
  invalid project mapping does today.
- `markspec sync status`: the system list is the effective mappings' systems
  (profile included), not the file names.
- `markspec doctor`: lists each effective mapping: `system`, then its layers
  from lowest to highest (`<profileId>@<version> <path>` or the folder file
  path). JSON output gains `syncMappings: [{ system, sources: [...] }]`.
- LSP and MCP: out of scope (they do not read mappings today).

### D9 — Placement

- Merge and finalize logic: pure, in `core/sync/` (no `Deno.*`).
- Folder reading stays in the CLI (`loadAllMappings` in `cli/commands/lock.ts`
  becomes a thin I/O adapter around the core merge).
- `Mapping` gains `sources: readonly string[]` (layer origins, lowest first);
  `sourcePath` stays the most specific file.

## Out of scope

Connector code; project-only data (lookup tables); attribute defaults (#1097,
which may reuse D3/D4).

## Trace

Refs #1098. Related: #1097, ADR-022 (lockfile and external sync), ADR-030
(profile-delivered documents).
