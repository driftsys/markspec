# Profile-delivered sync mappings (#1098) — plan

Design: `docs/wip/2026-12-03-1098-profile-sync-mappings-design.md` (D1–D9).

Process per task: record the base SHA, Codex implements (TDD, `just check`
green, one commit, no push), then a Codex review and a Claude (Sonnet) review
read the diff file in parallel; findings are fixed before the next task.

## Task 1 — core merge (D4, D5, D6 within one folder)

`core/sync/`: split `parseMapping` into a layer parser (partial allowed, `drop`
rows, row `direction` kept undefined) and a finalizer (whole-mapping checks on
the merged result). Add `mergeMappingLayers` (layers lowest first, keyed by
`system`) producing `Mapping` with `sources`. `MSL-S007` for an unmatched drop.
Keep `parseMapping` as the single-layer convenience (parse + finalize) so
existing callers and tests keep working. Export through `core/mod.ts`. Tests:
replace in place, append, drop, unmatched drop, top-level override, row
direction from the merged top level, partial overlay, incomplete lowest layer,
S002/S004 after merge, duplicate system in one layer group.

## Task 2 — profile manifest + effective profile + loader (D1, D2, D7)

`profile.sync:` parsing in `core/profile/manifest.ts`, `EffectiveProfile.sync`
in `merge.ts` (seed + additive union), `schemas/profile/v1.json`.
`loadProfileSyncMappings(effective, readFile, realPath?)` in core (new file,
modelled on `core/profile/delivered.ts`): per-tier layers, PROFILE-SYNC-001/005,
duplicate system within a tier (MSL-S001), MSL-S006 undeclared attribute (reuse
the MSL-R010 known-attribute set). Unit tests.

## Task 3 — CLI wiring (D3, D8 lock / compile --frozen / sync status)

`loadAllMappings(root, resolver?, profile?)`: profile layers, then folders
(outermost → project), through the core merge; same-system duplicates in one
folder are errors now. `lock`, `compile --frozen`, `sync status` use it. E2E
tests in `tests/e2e/`: project with no mapping uses the profile mapping; overlay
replace / add / drop; nested overlay merge (behaviour change); invalid profile
mapping reported once, lock exits 1 before writing; MSL-S006; sync status lists
a profile-only system; `compile --frozen` uses effective mappings.

## Task 4 — doctor (D8)

Text and JSON listing of effective mappings with sources. E2E test.

## Task 5 — docs

External sync model §3 (precedence, merge, `drop`, partial overlay) and §9 (S020
on effective mappings), new codes S006/S007 and PROFILE-SYNC-001/003/005 where
the sync and profile codes are catalogued, profile schema spec
(`docs/spec/internal/markspec-profile-schema.md`), `docs/guide/profiles.md`,
`docs/guide/cli.md` (lock, sync status, doctor). Then garden this folder.

## Resume ledger

- Task 1 committed `ead2a8cc` (reviewed by Codex + Sonnet, fixes verified).
- Task 2 committed `1d6c2f69` (reviewed, fixes verified).
- Task 3: implemented and fixed once, staged (not committed); second
  verification found the pre-acquisition gate misses S002 (explicit outbound +
  locked row) and S004 (explicit identity mismatch) on incomplete overlays.
  Next: fix round, full `just check`, commit, then Task 4 (brief in the session
  scratchpad: doctor listing), Task 5 docs, garden, PR, /review passes 1+2, file
  debt (list kept in the session scratchpad `debt.md`).
