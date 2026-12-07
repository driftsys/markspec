# Spec: choose the attributes that doc build shows (#1134)

## Problem

`markspec doc build` shows every trailer attribute of an entry in the PDF,
including attributes that mean nothing to an outside reader, such as the `Id`
ULID. The only workaround is to delete trailer lines from a copy of the source,
which raises `MSL-R003`, `MSL-I003` or `MSL-A001`.

## Decision

Add a `render:` mapping with one key, `hide-attributes:`, a list of attribute
keys. It can be set in two places:

1. The project `.markspec.yaml`:

   ```yaml
   render:
     hide-attributes: [Id, Owner-team]
   ```

2. The YAML front matter of the Markdown file being rendered, with the same
   shape. This is a core front matter key, so it does not raise `MSL-D001`.

Rules:

- D1. When the front matter sets `render.hide-attributes`, that list replaces
  the project list for that document. The most specific layer wins, as with
  default attributes. An empty list (`[]`) in front matter shows every
  attribute.
- D2. Matching is exact on the attribute key as written in the trailer
  (`Owner-team`, not `owner-team`).
- D3. A hidden attribute is left out of the rendered entry whether it is
  authored or inherited from a default. Hiding `Labels` also removes the label
  pills.
- D4. Hiding never changes the source, the compiled model, validation, or any
  other output. Only `markspec doc build` reads the setting. `book build`, the
  MarkDesk views and MCP are unchanged.
- D5. Validation: `render` must be a mapping; `hide-attributes` must be a list
  of strings, each matching the attribute key grammar `[A-Z][A-Za-z0-9-]*`. An
  invalid value in `.markspec.yaml` is `MARKSPEC-YAML-003` (error), like the
  other fields. An invalid value in front matter is `MSL-D001` (error), like the
  other core keys. An unknown key under `render:` is reported the same way.
- D6. `schemas/markspec/v1.json` gains the `render` property.

## Alternatives considered

- A CLI flag `--hide-attribute`: rejected; the issue asks for a setting kept
  with the document so every build gives the same PDF.
- Union of the project and document lists: rejected; a document could then never
  show an attribute the project hides.
- Case-insensitive matching: rejected; attribute keys are case-sensitive
  everywhere else.

## Acceptance

- A project `.markspec.yaml` with `render.hide-attributes: [Id]` gives a Typst
  source (and PDF) for `doc build` with no `Id` row, and `check` stays clean.
- Front matter `render.hide-attributes: []` shows `Id` again in that document.
- `hide-attributes: [Labels]` removes the pills and the Labels row.
- An inherited attribute that is hidden is not shown.
- An invalid `hide-attributes` value is reported with the codes in D5.

Traces: issue #1134; related #1122 (ADR-039 rendered views).
