# MarkSpec — External Sync Model

Status: Draft (Prompt 7 of the next-gen refactor — Stage 2)\
Scope: the **common data model** for syncing entries with external systems
(Jira, DOORS, Jama, Codebeamer, PLM, …) — **not** any per-tool connector\
Date: 2026-05-17\
Builds on: core-data-model (Prompt 1 — `External-id` §1.4, value types §1.8,
generated provenance §1.6), profile-schema (Prompt 2), lockfile (Prompt 7 —
locked-attribute pinning), background-indexing (Prompt 7 — `sync.*` excluded
from the index); ADR-002 (`External-id`, `sync` properties), ADR-006 (property
model — `sync.*` §1, sync connector model §4, caching §5), ADR-011 (ingestion),
ADR-012 (diagnostic codes)

One of four sibling Prompt-7 specs
([compile-output](markspec-compile-output.md), [lockfile](markspec-lockfile.md),
[background-indexing](markspec-background-indexing.md)). **Not unified with
them** (compile-output §1.2). This spec freezes the _common_ sync data model.
**Per-tool connectors are out of scope — each is its own ADR** (ADR-006
§Out-of-scope). If this line blurs, MarkSpec becomes a sync framework, which is
a different product (Prompt-7 Context).

---

## 0. Terminology

| Term                 | Meaning in this spec                                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **external system**  | A requirements/ALM/PLM tool the project mirrors entries to/from (Jira, DOORS, Jama, Codebeamer, PLM, a ReqIF export).                    |
| **connector**        | The per-system implementation (API calls, field maps, auth). **Out of scope here**; each connector is a separate ADR.                    |
| **`External-id`**    | The core universal attribute binding an entry to its identifier(s) in external systems (core-data-model §1.4; value type `external-id`). |
| **mapping file**     | A YAML file that binds MarkSpec attributes to external fields. Profiles and projects can supply mapping files (§3).                      |
| **locked attribute** | An attribute that, while the entry is bound to an external system, is owned upstream and read-only locally (§4).                         |
| **sync log**         | `.markspec/sync/<system>/log.ndjson` — the append-only audit trail of sync operations (§7).                                              |

---

## 1. Scope — ruthless core/connector split

Per the Prompt-7 Context, the line is drawn hard:

| **Core (this spec owns)**                 | **Connector (separate ADR per tool)** |
| ----------------------------------------- | ------------------------------------- |
| `External-id` attribute semantics (§2)    | Every per-tool API call               |
| Sync directions & their model (§2.3)      | Every field-value transformation      |
| Mapping schema and layer merge (§3)       | Tool-specific field bindings          |
| Locked-attribute inference & lint (§4)    | Authentication / credential flows     |
| Conflict-resolution **policy** model (§5) | The conflict UI                       |
| Cache **shape** & TTL semantics (§6)      | The wire protocol / pagination        |
| Audit-log **shape** (§7)                  | Rate limiting, retries, tool quirks   |

A proposal that adds tool-specific knowledge to this spec is rejected by
construction. **Why a separate spec (anti-unification):** the sync log is
append-only audit that may carry external-system data (a distinct security
posture); the compile output is published, the lockfile committed, the index
disposable (compile-output §1.2 table).

## 2. `External-id` and sync directions

### 2.1 `External-id` semantics

`External-id` is core (core-data-model §1.4), value type `external-id`
(repeatable, `scheme:value`, core-data-model §1.8 / ADR-002). One entry may bind
several systems:

```text
External-id: jira:PROJ-1423
External-id: doors:/Project/Reqs/REQ-107
```

The `scheme` selects which `mapping.yaml` / connector applies. `External-id` is
**authored** (the binding is a project decision); the _state_ of that binding is
observed as `sync.*` **properties** (`last_synced_at`, `remote_state`,
`external_source` — ADR-006 §1), never authored, never round-tripped
(core-data-model §5; ADR-002 properties).

### 2.2 `remote_state` taxonomy

