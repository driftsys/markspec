# Plan: generated inverses for display-ID trace values (#1106)

Spec: docs/wip/2026-12-04-1106-display-id-inverses-spec.md

## Task 1: resolve display-ID targets in generateInverses

Files:

- packages/markspec/core/compiler/inverses.ts
- packages/markspec/core/compiler/inverses_test.ts
- tests/e2e/default_attributes_test.ts (or tests/e2e/profile_inverses_test.ts)
- docs/spec/model/relations.md ("Generated inverses" section)

Steps:

1. Write failing unit tests in inverses_test.ts:
   - a forward value written as a display ID generates the inverse value (the
     source ULID) and one generated link, the same as a ULID value;
   - the same source naming the target once by display ID and once by ULID gives
     one inverse value and one link;
   - a display ID shared by two entries resolves to the first in input order;
   - an authored inverse written as display IDs that names the same sources
     gives no MSL-L005 and is kept as written;
   - an authored inverse that differs still gives MSL-L005 and the union.
2. Write a failing e2e test: a project with a profile that declares
   `Allocated-to` with `inverse: Allocated` (category of the component type), a
   `.markspec.yaml`
   `default-attributes: Allocated-to: <component display
   ID>`, and a
   requirement with no trailer allocation. `markspec compile` JSON shows the
   `Allocated` inverse on the component and a generated link. Also cover an
   authored `Allocated-to: <display ID>`.
3. Implement in inverses.ts: build `byDisplayId` (first wins) beside `byId`;
   resolve each forward target with `byId.get(t) ?? byDisplayId.get(t)`; skip
   when the resolved entry has no `id`; key the generated map and edges by the
   resolved `target.id`. In the merge step, resolve authored values the same way
   before comparing sets.
4. Add one sentence to relations.md "Generated inverses": the forward value can
   name its target by display ID or by ULID, and both give the same inverse.
5. Run: deno test on the two test files, deno check, deno lint, deno fmt, prim
   fmt.
