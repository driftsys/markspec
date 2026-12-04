# #1101 LSP profile diagnostics — plan

Spec: `2026-12-04-1101-lsp-profile-diagnostics-spec.md`. One task.

## Task 1

- `lsp/project_context.ts`: keep config diagnostics and the published-file set
  (decisions 1-3); publish after `load` and `reloadProfile`, including a failed
  profile load; clear on `clearPublishedDiagnostics`; expose
  `readsProfileFile(path)` for decision 5 (chain tier `sourcePath`s plus
  config-diagnostic files).
- `lsp/watched_files.ts`: accept `markspec.yaml`; keep `isLockfileOnlyChange`
  correct.
- `lsp/project_registry.ts` `runWatchedReload`: route `markspec.yaml` events by
  `readsProfileFile` to a full profile reload (decision 5); never rebuild for
  them.
- `lsp/server.ts`: add the `**/markspec.yaml` watcher; add it to the
  primary-root `RelativePattern` watcher pattern when that watcher is used.
- Check whether `editors/vscode` forwards `markspec.yaml` events (its
  `WATCHED_FILE_GLOB`); change it only if the dynamic registration is not
  enough.
- Tests (unit, with the in-memory host fakes the existing
  `project_context_test.ts` / `project_registry_test.ts` use): an invalid
  profile `default:` publishes `PROFILE-DEFAULT-001` on the manifest at load;
  fixing the manifest and delivering a `markspec.yaml` change clears it; a
  `.markspec.yaml` parse error is published and cleared; a diagnostic without a
  location is logged; an unrelated `markspec.yaml` event reloads nothing; a
  disposed context publishes nothing; `relevantWatchedUris` accepts
  `markspec.yaml`.
- Docs: the LSP section of the guide (watched files, profile diagnostics),
  AGENTS.md only if its LSP description becomes false (flag it, do not rewrite),
  ADR-039 consequences if it states that the LSP does not publish profile
  diagnostics.
