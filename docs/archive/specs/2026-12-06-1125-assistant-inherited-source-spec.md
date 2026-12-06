# Inherited attribute sources in the MarkDesk assistant prompt (#1125)

## Problem

The MarkDesk entry API (version 4, #1100) gives each inherited attribute item an
`inherited` source with a display `label`. The assistant prompt adapter
(`apps/markdesk/src/assistant/usePrompt.ts`) forwards only `key` and `value`
through the bridge (`apps/markdesk/src/shell/bridge.ts`, Tauri command
`run_assistant_prompt`), and `build_prompt` in
`apps/markdesk/src-tauri/src/assistants.rs` writes `Key: value` for every
attribute. The assistant sees inherited values as if the entry authored them.

## Decisions

1. **Mark, do not drop.** Inherited values stay in the prompt, because a default
   such as `Allocated-to` or `Discipline` is useful context for a body rewrite.
   Each inherited line reads `Key: value (inherited from <label>)`, where
   `<label>` is the API's `inherited.label` (the same text MarkDesk shows next
   to the value).
2. **Bridge shape.** The prompt attribute gains an optional
   `inheritedFrom?: string` in the TypeScript bridge type and an
   `inherited_from: Option<String>` field (`#[serde(default)]`, camelCase
   `inheritedFrom` on the wire) in the Rust `PromptAttribute`. An authored value
   sends no field, so the request stays compatible with an older UI build.
3. **Order.** Attributes keep the API order: authored values in source order,
   then inherited values.
4. **Prompt length.** The existing `PROMPT_MAX_BYTES` check covers the longer
   lines; no new limit.

## Alternatives considered

- Leave inherited values out of the prompt: rejected, the assistant would lose
  context the author sees next to the body.
- Send the whole `inherited` object (kind, file, profile) to Rust and format
  there: more surface for no gain; the label is the text the author sees.

## Trace

- Issue #1125; follows #1100 (desk API v4) and ADR-035 (assistant prompt,
  "trailer attributes (read-only context)").
