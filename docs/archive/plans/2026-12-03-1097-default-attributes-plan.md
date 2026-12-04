# Default attributes (#1097): plan

Spec: `docs/wip/2026-12-03-1097-default-attributes-spec.md`. Issue #1097 has the
acceptance criteria. Each task: tests first (ATDD/TDD), then code, then
`deno check` + the task's tests + `deno lint` + `deno fmt` green; one commit per
task (Conventional Commits, scope `core`/`cli`/`lsp`/`docs`).

## Task 1 — parse the three sources

- `.markspec.yaml` `default-attributes:` → `ToolConfig.defaultAttributes`;
  `ALLOWED_MARKSPEC_YAML_KEYS`, `schemas/markspec/v1.json`, schema test. Shape
  errors (non-mapping, non-string value) are `MARKSPEC-YAML-003`.
- Front matter `default-attributes:` → `DocumentAttributes`; `CORE_KEYS`; A065
  when `labels:` and `default-attributes.Labels` are both set.
- Profile `default:` on attribute declarations (profile and type level):
  `ALLOWED_ATTR_KEYS`, `schemas/profile/v1.json`, `AttrDecl.default`, merge
  (child wins), `PROFILE-DEFAULT-001` when the default does not fit the
  declaration (value type, `values:`, cardinality).
- Unit tests in the colocated `_test.ts` files.

## Task 2 — core resolution step

- `core/defaults/mod.ts` (+ `mod_test.ts`): `applyDefaultAttributes`, the
  validation (A060–A064, L006/T014, R083 at the source), applicability, merge,
  injection, provenance (`Entry.inheritedAttributes`), exported from
  `core/mod.ts`.
- ADR-017 fallback: `classifyDiscipline` / `classifyDerivationOnly` use the
  inherited `Discipline` instead of `system`; `validateDiscipline` ignores it.
- `runPipeline` `defaults` option; `compile()` `defaults` option (applies once,
  collects front matter from its documents), `Link.inherited`.
- Unit tests for every merge/applicability/validation rule of the issue.

## Task 3 — wire every caller + editor

- `check` (keep documents), `compileProject`, MCP `project.ts`,
  `acquire_compile`, export (provenance in JSON/YAML), traceability report (mark
  inherited links when it lists the link kind).
- LSP: index keeps documents; `validateAll` passes defaults; effective entries
  cached; inlay hints and hover show inherited values with source.
- E2E tests in `tests/e2e/default_attributes_test.ts` covering the issue's
  acceptance criteria (precedence, allocation, discipline, validation, fmt no
  drift, check/compile/export agree), plus an LSP inlay-hint e2e test.

## Task 4 — docs

- Language spec (`docs/spec/language/language.md`): defaults section,
  front-matter key, `.markspec.yaml` key, diagnostics tables (A060–A065).
- `docs/spec/model/annex-profile-schema.md`: `default:`, PROFILE-DEFAULT-001.
- ADR-007 and ADR-017 amendments (front-matter `labels` meaning change;
  inherited `Discipline` as last fallback).
- `docs/guide/configuration.md` recipe; `skills/markspec-diagnostics` codes;
  `AGENTS.md` only if a listed module/behaviour changes.
