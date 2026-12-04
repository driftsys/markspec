# #1103 plan — `doctor` checks default attributes

Spec: `docs/archive/specs/2026-12-04-1103-doctor-defaults-spec.md`.

## Task 1 — core: `CompileResult.defaultDiagnostics`

- Add `defaultDiagnostics: readonly Diagnostic[]` to `CompileResult`
  (`core/compiler/mod.ts`), set to the diagnostics of `applyDefaultAttributes`,
  or `[]` when `defaults` is `false`. Keep them in `diagnostics` too.
- Update every place that builds a `CompileResult` (search the repo, including
  tests and fakes).
- Unit test in the compiler tests.

## Task 2 — cli: `doctor` compiles the project and reports defaults

- `compileProject`: option `printDiagnostics?: boolean` (default `true`). Corpus
  and upstream diagnostics keep their current behaviour.
- `doctor`: compile `[projectRoot]` with `projectWide: true` and
  `printDiagnostics: false`; report `result.defaultDiagnostics` as in spec D3;
  exit 2 when any is a warning or error.
- E2E tests in `tests/e2e/` (new `doctor_defaults_test.ts`): an invalid
  front-matter default; an `Allocated-to` default in `.markspec.yaml` naming a
  missing target; a clean project reports `Default attributes: ok` and exits 0;
  JSON output carries the issues; other check diagnostics (for example a broken
  authored `Satisfies:`) are not printed by `doctor`.

## Task 3 — docs

- `docs/guide/cli.md` doctor section; ADR-039 diagnostics paragraph.
