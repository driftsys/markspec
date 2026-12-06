# ADR-035: MarkDesk desktop authoring app

**Status:** Accepted **Date:** 2026-10-10 **Related:** ADR-005 (CLI
architecture), ADR-009 (Core / Profile Boundary), ADR-023 / ADR-028 (MCP
server), ADR-029 (whole-document formatting)

## Context

MarkSpec's authoring surfaces today assume an engineer: the CLI, the LSP server,
the VS Code extension, and the MCP server for coding agents. The people who own
what a product must do — product owners, business analysts, safety engineers,
architects — share the profile of Marie, the technical-writer persona of the
[authoring-experience spec](../spec/internal/markspec-authoring-experience.md):
domain-fluent, not a coder, WYSIWYG-minded. For them the editor, Markdown, Git,
and MarkSpec syntax are four barriers in front of the one thing they came to do.
MarkDesk is a desktop app that removes all four. Its spirit and journeys are in
[docs/product/markdesk.md](../product/markdesk.md); this ADR records how it is
built.

Two structural forces shaped the decisions:

- **The core is TypeScript, and it is large and tested.** `packages/markspec/`
  holds about 56k lines of production TypeScript (301 files) backed by about 75k
  lines of tests (349 files) — better than one line of test per line of code.
  The parser, validator, formatter, compiler, profile system, and MCP server
  that MarkDesk needs all live there. Any architecture that does not reuse that
  code verbatim starts by re-earning its correctness.
- **MarkSpec ships one binary.** `deno compile packages/markspec/main.ts`
  produces the only artifact; the LSP and MCP servers are lazily-imported
  subcommands of it (see the toolchain-distribution spec §2, which rejected
  separate binaries for version skew). A desktop app should consume that
  artifact, not fork it.

## Decision

MarkDesk is a React UI in a thin Tauri shell, talking over a loopback HTTP API
to a new `markspec desk --serve` subcommand of the existing binary. The core
stays TypeScript. Everything lives in this repository.

- [SAD_DESK_0001] Three-pane authoring scope for 1.0

  MarkDesk 1.0 shall present three panes: a navigator that shows the product as
  the traceability graph read top-down (stakeholder → system → software,
  hazards, tests), an assistant column, and a document pane with three modes —
  Spec (rendered, read-only), Edit (the entry form), and Source (a read-only
  drawer). The entry form shall be the only editing surface. MarkDesk shall not
  embed a WYSIWYG editor, a code editor, or an LSP client. Block editing of free
  prose is deferred to 2.0.

      Id: 01M4JXA5WQDWD7C2QPSBRJJ4JB

- [SAD_DESK_0002] Backend as a lazily-loaded desk subcommand

  The MarkDesk backend shall be `markspec desk --serve`, implemented under
  `packages/markspec/desk/` and dynamically imported by `main.ts` like the `lsp`
  and `mcp` subcommands, so no other command pays for it. It shall serve an HTTP
  and WebSocket API bound to 127.0.0.1 only, on a port chosen with `--port 0`,
  and shall reject any request that carries a non-loopback `Host` header. It
  shall also reject any request that lacks the per-launch nonce token, except a
  CORS preflight answered under SAD_DESK_0011. It owns the workspace and index
  service, the forge client, the agent adapters, and the secrets bridge. It
  ships inside the one `markspec` binary rather than as an additional compile
  target. When `--root` is given, the backend shall search only that folder and
  its parent folders for a MarkSpec project and shall exit with status 1,
  without printing a handshake, when it finds none; it shall not fall back to
  the process working directory. When `--exit-on-stdin-eof` is given, the
  backend shall stop and exit with status 0 when its standard input closes.

      Id: 01M4JXA5WQQY7VB23KBP23TRFK

- [SAD_DESK_0010] Origin allowlist for browser callers

  The desk backend shall reject with HTTP status 403 any request that carries an
  `Origin` header which is not an origin passed with `--allow-origin` or one of
  the three built-in Tauri origins: `https://tauri.localhost`,
  `http://tauri.localhost`, and `tauri://localhost`. The backend shall not apply
  this rejection to a request that carries no `Origin` header.

      Id: 01M55JJWA39HEQ7P5T2WXAQ805

- [SAD_DESK_0011] CORS preflight answered before the token check

  The desk backend shall answer an `OPTIONS` request from an allowed origin with
  HTTP status 204 before the backend checks the bearer token. The response shall
  carry these headers with these values: `Access-Control-Allow-Origin` with the
  request `Origin`, `Access-Control-Allow-Methods` with `GET, POST, OPTIONS`,
  `Access-Control-Allow-Headers` with
  `Authorization, Content-Type, If-Match, If-None-Match`,
  `Access-Control-Max-Age` with `600`, and `Vary` with `Origin`.

      Id: 01M55JNXSH4RRPH8Z1SQ6M1V54

- [SAD_DESK_0012] Read endpoints for documents, rendered entries, and source
  text

  The desk backend shall serve `GET /api/v1/documents?path=P`,
  `GET /api/v1/entries/{id}/html`, and `GET /api/v1/files?path=P`. The backend
  shall answer HTTP status 404 with code `not-found` for a `path` that is not
  the project-relative path of a Markdown or source file holding at least one
  entry without an `origin`, and shall require a `.md` extension for
  `/documents`. The backend shall answer HTTP status 400 with code `bad-request`
  for a request without `path`. The backend shall answer HTTP status 405 with
  code `method-not-allowed` for a request to these endpoints with a method other
  than `GET`, except an `OPTIONS` preflight from an allowed origin.

      Id: 01M5607VYZ373VZA9KAAYW1VZF

- [SAD_DESK_0034] Unique rendered chapter anchors

  The rendered chapter HTML shall carry at most one element `id` per display ID;
  the first entry in source order keeps it.

      Id: 01M6N62ET9MXYAPE8BH3A2HNBK

