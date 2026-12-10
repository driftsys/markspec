# VS Code extension

The **MarkSpec** extension (`driftsys.markspec-ide`) provides first-class editor
support for MarkSpec documents and source-file doc comments. It speaks the
Language Server Protocol (LSP) and delegates to the same `markspec` binary you
use on the command line.

## Features

| Feature                  | Description                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Real-time diagnostics    | Validation errors and warnings inline as you type                                                           |
| Entry block completions  | `- [` → full block scaffold; replaces a `]` that the editor closed after the cursor                         |
| ID reference completions | `Satisfies:` → pick a display ID of the workspace, except the entry's own; adds the space                   |
| Type completions         | `Type:` → core types + profile-declared types                                                               |
| Hover                    | Hover a display ID to preview the entry's title, type, body, and inherited values with their sources        |
| Go-to-definition         | `F12` on a display ID jumps to the entry's source location                                                  |
| Find all references      | `Shift+F12` lists every file that references a display ID                                                   |
| Workspace rename         | `F2` renames a display ID across the entire workspace                                                       |
| Document outline         | Outline view lists every entry in the file                                                                  |
| Workspace symbol search  | `Ctrl+T` fuzzy-searches entries by display ID or title                                                      |
| Folding                  | Each entry block is collapsible                                                                             |
| Document highlights      | Cursor on a display ID highlights every occurrence in the file                                              |
| Code lens                | Per-entry inline lenses: "↑ N dependents" and "↓ Satisfies: ID — Title"                                     |
| Inlay hints              | Per-entry hints show the resolved type, dependent count, and inherited values as `Key: value (from source)` |
| Document links           | A `Source:` file path or `http(s)` URI is clickable (`:<line>` opens that line)                             |
| Document formatting      | `Shift+Alt+F` runs the same code path as `markspec fmt` on the buffer                                       |
| Semantic tokens          | Display IDs, ULIDs, modal verbs, EARS triggers, and typl tokens are syntax-highlighted                      |
| Quick fixes              | One-click fixes for MSL-M060 (uppercase modal), MSL-A030 (generated attr), `.feature` headers               |

### `.feature` files

