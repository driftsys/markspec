# MarkDesk UI layout brainstorm (parked)

Status: in progress, not approved. Epic #826. Parked 2026-11-30 so that the work
can continue in a later session.

## Agreed so far

These are the user's decisions:

- One product. There are no separate reader and prompter apps.
- The layout has three panes and follows the Claude app:
  - Left pane: a search bar at the top, tree tabs (Trace, Docs, Files), and
    account and settings at the bottom.
  - Middle pane: the conversation. The prompt is at the bottom centre. Entries
    and proposals appear as cards inside the conversation, not as a pinned card
    (option E).
  - Right pane: the document view.
- The middle pane can be hidden while the user browses. The document then takes
  the full width.

## Open proposals (not confirmed)

The mockup `layout-v6.html` marks each proposal with a numbered badge:

1. ⌘J shows and hides the conversation. While it is hidden, a floating "Ask…"
   bar over the document opens it again.
2. A 📎 chip above the prompt attaches the entry that is selected in the tree or
   the document. The user can detach it.
3. An agent edit arrives as a red/green diff card with Accept, Reject and Edit
   (ADR-036: agents propose, the author accepts).
4. Entry cards carry clickable chips for satisfies, verified-by and diagnostics
   (MSL codes). A click moves the tree and the document to the target.
5. The right pane can be hidden. It switches between the rendered view and the
   Markdown source.
6. The document highlights the entry that the latest card refers to and scrolls
   to it.

The user was also asked for any other change they want.

## Resume steps

1. Open `layout-v6.html` in the brainstorming visual companion, or in a browser.
2. Get the user's verdict on proposals 1 to 6, and on any other change.
3. Lay out the approaches, then write the design in this folder.
4. After the user approves the design, write the plan.

The earlier mockups (v1 to v5) were in a session scratchpad and are lost.
Version 6 contains the agreed layout.
