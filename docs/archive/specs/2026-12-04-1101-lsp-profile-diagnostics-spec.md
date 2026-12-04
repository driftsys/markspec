# #1101 LSP profile diagnostics — spec

Satisfies: #1101. Follow-up of #1097 (ADR-039).

## Problem

`loadProfileForCommand` returns diagnostics (`PROFILE-*`, including
`PROFILE-DEFAULT-001` from #1097, and `.markspec.yaml` parse errors) located on
the profile manifest or on `.markspec.yaml`. The LSP `ProjectContext`
(`lsp/project_context.ts`, `load` and `reloadProfile`) ignores them: when the
profile is invalid, the effective profile is dropped and the editor shows
nothing. `loadToolConfig` diagnostics are only written to the output channel,
and only for errors.

The LSP also does not watch profile manifests. It watches `.markspec.yaml`,
`project.yaml`, `markspec.lock` and `.editorconfig` only, so an edit of a local
profile's `markspec.yaml` does not reload the profile, and a diagnostic could
never be cleared.

## Acceptance criteria (from #1101)

- Profile-load and profile-merge diagnostics are published on the manifest file
  on initial load and on reload.
- They are cleared when the manifest is fixed.

## Decisions

1. **Config diagnostics.** A `ProjectContext` keeps one list of config
   diagnostics: the diagnostics of `loadProfileForCommand` and of
   `loadToolConfig`, concatenated and deduplicated with `mergeDiagnostics`. All
   severities are kept.
2. **Publishing.** After `load` and after every `reloadProfile`, the context
   publishes the config diagnostics grouped by `location.file`
   (`toLspDiagnostic`). It remembers the set of files it published config
   diagnostics on; a file in the previous set that has none now gets an empty
   list, which clears it. A config diagnostic without a location is written to
   the output channel with `host.warn`. A disposed context does not publish;
   `clearPublishedDiagnostics` also clears the config-diagnostic files.
3. **Separate from entry diagnostics.** The config-diagnostic files are YAML
   files, which the index never holds, so `publishAllDiagnostics` does not
   overwrite them. If a config-diagnostic file is also an indexed file, merge
   the two lists in both publish paths so neither hides the other.
4. **Watching profile manifests.** The server registers `**/markspec.yaml`
   (create, change, delete) with the other watchers, and `relevantWatchedUris`
   accepts the `markspec.yaml` basename. A `markspec.yaml` event is not a root
   change: it never rebuilds the registry.
5. **Routing a manifest event.** A `markspec.yaml` event marks a profile-file
   change (full `reloadProfile`) on every context whose profile reads that file:
   the `sourcePath` of a tier of its loaded chain, or the `location.file` of one
   of its config diagnostics (so a manifest that is too broken to load still
   reloads when fixed). An event for a file that no context reads is ignored.
   Paths are compared after normalization.
6. **Limit.** A profile manifest outside the workspace folders is not watched,
   as for the other config files. Document it.

## Alternatives considered

- **Reload every context on any `markspec.yaml` event.** Rejected: a profile
  cache or an unrelated directory named with a `markspec.yaml` would reload
  every project.
- **Publish profile diagnostics on `.markspec.yaml` only.** Rejected: the author
  edits the manifest that holds the error, and the issue asks for the manifest
  file.
