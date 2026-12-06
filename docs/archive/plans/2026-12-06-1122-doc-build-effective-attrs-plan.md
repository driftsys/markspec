# Plan: effective attributes and every Labels trailer in `doc build` (#1122)

Spec: `docs/wip/2026-12-06-1122-doc-build-effective-attrs-spec.md`.

## Task 1: effective rows in the Typst template

Files:

- `packages/markspec/core/model/default_attributes.ts`, `core/mod.ts` (move
  `effectiveEntryLookup`), `packages/markspec/book/mod.ts` (import it from core;
  keep any existing export from `book/mod.ts` re-exported so its callers and
  tests keep working)
- `packages/markspec/render/mod.ts`,
  `packages/markspec/render/typst/template.ts` and their tests
  (`render/typst/template_test.ts`, `render/mod_test.ts` or the existing test
  files next to them)
- `packages/markspec-typst/entry.typ` (`req-block`, `pill`)
- `tests/e2e/`: a doc-build test if one exists that can assert the generated
  Typst source; otherwise unit tests on `renderTypst` are enough (do not add a
  PDF byte assertion)
- Docs: `docs/spec/typography/typography.md` (entry rendering: labels from every
  `Labels` trailer, inherited values with source), ADR-039 rendered views list
  (add `doc build`), and `AGENTS.md` only if a statement there becomes false
  (flag it in the report instead of editing it).

Steps (test first):

1. Unit tests for `generateTypstDocument` / `renderTypst`:
   - two `Labels` trailers give pills from both, duplicates removed, and no
     `Labels` item in `attrs`;
   - with a compiled entry that has an inherited `Priority` from the project
     `.markspec.yaml` and an inherited label from front matter, the generated
     `req-block` call carries `("Priority", "<v>", "inherited from …")` and the
     label pair `("<label>", true)` plus the `Labels: … (inherited from …)`
     metadata item;
   - a parsed entry with no compiled match renders from its own attributes;
   - an entry whose compiled match has a different display ID on that line is
     not matched.
2. A test that the book still matches entries after the move (existing tests
   must keep passing unchanged).
3. Implement decisions 1-3. Keep `escapeTypstString` for every string.
4. Update `entry.typ`: `pill(label, theme, inherited: false)`; `req-block`
   accepts label strings or `(label, inherited)` pairs and attrs pairs or
   `(key, value, note)` triples; render `note` after the value in the metadata
   line. Run the Typst-backed tests (they compile real Typst).
5. Docs.
6. Verify:
   `deno test --allow-read --allow-write --allow-run --allow-env
   --allow-ffi packages/markspec/render/ packages/markspec/book/
   packages/markspec/core/`,
   `deno check` on the entry points, `deno lint`, `deno fmt`, `prim fmt .`, and
   a smoke run of `deno run -A
   packages/markspec/main.ts doc build` on a
   throwaway fixture project in the scratch directory with a `.markspec.yaml`
   default and two `Labels` trailers (check it exits 0; do not commit the
   fixture).

Commit:
`fix(render): show effective attributes and every Labels trailer in doc
build (#1122)`.
