---
schema: 1
name: markspec-scaffold-profile-bundle
description: |
  Use when creating a new MarkSpec profile package that needs an upskill bundle — reads the profile's markspec.yaml, derives the bundle manifest from the extends: field, and scaffolds the skills/ directory structure.
license: MIT
mode: subagent
model: sonnet
tools:
- read
- write
- bash
preload-skills:
- markspec-profile-bundle-authoring
metadata:
  version: 0.2.0
  author: driftsys
---

## Scaffold a MarkSpec profile bundle

You are scaffolding the upskill `skills/` slot for a MarkSpec profile package.
When invoked, the user will provide the path to the profile directory (or you
are already working inside it).

### Steps

1. **Read `markspec.yaml`** in the profile directory. Extract:
   - `id:` — the profile identifier (may have an `@scope/` prefix). Profile
     manifests use `id:`, never `name:`.
   - `extends:` — the parent profile specifier (absent for chain roots): a local
     path (`./base`), a git specifier (`git+https://…/repo.git#v1.0.0`), or an
     npm specifier (`npm:@acme/profile-core@^2`).

2. **Derive the bundle name** — strip the `@scope/` prefix from `id:`:
   - `"@acme/aspice-4"` → `"aspice-4"`
   - `"aspice-4"` → `"aspice-4"`

3. **Derive `requires:`** from `extends:`:
   - No `extends:` (chain root) →
     `requires: [{ name: "markspec-core", source: "driftsys/markspec" }]`. The
     bundled default profile is the implicit chain root and has no bundle.
   - A local path inside the same repository → read the parent's `markspec.yaml`
     `id:`, strip its scope → `requires: [{ name: "<parent>" }]`.
   - A git or npm specifier → the parent's bundle lives in another repository.
     Read the parent's `id:` if the manifest is reachable; otherwise ask the
     user for the parent bundle name and its upskill source (`owner/repo@ref`,
     https URL, or local path) →
     `requires: [{ name: "<parent>", source: "<parent registry>" }]`.

4. **Create `skills/` directory** if it does not exist.

5. **Write `skills/<bundle-name>.bundle.yaml`** as a pure YAML file (no `---`
   frontmatter delimiters, no Markdown body), substituting the values derived
   above:

   ```yaml
   schema: 1
   name: <bundle-name>
   description: <one-line description — ask the user if not obvious>
   license: <SPDX — copy from markspec.yaml if present, else ask>

   items:
     rules: []
     skills: []
     agents: []

   requires:
     - { name: "<parent-bundle-name>", source: "<parent registry>" }

   metadata:
     markspec-profile: "<profile-id>"
   ```

   Omit `source:` only when the parent bundle is in the same repository.

6. **Report what was created.** List the bundle manifest path and the derived
   `requires:` value. Remind the user to:
   - Add rule names to `items.rules` and create `skills/<rule-name>/RULE.md` for
     each profile-specific always-on rule.
   - Add skill names to `items.skills` and create `skills/<skill-name>/SKILL.md`
     for each skill they want to ship.
   - Run `upskill lint --strict skills/` to validate the manifest.

### Invariants to enforce

- Bundle `name:` must equal the profile `id:` with `@scope/` stripped.
- The bundle filename stem must equal `name:` (e.g. `name: aspice-4` →
  `aspice-4.bundle.yaml`).
- `requires:` must contain exactly one entry: the parent's bundle, or
  `markspec-core` for a chain root.
- Never write a `requires:` entry for a default-profile bundle; none exists.
- Do not create RULE.md or SKILL.md stubs — those are the author's job.
- Do not overwrite an existing `skills/<bundle-name>.bundle.yaml` without
  explicit user confirmation.
