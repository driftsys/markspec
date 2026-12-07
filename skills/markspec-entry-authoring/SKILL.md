---
schema: 1
name: markspec-entry-authoring
description: |
  Use when writing, editing, or reviewing a MarkSpec entry block — the `- [TYPE_NNNN] Title` list-item format, body prose, and trailer attributes (Id, Type, Satisfies, Labels, Verifies, and other trace keys).
---

## Overview

A MarkSpec entry block is a Markdown list item with a structured header, body
prose, and an indented trailer section. Two shapes exist:

- **Authored** — has an `Id:` trailer holding a ULID; the system owns this block
  and stamps its ID. An Authored entry with no `Id:` gets `MSL-R003`; run
  `markspec fmt` to stamp it. If an `Id:` line exists but is duplicated,
  unreadable or misplaced, fix that line by hand first (see
  `markspec-diagnostics`).
- **Reference** — a pointer to an external requirement. Its `Id:` is a URI
  (`https://…` or `urn:…`) and its display ID is a slug such as `ext-spec-4.2`.
  An entry with no `Id:` is never a Reference entry.

## Discover the active profile first

Type prefixes, display-ID widths, valid `Type:` values, and which trailer
attributes and trace relations are allowed are defined by the project's **active
profile** — not by MarkSpec core. The active profile is often a **child
profile** that `extends:` one or more parents (e.g.
`child-profile → parent-profile`, on top of the built-in default profile), so it
may add, rename, or constrain the vocabulary beyond the core baseline shown
below.

**Never assume a default vocabulary. Read the active profile before authoring.**
Prefer the MCP surfaces — they return the _resolved_ chain, not raw YAML:

| Need                                                                 | MCP                                | CLI fallback                              |
| -------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------- |
| Active profile + inherited chain + every declared type/attr/relation | read resource `markspec://profile` | `markspec profile show`                   |
| One element's detail (a type's prefix, a relation's targets)         | `profile_describe` tool            | `markspec profile describe <kind> <name>` |

The `markspec://profile` overview names the **Active** profile and what it
**Inherits**, then lists every declared entry type, attribute, relation, label
concern, and convention — the authoritative answer to "what can I write in this
project". `kind` is one of `type`, `attribute`, `relation`, `label`,
`convention`.

## Block anatomy

```markdown
- [TYPE_NNNN] Title text

  Body prose — one or more paragraphs. Plain Markdown is allowed.

      Id: 01JEMX9GZXYZ0000000000000A
      Type: requirement
      Satisfies: STK_0001
      Labels: ASIL-B, safety-critical
```

| Part            | Rule                                                                                                                                                  |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `- [TYPE_NNNN]` | Hyphen + space + display ID in brackets. The ID follows the type's `display-id-pattern` in the active profile (for example `SWE_0012` or `REQ-0001`). |
| Title           | Free text on the same line, after the closing `]`.                                                                                                    |
| Body            | Indented 2 spaces. One blank line above and below separates it from header/trailer.                                                                   |
| Trailer         | Indented **6 spaces** exactly. Each attribute on its own line: `Key: value`.                                                                          |

## Display ID conventions

- Prefix comes from the active profile's type declaration (e.g. `STK_`, `SWE_`).
- Numbers are zero-padded to a fixed width set by the profile (typically 4
  digits).
- Use `markspec next-id <type> <files...>` to read the next safe number (add
  `--scope <value>` when the pattern has a `{scope}` placeholder).
- Use `markspec insert <type> <file>` to scaffold a full block with a valid ID
  (same `--scope` rule). It writes `Id:` and adds `Type: <type>` only when the
  active profile cannot infer the requested type from the display ID. Add the
  relations the entry needs.
- `insert`, `next-id` and `create` resolve the project of the input paths like
  `check` does. The nearest `project.yaml` takes precedence over a
  `.markspec.yaml` in a subfolder. Unowned paths fall back to the `project.yaml`
  found from the working directory and fail with `no project.yaml found` if it
  is missing. Pass paths of one project to `next-id` or `create`. Type names are
  case-sensitive. When the profile does not declare `<type>`, the command fails
  with `type '<type>' is not declared by the active profile`.
- **Never invent a ULID by hand.** Leave `Id:` absent and run
  `markspec fmt <file>` to stamp it.

## Core trailer attributes

