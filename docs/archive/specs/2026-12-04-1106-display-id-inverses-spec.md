# Generated inverses for trace values written as display IDs (#1106)

## Problem

`generateInverses` (`packages/markspec/core/compiler/inverses.ts`) indexes the
link targets by ULID only. A forward trace value written as a display ID, the
canonical authored form (ADR-026), gets no generated inverse. The same link
written as a ULID gets one. Since #1097, `Allocated-to` defaults are display
IDs, so an inherited allocation never gets its `Allocated` inverse.

## Decisions

1. A forward value resolves to its target with the rule the validators already
   use (`validator/trace_types.ts`, `validator/traceability.ts`): look the value
   up by ULID first, then by display ID. When several entries share a display
   ID, the first one in input order wins.
2. The generated inverse values stay the source entries' ULIDs, as today. The
   generated map and the generated links are keyed by the resolved target's
   ULID, so a value written as a display ID and the same value written as a ULID
   give one generated value and one generated link, not two.
3. A target with no ULID gets no generated inverse, as today: the generated
   values are merged by ULID.
4. When the target also has an authored inverse, its values are compared with
   the generated values after the same resolution (ULID, then display ID). An
   authored inverse written as display IDs that names the same sources is a
   match and gives no `MSL-L005`. On a mismatch the merge keeps the existing
   behaviour: the authored values are kept as written and the generated ULIDs
   that are not already named are added.
5. The entries passed to `generateInverses` already carry the inherited
   `Allocated-to` defaults in `typedAttributes`, so no change is needed in the
   default resolution.

## Alternatives considered

- Rewrite display-ID values to ULIDs before inverse generation. Rejected: it
  changes the compiled forward values, which other consumers read as authored.
- Emit display IDs as generated inverse values. Rejected: it changes the
  compiled output for every existing ULID-written link.

## Acceptance

- A trace value written as a display ID gets the same generated inverse and
  generated link as the same value written as a ULID.
- An inherited `Allocated-to` default gets its generated inverse on the target.
- An authored inverse written as display IDs that matches the generated one
  gives no `MSL-L005`.

Satisfies: #1106
