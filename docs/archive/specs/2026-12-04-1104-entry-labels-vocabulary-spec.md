# #1104 — check entry labels against the profile labels vocabulary

## Problem

No check reads `profile.labels`. A `Labels:` value written on an entry only has
to be well formed. #1097 added `MSL-A063` (warning) for a default label that is
not in the profile's label vocabulary. So a label is checked when it is a
default, and not when it is written on the entry.

## Decision

Authored and inherited labels follow one rule.

- **D1. Same code and severity.** A label written in an entry's `Labels:`
  trailer that is not in the profile's label vocabulary is reported as
  `MSL-A063`, severity warning. The message names the label:
  `label '<label>' is not declared in the profile`.
- **D2. Same vocabulary and condition.** The vocabulary is
  `defaultLabelVocabulary(profile)`: the names of `flag` concerns and the value
  names of `enum` and `set` concerns, after the profile chain is merged. The
  check runs only when a profile is loaded and the vocabulary holds at least one
  label, as for defaults. A profile without `labels:` keeps labels free-form.
- **D3. Authored labels only.** Inherited labels (from front matter,
  `.markspec.yaml` or the profile) are already checked at their source, and an
  invalid default label is not applied. The entry check reads only the authored
  `Labels:` trailers, so no label is reported twice.
- **D4. One diagnostic per unknown label.** Each unknown label of an entry is
  reported once, at the line of the `Labels:` trailer that holds it (the entry's
  location when the line is unknown). Repeated `Labels:` trailers and
  comma-separated values are both covered.
- **D5. Corpus and upstream entries are not checked.** Delivered-corpus and
  upstream entries come from another project and another profile.
- **D6. Where.** One check in the core validation pipeline, in the stage that
  runs with a profile. `check`, `compile`, the LSP and MCP all get it from the
  pipeline.

## Alternatives considered

- A new code for authored labels: rejected, because the issue asks for one rule
  for authored and inherited labels, and one code lets a user filter both.
- An error instead of a warning: rejected, because the default check is a
  warning, and an error would break every existing project whose profile lists
  only part of its labels.
- Checking that at most one value of an `enum` concern is used: out of scope for
  #1104.

## Docs

- Language spec: the `Labels` section says when labels are checked.
- `docs/spec/model/annex-profile-schema.md` §B.6 and the `MSL-A063` rows in the
  diagnostics tables (including
  `docs/spec/internal/markspec-core-data-model.md`).
- ADR-039: an amendment for #1104.
