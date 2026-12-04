# Default attributes (#1097): spec

Issue: <https://github.com/driftsys/markspec/issues/1097>. The issue's
"Decisions" section is normative. This spec adds the decisions taken for the
open questions, and the implementation design.

## Decisions on the open questions

1. **Trace relations that may take a default:** only `Allocated-to`. Every other
   trace relation (core or profile-declared) is a forbidden default. Another
   relation can be allowed later without breaking anything.
2. **Also forbidden:** `Type` (a default type would change classification, which
   the applicability check itself depends on) and `Discipline-frozen` (a freeze
   is a snapshot of one entry; a blanket freeze would win over every channel).
   Decided in the Task 2 review.
3. **Diagnostic codes** (new, in the `MSL-A` attribute family; the free range
   starts at A060):

   | Code     | Severity | Meaning                                                                                                                     |
   | -------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
   | MSL-A060 | error    | Forbidden default: `Id`, `Type`, `Discipline-frozen`, a generated attribute, or a trace relation other than `Allocated-to`. |
   | MSL-A061 | error    | Default for an attribute that is neither core nor declared by the effective profile.                                        |
   | MSL-A062 | error    | Default value fails the attribute's value type, `values:`, cardinality, or is an unknown discipline kind.                   |
   | MSL-A063 | warning  | Default label not declared in the profile's `labels:` vocabulary (only when the profile declares one).                      |
   | MSL-A064 | warning  | Default applies to no type of the effective profile.                                                                        |
   | MSL-A065 | error    | Front matter sets both `labels:` and `default-attributes.Labels`.                                                           |

   [ADR-039's #1104 amendment](../../architecture/adr-039-default-attributes.md#amendment-2026-12-04-1104)
   extends `MSL-A063` to labels written on entries. The table records the
   original scope of #1097.

   An unresolved default trace target is `MSL-L006` (or `MSL-T014` when
   upstreams are declared), and a wrong target type is `MSL-R083`, reported at
   the place the default is written. A merged value that breaks cardinality is
   the existing `MSL-A002`, on the entry. A profile `default:` that does not fit
   its own declaration is `PROFILE-DEFAULT-001` (error, at profile load).

4. **Positions.** `.markspec.yaml` and front-matter diagnostics use line 1 of
   the file that holds the default, as the existing `MARKSPEC-YAML-*` and
   `MSL-D*` diagnostics do.

## Design

### Inputs

- `.markspec.yaml`: `default-attributes:` mapping, key → string or list of
  strings. Parsed into `ToolConfig.defaultAttributes`
  (`ReadonlyMap<string, readonly string[]>`). Schema `schemas/markspec/v1.json`
  and `ALLOWED_MARKSPEC_YAML_KEYS` updated.
- Front matter: `default-attributes:` added to the core keys; parsed into
  `DocumentAttributes["default-attributes"]` (same shape). Front-matter
  `labels:` is shorthand for `default-attributes.Labels`. Both set → A065.
- Profile: `default:` added to `ALLOWED_ATTR_KEYS` and the profile schema;
  `AttrDecl.default?: readonly string[]`. Merge: the child tier's default wins
  (a default is not a constraint, so it is not a tightening check). A type-level
  default wins over the profile-level default. Checked against its own
  declaration at load (`PROFILE-DEFAULT-001`).

### One resolution step in core

New module `core/defaults/` exporting:

```ts
interface DefaultAttributeSources {
  /** `.markspec.yaml` defaults and the path of that file. */
  readonly project?: { readonly file: string; readonly values: ReadonlyMap<string, readonly string[]> };
  /** Front-matter defaults per Markdown file (labels folded in). */
  readonly documents?: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>;
}
function applyDefaultAttributes(entries, profile, sources, opts): { entries: Entry[]; diagnostics: Diagnostic[] }
```

- Validates every default once at its source (A060–A065, L006/T014, R083). An
  invalid default is not applied.
- For each entry (not upstream, not a reference shape), determines its type with
  `classifyEntry` (when a profile exists), then for each attribute picks the
  effective inherited value by precedence front matter → `.markspec.yaml` →
  profile (type-level, then profile-level).
- Applicability: the attribute is in the entry type's effective scope
  (`effectiveScope`, which includes trace rules), or is a core universal
  attribute. `Allocated-to` applies only when the type's trace rules allow it
  and the entry is not the target itself. Without a profile, only core universal
  attributes apply.
- Merge: an entry value for a single-value attribute or a trace link wins
  (nothing inherited). `Labels` from all levels plus the entry's own are unioned
  in order profile → `.markspec.yaml` → front matter → entry.
- Injection: inherited values (except `Discipline`) are appended to
  `rawAttributes` and `typedAttributes`, so every existing consumer (links,
  classifier channel 4, required checks, renderers, exports) sees them.
  `attributeLines` is not extended, so an inherited attribute has no line.
- `Discipline` is not injected: it is the ADR-017 last fallback. The entry
  carries it in provenance only; `classifyDiscipline` and
  `classifyDerivationOnly` use it instead of `system`; `validateDiscipline`
  never treats it as a channel-1 override (no T028/T029).
- Provenance: `Entry.inheritedAttributes?: readonly InheritedAttribute[]`,
  `{ key, values, source: { kind: "profile" | "config" | "front-matter", file? , profile? } }`.
  Serialized in compiled JSON/YAML exports. Links built from an inherited value
  carry `Link.inherited?: InheritedSource`.

### Callers (all apply through the same function)

- `runPipeline` has no defaults option, so the validator does not depend on
  `core/defaults` (decided in the Task 2 review: `core/defaults` sits above the
  validator and below the compiler). Every caller of `runPipeline` calls
  `applyDefaultAttributes` first and validates its entries.
- `compile()` always applies defaults (profile and front matter;
  `.markspec.yaml` through `CompileOptions.defaults`), once, passes the
  defaulted entries to `runPipeline`, and builds the graph from them. It
  collects front matter from the documents it already parses.
- `check` keeps `parseFile`'s `document` per file and passes defaults.
- `compileProject` (CLI), MCP `project.ts`, `acquire_compile` (lock) pass the
  `.markspec.yaml` defaults.
- LSP: `WorkspaceIndex` keeps each file's document; `validateAll` passes the
  defaults; the context keeps the defaulted entries of the last validation;
  inlay hints show `Key: value (from <source>)` for each inherited attribute,
  and hover lists them.
- `fmt` and `insert` never apply defaults.

## Alternatives considered

- **`fmt` writes inherited values** — rejected in the issue (decision 9).
- **Injecting `Discipline` like other attributes** — rejected: it would act as
  the channel-1 override and raise T029 on every HWC-allocated entry.
- **Separate effective-attribute map instead of injecting into `rawAttributes`**
  — rejected: about fifteen consumers read `rawAttributes`; injecting keeps one
  effective view without touching each of them.
- **Allow every trace relation as a default** — rejected for now (YAGNI); only
  `Allocated-to` has a use case.

## Trace

Satisfies: #1097 acceptance criteria.
