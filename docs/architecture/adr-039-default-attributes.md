# ADR-039 — Default attributes

Status: Accepted

Issue: [#1097](https://github.com/driftsys/markspec/issues/1097)

Amends [ADR-007](adr-007-document-structure.md) and
[ADR-017](adr-017-discipline-classification.md).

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
   `markspec insert` leave defaults in their declarations. `insert` skips
   default resolution and its diagnostics when allocating an ID. Changing a
   default changes the effective values without rewriting the entries.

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

See [Default attributes](../spec/language/language.md#26-default-attributes) for
syntax and diagnostics.

Diagnostics: `MSL-A060` to `MSL-A065` for invalid defaults at their source,
`MSL-L006`, `MSL-T014` and `MSL-R083` for default trace targets, and
`PROFILE-DEFAULT-001` for a profile `default:` that does not fit its own
declaration.

Satisfies: issue #1097 acceptance criteria. Amends ADR-007 and ADR-017.
