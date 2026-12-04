---
schema: 1
name: markspec-profile-bundle-authoring
description: |
  Use when creating or extending a MarkSpec profile's upskill bundle — teaches the `skills/` slot layout, deriving `requires:` from the profile's `extends:` field, and registering SKILL.md / RULE.md items in the bundle manifest.
---

## Overview

Every MarkSpec profile that ships AI-assistance content needs a `skills/` slot
and a bundle manifest. The bundle `requires:` chain must structurally mirror the
profile `extends:` chain — one `requires:` entry per parent profile bundle.

**Core invariant:**

> `extends: <parent>` in `markspec.yaml` → `requires:` names the parent
> profile's bundle. A profile with no `extends:` → `requires:` names
> `markspec-core`.

There is no bundle for the bundled default profile. The default profile is built
into the `markspec` binary: it is not an npm or git package, and no `extends:`
value can name it. A profile with no `extends:` gets the default profile as its
implicit chain root, and its bundle requires `markspec-core` directly.

## Directory layout

```text
<profile-dir>/
├── markspec.yaml                  ← profile manifest (id:, version:, extends:, profile:)
├── skills/
│   ├── README.md                  ← brief overview of items in this registry
│   ├── <bundle-name>.bundle.yaml  ← bundle manifest (pure YAML)
│   ├── <bundle-name>-rules/
│   │   └── RULE.md                ← always-on authoring rules
│   └── <skill-name>/
│       └── SKILL.md               ← one skill per concept
└── README.md
```

The `skills/` slot is a sibling of `hooks/`. It contains only source items;
consumers never write to it — they get generated outputs via `upskill add`.

## Step-by-step authoring flow

### 1. Read the profile's `id:` and `extends:`

```bash
grep -E '^(id|extends):' markspec.yaml
# e.g.: id: "@acme/aspice-4"
#       extends: "npm:@acme/profile-core@^2"
```

A profile manifest names itself with `id:` (`@org/name` or `name`), not `name:`.
`extends:` is optional and holds one parent specifier in one of three forms:

| Form  | Example                                                   |
| ----- | --------------------------------------------------------- |
| Local | `"./base"` or `"../core"` (relative to `markspec.yaml`)   |
| Git   | `"git+https://gitlab.example.com/org/profile.git#v1.0.0"` |
| npm   | `"npm:@acme/profile-core@^2"`                             |

A bare `@org/name` without a scheme is rejected.

### 2. Derive the bundle name and `requires:`

The bundle's own `name:` is the profile's `id:` with the `@scope/` prefix
stripped (`@acme/aspice-4` → `aspice-4`).

The `requires:` entry names the **parent profile's** bundle, which is the
parent's `id:` with its scope stripped. Read the parent's `markspec.yaml` to get
its `id:`. The package name in an npm or git specifier is usually the same, but
the `id:` is the source of truth.

| `extends:` value                     | Parent `id:`           | `requires:` entry                                        |
| ------------------------------------ | ---------------------- | -------------------------------------------------------- |
| `"../core"` (same repository)        | `"@acme/core"`         | `{ name: "core" }`                                       |
| `"npm:@acme/profile-core@^2"`        | `"@acme/profile-core"` | `{ name: "profile-core", source: "<parent registry>" }`  |
| `"git+https://…/profile.git#v1.0.0"` | `"@acme/profile"`      | `{ name: "profile", source: "<parent registry>" }`       |
| _(no `extends:` — chain root)_       | —                      | `{ name: "markspec-core", source: "driftsys/markspec" }` |

A `requires:` entry without `source:` resolves the bundle in the **same** source
registry as the requiring bundle. Add `source:` (the `upskill add` source
syntax: `owner/repo@ref`, an https URL, or a local path) when the parent bundle
lives in another repository. `markspec-core` lives in the `driftsys/markspec`
repository, so a chain root always needs `source:`. Pin a ref
(`driftsys/markspec@<tag>`) for reproducible installs. A `version:` semver
constraint is also accepted.

### 3. Create the bundle manifest

