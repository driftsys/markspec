# `insert` and `create` follow the profile's type inference and required attributes (#1131)

## Problem

`markspec insert <type> <file>` (`cli/commands/insert.ts`) and
`markspec create <type> <paths...>` (`cli/commands/create.ts`) always write the
same block: display ID, title, body, `Id:` and `Type: <type>`. Whatever the
profile says:

1. `Type:` is written even when the profile infers the type from the
   `display-id-pattern`, so the new entry differs from every other entry of that
   type;
2. none of the attributes the type requires is mentioned, so the entry just
   written fails `markspec check` with `MSL-A001`, and nothing tells the author
   or agent which attributes to add.

The write loop (`insert` then `fmt` then `check`) is what agents follow
(`markspec-write-loop` skill).

## Decisions

1. **Shared scaffold helper.** One helper in `cli/commands/` builds the block
   for both commands, so they cannot drift apart.
2. **`Type:` only when needed.** The helper parses the draft block without a
   `Type:` trailer and classifies it with `classifyEntry` under the active
   profile. When the classified type is the requested type, the block has no
   `Type:` trailer; otherwise it keeps `Type: <type>`, as today.
3. **Required attributes reported, not written.** The helper finds the required
   attributes the new entry would miss with the same code `check` runs: classify
   the draft, apply default attributes with `applyDefaultAttributes` (profile
   defaults, the project's `.markspec.yaml` `default-attributes:`, and the
   front-matter defaults of the target file for `insert`; profile and project
   defaults for `create`, which writes no file), then
   `validateAttributesForEntry` and keep its `MSL-A001` names. A required
   attribute that a default covers is not reported. The command prints one line
   to stderr after its usual message:
   `insert: <ID> needs required attributes: Owner, Team` (`create:` for
   `create`). No trailer line is written for them:
   - an empty `Owner:` trailer is a malformed trailer (`MSL-P021`) that
     `markspec fmt`, the next step of the write loop, removes;
   - a placeholder value such as `TODO` passes `check` for a text attribute, so
     the entry would look complete while it is not. Leaving the attribute out
     keeps `check` reporting `MSL-A001` until the author fills it in, and the
     stderr line says which ones to add.
4. **Diagnostics of default resolution stay silent.** Defaults are resolved for
   the draft only, to decide coverage; their diagnostics (for other entries or
   for the declarations) are not printed, so `insert` still does not report
   default problems during scaffolding (#1097 decision: `insert` compiles
   without defaults).
5. **Exit status unchanged.** Missing required attributes do not change the exit
   code: the block is still written (or printed), as today.

## Alternatives considered

- Scaffold required attributes with an empty value: rejected, `fmt` removes it
  and `check` reports a parse error instead of the missing attribute.
- Scaffold a placeholder value: rejected, it hides the missing value from
  `check` for text attributes.
- A profile-declared template of default trailers for new entries: larger
  feature; default attributes (#1097) already cover values that every entry of a
  scope shares.

## Trace

- Issue #1131; related #1097 (ADR-039 default attributes), ADR-025 (type from a
  counter-less display-id pattern), `markspec-write-loop` skill.
