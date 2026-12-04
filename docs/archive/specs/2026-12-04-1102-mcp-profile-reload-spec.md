# #1102 MCP profile reload — spec

Satisfies: #1102. Follow-up of #1097 (ADR-039).

## Problem

`mcp/project.ts` loads `project.yaml` and the profile chain once, in
`loadProjectSetup`, when the project opens. `buildProject` closes over that
`{ config, profileChain }`. `isStale` compares the modification times of
`markspec.lock`, `project.yaml` and `.markspec.yaml` and the tracked project
files, but not the profile manifests, and a stale result only recompiles: it
never reloads the chain. `forceRefresh` clears the compile cache only. After a
local profile change (for example a `default:` value), every compile still uses
the old profile.

## Acceptance criteria (from #1102)

- Profile manifests and `.markspec.yaml` profile activation are part of the MCP
  compile cache invalidation.
- A forced refresh after a profile change uses the new profile.

## Decisions

1. **Profile inputs.** The profile inputs of a project are `.markspec.yaml` and
   the profile manifest files: the `sourcePath` of each tier of the loaded
   chain, plus every absolute `location.file` of the load diagnostics, so a
   manifest that fails to load is still watched. The set is recomputed after
   each load.
2. **Invalidation.** `isStale` also compares a key built from the modification
   times of the profile inputs (a missing file counts as its own state). When
   the key changed since the last load, the next compile first reloads
   `project.yaml`, the `.markspec.yaml` tool config and the profile chain.
3. **Forced refresh.** `forceRefresh` always reloads `project.yaml`, the tool
   config and the profile chain before it compiles, whatever the modification
   times say.
4. **Live view.** `Project.config`, `profileChain`, `profile` and `delivers`
   return the current values (getters), so tools and resources (profile
   resource, `profile_describe`, delivered documents) see the reloaded profile.
   Callers that copy these values once must read them again from the project.
5. **Reload is serialized** with compiles: it runs inside the compile started by
   `ensureCompile`, so two callers never reload at the same time.
6. **Load errors.** A reload that throws keeps the previous chain and is retried
   on the next compile (the key is not advanced).

## Alternatives considered

- **Reload the chain on every compile.** Rejected: a remote profile chain can
  read many manifests from the cache, and most compiles have no profile change.
- **Reload only on `forceRefresh`.** Rejected: acceptance criterion 1 asks for
  profile manifests in the cache invalidation.