The bundle manifest is a **pure YAML file** (no `---` frontmatter delimiters, no
Markdown body). The filename stem must match `name:`.

`skills/<bundle-name>.bundle.yaml`:

```yaml
schema: 1
name: <bundle-name>          # profile id with @scope/ stripped
description: <one line>
license: <SPDX>

items:
  rules:
    # - <rule-name>          # one entry per skills/<rule-name>/RULE.md
  skills:
    # - <skill-name>         # one entry per skills/<skill-name>/SKILL.md
  agents: []

requires:
  - { name: "<parent-bundle-name>", source: "<parent registry>" }

metadata:
  markspec-profile: "<profile-id>"
```

### 4. Author RULE.md items

Create `skills/<rule-name>/RULE.md`:

```markdown
---
schema: 1
name: <rule-name>
description: Always-on authoring invariant for <profile> projects
---

## Rule title

Rule body — be specific about what authors must/must not do and why.
```

Then add `- <rule-name>` under `items.rules` in the bundle manifest.

### 5. Author SKILL.md items

Create `skills/<skill-name>/SKILL.md`. Follow `markspec-core` skill conventions:

- `description:` starts with "Use when…", describes triggering conditions only.
- Body ≤ 500 lines.
- No time-sensitive content (versions, PR numbers).

Then add `- <skill-name>` under `items.skills` in the bundle manifest.

### 6. Review checklist

- [ ] Bundle `name:` matches the profile `id:` with `@scope/` stripped.
- [ ] `requires:` mirrors `extends:` — one entry for the parent's bundle, or
      `markspec-core` for a chain root.
- [ ] Every `requires:` entry for a bundle in another repository has `source:`.
- [ ] Every name listed in `items.rules` has a `skills/<name>/RULE.md`.
- [ ] Every name listed in `items.skills` has a `skills/<name>/SKILL.md`.
- [ ] `description:` fields are ≤ 1024 characters.
- [ ] `upskill lint --strict skills/` reports no findings.

## Example — illustrative profile chain

A core profile with no `extends:`, and an ASPICE profile that extends it from
npm.

`core/markspec.yaml`:

```yaml
id: "@acme/profile-core"
version: 1.0.0
markspec-schema: "1"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
```

`core/skills/profile-core.bundle.yaml`:

```yaml
schema: 1
name: profile-core
description: Core authoring rules for Acme MarkSpec projects
license: MIT

items:
  rules:
    - profile-core-rules
  skills: []
  agents: []

requires:
  - { name: "markspec-core", source: "driftsys/markspec" }

metadata:
  markspec-profile: "@acme/profile-core"
```

`aspice-4/markspec.yaml`:

```yaml
id: "@acme/aspice-4"
version: 0.1.0
extends: "npm:@acme/profile-core@^1"
markspec-schema: "1"
profile:
  types:
    software-requirement:
      extends: Requirement
      display-id-pattern: "SWE-{n:04d}"
```

`aspice-4/skills/aspice-4.bundle.yaml`:

```yaml
schema: 1
name: aspice-4
description: ASPICE 4.0 authoring rules and skills for MarkSpec projects
license: MIT

items:
  rules:
    - aspice-4-rules
  skills:
    - aspice-type-vocabulary
    - aspice-traceability-topology
  agents: []

requires:
  - { name: "profile-core", source: "acme/profile-core" }

metadata:
  markspec-profile: "@acme/aspice-4"
```

## Chain resolution

A consumer running `upskill add <registry>:aspice-4.bundle.yaml` gets all three
tiers of skills through transitive `requires:` resolution:

```text
aspice-4
  → profile-core
      → markspec-core
```

This mirrors the profile `extends:` chain. The bundled default profile, which is
the implicit root of the profile chain, has no bundle of its own.

## Verification

Run `upskill lint --strict skills/` in CI. It validates the format of the
manifest and its items; it does not check that a `requires:` name or an item
exists. Check the `requires:` mirror and that every listed item exists by hand
with the checklist above: derive the parent bundle name from the parent's `id:`,
not from the text of the `extends:` specifier.