`sync.remote_state` (ADR-006 §4) is fixed here as a closed vocabulary: `ok` ·
`ahead` (local edits not pushed) · `behind` (upstream edits not pulled) ·
`conflict` (both sides changed) · `deleted-upstream` · `unreachable` (sync
attempted, system unavailable) · `unbound` (no live binding). Connectors map
their tool state into this vocabulary; consumers (lint, matrix, LSP status) read
only this vocabulary.

### 2.3 Sync directions

| Row direction     | Meaning                                                 | Lock inference (§4)                              |
| ----------------- | ------------------------------------------------------- | ------------------------------------------------ |
| **outbound**      | The external system mirrors the MarkSpec value.         | The row contributes no lock.                     |
| **inbound**       | MarkSpec mirrors the external value.                    | The row locks the attribute.                     |
| **bidirectional** | Both systems can author the value. Conflicts follow §5. | The row locks the attribute when `locked: true`. |

Each row uses its declared direction or inherits the merged system direction. An
outbound row contributes no lock even in an inbound mapping. Inbound entries
carry `Origin: synthesized`-class provenance (core-data-model §1 / ADR-003 §Part
4). `fmt` uses this provenance only to derive a missing `Id:` from the `Source:`
value, and only for an Authored entry with the literal value
`Origin: synthesized` and a non-empty `Source:`; any other entry without an
`Id:` gets a random ULID (core-data-model §3.5). It formats the body and trailer
of an externally owned entry like any other entry (§11.3).

## 3. Mapping file schema — `.markspec/sync/<system>.yaml`

A project supplies mapping files in `.markspec/sync/`. A profile supplies
mapping files through `profile.sync:` in its manifest. Both use the same schema.
The declared `system` identifies the mapping.

```yaml
schema: 1
system: jira                       # scheme used in External-id
direction: bidirectional           # outbound | inbound | bidirectional (§2.3)
identity:
  external-id-scheme: jira         # which External-id scheme binds here
attributes:                        # MarkSpec attr ↔ external field
  - markspec: Title
    external: summary
    direction: bidirectional
  - markspec: Derived-from
    external: customfield_parent
    direction: outbound
  - markspec: Labels
    external: labels
    locked: true                   # upstream-owned while bound (§4)
conflict:
  default: manual                  # manual | local-wins | remote-wins
                                   # (newest-wins removed pre-1.0)
cache:
  ttl: 15m                         # §6
```

### 3.1 ReqIF MCP-server approach

For ReqIF (the common DOORS/Jama interchange), a connector ADR will define an
**MCP server** whose tool an agent calls to _analyze a ReqIF export and emit a
`mapping.yaml`_. This spec defines **only the `mapping.yaml` schema** the agent
must produce (above) — **not** the agent prompt, the ReqIF parser, or the MCP
tool surface (those are the ReqIF connector ADR). The schema is the contract;
generation of an instance of it is connector territory. (This is the one place
the brief names a mechanism; the boundary still holds — we own the target
schema, not the generator.)

### 3.2 Options analysis — mapping file format & location

| Decision                                                                                               | Alternative                       | Why rejected                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------ | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| YAML files in `.markspec/sync/` for projects and declared in `profile.sync:` for profiles (**chosen**) | A `sync:` block in `project.yaml` | Separate files give each system its own version history and ownership. The project keeps its mapping files next to its per-system cache and log directories.                                                                                                               |
| YAML (**chosen**)                                                                                      | TOML / JSON                       | Authored by humans (and agents emitting human-reviewable config); YAML matches the profile-manifest authoring convention (profile-schema). Distinct from the lockfile (tool-written → TOML, lockfile §2.1) — different author, different choice, deliberately not unified. |
| One file per system in each source                                                                     | One file, all systems             | Systems can have different update schedules and access requirements.                                                                                                                                                                                                       |

### 3.3 Layer precedence and merge

MarkSpec merges files by their declared `system`. It applies layers in this
order, from lowest to highest priority.

