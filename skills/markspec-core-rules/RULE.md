---
schema: 1
name: markspec-core-rules
description: Always-on MarkSpec authoring invariants for any project using MarkSpec entry blocks
---

## Id integrity

Never hand-write an `Id:` value or forge a ULID. The `Id:` trailer attribute is
stamped automatically by `markspec fmt` and `markspec insert`. A hand-written
ULID is unsafe: a malformed one fails validation (`MSL-R004`), and a well-formed
one passes validation but was not minted by the tool, so it can duplicate
another entry's `Id:` (`MSL-R005`) without any warning at write time.

**Never do this:**

```markdown
Id: 01HANDWRITTENULID000000000
```

**Do this instead:** leave `Id:` absent; run `markspec fmt <file>` to stamp it.

## Format before commit

Run `markspec fmt <file>` before committing any Markdown file that contains
MarkSpec entry blocks, then `markspec check <file>` to verify it. The formatter:

- stamps missing `Id:` ULIDs
- normalises trailer indentation to 6 spaces
- reorders trailer lines into the canonical order
- writes `Labels: A, B` as one `Labels:` line per value (also an `external-id`
  attribute such as `External-id:`)
- formats the surrounding Markdown (wrap at 80, tables, lists — ADR-029)

`markspec check <file>` is structural only. It does not resolve links against
the profile (`MSL-L006`), report format drift (`MSL-F010`), report targets
missing from declared upstreams (`MSL-T014`), or run the prose lint. It does
check trace target types (`MSL-R083`) when the target is in the same file. Run a
bare `markspec check` for the rest before a pull request.

Committing unformatted files causes the pre-commit hook to fail and creates
noisy format-only diff commits.

## Prose quality

Every requirement body must satisfy all of the following. Violating any one
makes the requirement unverifiable and untraceable.

- **Single responsibility** — one entry expresses one requirement. Never join
  two requirements with "and", "as well as", or a semicolon.
- **Active voice** — "The system shall compute X", not "X shall be computed by
  the system".
- **Measurable** — include units, thresholds, and tolerances. "within 200 ms",
  "less than 12 kN", "≥ 99.9 %". Bare adjectives ("fast", "reliable",
  "user-friendly") are forbidden.
- **Unambiguous** — no pronoun references ("it", "this"), no undefined
  abbreviations, no vague quantifiers ("several", "appropriate", "sufficient").
- **Independently verifiable** — a tester must be able to pass or fail the
  requirement without consulting the author.
