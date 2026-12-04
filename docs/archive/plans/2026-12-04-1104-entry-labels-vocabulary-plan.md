# #1104 plan — check entry labels against the profile labels vocabulary

Spec: `docs/archive/specs/2026-12-04-1104-entry-labels-vocabulary-spec.md`.

## Task 1 — core check and unit tests

- Add the check described in spec D1 to D6 to the core validation pipeline, in
  the stage that runs with a profile. Reuse `defaultLabelVocabulary` and the
  shared label-value splitter that the parser and defaults use.
- Unit tests beside the check: an unknown authored label warns once with its
  line; a known flag and a known enum value pass; no profile, or a profile
  without labels, gives no diagnostic; an inherited label gives no entry
  diagnostic; a corpus entry is skipped; two unknown labels give two
  diagnostics.
- Run `markspec check` (bare) on this repository and report any new warning.

## Task 2 — e2e tests and docs

- E2E test in `tests/e2e/` through `markspec check`: an unknown authored label
  prints `warning[MSL-A063]` and the exit code that `check` uses for warnings.
- Docs listed in the spec.
