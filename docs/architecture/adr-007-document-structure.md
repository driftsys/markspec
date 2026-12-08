# ADR-007: Document Structure — Front Matter, Title, and Body

## Context

ADR-002 (as revised alongside ADR-009) defines the model for entries inside a
document: two shapes (identified, referenced), each with identity, attributes,
and properties. It does not specify what a **document** itself is, how it is
identified, or what metadata it carries.

In practice, many organizations need document-level identity and metadata that
is distinct from the entries the document contains:

- A Software Requirements Specification has its own identifier for change
  control, review, and external referencing — separate from the SRS entries
  inside it.
- Compliance artifacts (ISO 26262 work products, DO-178C data items, IEC 62304
  documents) are tracked as document-level deliverables.
- ALM tools (Jira, DOORS, Jama, Codebeamer) often assign identifiers to
  documents, not just to requirements.
- Static-site generators (Hugo, Jekyll, Docusaurus, MkDocs) expect
  document-level metadata to drive layout, routing, and taxonomy.

MarkSpec needs a mechanism for document identity and metadata that:

- Renders cleanly on GitHub and GitLab (both support front matter natively).
- Interoperates with existing SSG ecosystems without adapter layers.
- Stays minimal at the core and extensible by profile.
- Does not duplicate concepts already expressed in Markdown.

## Decision

### Front matter as the canonical document-metadata carrier

