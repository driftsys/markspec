# #1100 Effective attributes in rendered views — spec

Satisfies: #1100. Follow-up of #1097 (ADR-039, default attributes).

## Problem

After #1097, compiled entries carry default attribute values: the values are
appended to the end of `Entry.rawAttributes`, in the order of
`Entry.inheritedAttributes`, one `{key, value}` per value. An inherited
`Discipline` is recorded only in `inheritedAttributes` (the discipline
classifier adds it when the fallback wins) and is never appended to
`rawAttributes`.

The rendered views do not use this:

- The book site (`book/site/mod.ts`, `renderChapterHtml`) and the MarkDesk
  document view (`desk/render.ts`, `buildDocumentView`) parse the Markdown
  again, so inherited values are missing.
- The shared entry renderer `_entryToHtml` reads only the first `Labels` trailer
  for the pills and drops every `Labels` key from the attribute rows, so a
  second `Labels` trailer (authored or inherited) is lost.
- The MarkDesk entry HTML view passes the compiled entry, so inherited values
  appear, but without their source.
- The MarkDesk document ETag (`documentEtag`) does not depend on inherited
  values, so a cached document view stays valid when defaults change.
- The MarkDesk entry API (`desk/api.ts`, `buildEntryView`) and the MCP entry
  resource (`mcp/resources/entry.ts`) list inherited values among the attributes
  with no source.

## Decisions

1. **Rendered views show effective attributes.** Every view that shows an
   entry's attributes shows the authored values and the inherited values. An
   inherited value names its source with the same label as `markspec show` and
   the traceability report: `formatInheritedSource(source, true)`.
2. **One core helper.** `effectiveAttributeRows(entry)` in `core/defaults`,
   exported through `core/mod.ts`, returns
   `{ key, value, inherited?: InheritedSource }[]`: the authored `rawAttributes`
   in source order, then each inherited value with its source, then an inherited
   `Discipline` (from `inheritedAttributes` only) with its source. For an entry
   with no `inheritedAttributes` it returns the `rawAttributes` unchanged. Every
   view uses this helper; none of them recomputes the split.
3. **HTML.** The shared `_entryToHtml` renders from the helper:
   - The pills are the values of every `Labels` row, split on commas, in order,
     without duplicates. An inherited pill gets the class `pill inherited` and a
     `title="inherited from <source>"`.
   - Each non-`Labels` row is one meta item. An inherited row gets the class
     `inherited` and the text `(inherited from <source>)` after the value, so
     the source is visible without CSS.
4. **Effective entries for re-parsed views.** `RenderChapterOptions` gets an
   optional `effectiveEntry?: (parsed: Entry) => Entry | undefined`. When it
   returns an entry, `_entryToHtml` renders that entry's effective rows; when it
   returns `undefined` (or is absent), the parsed entry is rendered as today.
   Callers build it from the compiled entries of the same file, matched by
   `location.line` (and display ID as a check). The book build
   (`cli/commands/book.ts` already compiles with defaults) and the MarkDesk
   document view (its `entries` are compiled project entries of the file) pass
   it.
5. **MarkDesk ETag.** `documentEtag` adds one field: a stable serialization of
   each document entry's `inheritedAttributes` (key, values, source kind, file,
   profile), so a change of the inherited values of the document changes the
   tag. The doc comment is updated.
6. **MarkDesk entry API.** Each `attributes` item may carry
   `inherited: { kind, file?, profile?, label }` (`label` is
   `formatInheritedSource(source, true)`). Authored items do not carry it. An
   inherited `Discipline` is listed as an item. `DESK_API_VERSION` goes from 3
   to 4; `schemas/desk-api.json` and the generated client
   (`apps/markdesk/src/api/schema.d.ts`) are updated.
7. **MCP entry resource.** The attribute list uses the helper; an inherited item
   reads `- **Key**: value (inherited from <source>)`.
8. **Out of scope.** `markspec doc build` (PDF) never compiles: #1122. The
   MarkDesk React client renders the server HTML and passes attributes to the
   assistant as is; it needs no change beyond the regenerated types.

## Alternatives considered

- **Render authored attributes only, and show inheritance in a tooltip or a
  separate panel.** Rejected: readers of a published book would not see values
  that `check`, `compile` and the report treat as the entry's own.
- **Store a per-value `inherited` flag on `rawAttributes`.** Rejected: it
  changes the core model and the compiled output for a rendering need; the tail
  order already identifies the inherited values.
- **Re-run `applyDefaultAttributes` inside the renderers.** Rejected: it would
  duplicate the compile step and could disagree with the compiled graph.
