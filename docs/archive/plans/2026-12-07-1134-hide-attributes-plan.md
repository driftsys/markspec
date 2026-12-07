# Plan: choose the attributes that doc build shows (#1134)

Spec: `docs/wip/2026-12-07-1134-hide-attributes-spec.md`.

## Task 1 (single task)

1. Core config: in `core/config/markspec.ts`, add `render` to
   `ALLOWED_MARKSPEC_YAML_KEYS`, parse it into `renderOptions.hideAttributes`
   (or a similarly named field) on the tool config with `MARKSPEC-YAML-003`
   diagnostics (spec D5). Default: empty list. Unit tests next to the existing
   config tests.
2. Core front matter: in `core/parser/frontmatter.ts`, accept `render` as a core
   key, validate it (D5, `MSL-D001`), and expose it on `DocumentAttributes`.
   Unit tests in the existing front matter tests.
3. Export what the CLI and render layers need from `core/mod.ts` only.
4. Render: add a `hideAttributes?: readonly string[]` option to `RenderOptions`
   (`render/mod.ts`) and pass it to `generateTypstDocument` / `renderEntryTypst`
   (`render/typst/template.ts`), which skip rows whose key is in the set;
   `Labels` also drops pills (D3). Unit tests in `template_test.ts`.
5. CLI: in `cli/commands/doc.ts`, compute the list (front matter of the rendered
   file replaces the project list, D1) and pass it to `renderPdf`.
6. Schema: add `render` to `schemas/markspec/v1.json` (D6); keep the schema
   tests green.
7. E2E: `tests/e2e/` blackbox tests for `doc build` per the spec acceptance
   (inspect the Typst output if a test helper exists for it; otherwise assert on
   the PDF text or on a unit-level render through the public CLI path, as
   existing doc build e2e tests do), plus `check` staying clean.
8. Docs: `docs/guide/configuration.md` (the `.markspec.yaml` and front matter
   sections), `docs/guide/cli.md` (`doc build`),
   `docs/spec/language/language.md` §6 front matter list, ADR-039 rendered-views
   paragraph if it lists what doc build shows, and
   `docs/spec/typography/typography.md` if it describes the attribute rows.

Verification: `just build`, `deno fmt --check`, `bash scripts/check_skills.sh`.
