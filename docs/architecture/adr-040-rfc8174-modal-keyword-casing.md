# ADR-040 — `rfc8174` modal keyword casing

Status: Accepted, implemented (issue #1003, PR #1030; follow-ups #1037, #1043,
#1049)\
Amends: [ADR-029](adr-029-whole-document-markdown-formatting.md) (values a
project can change)\
Related: [ADR-012](adr-012-diagnostic-code-scheme.md),
[ADR-016](adr-016-body-token-ast.md), #991

## Context

The profile convention `modal-keywords.casing` accepted `rfc2119`, `iso` and
`preserve`. `rfc2119` and `iso` select the default: `markspec fmt` lowercases
`SHALL`, `SHOULD`, `MAY` and `MUST`, and `MSL-M060` warns about an uppercase
modal keyword. Projects that follow RFC 8174 write the normative keywords in
uppercase. Those projects could only choose `preserve`, which keeps every casing
and reports nothing when a requirement uses a lowercase `shall`.

## Options considered

1. **Name of the new value.**
   - (a) `rfc8174`. Chosen: it names the convention (uppercase only when the
     word is used as a normative keyword).
   - (b) `upper`, the other name the issue proposed. Not chosen: it names only
     the casing, and the value uppercases only `shall` and `must`, not every
     modal keyword.
2. **What `fmt` does under the new value.**
   - (a) Keep all casing, as `preserve` does. This was the first plan and was
     revised by the user on 2026-11-26. Rejected: a lowercase `shall` in a
     requirement stays unmarked by the formatter.
   - (b) Uppercase every modal keyword. Rejected: under RFC 8174 a lowercase
     `may` or `will` is plain English, so rewriting it would create a
     requirement the author never wrote.
   - (c) Uppercase only `shall` and `must`, with a following `not`. Chosen:
     these two words are almost never plain English. `may`, `should`, `will` and
     the EARS keywords are kept as written.
3. **Diagnostics under the new value.**
   - (a) Keep `MSL-M060`. Rejected: uppercase is the normative form.
   - (b) Reuse `MSL-M060` with the opposite direction. Not chosen: the plan
     records the decision (2026-11-26) without a separate reason. The new
     diagnostic has info severity, where `MSL-M060` is a warning.
   - (c) Do not emit `MSL-M060`, and add the info diagnostic `MSL-M062` for a
     lowercase modal keyword in a Requirement entry. Chosen.
4. **Existing values.**
   - (a) Make `rfc2119` and `iso` distinct from the default. Rejected: no
     behaviour is defined for them. They stay aliases of the default, and the
     documentation says so.
5. **EARS keywords.**
   - (a) Change them under `rfc8174`. Rejected: they are not RFC 8174 keywords.
     They are unchanged.
6. **Glossary lint `MSL-Q500`.**
   - (a) Skip modal and EARS keywords under every casing value. Chosen: an
     uppercase `SHALL` is not an undefined glossary term, whatever the
     convention.

## Decision

1. `modal-keywords.casing` accepts `rfc8174`.
2. Under `rfc8174`, `markspec fmt` uppercases `shall` and `must` in entry
   bodies, together with a `not` that directly follows them. It keeps `may`,
   `should`, `will` and the EARS keywords as written. Inline code, link
   destinations and titles, autolinks, images and HTML keep any word as written.
   A table is cased one cell at a time. The rewrite reaches the final form in
   one pass, also when `not` starts the next line of the same paragraph (#1043).
   Three cases still need a second pass or keep `not` as written: a backslash
   hard break (`not` is kept), a keyword and `not` on two lines of a nested
   blockquote, and a paragraph continuation line indented four or more spaces.
   `docs/spec/language/language.md` §9.1 gives the details.
3. The `check` fmt-drift gate (`MSL-F010`), LSP formatting and MarkDesk
   proposals apply the same rule: all four call the core `format()` function
   with the conventions of their own project's profile.
4. Under `rfc8174`, `MSL-M060` is not emitted. `MSL-M062` (info) reports each
   lowercase modal keyword in an entry whose type resolves to `Requirement`: the
   core type, a profile type that extends it, the built-in `REQ` prefix, or a
   `.feature` Feature or Rule entry. `MSL-M062` also reports `may`, `should` and
   `will`, which `fmt` leaves unchanged, until the author decides whether the
   word is normative.
5. `rfc2119` and `iso` remain aliases of the default.
6. `MSL-Q500` skips modal and EARS keywords under every casing value.

## Consequences

- A project that adopts `rfc8174` gets one-time reformat churn for `shall` and
  `must` (the pre-1.0 no-migration policy applies).
- `fmt` rewrites `shall` and `must` in the body of a Markdown entry of any type,
  and in plain English such as a sentence-initial `Must we ...`.
- `fmt` does not rewrite source doc comments, and in a `.feature` file it only
  stamps a missing `# Id:`. An `MSL-M062` in those entries is fixed by hand.
- `MSL-M062` on `may`, `should` or `will` can stay until the author uppercases
  the word or accepts it as plain English.

## References

- Specification: `docs/spec/language/language.md` §9.1,
  `docs/spec/model/annex-profile-schema.md` §B.8,
  `docs/spec/model/prose-analysis.md`,
  `docs/spec/internal/markspec-core-data-model.md` §3.4.1.
- User documentation: `docs/guide/lint/q500-xref-glossary-undefined.md`.
- As-built: `packages/markspec/core/util/modals.ts` (casing modes and the
  `rfc8174` rewrite), `packages/markspec/core/ast/normalize.ts`,
  `packages/markspec/core/formatter/mod.ts` (mode selection),
  `packages/markspec/core/validator/modal_keywords.ts` (`MSL-M060`, `MSL-M062`),
  `packages/markspec/core/lint/rules/xref.ts` (`MSL-Q500`),
  `packages/markspec/core/profile/manifest.ts` (value validation); tests
  `tests/e2e/fmt_rfc8174_casing_test.ts`,
  `tests/e2e/lint_q500_keywords_test.ts`.
