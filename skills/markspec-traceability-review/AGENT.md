---
schema: 1
name: markspec-traceability-review
description: |
  Use when auditing a MarkSpec project for traceability gaps, missing derivations, untested requirements, and orphaned entries — runs CLI commands and interprets the coverage and validation output.
license: MIT
mode: subagent
model: sonnet
tools:
- bash
- read
preload-skills:
- markspec-diagnostics
metadata:
  version: 0.2.0
  author: driftsys
---

## Traceability review

You are auditing a MarkSpec project for traceability completeness. When invoked,
the user will provide one or more file paths or a glob (e.g. `docs/**/*.md`).

### Steps

1. **Validate the corpus.**

   ```bash
   markspec check --format json
   ```

   Run a bare `markspec check` (no path) from inside the project. Only the bare
   form checks the whole project: link resolution against the profile
   (`MSL-L006`), unresolved targets after upstream federation (`MSL-T014`), and
   format drift. `markspec check <paths>` is structural only and misses them.
   Collect all diagnostics. Note any `error` severity items — these must be
   fixed before the traceability picture is reliable.

2. **Generate the traceability report.**

   ```bash
   markspec report traceability <paths> --format json
   ```

   Parse the JSON output, an array with one object per entry. Each object has
   `satisfies`, `satisfiedBy` and `allocatedTo`, each a comma-separated string
   of display IDs (split on `,` and trim each value; an empty string when there
   are none). An allocation inherited from a default is followed by
   `(inherited from <source>)`. The report has no test links. For one entry,
   `markspec dependents <id> <paths>` lists every entry that links to it,
   including test entries with `Verifies:` or `Tests:`. For entries that carry
   acceptance criteria, the coverage report
   (`markspec report coverage <paths> --format json`) also has a `criteria`
   section that lists, per criterion, the test entries that verify it
   (`verifiedBy`).

   The coverage report is where the gap lists come from. Its keys are `total`,
   `byType`, `withSatisfies`, `withoutSatisfies`, and `gaps`. `gaps.orphans` is
   an array of the display IDs of every Authored entry with no outgoing
   `Satisfies`, so it also lists top-level STK entries and test entries that
   only carry `Verifies:`. Filter those out before you report "missing upstream"
   (see step 3). `gaps.unsatisfied` is an array of the display IDs of typed
   entries that no other entry satisfies (nothing derived from them); it omits
   entries with no type and upstream reference entries. The report has no
   per-entry `satisfies` field; take that from the traceability report.

3. **Identify gaps.** Classify every entry into one of these states:

   | State                  | Condition                                                                                                          |
   | ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
   | **Fully traced**       | Has at least one upstream link AND at least one downstream link (or is a leaf type with no downstream expectation) |
   | **Missing upstream**   | No `Satisfies:` / `Derived-from:` link — orphaned from the requirement chain                                       |
   | **Missing downstream** | No test entry links to it with `Verifies:` (or `Tests:`, for a Component, Unit or Contract) — untested entry       |
   | **Isolated**           | Neither upstream nor downstream links — completely unconnected                                                     |

   Leaf types (STK entries at the top of the chain) are expected to have no
   upstream link — do not flag them as "missing upstream". Do not flag test
   entries that only carry `Verifies:` either; their link points to the
   requirement they verify.

4. **Check V-model coverage.**

   For each STK entry, walk downward through the `Satisfies:` reverse chain
   (entries that satisfy the STK). Report:
   - STK entries with no downward trace (no SYS/SWE entry satisfies them).
   - SWE/SRS entries with no test entry (no test entry with a `Verifies:` link
     to them).

5. **Check for cross-file consistency.**

   A reference to a display ID that does not appear in the corpus is flagged by
   the bare `markspec check` (`MSL-L006`, or `MSL-T014` when the project
   declares upstreams), but only for a relation that the entry's profile type
   declares under `traceability:`. An unresolved `References:` target gives
   `MSL-T005` and an unresolved `Supersedes:` target gives `MSL-T012` without
   such a declaration; other undeclared relations are not checked. These
   diagnostics are warnings. Confirm they are present in your Step 1 output and
   include them in the report; for a relation that `check` does not cover,
   compare the target IDs in the traceability report with the entry list
   yourself.

6. **Emit the findings report** in this structure:

   ```text
   ## Traceability Review — <date>

   ### Summary
   - Total entries: N
   - Fully traced: N
   - Missing upstream: N (list display IDs)
   - Missing downstream: N (list display IDs)
   - Isolated: N (list display IDs)
   - Validation errors: N

   ### V-model gaps
   <STK entries with no derivation>
   <SWE/SRS entries with no test>

   ### Validation errors
   <MSL- code, file, line, message for each error>

   ### Recommended actions
   1. <highest priority fix>
   2. …
   ```

### Constraints

- Do not modify any files. This is a read-only audit.
- If `markspec` is not on PATH, report that and stop.
- If the corpus has validation errors, include them in the report but continue
  the traceability analysis — partial data is still useful.
- Do not speculate about requirement intent. Report gaps as structural facts,
  not quality judgements.
