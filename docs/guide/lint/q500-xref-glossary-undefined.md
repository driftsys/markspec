# xref-glossary-undefined · MSL-Q500

Group: xref Severity: warning (profiles may promote to error) Source: GtWR v4 R4
(Defined Terms) + R37 (Acronyms); ISO 29148 §9.5

## What it flags

A capitalized domain term in normative prose that resolves to no glossary
`Definition`, no in-entry `DefinitionList` term, and no `$Identifier` registry
entry. "If you Capitalize It, it's defined."

Detects both single PascalCase tokens (`BrakeController`) and multi-word phrases
of adjacent Capitalized tokens (`Brake Controller Unit`), with up to 2 lowercase
connectors (`of` | `the` | `and`) per ADR-021 Decision 2.

The words of a phrase can be separated by whitespace, hyphens, slashes, the
emphasis markers `*` and `_`, and numbers, so `Brake-By-Wire Unit`,
`Input/Output Controller` and `ISO 26262 Process` are each one phrase. Any other
character ends the phrase: a comma, a semicolon, a colon, a bracket, `§`, or a
full stop. A point followed by a digit, as in `V2.0 Protocol`, does not end it.
In `the Display Driver. Its deadline`, the rule reads `Display Driver` and stops
at the full stop. Inline code and link syntax, brackets included, are not read
and count as whitespace, so a link joins the words on each side of it. The
reported phrase is the text from its first word to its last, with emphasis
markers kept (`Brake* Valve`) and inline code and link syntax replaced by
spaces.

A display ID of the form `[A-Z]{2,}_[A-Z0-9_]+`, such as `SRS_BRK_0001`, is a
reference, not a term: the rule never reports it, also inside emphasis
(`_SRS_BRK_0001_`), and a phrase does not continue across it. A display ID with
another shape, such as `REQ-001`, is still read as words, and a phrase can
continue across its hyphen and digits (#1177).

The rule never flags a modal keyword (`shall`, `should`, `may`, `must`, `will`)
and the word `not`, or an EARS keyword (`when`, `while`, `where`, `unless`,
`if`, `then`). This holds in any casing, so `SHALL` under
`modal-keywords.casing: rfc8174` is not reported, and a keyword is not joined to
a neighbouring term. An acronym spelled like a keyword, such as `IF`, is also
skipped.

The exception is a glossary term that contains a keyword. The rule reads a
capitalized phrase across a keyword that is in Title case or all caps, and
checks the leading parts of that phrase, longest first. When a leading part that
holds the keyword is a defined term, such as `May Day Protocol` or
`NOT READY STATE`, nothing in that part is reported. This also holds at the
start of a sentence: `May Day Protocol applies here.` reports nothing. The words
after the term are checked as usual: with `not-ready-state` defined,
`the Not Ready State Machine now.` reports only `Machine`. When no leading part
is a defined term, the keyword splits the phrase: with no glossary entry,
`the May Day Protocol` reports `Day Protocol`.

## Why it matters

Capitalization in requirement prose signals a defined term. An undefined
capitalized term either (a) hides an implicit assumption the author has about
the system's vocabulary or (b) is a typo. Either way it is the single
highest-leverage rule for requirement quality in the catalog.

## Trigger

```text
The BrakeController shall apply pressure within 200 ms.
```

When `BrakeController` is not defined anywhere reachable.

## Fix

Define it in the project glossary, or inline.

A glossary is a Markdown file named `glossary.md`, or a Markdown file that holds
the `<!-- markspec:glossary -->` directive. The plain text of each H3 heading in
it defines a term; emphasis and links inside the heading are not read. A
parenthetical acronym in the heading also defines the acronym:
`### Automotive Safety Integrity Level (ASIL)` defines both. Bare
`markspec lint` and bare `markspec check` read every glossary file of the
project. With explicit arguments, `markspec lint` reads only the glossary files
among the files those arguments select (a directory selects the files below it),
so name the glossary too: `markspec lint requirements.md glossary.md`. A
glossary that the active profile delivers with `corpus: true` always applies to
the project that uses the profile.

An inline definition:

```markdown
- [STK_BRK_0001] Emergency response

  Brake Controller
  : the ECU responsible for actuating the brake system

  The Brake Controller shall apply pressure within 200 ms.

      Id: …
```

## Configuration

- `prose.lexicons.capitalized-allow` — a list of capitalized words that the rule
  accepts without a definition. The rule uses the core baseline list (calendar
  and geography words) plus the lists of every profile in the chain. Use it for
  words that are not project terms, such as product names (`Android`) or
  document words (`Appendix`); define project terms in the glossary. Each item
  is one word, and matching is case-sensitive. The rule does not report a
  capitalized phrase when every capitalized word of the phrase is in the list:
  with `Android` listed, `Android` is not reported, but `Android Gateway` is.
- `prose.severities.xref-glossary-undefined` — promote to error if you want
  compliance gating.
- `prose.weights.xref-glossary-undefined` — default 3.

## Related

- `MSL-M050`, `MSL-M051` — `$Identifier` resolution (core, deferred per ADR-021
  Decision 1).
- listing-directives §4.2 — glossary structure & slug derivation.
- [ADR-021](../../architecture/adr-021-prose-analysis-flagship-build.md) — build
  decisions for the flagship.
