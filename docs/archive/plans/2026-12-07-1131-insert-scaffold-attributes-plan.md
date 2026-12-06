# Plan: `insert` and `create` follow type inference and required attributes (#1131)

Spec: `docs/wip/2026-12-07-1131-insert-scaffold-attributes-spec.md`.

## Task 1: shared scaffold helper used by insert and create

Files:

- New helper module in `packages/markspec/cli/commands/` (for example
  `scaffold.ts`, with `scaffold_test.ts`), imported by `insert.ts` and
  `create.ts`. Import core only through `core/mod.ts`.
- `tests/e2e/insert_test.ts`, `tests/e2e/create_test.ts`
- `docs/guide/cli.md` (insert and create sections), `skills/markspec-write-loop`
  SKILL.md (one short note on the stderr line and on `Type:`), and any snapshot
  that captures the scaffold text.

Steps (test first):

1. E2E tests with an invented profile (no real product names): a type whose
   display-id pattern infers it, requiring `Owner`.
   - `insert` writes no `Type:` trailer, prints
     `insert: <ID> needs required attributes: Owner` on stderr, exit 0.
   - With `.markspec.yaml` `default-attributes: { Owner: Alex }` (or a front
     matter default in the target file), no stderr line for `Owner`, and
     `markspec check` on the file passes after `insert`.
   - A type that the pattern does not infer (or a pattern shared by two types)
     still gets `Type: <type>`.
   - `create` prints the same block to stdout and the stderr line with the
     `create:` prefix.
2. Unit tests for the helper (block text with and without `Type:`, the list of
   missing required attributes, defaults covering one).
3. Implement decisions 1-5. Keep the existing ID minting, `--scope`, `--print`,
   separator and delivered-target checks unchanged.
4. Docs.
5. Verify:
   `deno test --allow-read --allow-write --allow-run --allow-env
   --allow-ffi tests/e2e/insert_test.ts tests/e2e/create_test.ts
   packages/markspec/cli/`,
   `deno check` on the entry points, `deno lint`, `deno fmt`, `prim fmt .`,
   `bash scripts/check_skills.sh`.

Commit:
`fix(cli): insert and create follow type inference and report required
attributes (#1131)`.
