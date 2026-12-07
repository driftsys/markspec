---
schema: 1
name: markspec-diagnostics
description: |
  Use when `markspec check` output contains MSL- codes — covers the diagnostic families (P0xx parse, I0xx and R0xx identity, M0xx modal, A0xx attribute, T0xx type, L0xx link, F0xx formatter drift, B0xx body, C0xx caption, Q prose lint), severity levels, and common fixes.
---

## Overview

Every MarkSpec diagnostic has the form `severity[MSL-Xnnn]: file:line message`.
The code family (`X`) identifies the rule category. Run a bare `markspec check`
(no file argument) for the full set; `markspec check <file>` is structural only
and skips the project-wide rules (link resolution against the profile, format
drift, prose lint, `MSL-T014`). `MSL-R083` is reported when the trace target is
in the checked file. Fix errors first; warnings are style or convention
violations that don't block validation.

Several fixes below say "check the profile's declared types/attributes". Look
these up with the `markspec://profile` MCP resource, the `profile_describe`
tool, or `markspec profile show` / `markspec profile describe <kind> <name>` —
the active profile may be a child profile that extends parents, so its
vocabulary differs from MarkSpec core. See `markspec-entry-authoring`.

## Severity

| Severity  | Exit code | Meaning                                        |
| --------- | --------- | ---------------------------------------------- |
| `error`   | 1         | Must fix before commit or CI passes            |
| `warning` | 2         | Should fix; passes CI unless `--strict` is set |
| `info`    | 0         | Informational; safe to leave                   |

## Code families

Only codes that the CLI emits are listed. Some conditions raise two codes at
once (a legacy code and its newer pair); fix the cause once and both clear.

### P0xx — Parse

Emitted while reading the Markdown AST. The entry block could not be
interpreted.

| Code     | Message pattern                                                                                           | Fix                                                                                        |
| -------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| MSL-P002 | Title line has no title text after `]`                                                                    | Write the title after the closing bracket: `- [TYPE_NNNN] Title`                           |
| MSL-P010 | Entry title is empty after trimming                                                                       | Add a non-empty title after `]`                                                            |
| MSL-P020 | An `Id:` or trace-relation line is not in the final trailer block (error), or is read as body text (warn) | Move the lines into the indented trailer block at the end of the entry, after a blank line |
| MSL-P021 | Trailer line is not `Key: Value`: a continuation line, an empty `Key:`, or a value on the next line       | Put each attribute on one line as `Key: value`; remove an empty `Key:` line                |
| MSL-P022 | Trailer key has characters outside `[A-Za-z][A-Za-z0-9-]*`, such as a space or an underscore              | Rename the key, for example `Derived from` → `Derived-from`                                |
| MSL-P023 | Trailer block is not indented (git style), Markdown only; not for legacy trailing `\`                     | Run `markspec fmt` to indent it to the canonical 6-space form                              |
| MSL-P024 | A list item nested in an entry is entry-shaped; nested entries are not supported                          | Move the nested item to the top level as its own entry                                     |
| MSL-P025 | Content after the trailer: an `Id:` block is followed by another block, Markdown only                     | Move the content above the trailer; `fmt` leaves the entry unchanged                       |

MSL-P020 has three cases. The error: an `Id:` or trace line has other content
after it. The first warning: a trace line sits in a trailing run of `Key: value`
lines that is not accepted as a trailer (no blank line above it), so it creates
no link. The second warning: the `Id:` trailer sits directly under prose with no
blank line above it.

A trailer written as a paragraph with a trailing `\` on each line is the legacy
form. It gives `MSL-DEPRECATED-ATTR-001`; `markspec fmt` converts it.

### I0xx and R0xx — Identity

Emitted during identity validation (presence, format, uniqueness). The first
four conditions below raise a pair: the `R` code and the `I` code. The other
rows raise the codes shown.

| Code                | Message pattern                                                                                   | Fix                                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MSL-R003 + MSL-I003 | Authored entry has no `Id:`                                                                       | Run `markspec fmt`; it stamps the `Id:` when none is present. For a misplaced `Id:`, content after the trailer (`MSL-P025`) or a duplicate `Id:` line, fix the trailer by hand first |
| MSL-R004 + MSL-I001 | `Id:` value is neither a bare ULID nor a URI (wrong length, lowercase, or the letters I, L, O, U) | Delete the value and run `markspec fmt`; a Reference entry takes a URI such as `https://…` or `urn:…`                                                                                |
| MSL-R005 + MSL-I007 | The same `Id:` value appears on two entries                                                       | Delete the copied `Id:` from one entry and run `markspec fmt`                                                                                                                        |
| MSL-R006 + MSL-I008 | Two entries share one display ID (the `I008` warning says references resolve by `Id:`)            | Renumber one entry; use `markspec next-id <type> <paths>` for the next free number                                                                                                   |
| MSL-I009            | Trailer line reads as `Id:` but is spelled `id:` or `Id :` (in a `.feature` header also `# ID:`)  | Correct the key to `Id:` by hand; `markspec fmt` stamps no `Id:` on this entry                                                                                                       |
| MSL-R010 + MSL-A005 | Unknown attribute key (`R010` core check, `A005` when a profile is loaded)                        | Remove or correct the key; check the profile's declared attributes                                                                                                                   |
| MSL-R014            | Display ID or `Id:` collides with an entry of a read-only corpus (profile-delivered or upstream)  | Rename the project entry that reuses the ID                                                                                                                                          |
| MSL-R083            | Trace target has a type that the relation does not accept                                         | Point the relation at an entry of an accepted type, or use a relation that fits the target                                                                                           |
| MSL-R085            | `References:` target is an Authored entry; `References:` must cite a Reference entry (warning)    | Cite a Reference entry (URI `Id:`), or use a trace relation such as `Satisfies:`                                                                                                     |

