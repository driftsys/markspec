# ADR-039 — Default attributes

Status: Accepted

Issue: [#1097](https://github.com/driftsys/markspec/issues/1097)

Amends [ADR-007](adr-007-document-structure.md),
[ADR-017](adr-017-discipline-classification.md), and
[ADR-025](adr-025-counter-less-display-id-pattern.md).

## Context

A repository for one software component often allocates every requirement to
that component. Repeating the allocation on each entry creates work when the
component changes. A file can also supply shared labels, and a project can
supply a fallback discipline when its entries lack discipline-bearing types or
allocations.

## Decision

1. Accept defaults in Markdown front matter and `.markspec.yaml` through
   `default-attributes:`, and in attribute declarations through profile
   `default:`. The project manifest `project.yaml` remains a source of project
   metadata. Front-matter `labels:` labels the document and supplies entry
   labels. Using it together with `default-attributes.Labels` is an error. A
   single-value attribute requires a YAML string at every default source.
2. Resolve a single value or allocation from the most specific applicable
   source. In order, consider the entry trailer, front matter, `.markspec.yaml`,
   and the effective profile. A child profile tier can replace the default for a
   declaration. The type-level default takes precedence over the profile-level
   default. Combine non-trace list values from the profile through the entry,
   keeping each value's first occurrence. Defaults have no removal syntax.
3. Use the classified entry type to determine applicability. `Allocated-to` is
   the only trace relation that can have a default. Inheritance requires an
   allocation rule for the entry type, uses the targets accepted by that rule,
   and excludes self-links. Check the target type once at the declaration using
   the effective profile. Inherited allocations resolve from either a display ID
   or ULID. Authored allocations retain display-ID lookup for discipline.
   Identity, type, generated attributes, and `Discipline-frozen` cannot have
   defaults.
4. Use an inherited `Discipline` only after the override, freeze, type, and
   allocation channels are exhausted. The final fallback is `system` when there
   is no inherited discipline. A validated default satisfies a required
   `Discipline` attribute. Record its provenance only when it supplies the
   resulting discipline.
5. Resolve defaults in `core/defaults/` before validating the effective entries.
   The resolver uses validator helpers. The compiler, `markspec check`, and the
   language server trim profile-typed trailers before invoking it. The MCP
   server and MarkDesk get effective entries through compilation. Check defaults
   at their source and the merged attributes on each entry. Expose inherited
   values to existing consumers through raw and typed attributes in memory. Pass
   the candidate `Discipline` separately to the classifier. Inherited values are
   appended after authored trailers, which supply the trailer line numbers.
6. Preserve inheritance when writing source. `markspec fmt` and
   `markspec insert` leave defaults in their declarations. `insert` allocates
   the ID before resolving defaults. Scaffolding resolves defaults to find
   missing required attributes and keeps the default-resolution diagnostics
   silent. Changing a default changes the effective values without rewriting the
   entries.

## Alternatives considered

- **Write defaults with `fmt`.** This would turn inherited values into authored
  overrides. A later change to the default would leave the written values in
  place and the source of each value would be lost.
- **Inject inherited `Discipline` as a regular attribute.** This would give it
  override priority and cause conflict warnings for entries whose allocation
  yields a different discipline.
- **Store effective attributes in a separate map.** Existing consumers read the
  raw and typed attributes. Each consumer would need to choose which
  representation to read.
- **Allow defaults on `Type` or `Discipline-frozen`.** A default `Type` would
  change classification, which the applicability check depends on. A freeze
  records the state of one entry, and a blanket freeze would win over every
  other discipline channel.
- **Allow defaults on every trace relation.** The motivating use case needs
  `Allocated-to`. Other relations, such as `Satisfies` and `Verifies`, express
  relationships that an author must establish for each entry.

## Consequences

The source of an inherited value lives in its default declaration. Compiled JSON
and exports in JSON or YAML record the source in `inheritedAttributes` and, for
an inherited allocation link, in the link's `inherited` field. Source paths are
project-relative. Profiles outside the project are identified by tier.
`markspec show` and editor hints and hover show inherited allocations with their
source. The traceability report includes `Allocated-to` links and identifies
inherited allocations as `<target> (inherited from <source>)`.

The [ADR-026 edge ledger](adr-026-display-id-trace-resolution.md) uses authored
trailers before default resolution. Inherited `Allocated-to` links have no
`[[edge]]` row for `fmt` to use in rename healing. After a target rename, edit
the default at its source.

## Rendered views (#1100)

Amended by #1100, #1122, and #1134. Rendered views show the authored values
followed by the inherited values. An inherited value names its source with the
same label as the traceability report (`formatInheritedSource(source, true)`).
For a front-matter default, this label names the file. `markspec show` prints
`front matter`.

- **One core helper.** `effectiveAttributeRows(entry)` in `core/defaults`
  returns `{ key, value, inherited? }` rows: the authored `rawAttributes` in
  source order, then each inherited value, then an inherited `Discipline`, which
  lives only in `inheritedAttributes`. The book site, the MarkDesk document and
  entry views, the MCP entry resource, and `markspec doc build` all use it.
- **Tail order, no per-value flag.** Compiled entries append inherited values to
  the end of `rawAttributes` in `inheritedAttributes` order, so the helper
  identifies them by matching keys and values in that order. If the rows do not
  match, the helper keeps all raw rows as authored and includes only inherited
  `Discipline`. The core model and compiled output gain no flag.
- **Effective entries for re-parsed views.** The book site, the MarkDesk
  document view, and `markspec doc build` parse Markdown again. The shared
  `effectiveEntryLookup` matches a parsed entry to a compiled entry of the same
  file by `location.line` and display ID. An unmatched entry renders as
  authored.
- **HTML.** Pills come from every `Labels` row, split on commas, without
  duplicates, so a second `Labels` trailer is no longer lost. An inherited pill
  has the classes `pill inherited` and a `title` naming the source. An inherited
  meta row has the class `inherited` and the text `(inherited from <source>)`.
- **MarkDesk.** The document ETag also depends on the effective attribute rows
  and inherited sources of the document's compiled entries. Entry attribute
  items may carry `inherited: { kind, file?, profile?, label }`, and
  `DESK_API_VERSION` is 4 (see [ADR-035](adr-035-markdesk.md)). The MCP entry
  resource writes an inherited item as
  `- **Key**: value (inherited from <source>)`.
- **PDF.** `markspec doc build` filters effective attribute rows using
  `render.hide-attributes` before rendering rows or creating label pills. Pills
  come from the visible `Labels` rows, split on commas and deduplicated in first
  occurrence order. An inherited pill has an outline. The metadata line shows
  inherited values with `(inherited from <source>)`. Inherited `Labels` metadata
  lists only labels whose pills first appear in that row. The source is written
  out in the text because a PDF has no tooltip. The Typst `req-block` and `pill`
  helpers accept both the new argument forms (label pairs, attribute triples)
  and the old plain strings.
- **Include renderer writes authored trailers only.** `render/includes/mod.ts`
  writes only authored trailers to Markdown, so an included entry shows its
  authored values. `processIncludes` has no CLI caller today.

Alternatives considered: showing authored values only, with inheritance in a
tooltip or panel, was rejected because readers of a published book would not see
values that `check`, `compile` and the report treat as the entry's own. A
per-value `inherited` flag on `rawAttributes` was rejected because it changes
the core model and compiled output for a rendering need. Re-running
`applyDefaultAttributes` in the renderers was rejected because it duplicates the
compile step and could disagree with the compiled graph.

## LSP profile diagnostics (#1101)

The language server publishes the diagnostics that profile loading returns
(`PROFILE-*`, including `PROFILE-DEFAULT-001`, and profile merge diagnostics),
and the `.markspec.yaml` parse diagnostics, on the files they identify. Before
this change an invalid profile dropped the effective profile and the editor
showed nothing.

- **One list.** A `ProjectContext` keeps one list of config diagnostics: those
  of `loadProfileForCommand` and `loadToolConfig`, merged with
  `mergeDiagnostics`, all severities. They are published, grouped by
  `location.file`, after `load` and after every `reloadProfile`, including a
  failed profile load. The context clears its earlier findings on a file and
  retains any findings from peers. Config errors with no absolute file location
  go to the output channel. This includes errors with no location and errors on
  pseudo-paths such as `<specifier>`, `<chain>`, or `<profile>`. If
  `loadProfileForCommand` throws, the context keeps the previous profile and
  clears its published profile diagnostics. The current tool-config diagnostics
  still apply.
- **Entry diagnostics stay separate.** Config files are YAML, so the index does
  not hold them and `publishAllDiagnostics` does not overwrite them. When a
  config-diagnostic file is also indexed, both lists are merged on every publish
  path, including the diagnostics of several projects that share one manifest.
- **Watching manifests.** The server registers `**/markspec.yaml` in the
  workspace. For a primary root above the workspace, it registers a second
  `RelativePattern` watcher for `**/markspec.yaml` based at that root when the
  client supports relative patterns. A `markspec.yaml` event never rebuilds the
  registry.
- **Routing.** A manifest event triggers a full `reloadProfile` on each context
  that reads the file: a `sourcePath` of its loaded chain, a manifest path the
  loader attempted during the last load (kept while the load failed, replaced on
  each load, so fixing an `extends:` path recovers), or the `location.file` of a
  config diagnostic. A file no context reads is ignored. Paths are compared
  after normalization.
- **Merge diagnostics.** The merge rewrites `<merge>` locations to the manifest
  path of the tier that caused the diagnostic. This applies to `PROFILE-MERGE-*`
  diagnostics and `PROFILE-LOAD-003` label-kind conflicts.
- **Lifecycle.** `clearPublishedDiagnostics` runs before `dispose`, and a
  disposed context sends nothing. The server queues diagnostics sent before
  `initialized` (the latest per URI) and registers no watcher after shutdown.
- **Limit.** A manifest outside the watched folders is not watched; restart the
  server after editing it.

Alternatives considered: reloading every context on any `markspec.yaml` event
was rejected because a profile cache or an unrelated directory with such a file
would reload every project. Publishing profile diagnostics on `.markspec.yaml`
only was rejected because the author edits the manifest that holds the error,
and the issue asks for the manifest file.

## Amendment (2026-12-04, #1103)

`markspec doctor` reports default attribute diagnostics. Before this change it
compiled an empty file list without project-wide validation, so it did not
report invalid front-matter defaults or default allocation targets that do not
resolve.

- **Compile the project's own files.** `doctor` compiles the files that a bare
  `markspec check` finds, with `projectWide: true`. Target resolution
  (`MSL-L006`, `MSL-T014`, `MSL-R083`) needs every entry.
- **Report only default diagnostics.** `CompileResult.defaultDiagnostics` holds
  the diagnostics that `applyDefaultAttributes` produces and the parser's
  `MSL-A065`. The compiler selects `MSL-A065` by code because it applies only to
  a default source. This amendment rejects selection by code for `MSL-L006` and
  `MSL-R083` because those codes also apply to authored trailers. It also
  rejects message matching because changes to diagnostic wording could affect
  the selection. `doctor` reports only this list from compilation.
- **Report shape.** Text output has a `Default attributes` section. JSON adds
  the issues to `diagnostics` and adds `defaults: { issues: N }`. A warning or
  error makes `doctor` exit 2.
- **Discipline counts.** `Entries by discipline` now counts the compiled project
  entries instead of an empty list.

Alternatives considered: validating the default sources without a compile was
rejected because the allocation target check needs every entry and the profile's
trace rules, which the compile already resolves.

See [Default attributes](../spec/language/language.md#26-default-attributes) for
syntax and diagnostics.

Diagnostics: `MSL-A060` to `MSL-A065` for invalid defaults at their source,
`MSL-L006`, `MSL-T014` and `MSL-R083` for default trace targets, and
`PROFILE-DEFAULT-001` for a profile `default:` that does not fit its own
declaration. (Amended by [#1104](#amendment-2026-12-04-1104). `MSL-A063` also
applies to labels written on entries.)

## Amendment (2026-12-04, #1104)

The profile label vocabulary applies to labels written on entries and to label
defaults.

- **D1. Diagnostic.** An unknown label in an entry's `Labels:` trailer produces
  an `MSL-A063` warning that names the label.
- **D2. Vocabulary.** The check reuses `defaultLabelVocabulary(profile)`. It
  includes flag names and the value names of enum and set concerns from the
  merged profile. The check runs with a loaded profile whose vocabulary contains
  at least one label.
- **D3. Defaults.** The entry check reads authored trailers. Default validation
  reports invalid label defaults at their source and omits them, so the entry
  check does not repeat those warnings.
- **D4. Count and location.** Each entry gets one warning per unknown label,
  including labels in repeated trailers and comma-separated lists. The warning
  points to the first trailer containing the label, or to the entry when the
  trailer line is unavailable.
- **D5. Origin.** The entry check applies to project entries. Entries from
  delivered corpora and upstream projects belong to other profiles.
- **D6. Pipeline.** The check runs in the typed-attribute stage of the core
  validation pipeline used by `check`, `compile`, the LSP, and MCP. This stage
  runs only when a profile is loaded.

A separate diagnostic code for labels written on entries was rejected because
one code lets users filter warnings for both sources together. Warning severity
matches default label validation and lets the build continue when a profile's
vocabulary lists only some of the labels in use. Checking that an entry uses at
most one value from an enum concern is outside the scope of #1104.

## Amendment (2026-12-07, #1131)

`markspec insert` and `markspec create` scaffold new entries with the profile's
type inference and default attributes. One helper, `cli/commands/scaffold.ts`,
builds the block for both commands.

- **D1. Type trailer.** The helper classifies the draft block without a `Type:`
  trailer under the active profile. When classification gives the requested
  type, the block has no `Type:` trailer; otherwise it keeps `Type: <type>`.
- **D2. Required attributes.** The helper adds the draft to the parsed entries
  and uses the project-wide `check` pipeline to resolve defaults and find the
  draft's `MSL-A001` findings. The profile and `.markspec.yaml` defaults come
  from the project that owns the input paths under the same rule as `check`. For
  paths without an owner, the commands fall back to the `project.yaml` found
  from the working directory
  ([ADR-027, #1151](adr-027-cli-smoother-defaults.md#amendment-2026-12-07-1151)).
  For `insert`, the target file's front-matter defaults are validated against
  all entry types in that file. The command prints
  `insert: <ID> needs required attributes: A, B` (`create:` for `create`) on
  stderr. The exit status does not change.
- **D3. Nothing written for them.** An empty trailer is dropped by `fmt`
  (`MSL-P021` first), and a placeholder value passes `check` for a text
  attribute and hides the gap. Leaving the attribute out keeps `MSL-A001`
  visible until the author supplies a value.
- **D4. Silent default diagnostics.** Defaults are resolved only to decide
  coverage; their diagnostics are not printed during scaffolding.

Alternatives rejected: an empty-valued scaffold line (removed by `fmt`), a
placeholder value (hides the gap), and a profile-declared trailer template
(larger feature; defaults already cover values shared by a scope).

Satisfies: issue #1097 and issue #1104 acceptance criteria, and issue #1131.
Amends ADR-007, ADR-017, and ADR-025.

## Amendment (2026-12-07, #1134)

`markspec doc build` can leave chosen attributes out of the PDF. A `render:`
mapping with one key, `hide-attributes:`, lists the attribute keys to hide. It
changes only the rendered entry.

- **D1. Two places.** `render.hide-attributes` is set in the project
  `.markspec.yaml` and in the YAML front matter of the Markdown file being
  rendered. It is a core front matter key, so it does not raise `MSL-D001` as an
  unknown key (see [ADR-007](adr-007-document-structure.md)).
- **D2. Most specific wins.** A front matter list replaces the project list for
  that document. It is not merged with it. An empty list (`[]`) in front matter
  shows every attribute.
- **D3. Exact matching.** A key matches the attribute key as written in the
  trailer (`Owner-team`, not `owner-team`).
- **D4. Inherited values and pills.** A hidden key is left out whether the row
  is authored or inherited from a default. Hiding `Labels` removes the Labels
  row and the label pills.
- **D5. Only `doc build` reads it.** The source, the compiled model, validation,
  `book build`, the MarkDesk views and MCP are unchanged.
- **D6. Validation.** `render` must be a mapping. `hide-attributes` must be a
  list of strings that match the attribute key grammar `[A-Z][A-Za-z0-9-]*`. An
  unknown key under `render:` is invalid. An invalid value in `.markspec.yaml`
  is `MARKSPEC-YAML-003` (error). An invalid value in front matter is `MSL-D001`
  (error). For either error, `doc build` prints the diagnostic to stderr and
  exits with status 1 without writing a PDF. Falling back could expose
  attributes the author intended to hide. `schemas/markspec/v1.json` declares
  `render`.
- **D7. Front matter is not printed.** `doc build` no longer prints YAML front
  matter in the PDF. TOML (`+++`) blocks are not front matter (ADR-007, #1152)
  and are printed.

Alternatives considered: a `--hide-attribute` CLI flag was rejected because the
setting must stay with the document, so every build gives the same PDF. The
union of the project and document lists was rejected because a document could
then never show an attribute that the project hides. Case-insensitive matching
was rejected because attribute keys are case-sensitive everywhere else.

Satisfies: issue #1134. Related: #1122.