- [SAD_DESK_0013] Entity tag on rendered documents

  The desk backend shall send an `ETag` header with every HTTP status 200
  response to `GET /api/v1/documents`, with a value that changes when the
  document text or loaded profile chain changes, when a compiled entry's type or
  effective attribute row (key, value, or inherited source) changes in the
  document, or when an entry is added to or removed from the graph.

      Id: 01M684SWWG8YV437XGYAX63E0Q

- [SAD_DESK_0014] Conditional document requests

  The desk backend shall answer a `GET /api/v1/documents` request whose
  `If-None-Match` header names the current `ETag` of that document with HTTP
  status 304 and an empty body.

      Id: 01M684SWWGS4G5H2AFGZXZR43C

- [SAD_DESK_0015] Document revalidation in the UI

  The MarkDesk UI shall request the document of the selected entry, with the
  `ETag` of its cached render in `If-None-Match`, when the selection changes.

      Id: 01M684SWWGE4T4FEFXQJGKFWP2

- [SAD_DESK_0033] Document revalidation on window focus

  The MarkDesk UI shall request the document of the selected entry, with the
  `ETag` of its cached render in `If-None-Match`, when the app window receives
  focus.

      Id: 01M6N3AJ863R79A66VWM1R8B56

- [SAD_DESK_0016] Entity tag on the product tree

  The desk backend shall send an `ETag` header with every HTTP status 200
  response to `GET /api/v1/tree`, with a value that changes when an entry is
  added to the graph, removed from the graph, given a new title, type, or
  origin, or given a new Satisfies, Derived-from, or Verifies link.

      Id: 01M68C4ZFKF59N2GB7N8DVPZ2Y

- [SAD_DESK_0017] Navigator revalidation in the UI

  The MarkDesk UI shall request the product tree, with the `ETag` of the tree it
  holds in `If-None-Match`, when the app window receives focus.

      Id: 01M68C4ZFK8N9R31SRD2HBWZQA

- [SAD_DESK_0018] Conditional product tree requests

  The desk backend shall answer a `GET /api/v1/tree` request whose
  `If-None-Match` header names the current `ETag` of the tree with HTTP status
  304 and an empty body.

      Id: 01M68DXSB8YRCM72C3JRPM0ZR7

- [SAD_DESK_0019] Navigator state across an unchanged tree

  The MarkDesk navigator shall keep its expanded rows and its selection when a
  product tree request answers HTTP status 304.

      Id: 01M68DXSB8JCA37BRW532HC1K5

- [SAD_DESK_0020] Removed selected entry

  The MarkDesk document pane shall show a status message, not an error alert,
  when the selected entry is not in the product.

      Id: 01M68DXSB7RH4QVE2KSA33NTAE

- [SAD_DESK_0021] Proposal preview response

  The desk backend shall answer a valid `POST /api/v1/proposals/preview` with
  HTTP status 200 whose body carries the target entry's formatted proposed body
  next to its current body.

      Id: 01M69JMGZB8KSG1ESRH67CCFN1

- [SAD_DESK_0022] Preview without write

  The desk backend shall leave every product file unmodified while it answers
  `POST /api/v1/proposals/preview`.

      Id: 01M69JMGZBBFGQE706GG84J5W5

- [SAD_DESK_0023] Proposal apply

  The desk backend shall answer a valid `POST /api/v1/proposals/apply` with HTTP
  status 200 carrying the document `ETag` of the written file.

      Id: 01M69JMGZBHC4G74QHNRVGG64H

- [SAD_DESK_0024] Missing precondition

  The desk backend shall answer HTTP status 428 with code
  `precondition-required` for a proposal request without `If-Match`.

      Id: 01M69JMGZBTZS4ZSMSXHVGFN99

- [SAD_DESK_0025] Stale precondition

  The desk backend shall answer HTTP status 412 with code `precondition-failed`
  for a proposal request whose `If-Match` does not name the current document
  `ETag` or whose target entry is absent from the file's entries in the snapshot
  graph.

      Id: 01M69JMGZB7XP24KGG448W1H7B

- [SAD_DESK_0026] Splice-only write

  The desk backend shall make an applied file equal to the original file with
  only the target entry's body lines replaced.

      Id: 01M69JMGZB7ZT2XM3P1JEBV6F6

- [SAD_DESK_0027] Atomic write

  The desk backend shall write an applied file through a temporary file in the
  same folder that the backend renames over the original file.

      Id: 01M69JMGZBHXXKFDN7QKHD2KKN

- [SAD_DESK_0031] Applied body equals preview body

  The desk backend shall write, for an apply request that carries the same
  proposal text and the same `If-Match` tag as a successful preview request, the
  target body that the preview response returned.

      Id: 01M69Y6AAS5FHG7G8A2VQ0H2RM

The per-launch nonce token is the only credential of the desk API. The `Origin`
check limits which browser pages can call the API; it does not authenticate the
caller. The `tauri://localhost` origin is shared by every Tauri application on
the machine, a non-browser local process can send any `Origin` value, and
`--allow-origin http://localhost:5173` admits any page served on that port. The
nonce check therefore stays mandatory and must never be relaxed because the
`Origin` check passed.

- [SAD_DESK_0003] React UI in a thin Tauri shell with the binary as sidecar

  The UI shall live in `apps/markdesk/` as a React and Vite application. A thin
  Rust shell in `apps/markdesk/src-tauri/` shall own only the window, the
  installer, the updater, OS keychain access, the OAuth deep link, the folder
  picker, the recent-products store, the sidecar lifecycle, the location and
  execution of the assistant CLIs, and the assistant-settings store. The shell
  shall bundle the `markspec` binary as a sidecar, launch it with
  `desk --serve --port 0 --exit-on-stdin-eof --root` and the workspace path, and
  read the one-line JSON handshake (`url`, `token`, `apiVersion`, `root`) from
  its stdout, where `root` is the absolute path of the discovered product root.
  In development the shell shall run the sidecar from this repository's sources,
  not from a release.

      Id: 01M4JXA5WQCDQ77Y81K0G90BGK