1. The project's active profile chain, parent first.
2. The enclosing project folders, from the outermost project root down toward
   the current project root. This includes intermediate folders without a
   project config. Inheritance stops at a separate git checkout (#1170): the
   folders above a checkout top are not read.
3. The current project's `.markspec/sync/` folder.

Each folder and each profile tier may declare a system only once. Every layer
requires `schema: 1` and a string `system`. The lowest layer also requires
`direction` and `identity` with `external-id-scheme`. An overlay may omit fields
it inherits.

For `direction` and `identity`, the most specific supplied value wins. The same
rule applies to `conflict.default` and `cache.ttl` independently. An empty
`conflict` or `cache` object inherits the corresponding value. After merging, an
unset `conflict.default` defaults to `manual` and an unset `cache.ttl` defaults
to `15m`.

Within each layer, rows with the same `markspec` name form a group and keep
their file order. A group replaces all inherited rows of that name at the
position of the first inherited row. New groups append in order of their first
row in the layer. A row with `drop: true` contains only `markspec` and `drop`
and removes the inherited group. MarkSpec applies drops before adding the groups
from that layer, so supplying rows for a dropped name adds a new group at the
end in the same order as other new groups. A drop that matches no inherited
group produces `MSL-S007`.

Each ordinary row requires `markspec` and `external`. A row without a direction
takes the merged top-level direction. MarkSpec checks field shapes when it
parses each file. After merging, it checks that the lowest layer supplies the
required fields, that the effective identity matches the system, and that no
retained row is both locked and outbound. These whole-mapping diagnostics point
to the most specific layer's file.

### 3.4 Mapping diagnostics

| Code       | Severity | Meaning                                                                                                                                                                        |
| ---------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MSL-S001` | error    | Unreadable project mapping file or directory, malformed YAML, unsupported schema, invalid field shape or drop row, duplicate system in one source, or incomplete lowest layer. |
| `MSL-S002` | error    | A row has `locked: true` and an outbound direction.                                                                                                                            |
| `MSL-S003` | error    | Unknown conflict policy.                                                                                                                                                       |
| `MSL-S004` | error    | `system` differs from `identity.external-id-scheme`.                                                                                                                           |
| `MSL-S005` | error    | Invalid `cache.ttl` duration.                                                                                                                                                  |
| `MSL-S006` | error    | A profile mapping row names a MarkSpec attribute that is neither a core field nor declared by the effective profile. This includes drop rows.                                  |
| `MSL-S007` | warning  | A drop row has no matching inherited group.                                                                                                                                    |
| `MSL-S020` | error    | More than one effective system can write the same MarkSpec attribute locally (§9).                                                                                             |

## 4. Locked-attribute inference

When an entry is bound (`External-id`) under an inbound or per-attribute
`locked: true` mapping, those attributes are **owned upstream**: editing them
locally is a defect (the next sync overwrites the edit or creates a spurious
conflict).

- **Inference.** For the system named by an entry's `External-id`, an effective
  row locks its attribute if its direction is inbound or if its direction is
  bidirectional and it has `locked: true`.
- **The lockfile records which** (cross-ref: lockfile spec). `markspec
  lock`
  records, per bound entry, the locked-attribute set and the upstream value hash
  at lock time — so a trace audit can prove a locked attribute was not locally
  tampered with (lockfile spec §1 framing). The sync model _infers_ the set; the
  lockfile _pins_ it. Two specs, one fact, no duplication (anti-unification).
- **Lint flags edits to locked attributes (not implemented).** The intended rule
  is that a locally modified locked attribute is a diagnostic (ADR-012 catalogue
  — a `sync`/`MSL-?` locked-edit code; exact code §9 OQ): a warning locally and
  an error in CI. Today no CLI command detects such an edit:
  `markspec lock --check` compares upstream pins and edges, not locked attribute
  values or hashes, and only the LSP code actions name `MSL-S010`.

## 5. Conflict resolution

A conflict is: local and upstream both changed a mapped attribute since
`last_synced_at` (detected by comparing hashes against the lockfile's recorded
upstream hash — §4 / lockfile spec §3, not by trusting timestamps).

- **Conflict policies.** `manual` records and surfaces the conflict without
  changing either value. `local-wins` keeps the local value and overwrites the
  upstream value on the next push. `remote-wins` accepts the upstream value and
  discards the local edit. MarkSpec rejects `newest-wins` with `MSL-S003`.
- If no mapping layer supplies `conflict.default`, the policy is `manual` for
  every direction.
- `manual` writes a conflict record to the sync log (§7) and sets
  `sync.remote_state = conflict` (§2.2); never silently picks a side.
- The **resolution UI is connector/tooling territory**; this spec fixes only the
  policy vocabulary and the safe default.

## 6. Caching, generated-attribute provenance, privacy

- **Cache.** `.markspec/sync/<system>/cache/` holds the last fetched upstream
  snapshot per bound entry, with a per-system `ttl` (§3, default 15m; ADR-006
  §5). The cache makes offline work and conflict detection possible without
  re-hitting the API every command. It is **disposable** (rebuilt on next online
  sync) — like the index (background-indexing §7), unlike the lockfile.
- **Generated-attribute provenance: local vs external.** A generated inverse
  (core-data-model §1.6) computed from _local_ edges is `provenance: local`; one
  whose endpoint is an inbound/external entry is `provenance: external`. Compile
  output (compile-output §4.6) and the matrix surface this so an auditor
  distinguishes a locally-derived trace from an upstream-asserted one. The flag
  is core model; the _value_ comes from the connector.
- **Privacy — what stays local / logged / cached.** `External-id` (authored, in
  source) and `sync.*` properties are repository-internal. The **cache** and
  **log** under `.markspec/sync/` are **git-ignored by default** and **never
  enter the published `/api/`** (compile-output §6 hard-excludes `sync.*`) **nor
  the local index** (background-indexing §8 excludes `sync.*`). Credentials live
  in the environment/connector, **never** in `mapping.yaml`, the cache, the log,
  or the lockfile (parity across all four specs). External-system payload in the
  cache/log is the one place tool data lands on disk; it is local, ignored, and
  TTL-bounded by construction.

## 7. Audit trail — `.markspec/sync/<system>/log.ndjson`

Append-only, one JSON object per sync operation:
`{ ts, op (push|pull|conflict|resolve), entryId, externalId, direction,
attrsChanged[], remoteStateBefore, remoteStateAfter, hashBefore,
hashAfter, actor }`.
NDJSON because it is append-only and streamable (the same reasoning as
compile-output entries, different artifact — a sync log is _audit_, not a
published graph; not unified). It is the evidentiary record for "when did this
entry diverge from Jira and who reconciled it", the sync-side analogue of the
lockfile's trace-audit guarantee. Rotation / retention is a tooling concern; the
**shape** is fixed here.

## 8. CLI surface (MVP, read-only)

| Command                           | Purpose                                                                                                                                                                                   |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markspec sync status [<system>]` | List the systems of the effective mappings (`Systems:`, JSON `systems`) and group bound entries by `remote_state`; filterable via `--state conflict` etc.                                 |
| `markspec sync log [<system>]`    | Tail NDJSON log; without a system, lists the union of mapped and logged systems (JSON `systems`); with a system, skips the mappings; filterable via `--op conflict`, `--since`, `--tail`. |
| `markspec sync show <displayId>`  | Per-entry sync state: bindings, locked attrs, last sync/conflict, recent log slice.                                                                                                       |

All read-only. Work without a connector. `sync push` / `pull` / `resolve` /
`init` are connector-side, separate ADRs per tool.

## 9. Multi-system binding rules

The cross-system check (`MSL-S020`) uses the effective mappings after merging.
It checks the configured systems even when no entry binds to more than one
system. `markspec lock` and `markspec lock --check` run the check in both
validation passes, first on complete project-only mappings and then on the
effective mappings including profile layers. Bare `markspec check` runs the
check when the active profile delivers sync mappings. `markspec doctor` runs the
check on the mappings it lists. `markspec sync status` and
`markspec compile --frozen` skip this check.

> **At most one system may write each MarkSpec attribute locally.**

"Writes locally" = `inbound` or `bidirectional` direction. Multiple `outbound`s
targeting the same attribute are allowed (all push the same local value; nothing
reads back). Violations → `MSL-S020`.

| System A      | System B                | Same attr | Verdict                                             |
| ------------- | ----------------------- | --------- | --------------------------------------------------- |
| outbound      | outbound                | yes       | Allowed (multiple destinations)                     |
| outbound      | inbound                 | yes       | Allowed (B writes locally, A pushes; deterministic) |
| inbound       | inbound                 | yes       | **Rejected** (two local writers)                    |
| bidirectional | inbound / bidirectional | yes       | **Rejected** (two local writers)                    |
| bidirectional | outbound                | yes       | Allowed (A writes locally, B pushes)                |

## 10. Versioning & compatibility

- `mapping.yaml` carries `schema:` (its own format version, independent of
  `markspec-schema`). A newer mapping schema read by an older binary is a hard
  error (a half-understood field map silently mis-syncs — the worst failure for
  a system of record).
- **Pre-1.0:** the mapping/log/cache formats may change without a migration path
  (project decision, 2026-05-17 — no migration/back-compat tooling until 1.0).
  Consistent and cheap because cache + log + inferred locked-set are
  **regenerable** (re-sync rebuilds the cache; the log is append-only and append
  continues; only `mapping.yaml` is hand-authored and a format bump is a
  documented hand-edit, not a tool migration — acceptable pre-1.0). The
  cross-version guarantee binds at 1.0.

## 11. Resolved decisions

1. **Locked-edit diagnostic code: new `MSL-S###` family.** Initial codes:
   `MSL-S010` (interactive warning) / `MSL-S011` (CI error). See ADR-012.
2. **Conflict policy.** Mapping files accept `manual`, `local-wins`, and
   `remote-wins`. The default is `manual`. MarkSpec rejects `newest-wins` with
   `MSL-S003` because external timestamps can be affected by clock skew and
   batched updates.
3. **Inbound entries + `fmt`: no special-casing.** Apart from the `Id:`
   derivation (§2.3), inbound entries get the same treatment as Authored
   entries, including the whole-document Markdown pass (ADR-029). `fmt` has one
   canonical form and does not keep the native spelling of imported content,
   such as code span padding. One exception: a code span keeps its padding in a
   block with an odd number of unpaired backticks (ADR-029, #1058). Round-trip
   fidelity is a connector concern (§1): to detect an unchanged entry, the
   connector compares the external value and the body in the canonical form, for
   example by formatting the converted native value with `fmt` before the
   comparison. It does not compare against the spelling of the import. A profile
   can keep modal keyword casing as written with
   `modal-keywords.casing: preserve`; that is a profile convention for all
   entries, not a sync exception (#992).
4. **Log retention: tooling concern.** No `retention:` field in mapping schema;
   rely on logrotate / journald / cron. Revisit post-1.0.
5. **Multi-system binding: at most one local writer per attribute.** The
   cross-system check reports `MSL-S020` on effective mappings. See §9.

## Annex — Cross-reference summary

| Section | Source                                                                                        |
| ------- | --------------------------------------------------------------------------------------------- |
| §1      | Prompt-7 Context (core/connector split); ADR-006 §Out-of-scope; compile-output §1.2           |
| §2      | core-data-model §1.4 / §1.6 / §1.8 / §3.5 / §5; ADR-002 (properties); ADR-006 §1 / §4         |
| §3      | ADR-006 §4 (connector model); ADR-011 (ingestion); profile-schema (YAML authoring convention) |
| §4      | lockfile spec §1 / §3 / §5; ADR-012; core-data-model §1.6                                     |
| §5      | ADR-006 §4 / §Out-of-scope; lockfile spec §3                                                  |
| §6      | ADR-006 §5; compile-output §6; background-indexing §7 / §8; core-data-model §1.6              |
| §7      | ADR-006 §4; compile-output §4.6 (NDJSON reasoning, distinct artifact)                         |
| §8      | (new) CLI surface, MVP read-only commands                                                     |
| §9      | (new) Multi-system binding rules; ADR-012 `MSL-S020`                                          |
| §10     | profile-schema §8.2; project decision (no migration until 1.0)                                |
| §11     | Resolved OQs from Prompt-7 stage (locked-edit codes, newest-wins, fmt, retention, binding)    |