| Attribute         | Cardinality | Purpose                                                                                                                                                                                         |
| ----------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Id:`             | exactly 1   | ULID on an Authored entry (stamped by `markspec fmt`); URI on a Reference entry.                                                                                                                |
| `Type:`           | 0–1         | Declared type name from the active profile, such as `requirement` if the profile declares it. A core name such as `Requirement` gives `MSL-T001`.                                               |
| `Satisfies:`      | 0–N         | Upstream display IDs this entry satisfies (one per line; `ID [Scenario]` locator allowed).                                                                                                      |
| `Derived-from:`   | 0–N         | Source entries for derived requirements (free-text locator allowed).                                                                                                                            |
| `References:`     | 0–N         | Citation of a Reference entry (a URI `Id:`); citing an Authored entry gives `MSL-R085`. It creates a link in the graph. One citation per line; a CSV value gives `MSL-A011`.                    |
| `Verifies:`       | 0–N         | On a test entry: the Requirement or Contract it verifies (`ID [Scenario]` locator allowed). Never `Verified-by:`.                                                                               |
| `Tests:`          | 0–N         | On a test entry: the Component, Unit, or Contract it tests.                                                                                                                                     |
| `Allocated-to:`   | 0–N         | The Component that a requirement is allocated to.                                                                                                                                               |
| `Realizes:`       | 0–N         | The specification entry that an element realizes.                                                                                                                                               |
| `Depends-on:`     | 0–N         | The Component or Unit that this entry depends on.                                                                                                                                               |
| `Part-of:`        | 0–N         | The Component that contains this entry.                                                                                                                                                         |
| `Provides:`       | 0–N         | The Contract that this entry provides.                                                                                                                                                          |
| `Requires:`       | 0–N         | The Contract that this entry requires.                                                                                                                                                          |
| `Generated-from:` | 0–N         | The entry that this entry is generated from.                                                                                                                                                    |
| `Supersedes:`     | 0–1         | The entry that this entry replaces.                                                                                                                                                             |
| `Caused-by:`      | 0–N         | On a Record or Risk: the entries that cause it. Not a core attribute: a profile must declare it, or `check` gives `MSL-A005`.                                                                   |
| `Mitigated-by:`   | 0–N         | On a Risk: the Specification entries that mitigate it.                                                                                                                                          |
| `Affects:`        | 0–N         | On a Record: the Component, Unit, or Contract that it affects.                                                                                                                                  |
| `External-id:`    | 0–N         | Identifier in another system, such as `jira:ABC-12`. `markspec fmt` writes `External-id: A, B` as one line per value.                                                                           |
| `Source:`         | 0–1         | File path (with an optional `:line` suffix) or URI of the source of this entry.                                                                                                                 |
| `Discipline:`     | 0–1         | Author-asserted discipline, such as `software` or `hardware`; it overrides the derived discipline.                                                                                              |
| `Deprecated:`     | 0–1         | Quoted reason that this entry is retired.                                                                                                                                                       |
| `Labels:`         | 0–N         | Tags for ASIL level, domain, or review state. Free-form unless the profile declares a label vocabulary. `MSL-A063` warns about labels absent from it. `markspec fmt` writes one label per line. |

This is the core baseline. A child profile may declare additional attributes and
trace relations — discover them via `markspec://profile` (see _Discover the
active profile first_ above).

Multi-value attributes repeat the key on separate lines, one value per line:

```markdown
Satisfies: STK_0001
Satisfies: STK_0007
```

`markspec fmt` splits only `Labels: A, B` and `External-id: A, B`. It does not
split a comma-joined `Satisfies:` or `References:` line, so write one line per
value yourself.

## Authored vs Reference

**Authored** — has `Id:`:

```markdown
- [SWE_0012] Debounce raw sensor inputs

  The software shall debounce each sensor channel with a 5 ms sliding window.

      Id: 01JEMX9GZXYZ0000000000000A
      Type: requirement
      Satisfies: SYS_0004
      Labels: ASIL-B
```

**Reference** — URI `Id:` and a slug display ID (external or upstream
specification):

```markdown
- [ext-spec-4.2] Customer specification section 4.2

  Braking distance limits, as stated by the customer.

      Id: https://example.com/spec#4.2
```

An Authored entry cites it with `References: ext-spec-4.2`.

## Common mistakes

| Mistake                                  | Fix                                                                        |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| Hand-stamping `Id:`                      | Remove it; run `markspec fmt`                                              |
| Entry with no `Id:`                      | `MSL-R003`; run `markspec fmt` to stamp it                                 |
| `Type: Requirement` (a core name)        | `MSL-T001`; use a type name that the profile declares                      |
| Wrong indent on trailers                 | Must be 6 spaces — not 4, not a tab                                        |
| Compound requirement ("and…")            | Split into two separate entries                                            |
| Bare adjective body ("fast", "reliable") | Add units and thresholds                                                   |
| Displaying `${ULID}` literally           | You copied an unformatted scaffold — run `markspec fmt`                    |
| Assuming core types/attributes apply     | Read the active profile (`markspec://profile`) — it may be a child profile |