- [SAD_DESK_0004] desk-api.json as the single API contract

  `schemas/desk-api.json` (OpenAPI 3.1) shall be the contract between the UI and
  the backend. The UI's typed client shall be generated from it, never written
  by hand, and the backend's tests shall validate their responses against it.

      Id: 01M4JXA5WQD6D97TT6AMP89X9C

- [SAD_DESK_0005] Core stays TypeScript

  MarkDesk shall reuse `packages/markspec/core/` unchanged through the desk
  backend. There shall be no Rust port of the core and no WASM build of it as
  part of MarkDesk; the existing WASM migration path for `parser/` and
  `formatter/` stays an independent, later decision.

      Id: 01M4JXA5WQ6BDBEQMXKB1F81Y1

- [SAD_DESK_0006] One Forge interface, GitLab first

  Forge access shall go through one `Forge` interface with a GitLab REST
  implementation first and a GitHub implementation as preview. The API shall
  cover repository listing, merge or pull request creation, request status, and
  whoami; `git` shall do clone, branch, commit, and push. MarkDesk shall not
  depend on the `glab` or `gh` CLIs. Authentication shall use the browser device
  flow or a pasted token, stored in the OS keychain; the same token shall serve
  both the REST API and git-over-HTTPS through a credential helper. When a
  GitLab token lacks `api` scope, proposing shall fall back to push options
  (`-o merge_request.create`).

      Id: 01M4JXA5WPQBZ6PVSCPE0WH0BB

- [SAD_DESK_0007] Agents propose, the author accepts, fmt gates every write

  The assistant shall drive Claude Code, Codex, and GitHub Copilot (the
  standalone `copilot` CLI), detected on PATH and in the standard install
  directories, headless, with the MarkSpec MCP server (`markspec mcp`) attached.
  Agents shall only propose changes; MarkDesk shall apply a change only on the
  author's explicit accept. Every write — the author's or an agent's — shall
  pass `markspec fmt` before the view refreshes. With no agent CLI installed,
  the assistant column shall show the setup card until the author dismisses the
  card. After the author dismisses the card, the assistant column shall show a
  pointer to Settings. Every other feature shall still work without an agent
  CLI.

      Id: 01M4JXA5WP5KAYFWTZARAGH031

- [SAD_DESK_0028] Prompt run without tools

  The MarkDesk shell shall start a prompt run only for an assistant whose
  arguments switch off every tool that reads a file, runs a command, or writes a
  file.

      Id: 01M69JMGZBAD95VDHYJTN321CT

- [SAD_DESK_0029] Prompt run timeout

  The MarkDesk shell shall kill the process group of a prompt run that runs
  longer than 120 s.

      Id: 01M69JMGZB4V44SJT9VXQ2Q7D8

- [SAD_DESK_0030] Accept before apply

  The MarkDesk UI shall call the apply endpoint only after the author activates
  Accept on the shown proposal.

      Id: 01M69JMGZB558VX8AKS3TH4S12

- [SAD_DESK_0032] Raw proposal on Accept

  The MarkDesk UI shall send to the apply endpoint the proposal text that it
  sent to the preview endpoint, not the body that the preview returned.

      Id: 01M69Y6AARB9TFM5WA2B0XC57W

- [SAD_DESK_0008] Two token layers and three typographic registers

  Styling shall use two token layers generated from `theme/tokens.yaml`:
  `--ms-*` for MarkSpec content, unchanged and identical to what the book
  renders, and `--md-*` for app chrome (the `app:` block). Chrome shall be
  monochrome with one ink-coloured primary action; colour shall only carry
  meaning. One window shall hold three registers: the document in Plex Serif
  15/24 on an A4 sheet, source in Plex Mono 12/19 on the same paper with only
  the gutter recessed, and the app in Plex Sans 13/18. Paul Tol shall remain the
  only categorical palette — vibrant in light mode, Tol light in dark mode,
  because vibrant blue reaches only 2.6:1 on a dark ground. The Source view
  shall not be a dark code editor.

      Id: 01M4JXA5WP1WZ22HJYJHF6N3R4

- [SAD_DESK_0009] One repository for CLI and app

  MarkDesk shall live in this repository. CI workflows for `apps/markdesk/`
  shall be path-filtered, as `vsix-verify.yaml` already is for the VS Code
  extension, and app releases shall use their own tag prefix (for example
  `markdesk-v*`), which the CLI's `v*` release trigger never matches.

      Id: 01M4JXA5WN174DN8AKM7WCMYRG

The walking skeleton that ships with this ADR implements the first slice of
SAD_DESK_0002 and SAD_DESK_0004: `markspec desk --serve` with its first read
endpoints (`GET /api/v1/tree`, `GET /api/v1/entries/{id}`; the document,
rendered-entry, and source-text endpoints follow under SAD_DESK_0012), loopback
binding, the nonce token, and the stdout handshake. It is hidden from
`markspec --help` until the API is a stable surface. It reuses the MCP server's
project service (`mcp/project.ts` — discovery, profile, delivered corpus, locked
upstreams, and an mtime-refreshed compiled cache) instead of building a third
index.

