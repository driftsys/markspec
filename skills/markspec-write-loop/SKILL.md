---
schema: 1
name: markspec-write-loop
description: |
  Use when writing new entries to a MarkSpec file — teaches the canonical `markspec insert → markspec fmt → markspec check` agent write path and explains what each step produces.
---

## Overview

The canonical agent write path for adding a new entry to a MarkSpec document is
a three-command sequence. Run each step and check its output before proceeding.

```text
markspec insert <type> <file>
markspec fmt <file>
markspec check <file>
```

Never hand-craft a full entry block and paste it. `insert` computes the correct
display ID from the current corpus; pasting a guessed ID risks a collision.

**Before you start:** the `<type>` you pass to `insert` must be a type the
project's **active profile** declares — and that profile may be a child profile
that extends parents, so do not assume core type names. Discover the valid types
with the `markspec://profile` MCP resource (or `markspec profile show`). See
`markspec-entry-authoring` § _Discover the active profile first_.

## Step 1 — Insert

```bash
markspec insert <type> <file>
```

Appends a scaffolded entry block to `<file>`. The block contains:

- the next sequential display ID for `<type>` (computed from the entries already
  in `<file>` and in the other files of its project — the files a bare
  `markspec check` of that project reads — plus any entries the profile delivers
  or a locked upstream provides),
- a generated ULID in the `Id:` trailer,
- a `Type: <type>` trailer only when the active profile cannot infer the type
  from the display ID.

When a required attribute has no value after applying defaults, `insert` lists
it on stderr, for example `insert: REQ-0001 needs required attributes: Owner`.
Add the listed trailers and write any needed relations before running `fmt` and
`check`. A required attribute still missing at `check` produces `MSL-A001`.

The file is modified in place. Only the new block is appended; existing content
is never touched.

If the type's `display-id-pattern` is numbered and has a `{scope}` placeholder
(for example `SRS_{scope}_{n:04d}`), pass `--scope <value>`:
`markspec insert <type> <file> --scope BRK`. The number is the next one in that
scope among the same entries. Without the flag, `insert` exits 1, lists the
scopes in use in those entries, and writes nothing. `next-id` and `create` take
the same flag.

**Then:** fill in the `Title` and `Body` prose in the editor. Do not touch `Id:`
or the display ID — the formatter owns them.

## Step 2 — Format

```bash
markspec fmt <file>
```

- Stamps any missing `Id:` ULIDs.
- Normalises trailer indent to 6 spaces.
- Reorders trailer lines into the canonical order.
- Writes `Labels: A, B` (and `External-id: A, B`) as one line per value. It does
  not split a comma-joined `Satisfies:` or `References:` line.
- Formats the whole Markdown document — headings, lists, tables, prose
  (ADR-029).

Run this before committing. See the
[git hooks recipe](../../docs/guide/recipes/git-hooks.md) for pre-commit setup
using `markspec fmt` and `markspec check`.

## Step 3 — Check

```bash
markspec check <file>
```

With a file argument, `check` is structural only:

- duplicate display IDs or ULIDs,
- missing or malformed `Id:` on Authored entries,
- malformed trailers, unknown `Type:` values, MSL- diagnostic codes (see
  `markspec-diagnostics`).

Link resolution against the profile's `traceability:` rules (`MSL-L006`), format
drift (`MSL-F010`), targets missing from declared upstreams (`MSL-T014`) and the
prose lint run only for a bare `markspec check`, which checks the whole project.
Trace target types (`MSL-R083`) are checked with a file argument only when the
target is in the same file. Run a bare check before opening a pull request.

Exit 0 = clean. Exit 1 = errors. Exit 2 = warnings only.

Fix any errors and repeat until exit 0.

## Quick reference

| Command                              | Touches file?    | When to run                         |
| ------------------------------------ | ---------------- | ----------------------------------- |
| `markspec insert <type> <file>`      | Yes — appends    | Start of the write loop             |
| `markspec fmt <file>`                | Yes — normalises | After editing, before commit        |
| `markspec check <file>`              | No               | After fmt, structural check         |
| `markspec check` (bare)              | No               | Before a pull request, full project |
| `markspec next-id <type> <paths...>` | No               | Read-only ID preview (no insert)    |
| `markspec create <type> <paths...>`  | No               | Print scaffold to stdout (no write) |

## Common mistakes

| Mistake                      | Fix                                                                       |
| ---------------------------- | ------------------------------------------------------------------------- |
| Skipping `markspec fmt`      | The pre-commit hook will reject the file; run fmt before committing       |
| Running `check` before `fmt` | Format first — some diagnostics are caused by malformed indentation       |
| Guessing the next display ID | Use `markspec next-id` or `markspec insert`; never guess                  |
| Guessing the `<type>` name   | Read the active profile (`markspec://profile`); types are profile-defined |
| Editing `Id:` by hand        | Leave it alone; `fmt` stamps it                                           |
