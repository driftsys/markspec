# #1100 Effective attributes in rendered views — plan

Spec: `2026-12-04-1100-effective-attributes-spec.md`.

## Task 1 — core helper and HTML views

- Add `effectiveAttributeRows(entry)` to `core/defaults/mod.ts` (spec decision
  2), export it from `core/mod.ts`, unit-test it: no inherited values; inherited
  list values (`Labels`) after authored ones; inherited `Allocated-to`;
  inherited `Discipline` present only in `inheritedAttributes`; several sources
  in order.
- `book/site/mod.ts`: `_entryToHtml` renders from the helper (decision 3); add
  `effectiveEntry` to `RenderChapterOptions` and use it in `renderChapterHtml`
  (decision 4). `renderEntryHtml` renders the entry it is given with the helper.
- `cli/commands/book.ts` / `book/mod.ts` / `book/site`: pass `effectiveEntry`
  built from the compiled entries of each chapter file.
- `desk/render.ts`: `buildDocumentView` passes `effectiveEntry` from its
  `entries`; `documentEtag` adds the inherited field (decision 5).
- Tests: book site unit tests (two `Labels` trailers; inherited label pill;
  inherited meta row text; parsed entry unchanged without `effectiveEntry`),
  update snapshots only where the markup intentionally changes; a desk test that
  the document view shows an inherited value and that the ETag changes when an
  inherited value changes; an e2e `book build` test with a `.markspec.yaml`
  default showing the inherited value and its source.

## Task 2 — MarkDesk entry API, MCP resource, docs

- `desk/api.ts` `buildEntryView`: attributes from the helper with `inherited`
  (decision 6); `DESK_API_VERSION` 4; `schemas/desk-api.json` (version const,
  item schema, description); regenerate `apps/markdesk/src/api/schema.d.ts` with
  the repository's generator (`scripts/check_desk_client.sh` must pass); fix any
  version-3 fixtures in `apps/markdesk` tests.
- `mcp/resources/entry.ts`: helper + suffix (decision 7); test.
- Docs: describe the rendering of inherited values where the book, MarkDesk and
  the MCP entry resource are documented (guide, `language.md` §2.6 or ADR-039
  consequences, desk API docs, ADR-035 if it states the API version). Plain
  literal English.