The language server supports Gherkin `.feature` files that have `# [ID]` headers
(see [Entries in `.feature` files](feature-files.md#editor-support)). The
extension sends `.feature` buffers to the server. Its document selector matches
the file pattern `**/*.feature`, with no language filter, so the server receives
the buffer whichever language id an installed Cucumber extension gives the file.
The extension also forwards disk events of `.feature` files, as it does for
Markdown files.

The server starts only in a workspace that contains a `.markspec.yaml`, or when
one is created later. Opening a `.feature` file outside a MarkSpec project does
not start it. The extension's language and grammar contributions below are
declarative, so they apply even where the server does not run. Once started, the
server keeps running for the session: deleting the `.markspec.yaml` does not
stop it; reload the window to stop it.

**Language and highlighting.** The extension contributes the language `feature`
(alias `Gherkin`, extension `.feature`). Its language configuration sets only
the `#` line comment, so the toggle-comment command works. It sets no brackets
or auto-closing pairs, so it cannot override the ones that another extension
registers for the same language id. The extension contributes a TextMate grammar
(scope `source.feature.markspec`) that colours:

- the Gherkin keywords `Feature`, `Rule`, `Background`, `Scenario`,
  `Scenario Outline`, `Scenario Template`, `Examples`, `Example`, `Scenarios`
  and the step keywords `Given`, `When`, `Then`, `And`, `But` and `*`;
- tags (`@tag`), doc strings, table cells and `<parameter>` placeholders;
- the MarkSpec header: the display ID and title of a `# [ID] Title` line and the
  key and value of a `# Key: value` trailer line. A `#` line that does not have
  this shape stays an ordinary comment.

The keywords are English only. A `# language:` directive does not change them.

**Cucumber extensions.** Two Cucumber extensions exist, and VS Code gives one
language id to each file, so they behave differently:

- _Cucumber (Gherkin) Full Support_ (`alexkrechik.cucumberautocomplete`) uses
  the language id `feature` and the grammar scope `text.gherkin.feature`. The
  MarkSpec extension adds an injection grammar to that scope, so the header
  colours appear while that extension keeps its own colouring. If VS Code picks
  the MarkSpec grammar for the file instead (the last registered grammar for a
  language id wins), the MarkSpec grammar colours the headers directly. In that
  case the scopes of the other extension and its own injections do not apply.
- The official _Cucumber_ extension (`CucumberOpen.cucumber-official`) uses the
  language id `cucumber` and contributes no TextMate grammar. Its colours come
  from semantic tokens of its own language server, so the MarkSpec grammar and
  injection do not colour the headers in a file that has the id `cucumber`.

Both `feature` and `cucumber` claim `.feature`, and one language id applies to a
file. To use the official Cucumber extension's language server, associate the
extension with the id `cucumber` in your settings:

```json
{
  "files.associations": { "*.feature": "cucumber" }
}
```

In a MarkSpec project, MarkSpec still receives the file through the pattern
selector, so its diagnostics, hover, outline and the other features work
whichever id applies.

### Nested projects

Nested projects inherit `.gitignore` rules from the outermost enclosing project
when the language server discovers their roots and indexes their files, even
when the workspace is opened at an inner project. Directly opening a file in an
ignored folder outside every known project root that contains its own
`.markspec.yaml` can create a separate project context there, unlike CLI
resolution. That project and the projects below it do not inherit the ignore
rules of the project that hides it. The primary project's walk starts at its own
root; each project applies its own `.markspec.yaml` `exclude:` list. A document
in a separate git checkout (a folder with a `.git` file or folder, such as a
linked worktree) nested in the project belongs to the checkout's own project
when the checkout holds a `project.yaml` or `.markspec.yaml`, like the CLI. The
language server creates that project when you open the document, and the
enclosing project's `.gitignore` files do not apply inside the checkout.

### Upstream entries (federated projects)

When a project locks upstream repositories (`dependencies:` / `references:` in
`project.yaml`, resolved by `markspec lock`), the imported entries appear in the
editor as read-only citizens:

- **Completion** offers their display IDs with an `— from <name>@<version>`
  badge, so you can see an ID is imported, not local.
- **Hover** renders the imported entry the same as a local one.
- **Go-to-definition is a no-op** — an upstream entry lives in another
  repository and has no file in this workspace to open.
- **Rename and formatting never touch them**, and no diagnostics are published
  against them; their validation happened in their own repository.

## Install

**VS Code Marketplace:**

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2. Search for **MarkSpec**.
3. Install `driftsys.markspec-ide` — or run
   `code --install-extension driftsys.markspec-ide`.

**Open VSX** (VSCodium, Cursor, Gitpod, …):
<https://open-vsx.org/extension/driftsys/markspec-ide> — or
`codium --install-extension driftsys.markspec-ide`.

The extension starts the language server only in a **MarkSpec project** — a
workspace that contains a `.markspec.yaml` activator (per ADR-008). In a plain
Markdown or source repository with no `.markspec.yaml` it never spawns the
language server, never indexes, and never writes a `.markspec/` directory. The
grammars and the commands (**MarkSpec: Show Output**, **MarkSpec: Install CLI to
PATH**) work in every workspace; outside a MarkSpec project, **Show Output**
opens the MarkSpec output channel, which stays empty because no server runs. Run
`markspec init` (or add a `.markspec.yaml`) to turn a workspace into a MarkSpec
project.

## Configuration

All settings live under the `markspec.` prefix in VS Code settings.

| Setting                 | Default      | Description                                                |
| ----------------------- | ------------ | ---------------------------------------------------------- |
| `markspec.server.path`  | `"markspec"` | Path to the `markspec` binary. Override if not on `PATH`.  |
| `markspec.server.args`  | `["lsp"]`    | Arguments passed to the binary to start the LSP server.    |
| `markspec.trace.server` | `"off"`      | LSP protocol trace level: `off`, `messages`, or `verbose`. |

**Example** — binary in a project-local path:

```json
{
  "markspec.server.path": "${workspaceFolder}/.bin/markspec"
}
```

## Logs

In a MarkSpec project the language server writes an event log to
`<project>/.markspec/lsp.log`, where `<project>` is the directory of the first
`.markspec.yaml` the server finds (at or above the workspace root, else the
first one below it). The log rotates at 1 MB and keeps three files. The first
time it opens that file it drops a self-ignoring `.markspec/.gitignore` (`*`)
alongside it, so the log never shows up in `git status` — you do not need to add
anything to your repository's `.gitignore`. A workspace with no `.markspec.yaml`
at, above, or below its root gets no `.markspec/` directory at all. Override the
location with the `markspec.trace.logPath` setting (or the `MARKSPEC_LSP_LOG`
environment variable); an explicit path writes the log regardless of project
membership. Set `MARKSPEC_LSP_LOG_OFF=1` to disable logging entirely.

## Schema validation

MarkSpec publishes JSON Schemas for its config files at
`https://driftsys.github.io/markspec/schemas/<name>/v1.json`:

| File                    | Schema                       |
| ----------------------- | ---------------------------- |
| `.markspec.yaml`        | `…/schemas/markspec/v1.json` |
| profile `markspec.yaml` | `…/schemas/profile/v1.json`  |
| `markspec.lock`         | `…/schemas/lock/v1.json`     |

**YAML files** (`.markspec.yaml`, profile `markspec.yaml`). `markspec init`
writes a `$schema:` key into generated `.markspec.yaml` files, which the
[YAML Language Server](https://github.com/redhat-developer/vscode-yaml) reads
automatically. To add it by hand:

```yaml
$schema: https://driftsys.github.io/markspec/schemas/markspec/v1.json
profiles:
  - npm:@example/base@1.0.0
```

Or map by filename in VS Code `settings.json`:

```json
{
  "yaml.schemas": {
    "https://driftsys.github.io/markspec/schemas/profile/v1.json": "**/markspec.yaml"
  }
}
```

**Lockfile** (`markspec.lock`, TOML). `markspec lock` writes a `#:schema`
directive on the first line, which the
[Even Better TOML](https://taplo.tamasfe.dev/) extension reads:

```text
#:schema https://driftsys.github.io/markspec/schemas/lock/v1.json
```

## MCP server

The extension also registers MarkSpec as an MCP server so Claude and other AI
agents can query your entry graph directly from inside the editor.

No extra configuration is required — the extension reads `markspec.server.path`
and registers the MCP server automatically. In VS Code with Copilot or Claude
extension enabled, the server appears as **MarkSpec** in the agent tool list.

The server starts in the first workspace folder and covers every MarkSpec
project under it. Other folders of a multi-folder workspace are not covered.

## Neovim / other LSP clients

Any editor that supports LSP can use `markspec lsp`. Example Neovim (lazy.nvim)
configuration:

```lua
require("lspconfig").markspec.setup({
  cmd = { "markspec", "lsp" },
  filetypes = { "markdown" },
  root_dir = require("lspconfig.util").root_pattern("project.yaml"),
})
```

Generate the full configuration snippet for your editor:

```sh
markspec lsp install --editor neovim
markspec lsp install --editor zed
markspec lsp install --editor vscode   # prints JSON config block
```

Pin a specific binary path (default writes the invoked binary name, which
resolves via `PATH` and survives package-manager upgrades):

```sh
markspec lsp install --editor neovim --binary-path /opt/markspec/bin/markspec
```

## Troubleshooting

**Language server never starts**

- The extension starts the server only when the workspace contains a
  `.markspec.yaml`. Add one (or run `markspec init`) to mark the folder as a
  MarkSpec project.

**Extension activates but shows no diagnostics**

- Confirm the binary is on `PATH`: `markspec --version` in a terminal.
- Check the MarkSpec output panel (**View → Output → MarkSpec**) for LSP errors.
- Confirm the file extension is recognised — that's the only gate for whether a
  file's diagnostics publish at all (`.md`, `.feature`, or a supported source
  extension).
- In source files, hover/completion/go-to-definition/rename additionally require
  the cursor to be within ~20 lines of an entry marker or trace attribute
  keyword — but this proximity rule doesn't apply to `.md` files, and it doesn't
  gate diagnostics at all.

**Markdown files are not formatted by MarkSpec**

- Another extension may be set in `[markdown]` `editor.defaultFormatter`. That
  setting takes over and VS Code never asks MarkSpec to format.
- The extension shows a notification when the MarkSpec project is detected and
  MarkSpec is not the Markdown formatter. Choose **Use MarkSpec** to write the
  setting to the workspace, **Not now** to be asked again next time, or **Don't
  ask again** to stop the notification in this workspace. Closing the
  notification counts as **Not now**. The extension never asks in an untrusted
  workspace.
- **Use MarkSpec** writes to `.vscode/settings.json`. If you commit that file,
  the setting applies to the whole team.
- In a multi-root workspace, a `[markdown]` setting at folder level takes
  priority over the workspace setting.
- To set it by hand, add this to `.vscode/settings.json`:

  ```json
  {
    "[markdown]": {
      "editor.defaultFormatter": "driftsys.markspec-ide"
    }
  }
  ```

**"markspec: command not found"**

Set `markspec.server.path` to the absolute binary path, e.g.
`/home/user/.local/bin/markspec`.

**Completions not appearing**

- Completions for block scaffold require the line to start with `- [`.
- Trace-attribute completions require the workspace to be indexed — check the
  output panel for "Indexed N files".