### M0xx — Modal language

Emitted when modal keyword usage differs from the profile's convention. By
default the keywords `shall`, `should`, `may` and `must` are lowercase; the
profile's `modal-keywords.casing` changes that.

| Code     | Message pattern                                              | Fix                                                                                                                                                                                                         |
| -------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MSL-M060 | Uppercase modal keyword (default casing only)                | Lowercase the keyword: `SHALL` → `shall`; `markspec fmt` does it                                                                                                                                            |
| MSL-M061 | Requirement entry has no modal keyword (info)                | Add `shall`, `should`, `may` or `must` to make the obligation explicit                                                                                                                                      |
| MSL-M062 | Lowercase modal keyword (only under `casing: rfc8174`, info) | Write the keyword in uppercase: `shall` → `SHALL`. `markspec fmt` does this for `shall` and `must` only; for `may`, `should` or `will`, uppercase the word if it is normative, or leave it as plain English |

### A0xx — Attribute

Emitted for trailer attribute and default declaration violations.

| Code     | Message pattern                                                  | Fix                                                                                                                                             |
| -------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| MSL-A001 | Attribute that the profile requires is missing                   | Add the attribute to the entry                                                                                                                  |
| MSL-A004 | Attribute value does not match the profile's declared value type | Correct the value to the declared type                                                                                                          |
| MSL-A011 | `References:` written in CSV form                                | Rewrite `References: A, B` as one `References:` line per citation                                                                               |
| MSL-A012 | Repeatable attribute with empty value                            | Remove the empty trailer line                                                                                                                   |
| MSL-A013 | Single-cardinality attribute repeated, such as `Type:`           | Keep the first occurrence; delete duplicates                                                                                                    |
| MSL-A030 | Generated attribute written by hand, such as `Verified-by:`      | Delete the line; MarkSpec generates the inverse link. Write `Verifies:` on the test                                                             |
| MSL-A060 | Forbidden default                                                | Remove the default. `Id`, `Type`, `Discipline-frozen`, generated attributes and trace relations other than `Allocated-to` cannot have defaults. |
| MSL-A061 | Undeclared default attribute                                     | Correct the key or declare the attribute in the profile.                                                                                        |
| MSL-A062 | Invalid default value                                            | Check the value type, allowed values, maximum cardinality and discipline kind. Remove any allocation locator.                                   |
| MSL-A063 | Entry or default label absent from vocabulary (warning)          | Use a label from the merged vocabulary or declare the intended label.                                                                           |
| MSL-A064 | No applicable type for the default (warning)                     | Check the profile's attribute scope or allocation rules. Remove an unused default.                                                              |
| MSL-A065 | Both front-matter label forms are set                            | Keep only `labels:` or `default-attributes.Labels` in the front matter.                                                                         |

