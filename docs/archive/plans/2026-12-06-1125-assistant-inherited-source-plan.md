# Plan: inherited attribute sources in the MarkDesk assistant prompt (#1125)

Spec: `docs/wip/2026-12-06-1125-assistant-inherited-source-spec.md`.

## Task 1: forward and print the source label

Files:

- `apps/markdesk/src/shell/bridge.ts` (prompt attribute type),
  `apps/markdesk/src/assistant/usePrompt.ts` (map `inherited?.label` to
  `inheritedFrom`), `apps/markdesk/src/assistant/testBridge.ts` if its types
  need it, `apps/markdesk/src/assistant/PromptPanel.test.tsx`
- `apps/markdesk/src-tauri/src/assistants.rs` (`PromptAttribute`,
  `build_prompt`, its tests)
- `docs/architecture/adr-035-markdesk.md` (the assistant prompt paragraph near
  "trailer attributes (read-only context)")

Steps (test first):

1. Rust tests in `assistants.rs`: `build_prompt` writes
   `Allocated-to: SWC_A (inherited from .markspec.yaml)` for an attribute with
   `inherited_from`, and `Satisfies: STK_1` unchanged for one without; a JSON
   request with `"inheritedFrom"` deserializes into the field, and one without
   it deserializes with `None`.
2. UI test in `PromptPanel.test.tsx`: with an entry whose attributes include an
   inherited item (`inherited: { kind: "config", label: "…" }`), the request
   passed to `runAssistantPrompt` carries `inheritedFrom` with that label on
   that item only, in API order.
3. Implement decisions 1-3.
4. ADR-035: one sentence that inherited values are sent with their source label.
5. Verify: `npm --prefix apps/markdesk ci` (if `node_modules` is missing),
   `npm --prefix apps/markdesk test`,
   `npm --prefix apps/markdesk run
   typecheck`,
   `cargo test --manifest-path apps/markdesk/src-tauri/Cargo.toml`, `deno fmt`,
   `prim fmt .`, and
   `cargo fmt --manifest-path
   apps/markdesk/src-tauri/Cargo.toml` if the repo
   uses it (check CI).

Commit:
`feat(repo): send the source of inherited attributes to the MarkDesk
assistant prompt (#1125)`.
