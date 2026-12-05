# Plan: desk document ETag from one consistent snapshot (#1124)

Spec: `docs/wip/2026-12-05-1124-desk-etag-snapshot-spec.md`.

## Task 1: consistent snapshot in desk handler and project service

Files:

- `packages/markspec/desk/api.ts`, `packages/markspec/desk/api_test.ts`
- `packages/markspec/mcp/project.ts`, `packages/markspec/mcp/project_test.ts`
- `schemas/desk-api.json` (error code `file-changing`, 503 on
  `/api/v1/documents`, `/api/v1/proposals/preview`, `/api/v1/proposals/apply`);
  regenerate the MarkDesk client with `bash scripts/check_desk_client.sh` if it
  reports drift (see AGENTS.md "MarkDesk is outside just")
- `docs/architecture/adr-035-markdesk.md`: one short paragraph where the
  document ETag is described, saying the render and the tag come from one text
  read before and after the graph, and the 503 `file-changing` answer.
- Bump `DESK_API_VERSION` only if the repo's rules for the contract require it
  for a new error code; check ADR-035 and the schema's own notes first.

Steps (test first):

1. Unit tests in `desk/api_test.ts` with a fake `DeskSource`:
   - The first `readFile` returns text A and `getCompiled` returns graph GA; the
     response tag equals `documentEtag(..., GA, ..., A)` and the body renders A.
     Assert `readFile` is called before `getCompiled` (record call order).
   - The file changes during the request: reads return A, then B; the handler
     retries, the next attempt reads B, B; the tag and render use B and the
     graph from the second `getCompiled`.
   - The text never settles (every read differs): 503 `file-changing`, a
     `Retry-After` header, and exactly 3 `getCompiled` calls.
   - Proposal preview: same order; `If-Match` naming the tag of (graph, text)
     from the consistent snapshot passes; the race case retries.
2. Unit test in `mcp/project_test.ts` with an in-memory `ProjectEnv`: the env
   returns content X to the compile's read and content Y (with a newer mtime) to
   any later read; after the compile, a second `getCompiled()` recompiles (sees
   Y) instead of serving the graph of X.
3. Implement decision 1 in `desk/api.ts` with one shared helper used by
   `servePath` (documents only) and `serveProposal`; keep the existing checks
   (allowlist, real path, UTF-8) in their current order relative to the read.
4. Implement decision 2 in `mcp/project.ts` `runCompile`.
5. Schema, generated client, ADR-035 paragraph.
6. Run `deno test` on the changed test files, `deno check` on the entry points,
   `deno lint`, `deno fmt`, `prim fmt .`, and the MarkDesk commands in AGENTS.md
   when the schema changed.

Commit:
`fix(cli): build the document ETag and render from one consistent
snapshot (#1124)`.