### Profile defaults

| Code                | Message pattern                   | Fix                                                                                                                                                                |
| ------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PROFILE-DEFAULT-001 | Invalid profile attribute default | Check whether the attribute permits a default, then check the default's shape, value type, allowed values and maximum cardinality at load and after profile merge. |

`MSL-A005` (unknown attribute) is listed with `MSL-R010` above. `fmt` splits a
comma-separated `Labels:` or `External-id:` value into one line per value; it
does not split `Satisfies:` or `References:`.

### T0xx — Type and trace targets

Emitted for `Type:` values, inferred types, and trace-relation targets.

| Code     | Message pattern                                                                                   | Fix                                                                          |
| -------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| MSL-T001 | `Type:` names a type that no profile declares (a core name such as `Requirement` gives only this) | Use a type name that the active profile declares                             |
| MSL-T003 | Entry has no `Type:` and its display ID matches no profile `display-id-pattern` (error)           | Declare `Type:`, or give the entry an ID that matches a profile pattern      |
| MSL-T005 | `References:` target does not resolve to an entry                                                 | Correct the display ID, or add the reference entry                           |
| MSL-T013 | Link target is marked `DRAFT` (info) or is retired (warning)                                      | Point the link at an active entry, or accept the info                        |
| MSL-T014 | Trace target resolves in neither the project nor a declared upstream (warning)                    | Correct the ID, or lock the upstream that holds the target (`markspec lock`) |
| MSL-T020 | Unknown `Type:` value (a typo gives T020 and T001)                                                | Check the profile's declared types; the validator suggests the closest match |
| MSL-T021 | Core type inferred from the display ID, a URI scheme or an attribute (warning)                    | Declare `Type:` explicitly                                                   |
| MSL-T022 | Attribute is core-known but not valid on the entry's resolved type (warning)                      | Remove the attribute or change the type                                      |
| MSL-T024 | Entry has a type-specific attribute but its type cannot be resolved (warning)                     | Declare `Type:` or load a profile that classifies the entry                  |

When `Type:` is absent, the profile classifies the entry from its display-ID
pattern. A missing `Type:` is reported (`MSL-T003`) only when the display ID
matches no pattern of the profile.

### L0xx — Link

Emitted for trace-relation values, their locators, and the lockfile.

| Code     | Message pattern                                            | Fix                                                                                      |
| -------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| MSL-L006 | Link target does not resolve                               | Correct the display ID of the target                                                     |
| MSL-L007 | Locator matches no scenario                                | Use the exact scenario name of the target, or remove the `[…]` locator                   |
| MSL-L008 | Relation does not accept a locator                         | Remove the `[…]` locator; only References, Derived-from, Satisfies and Verifies take one |
| MSL-L009 | `[` with no closing `]`                                    | Add the closing `]`                                                                      |
| MSL-L212 | Traceability edges differ from the hash in `markspec.lock` | Run `markspec lock` to refresh the lockfile                                              |

`MSL-L006` fires only for a relation that the entry's profile type declares
under `traceability:`, and only for a bare `markspec check` (not
`check <file>`). With no profile, or no `traceability:` rule, a dangling target
gives no `L006`.

### F0xx — Formatter drift

Emitted by a bare `markspec check` (project-wide) and by `markspec fmt`.

