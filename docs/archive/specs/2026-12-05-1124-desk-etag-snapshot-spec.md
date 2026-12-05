# Desk document ETag from one consistent snapshot (#1124)

## Problem

`desk/api.ts` takes the compiled graph (`source.getCompiled()`) and reads the
document text afterwards. An edit saved between the two steps gives a render of
the new text against the old graph, and `documentEtag` hashes that same pair.
After the next compile the tag changes only when the entries of the document,
the known display IDs or the inherited attribute values change, so a client can
keep a render made against the old graph. `serveProposal` has the same order:
the `If-Match` check compares against a tag built from the old graph and the new
bytes.

A second, related gap is in `mcp/project.ts` (the project service behind
`markspec desk --serve`). After `compile()`, the snapshot that gates the next
`getCompiled()` stats and reads every file again. When a file changes between
the compile's read and the snapshot's read, the snapshot records the new mtime
and the new hash while the cached graph was built from the old content, and the
fast mtime gate then serves that graph until the file changes again. The desk
fix below relies on `getCompiled()` noticing every change, so this gap is fixed
in the same change.

## Decisions

1. **Read, compile, read again.** `servePath` (documents) and `serveProposal`
   read the file text first, then call `getCompiled()`, then read the file a
   second time. `getCompiled()` checks every tracked file, so a graph obtained
   after the first read reflects at least that text. When the second read
   differs from the first, the file changed during the request: the handler
   retries the three steps, at most 3 attempts in total. When the text still
   differs after the last attempt, it answers HTTP 503 `file-changing` with a
   `Retry-After: 1` header (a new error code in `schemas/desk-api.json`). The
   render and the tag both use the text of the matching reads and that graph.
   For `/files` (raw source text, no tag) nothing changes.
2. **Snapshot what the compile read.** `runCompile` records, for each path, the
   mtime taken just before the compile reads the file and the SHA-256 of the
   content the compile read. The snapshot uses those values; a path the compile
   did not read keeps the current stat-and-read fallback. An mtime taken before
   the read can only be older than the content, so the next check sees a change
   and runs the hash gate; it never marks newer content as compiled.
3. **No graph generation in the tag.** Adding a compile counter to the tag would
   change the tag on every recompile, also for documents the edit did not touch,
   and would drop every client cache on each keystroke elsewhere. The tag keeps
   its inputs; consistency comes from decision 1.
4. **Apply response.** `serveProposal` apply keeps computing the new tag from
   the pre-write graph and the written text (the pipeline keeps the same
   entries), as today.

## Alternatives considered

- Include the graph generation in the tag: rejected (decision 3).
- Compare the text hash with the snapshot hash of the graph and force a
  recompile on mismatch: needs a new `DeskSource` method and still depends on
  the snapshot being right, which decision 2 already ensures.
- Lock the file during the request: not portable, and other editors do not
  honour advisory locks.

## Trace

- Issue #1124 (found in the review of #1100).
- ADR-035 MarkDesk ("Document ETag", proposal `If-Match`); `desk/api.ts`,
  `mcp/project.ts`, `schemas/desk-api.json`.
