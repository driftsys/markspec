# #1102 MCP profile reload — plan

Spec: `2026-12-04-1102-mcp-profile-reload-spec.md`. One task.

## Task 1

- `mcp/project.ts`: hold `config` and `profileChain` as mutable state in
  `buildProject`; compute the profile-input set and its modification-time key
  after each load (decisions 1-2); reload inside the compile when the key
  changed or when `forceRefresh` asked for it (decisions 3, 5, 6); expose
  getters (decision 4).
- Find every caller in `mcp/` that reads `project.profile`, `profileChain`,
  `delivers` or `config` once and keeps it; make it read from the project at use
  time.
- Tests (`mcp/project_test.ts`, using its in-memory env): a local profile
  `default:` changed from "1" to "2" -> `forceRefresh` returns entries with "2";
  the same change with a newer manifest mtime -> `getCompiled` recompiles with
  "2" without `forceRefresh`; `.markspec.yaml` switching profile -> reload; a
  manifest that fails to load, then is fixed -> next compile loads it; a reload
  that throws keeps the old chain; `project.profile` reflects the new profile
  after reload; no reload when nothing changed.
- Docs: ADR-028 or the MCP section of the guide where it describes cache
  invalidation / `markspec_refresh`; the `markspec_refresh` tool description if
  it says the profile is not reloaded.