`GET /api/v1/tree` returns a flat graph, not a nested tree: `roots` (display
IDs), one node per entry, and one edge per (child, parent) pair, with a
refinement link kept over a verification link. Its size is proportional to
entries plus links, and the UI expands it lazily. A nested tree would rebuild an
entry under each of its parents, so its size grows with the number of
root-to-leaf paths, which is exponential in depth on diamond-shaped
traceability. Edges may form cycles; the lowest display ID of each link cycle
that has no parent outside the cycle is added as an extra root, so every entry
is reachable from a root. The change was breaking, so `DESK_API_VERSION`
became 2. The read-path endpoints of SAD_DESK_0012, project-relative file paths,
and the `root` handshake field were again breaking, so it became 3. Version 4
adds an `inherited` field to entry attribute items (#1100). The version 3
attribute item schema sets `additionalProperties: false`, so a client validating
against version 3 rejects items with that field. The contract is
`schemas/desk-api.json`.

### As built: the shell and the read path

The first MarkDesk app (DESK-1 local variant and DESK-6) opens a product from a
folder on the computer, shows the traceability graph in the navigator, and shows
the whole document an entry lives in. MarkDesk writes a product file only
through the desk apply endpoint, after the author accepts a proposal (see "As
built: the first prompt" below).

- **Opening.** The shell shows a native folder picker and keeps up to 10 recent
  products (folder path and name) in `recents.json` in the OS app-data
  directory. Opening a product writes nothing into the product folder. At launch
  it reopens the most recent product; a start screen appears only when there is
  none. A product menu lists recent products and "Open folder…". Choosing a
  subfolder opens the enclosing product, and the recent list stores the `root`
  from the handshake. A folder that is not a product is reported in one plain
  sentence; the sidecar's stderr sits behind a "Details" toggle.
- **Sidecar lifecycle.** One sidecar runs per opened product. When the author
  switches product, the shell starts the new sidecar first and stops the old one
  only after the new handshake succeeds. The shell holds the sidecar's stdin
  open, so the sidecar exits when the shell exits or crashes
  (`--exit-on-stdin-eof`). Debug builds run `packages/markspec/main.ts` with
  Deno and pass `--allow-origin http://localhost:5173`; release builds run the
  bundled binary and pass no `--allow-origin`, because the server has the Tauri
  origins built in. The shell checks the handshake `apiVersion` before the new
  sidecar replaces the old one: on a mismatch it stops the new sidecar, keeps
  the current product, and reports a version mismatch. The UI repeats the check
  against the version its client was generated against. A sidecar that exits
  before its handshake means "not a product" only when it exits with code 1 and
  prints "No MarkSpec project found"; any other early exit is a start failure.
- **Rendering.** The server renders documents with the book renderer
  (`renderChapterHtml`); the UI contains no Markdown renderer. The renderer
  gives each entry block a `data-display-id` and, for the first entry of each
  display ID in a chapter, a stable anchor (see SAD_DESK_0034), and wraps
  display IDs in a cross-reference element carrying `data-display-id`. In body
  prose and every attribute value except `Labels`, the renderer scans whole
  ID-character tokens. For each token it first tries an exact known ID, then
  splits on slashes only if every segment is nonempty and a known ID. If neither
  resolves, it removes trailing periods one at a time and retries after each
  removal until a match is found or no trailing period remains. Removed periods
  stay outside the links. The LSP reads the whole token under the cursor and
  requires at least three characters, while the renderer links exact known IDs
  at any length. `knownDisplayIds` is passed only by the desk endpoints; the
  `markspec book build` call sites are unchanged. The UI turns cross-references
  into navigation and opens ordinary web links in the system browser.
- **Images.** Images with a `data:` source are kept. Every other `<img>`,
  including `http(s)` sources, is replaced by a placeholder box with its alt
  text, because the content security policy blocks remote images and an `<img>`
  request cannot carry the bearer token.
- **Entries from outside the product.** Federated upstream entries and
  profile-delivered entries stay in the navigator, marked with their origin.
  Selecting one shows the single-entry rendering from
  `GET /api/v1/entries/{id}/html` with a read-only origin line, and no Source
  drawer. Entries that live in source-code doc comments also use the
  single-entry rendering.
- **Navigator.** A node's children are the nodes whose edge points to it.
  Refining children (`satisfies`, `derived-from`) come first, then verifying
  children (`verifies`) after a separator, each group in natural display-ID
  order. Every selection is a history step with Back and Forward. The navigator
  checks `GET /api/v1/tree` again when the window receives focus, the same
  trigger the document pane uses, so an entry added, removed, or renamed in
  another application shows when the author returns to MarkDesk. The shown tree
  stays on screen while it loads and the navigator stays mounted, so expanded
  nodes and the selection are kept. A failed refresh keeps the shown tree. A
  selected entry that is no longer in the product shows "`<ID>` is not in this
  product." in the document pane instead of an error. The check carries the
  tree's `ETag`; see "Navigator refresh (#842)" below.
- **Source drawer.** It shows the exact file text in Plex Mono with line
  numbers. In dark mode it follows the sheet paper colour, in line with
  SAD_DESK_0008.
- **Assistant column.** MarkDesk detects the three assistants each time a
  product opens. When no assistant is selected and the author has not dismissed
  the setup card, the column shows the card: one row per assistant with its
  state, a "Use" button for a ready assistant (and for an installed Copilot,
  whose sign-in only a Test can confirm), the sign-in command with a Copy button
  and a "Re-check" button for any assistant in the needs-sign-in state (a
  signed-out Claude Code or Codex, or a Copilot whose sign-in is not confirmed),
  and an "Install…" control that opens the install guide in Settings. "Not now"
  dismisses the card and the dismissal is stored. After dismissal, the column
  shows a pointer with a "Set up" button that opens Settings. When an assistant
  is selected, the column shows its name and state ("Ready", "needs sign-in", or
  "is not installed"), a disabled prompt box, and a "Settings" button. Settings
  holds the assistant choice, the Test, and the install guide. MarkDesk shows
  install and sign-in commands but never runs them and never opens a terminal.
  The prompt box and the propose and accept flow are described in "As built: the
  first prompt" below.
- **Assistant detection and Test.** The shell finds each assistant on PATH and
  in the standard install directories. A signed-out check is available for
  Claude Code and Codex (`codex login status` exits 1 when signed out and 0 when
  signed in). Copilot sign-in cannot be checked without running it, so only a
  successful Test confirms it, and a `failed` Test result clears that
  confirmation. A Test that ends normally without a reply is reported as
  `failed` but leaves the confirmation unchanged. A Test returns
  `{ outcome, reply, error }` with `outcome` one of `ok`, `usage`, `timeout`,
  `cancelled`, or `failed`. The Claude Code Test arguments omit `--max-turns`,
  which the installed `claude --help` does not list. The Test runs in a newly
  created directory with mode 0700 that must not already exist. On Unix, each
  assistant process runs in its own process group, and a timeout or cancel kills
  the whole group with `/bin/kill -KILL --
  -<pgid>`, because npm and Homebrew
  launchers start the real binary as a grandchild process. On Windows only the
  direct child is killed (Windows testing is #838). None of the three CLIs
  offers a folder-trust skip flag in its help output. The UI never receives an
  error field from the assistant provider: a failed detection shows the three
  assistants as not installed with the detail "Detection failed", and a failed
  settings load uses the defaults. Settings is reachable only from an open
  product.
- **Visual reference.** "Rendered like the published book" means the output of
  `markspec book build` with `theme/markspec.css`, not the mdBook site, which
  does not render entry blocks (ADR-033). IBM Plex fonts are bundled as WOFF2.
- **Toolchain.** The UI uses npm, a client generated by openapi-typescript from
  `schemas/desk-api.json` (committed, checked for staleness by
  `scripts/check_desk_client.sh`), and openapi-fetch. `apps/markdesk/` is not a
  Deno workspace member. A path-filtered workflow
  (`.github/workflows/markdesk.yaml`) type-checks, tests, and builds the UI,
  runs `scripts/check_desk_client.sh`, and on Linux runs `cargo fmt --check`,
  `cargo clippy --all-targets -- -D warnings`, `cargo test`, and
  `cargo test -- --ignored --skip manual_assistant_` for the shell. The ignored
  tests that CI runs start the real sidecar from `packages/markspec/main.ts`
  with Deno; the skipped `manual_assistant_*` tests need a signed-in Claude Code
  and run only by hand. The main CI workflow checks that the compiled `markspec`
  binary serves the desk handshake and stops when its stdin closes. Tests drive
  the UI against a mocked client; there is no end-to-end test of the real
  window, only a manual smoke test in `apps/markdesk/README.md`.
- **Document revalidation.** The UI keeps each rendered document with its `ETag`
  for the session of an opened product, and never reuses one without asking the
  server (SAD_DESK_0013 to SAD_DESK_0015 and SAD_DESK_0033). The tag is a quoted
  SHA-256 digest of the API version, the path, the display IDs of the file's
  entries, the types and effective attribute rows of those compiled entries
  (keys, values, and inherited source kinds, files, and profiles), a digest of
  all known display IDs (computed once per compiled graph), a digest of the
  current profile chain, and the text. The profile digest covers the ordered
  tiers' IDs, versions, and parsed manifests. The server computes it once per
  loaded chain and uses an empty field when no profile is loaded. Hashing all
  known display IDs covers cross-references that the renderer links after
  Markdown unescaping (`STK\_0001` renders as `STK_0001`). Adding or removing
  any entry therefore re-renders every document once. A title edit in another
  file keeps the tag. A 304 skips rendering. The UI reads the selection again
  when the selection changes and when the window receives focus; an edit made in
  another application shows when the author returns to MarkDesk. The scroll
  position moves only when the rendered HTML or the selection changes, so a 304
  leaves the view as it is. Preflight responses allow the `If-None-Match`
  request header (and, since #837, `Content-Type` and `If-Match`; see
  SAD_DESK_0011), and responses to an allowed origin carry
  `Access-Control-Expose-Headers: ETag, Retry-After`. Revalidation shipped with
  `apiVersion` 3.

  After checking the allowed path, the server reads the file before and after
  fetching the compiled graph. The render and its tag use that graph and the
  matching text. Preview and apply check `If-Match` against the same kind of
  snapshot. If the two reads differ on each of three attempts, the server
  answers 503 `file-changing` with `Retry-After: 1`. The project service behind
  the handler (`mcp/project.ts`) records each file's pre-read modification time
  and the hash of the content the compile read. A failed compile read forces a
  recompile on the next check. On a filesystem with coarse timestamps, an edit
  within the same modification-time tick as the pre-read stat can go undetected
  because the mtime fast path skips the hash check when the timestamp is
  unchanged (#1124).
- **Inherited attributes (#1100).** Rendered documents and entries show each
  inherited attribute value with its source. Inherited labels show the source in
  a tooltip. API version 4 adds an optional `inherited` object to each attribute
  item in `GET /api/v1/entries/{id}`. It carries the source kind, the file and
  profile when available, and a display label. An inherited `Discipline` appears
  when the entry uses it as a fallback.
- **Navigator refresh (#842).** `GET /api/v1/tree` carries a strong `ETag` too:
  the quoted SHA-256 digest of the serialized tree, which embeds `apiVersion`
  (SAD_DESK_0016). Each tree node holds the display ID, title, type, core kind,
  and origin of an entry, and the edges hold the Satisfies, Derived-from, and
  Verifies links only, so a change to any other attribute keeps the tag. The
  tree is built from the compiled graph in a fixed order, so an unchanged graph
  yields the same tag across mtime-refreshed compiles. The server builds the
  tree and its tag once per compiled graph, and a matching `If-None-Match` gets
  304 with no body (SAD_DESK_0018). In the UI, one `RefreshProvider`
  (`apps/markdesk/src/app/refresh.tsx`) under the product holds a revision
  counter, bumped on window focus (SAD_DESK_0017). The navigator and the
  document pane both revalidate on the revision. The provider also exposes
  `refresh()`, which the prompt flow calls after an accepted write (#837). The
  navigator keeps the tree it holds while it checks, so the `Navigator`
  component is not remounted and expanded rows survive. A 304 returns the same
  cached object and replaces nothing (SAD_DESK_0019). A changed tree replaces
  the model in place, and a removed entry has no row. When the selected entry is
  gone, the document pane shows a status line that names it, and the selection
  stays in the history (SAD_DESK_0020). A failed check after a successful load
  keeps the tree shown and logs a warning; a successful check clears an earlier
  load failure. The held tree is tied to the client of the open product, so a
  tree from another product is never sent. Navigator refresh shipped with
  `apiVersion` 3.

### As built: the first prompt

- **Flow (#837).** The author selects one entry and types an instruction in the
  prompt box of the assistant column; Enter or Send submits, Shift+Enter inserts
  a new line. At submit the UI reads the document `ETag` first, then the entry.
  The shell runs the prompt, and the column shows "Waiting for <assistant>…"
  with a Cancel button. The UI removes one surrounding code fence from the reply
  and sends the body to `POST /api/v1/proposals/preview` with the submit-time
  tag in `If-Match`. The column then shows a word-level diff: a "Current" block
  with removed words struck through and a "Proposed" block with added words
  marked. Accept sends the same change to `POST /api/v1/proposals/apply` with
  the same tag and then calls `refresh()`; Reject or Escape discards the
  proposal and writes nothing (SAD_DESK_0030). Each failure is one sentence in
  the column, for example "This file changed since the proposal. Ask again."
  (instruction kept) for a 412. A failed assistant run reports the first
  non-empty line of its stdout, else of its stderr, else `exit code <n>`. The
  prompt box is disabled, with a one-line reason, in several cases, among them
  an entry with an origin, an entry in a source file, an entry with an empty
  body, an assistant that is not installed, needs sign-in or has no prompts, and
  while a Test runs. The proposal wire format is a list of changes
  `{ displayId, kind: "body", body }`; this story accepts exactly one change of
  kind `body`. Proposal preview shipped with `apiVersion` 3.
- **UI details.** A proposal belongs to one entry: selecting another entry
  cancels the run or discards the proposal, and nothing is written. A write in
  progress is the exception: it survives a selection change, the box stays busy
  until the apply ends, and a failed apply is still reported. The column's
  Settings button is disabled while a write is applying, because leaving the
  column unmounts the panel. Focus moves to Cancel while the assistant runs and
  to the proposal container when the proposal appears, so Tab reaches Accept
  next. Focus never moves to Accept by itself, so a Space or Enter pressed on
  the page body cannot write the file (the UI side of SAD_DESK_0030). When the
  flow ends, focus returns to the box, unless the author moved focus outside the
  panel. The Enter that ends an IME composition does not submit. When the
  submit-time read of the document or the entry fails, the column says "MarkDesk
  could not read this entry."; a refusal with `entry-trailer-invalid` says "This
  entry's trailer has a problem. Run markspec check and fix it first." A lost
  connection (a `DeskError` with status 0) during the submit-time reads or the
  preview returns the column to idle without a sentence, and the app's
  lost-connection banner reports it. An apply that fails with status 0 says
  "MarkDesk lost the connection during the write. The file may have changed."
  and calls `refresh()`, because the write may or may not have happened. A known
  gap: the product menu's Settings item and opening another product still
  unmount the panel during a write; the write completes, but a failure is then
  not reported.
- **Write path.** Preview and apply run the same pipeline
  (`packages/markspec/desk/proposals.ts`), with the checks in this order: 428
  `precondition-required` when `If-Match` is missing; 422 `proposal-too-large`
  for a request body over 124 096 bytes (the handler stops reading there); 400
  for a request body of the wrong shape; 404 `entry-not-found` and 409
  `entry-read-only` or `entry-not-markdown` for the target entry; 404
  `not-found` when the file is not a readable project file inside the root; 409
  `entry-file-not-utf8` when the file's bytes are not valid UTF-8 (a lossy read
  would change those bytes on write); 503 `file-changing` when the reads around
  the graph lookup differ on all three attempts; 412 `precondition-failed` when
  the entry no longer belongs to the file or `If-Match` does not name the
  current tag with the strong comparison; 422 `format-failed` when the prose
  formatter cannot load; then the pipeline refusals (409 `entry-body-empty`,
  `entry-trailer-invalid`; 422 `proposal-empty`, `proposal-too-large` above 20
  000 characters before or after formatting, `proposal-changes-entries`,
  `format-failed`). After the checks come the `markspec fmt` formatter on a
  candidate text, then a splice of only the formatted target body into the
  current file text with `replaceEntryBody` (`core/formatter/entry_body.ts`).
  Accept sends the raw proposal (the reply after one surrounding fence is
  removed), the same text the preview received, not the preview body
  (SAD_DESK_0032). Apply runs the preview pipeline exactly once on it. The
  formatter is deterministic and `If-Match` makes the file the one the preview
  saw, so the body written is the preview body (SAD_DESK_0031), and apply
  refuses everything the preview refuses. Sending the preview body back would
  format it a second time, and the formatter is not idempotent on its own
  output: a second format can drop a tab at a wrap point. Every written body is
  the output of the `markspec fmt` formatter. The splice keeps every other byte:
  other entries, prose, front matter, line endings, and a UTF-8 BOM
  (SAD_DESK_0026). A reparse must give the same entries with the same IDs, and
  the same title and trailer for the target, or the change is refused. A target
  whose display ID two entries of the file share is refused with
  `proposal-changes-entries`. An `MSL-F900` on the target refuses with
  `format-failed`; `MSL-F012` is not shown. A known limit: a task list item with
  a continuation line is not kept by the formatter (task lists are an excluded
  construct, MSL-B042), so a proposal of that shape gets `MSL-F900` and is
  refused with `format-failed`. The preview shows the formatted current body, or
  the current body as written when formatting would lose or move its words.
  Apply writes through `DeskSource.writeFile`, which the server backs with
  `writeTextFileAtomic` (`desk/write.ts`): a new temporary file in the same
  folder, given the original file's mode, then renamed over the original
  (SAD_DESK_0027). A file without the owner write bit is not replaced, and apply
  answers 500 `write-failed`. Applies are serialized in the handler, so a second
  Accept on the same tag answers 412 and writes nothing. Just before the write,
  apply reads the file again and answers 412 when its bytes changed, so a save
  from another application during the pipeline is not overwritten; the time the
  pipeline takes on a large file is not measured. A save in the short time
  between that read and the rename is still lost. The rename gives the file a
  new inode: only the mode of the original is copied, so its owner, group, ACLs,
  and extended attributes are not kept, and a hard link to the original keeps
  the old content. A process killed between the create of the temporary file and
  the rename leaves a hidden `.<name>.markdesk-<hex>.tmp` file in the product
  folder; nothing removes it. The response carries the new document `ETag`. A
  write failure answers 500 `write-failed`.
- **Prompt run.** The shell builds the prompt from a fixed template with the
  entry's title, current body, effective trailer attributes (read-only context),
  and the instruction, and passes it as an argument. Inherited attribute values
  stay in the prompt and read `Key: value (inherited from <label>)`, where the
  label is the API's `inherited.label`, the same text MarkDesk shows beside the
  value or in a tooltip for labels. The shell omits blank source labels and
  replaces each CR or LF in a source label with a space. The marker identifies
  defaults such as `Allocated-to` or `Discipline` as inherited context for a
  body rewrite (#1125). The bridge attribute carries an optional `inheritedFrom`
  string (Rust `inherited_from`, serde default), so a request from an older UI
  build still deserializes. Attributes keep the API order: authored values, then
  inherited values. A prompt over 100 000 bytes is refused before any process
  starts. The run reuses the Test machinery: a fresh empty temporary folder with
  mode 0700, never the product folder; its own process group; a 120 s timeout
  and a cancel that kill the whole group (SAD_DESK_0029). A reply over 20 000
  characters is refused. A prompt run and a Test share one guard and never
  overlap; the second one gets "An assistant run is already in progress." Only
  Claude Code runs prompts (SAD_DESK_0028), with
  `-p <prompt> --output-format text --tools "" --strict-mcp-config
  --setting-sources "" --disable-slash-commands --no-session-persistence
  --append-system-prompt <text>`.
  `--tools ""` removes the built-in tools, `--strict-mcp-config` without
  `--mcp-config` drops user MCP servers, `--setting-sources ""` stops user,
  project, and local settings, so the hooks and plugins those settings files
  enable do not run (managed policy settings, the plugins built into Claude
  Code, and user `CLAUDE.md` files still load), and the appended system text
  tells the model it has no tools, which stops it from writing tool calls as
  text until the timeout. Ignored manual tests (`manual_assistant_*`) check this
  on a signed-in Claude Code: the init event reports no tools, no MCP servers,
  and no hook; a prompt that asks to read a file outside its folder does not get
  the file content into the reply; and a prompt that asks to run a command or
  write a file leaves no file behind. The read, command, and write checks also
  pass when the model declines without trying, so they show that the action did
  not happen, not that it was blocked. CI skips them, so a Claude Code release
  that changes what `--tools ""` does is not caught automatically. Codex and
  Copilot stay disabled with "Prompts are not yet available for <assistant>.":
  `codex exec --help` lists no option that blocks file reads
  (`--sandbox read-only` still allows reads), and the Copilot
  `--available-tools` option could not be proven by the manual test. A known
  gap: a cancel that arrives before the shell run takes its guard is lost, so
  that process can run for up to 120 s; the UI ignores its late result.
- **Deviation from SAD_DESK_0007.** No `markspec mcp` server is attached to the
  assistant in this story. The entry text is in the prompt, and an assistant
  with no tools can neither read nor write, so an MCP server would add nothing.
  Attaching it belongs to the first feature that needs more context than the
  prompt carries.

## Alternatives rejected

### A nested tree with stubs for shared subtrees

Keeping the nested response and emitting each shared subtree once, with `ref`
stubs elsewhere, would still hand the UI a recursive shape. Which parent holds
the full subtree would depend on sort order, which is harder to reason about
than a flat graph.

### Keeping `apiVersion` 1 for the graph response

The version constant exists to signal breaking changes, and the handshake
carries it so the shell can detect a mismatch. Changing the tree shape without a
bump would hide the break.

### All-Rust (Tauri UI plus a Rust port of the core)

A single-language Rust stack would give the smallest binary and one toolchain.
It would also mean re-implementing about 56k lines of TypeScript whose behaviour
is pinned by more than its own weight in tests, then keeping two cores in
agreement — or freezing the TypeScript one, which still serves the CLI, the LSP,
the MCP server, and the npm package. The port buys nothing an author can see.
The shell is Rust because Tauri is; the logic is not.

### Two repositories (CLI and app)

Separate repositories would isolate CI and release cadence. Both costs are
already solved here: path-filtered workflows keep app CI off CLI changes and
vice versa, and a separate tag prefix gives the app its own release line. What
two repositories would add is real cost — the app's dev mode runs the backend
from source, the API contract would have to be versioned and published across a
repository boundary, and every backend change would need a coordinated pair of
merge requests.

### Solid instead of React

Solid's fine-grained reactivity is attractive for a large tree view, but React
is what the existing 56k-line TypeScript codebase's contributors and the coding
agents that help write it are most reliable with. Settled; not to be
re-litigated per component.

### Embedding an editor or an LSP client

An embedded Monaco/CodeMirror with the MarkSpec LSP would be quick to build and
would turn MarkDesk into a second VS Code — exactly what it is not. Engineers
keep their editor; Marie gets a form.

### Wrapping `glab` / `gh`

Shelling out to the forge CLIs would save writing a REST client but adds two
installs, two auth stores, and output formats MarkDesk does not control. The
REST surface MarkDesk needs is four calls.

### A separate `markspec-desk` binary

A desk-only compile target (`desk/main.ts`) would make the sidecar smaller: it
would leave out Typst, the tree-sitter grammars, and every subcommand the desk
does not call. It would not reduce version skew — the app bundles its own
backend either way, so the engineers' installed `markspec` can always differ
from it. It was rejected for 1.0 because the assistant attaches `markspec mcp`
to the agents it runs: with the full binary as sidecar, the desk, `fmt`, and the
agents' MCP server are one file at one version, and the release pipeline is
unchanged (toolchain-distribution spec §2). If sidecar size becomes a problem, a
desk-only entry point is a small, local change that this decision does not
block.

### A fixed Vite dev origin, a `*` wildcard, or preflight header validation

The Origin policy (SAD_DESK_0010, SAD_DESK_0011) rejected three simpler shapes.
Always allowing `http://localhost:5173` would admit any local page on that port;
the nonce would still protect the data, but the opt-in `--allow-origin` flag
keeps the default policy at the Tauri origins only. Answering every preflight
with `*` would remove the Origin check as an additional protection layer next to
the Host guard and the nonce. Validating `Access-Control-Request-Method` and
`Access-Control-Request-Headers` on preflight adds code without adding
protection, because the browser enforces the response headers itself.

### A file watcher that pushes changes to the UI

Watching the product folder in the server (`Deno.watchFs`) and pushing a change
event to the UI over server-sent events would refresh a document while the
window stays in the background. It needs a push channel that the desk API does
not have, and file watchers behave differently on macOS, Linux, and Windows. The
server already finds changed files on each request using the mtime-refreshed
compiled cache and fresh document reads. A conditional request when the
selection changes or the window receives focus gives the same result for a
single author at the cost of one request.

### Comparing the tree in the UI instead of tagging it

The UI could fetch the full tree on every focus and replace its state only when
the JSON differs. That needs no API change, but it sends the whole tree on every
focus and gives later writes (#837) no server-side check to reuse. A tag on the
tree costs one hash and lets an unchanged tree answer with an empty 304.

### One revision token for the whole product

A single revision for the product, returned with each response, is simpler than
a tag per document, but any edit anywhere would discard every cached render. A
tag computed from the inputs of one render keeps the cache for documents the
edit cannot change.

### Graph generation in the tag, snapshot-hash comparison, file locking

Three ways to make the tag and the render consistent were rejected (#1124). A
compile counter in the tag would change the tag of every document on each
recompile and drop every client cache on an edit elsewhere. Comparing the text
hash with the snapshot hash of the graph, and forcing a recompile on mismatch,
needs a new `DeskSource` method and still depends on the snapshot being right.
Locking the file during the request is not portable, and other editors do not
honour advisory locks. Reading the file before and after the graph lookup, with
a bounded retry, needs none of these.

### Forge sign-in and clone as the first step

DESK-1 as written starts with forge sign-in and a clone. Both need the GitLab
connection that DESK-5 (propose) also needs, so they ship together with DESK-5.
The first release opens a folder that is already on the computer.

### A start screen on every launch

Showing the start screen at every launch was rejected. Reopening the last
product, with a product menu for the others, gets the author back to work in
zero steps.

### One entry per page in the Spec view

Rendering only the selected entry and its links was rejected because it does not
match "renders as the published book". The Spec view shows the whole document,
scrolled to the entry and highlighted. The single-entry rendering remains as the
fallback for entries in source files and for upstream and delivered entries.

### Free or local assistants for the next story

An opencode plus Ollama or local-model option was considered and dropped. Cloud
free tiers raise data-governance concerns, OpenCode Zen still needs an account,
and local models need 16 to 32 GB of RAM. The assistant-setup story supports
Claude Code, Codex, and GitHub Copilot only, detects installation and sign-in,
offers a guided installation, and never installs silently.

### The mdBook site as the visual reference

The published site is built by mdBook (ADR-033), which does not render entry
blocks, so it cannot be the parity target for the Spec view.

### Whole-document proposals

A proposal that rewrites the whole document is more flexible, but a long diff
turns Accept into a review task, and authors start to accept without reading.

### A new entry under the selected one as the first prompt feature

Adding a new entry is common, but it needs ID minting and placement rules. It
comes as a later prompt feature on the same flow.

### Sending the full inherited object to the shell

Sending the full `inherited` object would add kind, file, and profile fields to
the bridge contract. The shell only uses the display label to build the prompt.

### The Tauri shell writes the file

A second writer would need its own path checks in Rust, and a write followed by
a separate `markspec fmt` run would leave an unformatted file on disk when
formatting fails.

### The assistant CLI writes the file

This breaks the rule that agents only propose, and text inside product files
could steer the agent into other writes.

### Writing the formatter's whole output

Writing the whole formatted document would reformat text outside the proposal in
files that were not already formatted.

### A content hash of the file as the precondition

A content hash instead of the document `ETag` would give fewer refusals after
unrelated changes, but it adds a second tag format. The existing tag is good
enough for one author.

## Consequences

- Authors get a door into MarkSpec repositories that needs no knowledge of
  Markdown, Git, or MarkSpec syntax, while the repository content stays exactly
  what the CLI produces.
- The backend reuses the core verbatim; every rule the CLI enforces, the desk
  enforces, with no second implementation to drift.
- `markspec` gains a long-running HTTP server. It binds loopback only and
  demands a nonce, but it is a new attack surface on the author's machine and
  each new endpoint must keep that posture.
- The repository gains a Node/npm toolchain (Vite, React) and a Rust toolchain
  (Tauri) alongside Deno, each confined to `apps/markdesk/`.
- The MCP project service becomes shared infrastructure for two servers. It
  should move out of `mcp/` into a module both import. The first prompt (#837)
  added desk writes through `desk/write.ts` while the desk server still imports
  `mcp/project.ts`; the move is deferred to a follow-up and is due before the
  desk grows a WebSocket.
- The bundled binary is the full `markspec` CLI, so the desktop install is
  larger than a purpose-built backend would be.

## Open questions

These are deliberately left open.

1. **Offline propose queue.** Should a proposal made without network be queued
   and pushed later, and how does the author see a queued proposal?
2. **SQLite index cache.** Does the desk need the on-demand SQLite index
   evaluated in ADR-020 for large products, or is the in-memory compiled cache
   enough for 1.0?
3. **Multi-repository products via Repofolio.** How does the navigator show a
   product whose stakeholder, system, and software layers live in different
   repositories?