| Code     | Message pattern                                                                                | Fix                                                                       |
| -------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| MSL-F010 | File differs from `markspec fmt` output (error)                                                | Run `markspec fmt`                                                        |
| MSL-F011 | Trace value is a ULID or stale display ID that `fmt` would rewrite to the current display ID   | Run `markspec fmt`                                                        |
| MSL-F012 | The prose formatter output was rejected; the text was kept as it was (info)                    | No action needed; simplify the Markdown if the drift matters              |
| MSL-F013 | Tab-separated entry marker cannot be normalised; entry kept unchanged (warning)                | Replace the tab after `-` with one space by hand                          |
| MSL-F014 | A line shaped like `Id:` appears in the title continuation or body; no `Id:` stamped (warning) | Move the line into the trailer, or reword it so it does not read as `Id:` |

### B0xx — Body

Emitted for body-text content violations.

| Code     | Message pattern                                                 | Fix                                                                               |
| -------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| MSL-B044 | Body holds a Gherkin block and also an acceptance-criteria list | Keep one form: the Gherkin scenarios or the list                                  |
| MSL-B060 | Duplicate scenario name                                         | Rename one scenario so every scenario name in the entry is unique                 |
| MSL-B061 | Scenario with no name                                           | Add a name after `Scenario:`                                                      |
| MSL-B062 | Gherkin block does not parse                                    | Fix the Gherkin syntax at the reported line                                       |
| MSL-B063 | Procedure step has no expected result                           | Add a `Then` step after the last action of the step                               |
| MSL-B064 | Criteria scenario has no outcome                                | Add a `Then` step to the scenario                                                 |
| MSL-B065 | Expected result with no action                                  | Add a `When` step before the `Then` step                                          |
| MSL-B066 | Scenario starts with And or But                                 | Start the scenario with `Given`, `When` or `Then`                                 |
| MSL-B067 | Step label labels no step                                       | Place the `# Step` comment above the first line of a procedure step, or remove it |
| MSL-B068 | Gherkin block is an illustration                                | Info only: use a Requirement, Contract or Test entry to give the block a meaning  |
| MSL-B069 | `# [ID]` header in a `.feature` file is not above a node        | Place the header directly above a `Feature`, `Rule` or `Scenario`                 |

### C0xx — Caption

Emitted for figure/table caption convention violations.

| Code     | Message pattern  | Fix                                                                                                      |
| -------- | ---------------- | -------------------------------------------------------------------------------------------------------- |
| MSL-C072 | Caption position | Move the caption above or below the figure/table as the project's `caption-conventions` setting requires |

### Q — Prose lint

`markspec check` (bare) runs the prose lint as advisory findings, and
`markspec lint` runs it alone. Each message names its rule. The families include
Q1xx (EARS: Q100 no pattern, Q101 missing actor, Q102 negative response, Q103
stacked preconditions, Q104 malformed attempt), Q3xx (INCOSE rules such as
active voice and ranges of values), Q4xx (structure such as title and body
length), Q5xx (flagship rules such as an undefined glossary term), Q2xx (modal
keyword sentence structure) and Q9xx (problems in a `Markspec-disable:`
attribute). Most are `info`; some are `warning`. Fix the wording the message
names. See `markspec-ears` for the EARS rules.

## Reading the output

```text
error[MSL-R006]: docs/requirements.md:42 duplicate display ID 'SWE_0007' (also at docs/requirements.md:12)
warning[MSL-M060]: docs/requirements.md:17 modal keyword 'SHALL' should be lowercase
```

Column numbers are 1-based. The `markspec check --format json` flag emits
machine-readable output for programmatic consumption.

## Fixing in bulk

```bash
markspec check docs/ --format json | jq '.[] | select(.code == "MSL-M060")'
```

The LSP server surfaces all diagnostics as editor squiggles and offers quick-fix
code actions for MSL-M060, MSL-A030, MSL-T020, MSL-A013, MSL-A011, MSL-A012,
MSL-P021 (empty `Key:` line) and MSL-P023.
