# Effective attributes and every Labels trailer in `doc build` (#1122)

## Problem

`markspec doc build` compiles the file (`cli/commands/doc.ts` calls
`compileProject([file])` and passes the result as `RenderOptions.compiled`), but
`render/mod.ts` `renderTypst` parses the Markdown again and the Typst template
(`render/typst/template.ts` `renderEntryTypst`) reads `entry.rawAttributes` of
that parse only:

- the pills come from the first `Labels` trailer, and every `Labels` row is
  dropped from the metadata line, so a second `Labels` trailer is not shown;
- default attributes (#1097: profile `default:`, `.markspec.yaml`
  `default-attributes:`, front matter) are never shown, because the parsed
  entries carry no `inheritedAttributes`.

The book (`book/site/mod.ts`) and MarkDesk show the effective attributes and
mark inherited values with their source since #1100.

## Decisions

1. **Match parsed entries to compiled entries as the book does.** Move
   `effectiveEntryLookup` from `book/mod.ts` to core
   (`core/model/default_attributes.ts`, exported from `core/mod.ts`) and use it
   in both the book and `renderTypst`. `renderTypst` takes the compiled entries
   whose `location.file` is the rendered file (`RenderOptions.sourceFilePath`,
   compared after `resolve`), and passes the lookup to `generateTypstDocument`.
   A parsed entry with no compiled match renders from its own attributes, as
   today. `doc build` reads the file text it compiled, so lines and display IDs
   match.
2. **Rows from `effectiveAttributeRows`.** `renderEntryTypst` iterates
   `effectiveAttributeRows(effectiveEntry ?? entry)`, as `_entryToHtml` does in
   the book:
   - every `Labels` row (authored or inherited) feeds the pills; values are
     split on `,`, trimmed, empty segments dropped, duplicates removed in first
     order;
   - every other row goes to the metadata line, in row order.
3. **Mark inherited values in the PDF.** A PDF has no tooltip, so the source is
   written out:
   - an inherited non-`Labels` row renders as
     `Key: value (inherited from
     <source>)`, where `<source>` is
     `formatInheritedSource(source, true)` (the same text the book shows);
   - an inherited label renders as a pill with the `inherited` style (a new
     `inherited` flag on the `pill` Typst helper: outlined instead of filled),
     and the metadata line adds one
     `Labels: <labels> (inherited from
     <source>)` item per inherited
     `Labels` row, so the source is visible. `req-block` takes `labels` as an
     array of `(label, inherited)` pairs and `attrs` as an array of
     `(key, value, note)` triples where `note` is `none` or the "inherited from
     …" text; plain strings and pairs stay accepted so existing callers and
     tests keep working.
4. **Include renderer unchanged.** `render/includes/mod.ts` `renderAttributes`
   already writes every raw trailer, including every `Labels` trailer. Its
   output is Markdown that is parsed again as an authored entry block, so
   writing inherited values there would turn them into authored trailers. It is
   left as it is; the issue's second point is met by the template change.

## Alternatives considered

- Render the compiled entries directly instead of re-parsing: the template
  splits the Markdown at entry block boundaries from the parse, so the parse
  stays and only the attribute source changes.
- Show inherited values without their source: rejected, the issue and #1100
  require the source.
- Write inherited values as trailers in the include renderer: rejected (decision
  4).

## Trace

- Issue #1122; follows #1097 (ADR-039) and #1100.
- `docs/spec/typography/typography.md` (entry rendering) and ADR-039 describe
  rendered views; both get the `doc build` behaviour.