MarkSpec adopts **YAML front matter** as the syntactic home for document
attributes. This supersedes the previous MSL-D001 rule ("no front matter,
auto-fixed"), which was originally motivated by format purity but ignored
ecosystem reality.

```yaml
---
document-id: 01HGW2D0DOCPQ4FGHIJKLMNOPQR
document-type: requirements
labels: [requirements, ASIL-B]
external-id: doors:VHC:SRS-BRK
---

# Braking Software Requirements

## Introduction
...
```

Front matter is delimited by `---` at the start and end, placed at the very top
of the file, before the H1.

**Rendering compatibility** — GitHub renders YAML front matter as a table at the
top of `.md` files in the web UI; GitLab displays it in a box above the document
body. Neither platform requires special configuration.

**TOML parity** — GitLab's GLFM accepts `+++`-delimited TOML front matter. The
core language **may accept TOML** as an alternative input syntax; the formatter
normalizes to YAML. JSON front matter (`;;;`) is not required. _Superseded by
the [Amendment (2026-12-07, #1152)](#amendment-2026-12-07-1152) below: TOML
front matter is not supported._

### Markdown-native concepts stay in Markdown

Front matter **must not** carry concepts that Markdown already expresses
natively. Specifically:

| Concept           | Native Markdown home                      | Forbidden in front matter |
| ----------------- | ----------------------------------------- | ------------------------- |
| Title             | H1 heading (`# Title`)                    | no `title:` key           |
| Description       | First paragraph of body                   | no `description:` key     |
| Table of contents | Derived from headings                     | no `toc:` key             |
| Sections          | H2/H3 headings                            | no `sections:` key        |
| Images            | Inline `![alt](path)` or figure captions  | no `cover:` / `images:`   |
| Authors           | Git history (see ADR-002 properties)      | no `authors:` / `author:` |
| Dates             | Git history (`created_at`, `modified_at`) | no `date:` / `created:`   |

**Rationale**: duplicating Markdown concepts in front matter creates two sources
of truth and invites drift. `title:` in front matter can disagree with the H1;
`author:` can be weeks out of date relative to git blame. The authoritative
source is always the Markdown body or git history — front matter is strictly for
**metadata Markdown cannot express natively**.

Tooling that integrates MarkSpec with SSGs (Hugo, Jekyll, Docusaurus) must
synthesize these values from Markdown + git at build time, not read them from
front matter.

### Three-tier key categories

Front matter keys fall into three categories:

1. **Core and profile keys** — defined by this ADR or declared in the effective
   profile. MarkSpec uses profile declarations to accept extra key names.
2. **Reserved `metadata:` map** — free-form map for org-specific metadata.
   MarkSpec does not validate its contents.
3. **Allowlisted ecosystem keys** — declared in `.markspec.yaml`, typically for
   SSG interop (Hugo `layout:`, Jekyll `permalink:`, Docusaurus
   `sidebar_position:`). Preserved verbatim, not validated.

Any key not in one of these three categories is an error (MSL-D001 —
repurposed).

### Core front matter schema

| Key             | Type          | Scope            | Purpose                                           |
| --------------- | ------------- | ---------------- | ------------------------------------------------- |
| `document-id`   | `id`          | core (identity)  | Document identity; ULID or URI per ADR-009 §2     |
| `document-type` | `enum`        | core (identity)  | Overrides filename/directive-based type detection |
| `labels`        | `tag-list`    | core (universal) | Classification tags (includes `DRAFT` marker)     |
| `deprecated`    | `string`      | core (universal) | Retirement reason (non-replacement case)          |
| `external-id`   | `external-id` | core (universal) | Cross-system identifier                           |
| `supersedes`    | `id`          | core (universal) | Replacement link to another document              |
| `references`    | `citation`    | core (universal) | External reference citations                      |
| `render`        | `map`         | core (rendering) | Entry attributes to hide in PDF builds (#1134)    |
| `metadata`      | `map`         | core (reserved)  | Org free-form metadata                            |

Core keys mirror the universal attribute set from ADR-002 Part 1, plus two
document-specific identity keys (`document-id`, `document-type`). Attribute
value types follow the same 14-type system defined in ADR-002. The `document-id`
value follows the same ULID-or-URI discrimination rule as the entry-level `Id:`
attribute (ADR-009 §2); project-authored documents conventionally use a ULID,
but a document may alternatively carry a URI when it represents a stable
external artifact.

Document lifecycle follows the same model as entry lifecycle (ADR-002
§Retirement semantics and §Draft state):

- **Draft state** — set the `DRAFT` label in `labels:` to mark the document as
  not yet authoritative.
- **Retirement via replacement** — use `supersedes:` to point at the document
  that replaces this one; `superseded-by:` is generated on the predecessor.
- **Retirement without replacement** — set `deprecated:` to a free-text reason
  (e.g., "archived after platform migration").

There is no separate `status:` front-matter key. There is no `DEPRECATED` /
`WITHDRAWN` label — retirement is expressed structurally.

### Profile extensibility

Profiles declare additional front matter keys in
`profile.documents.frontMatter`. MarkSpec accepts the names from every tier of
the effective profile chain. It ignores the declared type and `required` flag
when reading document front matter.

Example — an automotive profile adding ASIL:

```yaml
---
document-id: 01HGW...
document-type: requirements
asil: B              # profile key
safety-goal: SG-BRK-001  # profile key
---
```

The profile declares the names `asil` and `safety-goal`. `markspec check` and
`markspec fmt` accept both names. Formatting preserves the full block.

### The `metadata:` map

`metadata:` is a reserved top-level mapping. Its values can be scalars, lists,
or nested mappings. The formatter copies the text of the whole `metadata:`
segment and applies the output line ending when it rewrites the block. See the
[#1165 amendment](#amendment-2026-12-08-1165).

```yaml
metadata:
  owner: safety-team
  cost-center: ENG-042
  reviewer: alice@example.com
  jira-epic: PROJ-123
  approved-by-board: 2026-02-15
```

Accessible at render time via `{{document.metadata.<path>}}`.

**Why a dedicated `metadata:` key instead of top-level free-form**: it gives
orgs a blessed, namespaced location that won't collide with future core or
profile keys. A future ADR adding `retention-policy` as a core key cannot
conflict with `metadata.retention-policy`.

### Allowlisted ecosystem keys

Projects using MarkSpec alongside a static-site generator declare the
ecosystem's top-level keys in `.markspec.yaml`:

```yaml
# .markspec.yaml
frontMatter:
  allowedKeys:
    - layout
    - permalink
    - sidebar_position
    - draft
    - aliases
```

These keys are **preserved verbatim** during format, but not validated. Any
top-level key not in core, profile, `metadata`, or the allowlist is an error.
Default allowlist is empty — projects opt in.

### Casing conventions

Front matter keys use **kebab-case** (`document-id`, not `Document-id`). This
matches YAML-ecosystem convention across Hugo, Jekyll, Docusaurus, Kubernetes,
Helm, and dozens of other YAML-consuming tools.

Entry attribute trailers continue to use **Title-Case** (`Id:`, `Derived-from:`)
because they follow git-trailers convention.

Each syntax follows its own ecosystem's convention; the parser normalizes both
forms to the same internal key.

### Markdown extensions still apply

Everything else in ADR-002 (entry blocks, attribute blocks, directives, inline
references, tables, figures) works identically inside a document with front
matter. Front matter is additive.

The document-type directive (`<!-- markspec:references -->`,
`<!-- markspec:tests -->`, …) and the `document-type` front-matter key are
equivalent in meaning. When both are present, front matter takes precedence.
Tooling warns on conflict.

Amended 2026-12-08 by #1155: `markspec:tests` has no effect and is no longer in
the language specification. The `document-type` key is not compared with the
directive or the file name: it does not make a document a listing, it overrides
nothing, and no conflict is reported. This replaces the paragraph above and the
`document-type` row of the key table.

## Consequences

### Integration with static site generators

A static site generator reads the fields it supports. MarkSpec accepts the
generator's extra keys when the project lists them in `.markspec.yaml` and keeps
their front matter blocks unchanged during formatting.

### Document-level compliance tracking becomes first-class

Work-product identifiers (ISO 26262 §6.5, DO-178C §12.2, IEC 62304 §5.8.4) have
a canonical home — `document-id` plus `external-id` plus `document-type`.
Tooling can build document-level traceability matrices (SRS ↔ SDD ↔ STP)
alongside the existing entry-level ones.

### Duplication is structurally prevented

By forbidding `title:`, `author:`, `date:` in front matter, MarkSpec keeps
single-source-of-truth semantics. Git history is authoritative for dates and
authorship; the H1 is authoritative for title; front matter is strictly for
metadata that has no Markdown-native equivalent.

### Profile authors gain a new extension point

Profiles now extend both entries (via profile-declared attributes and TYPE
vocabularies) and documents (via profile-declared front-matter keys). This
symmetrizes the extension model.

### MSL-D001 is repurposed

Old rule: "No front matter. Auto-fixed."\
New rule: "Front matter keys must be one of: core, profile, `metadata`,
allowlisted. Unknown keys are errors. Forbidden keys (`title`, `author`, `date`,
etc.) are errors with auto-fix to remove." The amendment of 2026-12-08 limits
the auto-fix to a block that `markspec fmt` rewrites.

## Open questions (deferred)

- **TOML support details** — exact normalization behavior, whether TOML is
  first-class input or conversion-only. Leaning YAML-canonical. _Closed by the
  [Amendment (2026-12-07, #1152)](#amendment-2026-12-07-1152): TOML is not
  supported._
- **Front-matter inline references** — whether `{{document.document-id}}` syntax
  resolves within front matter values, or only in body prose.
- **Document-level generated attributes** — inverse relations at document level
  (e.g., `Contained-in` from entries to their document, `Referenced-by` between
  documents).
- **Document-level `Supersedes` semantics** — whether a superseded document's
  entries are also considered superseded.
- **Summary / introduction extraction** — whether tooling should synthesize
  `description` / `summary` from the first body paragraph at build time (for SSG
  consumption), without that being a front-matter field.

## Amendment (#1097)

Front-matter `labels:` now labels both the document and every authored entry in
the file. It is shorthand for the entry default `default-attributes.Labels`.
Setting both forms in one block reports `MSL-A065` and omits the file's entry
label default. The core front-matter key table gains `default-attributes:`, a
mapping from entry attribute keys to strings or lists of strings. See
[ADR-039](adr-039-default-attributes.md) for precedence and merge rules.

## Amendment (#1134)

The core front matter key table gains `render`, a mapping with an optional
`hide-attributes` list for `markspec doc build`. See
[ADR-039](adr-039-default-attributes.md#amendment-2026-12-07-1134) for
precedence and validation.

## Amendment (2026-12-07, #1152)

YAML is the only front matter syntax. The TOML parity paragraph above allowed
TOML (`+++`) front matter as input, but it was never implemented. The keys of a
`+++` block have no effect, and `markspec doc build` prints the block in the PDF
as ordinary text. `markspec fmt` leaves the block unchanged.

Alternative considered: parse TOML front matter and convert it to YAML in
`markspec fmt`. Rejected, because it adds a second syntax for the same metadata,
with its own parsing and conversion rules to maintain.

## Amendment (2026-12-08, #1161)

The closing delimiter is a line containing only `---` and optional trailing
spaces or tabs. Parsing and PDF rendering use the same boundary.

`markspec fmt` keeps the original block byte for byte when the YAML is invalid
or a non-empty block is not a mapping, when `metadata:` is not a mapping, or
when the block contains an unknown key, the retired `status:` key, or a YAML
comment. Existing preservation for invalid core values also applies. The
formatter removes forbidden keys only when it rewrites the block. It still
formats the Markdown body and emits the existing diagnostics. A preserved block
keeps its own line endings, whatever `end_of_line` says, and does not cause
format drift on its own.

## Amendment (2026-12-08, #1161, extra front matter keys)

A file accepts the extra key names from its owning project's
`frontMatter.allowedKeys` list in `.markspec.yaml` and from
`profile.documents.frontMatter` across the effective profile chain. The project
list defaults to empty. An invalid mapping or list, a null value, or an unknown
nested setting produces `MARKSPEC-YAML-003`.

MarkSpec parses extra values as YAML and performs no type or required-key checks
on them. Forbidden keys still produce `MSL-D001`, and the retired `status:` key
still produces `MSL-D002`, even if either source declares them.

When a block contains an accepted extra key, `markspec fmt` keeps the whole
block byte for byte. This preserves values such as `1.10`, which could change to
`1.1` in a YAML round trip (the #1165 amendment replaces this reason). Canonical
ordering applies only when the formatter rewrites the block.

## Amendment (2026-12-08, #1165)

When `markspec fmt` rewrites front matter, it splits the source into segments
that start at top-level keys and end at the next top-level key or the closing
delimiter. It drops forbidden segments and copies the others in canonical order.
Core keys come first, followed by `metadata:`. A block with an accepted extra
key is still kept as a whole, because extra keys belong to other tools. The
round-trip reason in the #1161 amendment no longer applies.

Each retained segment keeps its authored text, including value style, quotes,
and indentation. A rewrite applies the file's output line ending and normalizes
the delimiters and the blank line after the block. YAML text in an already
ordered block stays as written if no keys are removed. Removing all keys
produces an empty front-matter block.

The formatter confirms the segment keys match the parsed top-level keys and
compares the parsed rewrite with the original mapping after excluding forbidden
keys. If a safe split or rewrite cannot be verified, the full block is preserved
as described in the first #1161 amendment. The parser retains its existing
interpretation of values. For example, `document-id: 0123` stays as written and
MarkSpec reads its value as the number `83`.
