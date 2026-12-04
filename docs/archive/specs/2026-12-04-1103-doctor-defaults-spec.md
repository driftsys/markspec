# #1103 — `doctor` checks default attributes

## Problem

`markspec doctor` compiles an empty file list with `projectWide: false`. So it
does not report invalid front-matter defaults, and it does not report an
`Allocated-to` default in `.markspec.yaml` whose target does not exist
(`MSL-L006`, or `MSL-T014` when upstreams are declared).

## Acceptance criteria

1. `doctor` reports invalid front-matter defaults (`MSL-A060` to `MSL-A065`).
2. `doctor` reports unresolved default allocation targets (`MSL-L006` or
   `MSL-T014`) and default targets of the wrong type (`MSL-R083`).
3. Each reported issue appears in the text report and in the JSON `diagnostics`
   array, and a warning or error makes `doctor` exit 2.

## Decisions

- **D1. Compile the project's own files.** `doctor` compiles the files that a
  bare `markspec check` finds for the project root (`compileProject` with the
  project root as the only path argument), with `projectWide: true`. Without
  every entry, target resolution is partial and `MSL-L006` cannot be reported.
- **D2. Report only default diagnostics.** The compile does not print its
  diagnostics; `doctor` is a health report, not `check`. `compileProject` gets
  an option that suppresses printing. `CompileResult` gains a
  `defaultDiagnostics` list: the diagnostics that `applyDefaultAttributes`
  produced in that compile (empty when defaults are off). `doctor` reports that
  list, so it does not depend on message text or a code list.
- **D3. New report section.** Text output prints `Default attributes: ok` or
  `Default attributes: N issue(s)` followed by one line per issue
  (`severity[code]: file: message`). JSON adds the issues to `diagnostics` (with
  the file in the message, as the mapping issues do) and adds
  `defaults: { issues: N }`.
- **D4. Discipline counts become real.** `Entries by discipline` now counts the
  compiled project entries instead of an empty list. This is intended.
- **D5. Exit codes stay as they are.** An unreadable path still exits 1 inside
  `compileProject`.

## Alternatives considered

- Validate the default sources without a compile: rejected, because the
  allocation target check needs every entry and the profile's trace rules, which
  the compile already resolves.
- Filter `result.diagnostics` by code and by the `default '` message prefix:
  rejected, because `MSL-L006` and `MSL-R083` are also authored-trailer codes
  and matching on message text is fragile.

## Docs

- `docs/guide/cli.md` `doctor` section.
- ADR-039: one sentence that `doctor` reports default diagnostics.
