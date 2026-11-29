/**
 * MarkSpec VSCode Extension
 *
 * Thin LSP client. Spawns the markspec LSP server (bundled binary by default,
 * or a configured deno + source path for dev mode) and connects it to VS Code.
 *
 * Also registers the markspec MCP server with VS Code (1.101+) so Copilot
 * and other MCP-aware clients see the same binary as the LSP — no
 * separate `.vscode/mcp.json` required.
 */

import {
  commands,
  ConfigurationTarget,
  env,
  EventEmitter,
  type ExtensionContext,
  InlineCompletionItem,
  LanguageModelChatMessage,
  languages,
  lm,
  Location,
  McpStdioServerDefinition,
  type OutputChannel,
  Position,
  Range,
  Selection,
  type TextDocument,
  Uri,
  window,
  workspace,
} from "vscode";
import {
  parseCodeLensTarget,
  parseReferenceLocations,
} from "./codeLensCommands";
import process from "node:process";
import * as nodePath from "node:path";
import {
  isDirOnPath,
  pathHint,
  performCopy,
  planForHost,
} from "./installToPath";
import {
  LanguageClient,
  type LanguageClientOptions,
} from "vscode-languageclient/node";
import {
  MarkspecInlineCompletionProvider,
  type ModelInvoker,
} from "./inlineCompletions";
import type { EntryRef } from "./prompts";
import { resolveServerOptions } from "./serverOptions";
import { createOnceReporter, resolveMcpDefinition } from "./mcpDefinition";
import { createStatusBar } from "./statusBar";
import { DecorationManager } from "./decorations";
import {
  ACTION_LATER,
  ACTION_NEVER,
  ACTION_USE,
  EXTENSION_ID,
  formatterPromptMessage,
  shouldOfferFormatter,
  SUPPRESS_STATE_KEY,
} from "./formatterPrompt";
import { activateWith } from "./activation";
import {
  MARKSPEC_DOCUMENT_SELECTOR,
  WATCHED_FILE_GLOB,
} from "./documentSelector";

let client: LanguageClient | undefined;
let outputChannel: OutputChannel | undefined;

const MCP_PROVIDER_ID = "markspec";

/** Setting keys whose changes invalidate the MCP definition. */
const MCP_SETTING_KEYS = [
  "markspec.mcp.enabled",
  "markspec.mcp.args",
  "markspec.server.path",
];

function debounce<T extends (...args: never[]) => void>(
  fn: T,
  delayMs: number,
): (...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: Parameters<T>) => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}

/**
 * Project the result of `vscode.executeDocumentSymbolProvider` /
 * `vscode.executeWorkspaceSymbolProvider` to the plain `EntryRef[]`
 * shape the inline-completion provider consumes. Discards any item
 * without a string `name`; pulls the title from `detail` (document
 * symbol convention) or `containerName` (workspace symbol convention).
 */
function symbolsToEntryRefs(symbols: unknown): EntryRef[] {
  if (!Array.isArray(symbols)) return [];
  return symbols.flatMap((s) => {
    const name = typeof s?.name === "string" ? s.name : undefined;
    if (!name) return [];
    const rawDetail = typeof s?.detail === "string" ? s.detail : undefined;
    const containerName = typeof s?.containerName === "string"
      ? s.containerName
      : undefined;
    // Document symbols carry the title in `detail` as either
    // "<type> — <title>" (when a profile assigns a type) or just
    // "<title>" (no type). Workspace symbols carry the title in
    // `containerName`. Strip the optional type prefix from `detail`
    // so the prompt sees only the entry title.
    const detail = stripTypePrefix(rawDetail);
    const title = detail ?? containerName ?? name;
    return [{ displayId: name, title }];
  });
}

/** Remove a leading "<type> — " segment if present. */
function stripTypePrefix(detail: string | undefined): string | undefined {
  if (!detail) return undefined;
  const idx = detail.indexOf(" — ");
  if (idx < 0) return detail;
  return detail.slice(idx + 3);
}

export async function activate(context: ExtensionContext): Promise<void> {
  outputChannel = window.createOutputChannel("MarkSpec");
  context.subscriptions.push(outputChannel);
  // The `feature` language contribution activates the extension for any
  // `.feature` file, so start the server only in a MarkSpec project, or
  // once a `.markspec.yaml` is created later. The serverless commands
  // register first, so they work in every workspace.
  await activateWith({
    subscriptions: context.subscriptions,
    registerCommand: (id, handler) => commands.registerCommand(id, handler),
    commandHandlers: {
      "markspec.showOutput": () => {
        outputChannel?.show();
      },
      "markspec.installToPath": () => installToPath(context),
    },
    gate: {
      findFiles: (glob, exclude, max) =>
        workspace.findFiles(glob, exclude, max),
      createWatcher: (glob) => workspace.createFileSystemWatcher(glob),
      start: () => {
        if (!client) startMarkspec(context);
        void offerMarkdownFormatter(context);
      },
    },
  });
}

/**
 * Offer to make MarkSpec the Markdown formatter of this workspace when
 * another formatter (or none) is configured. Writes only the workspace
 * `[markdown]` `editor.defaultFormatter`, and only after the user accepts.
 */
async function offerMarkdownFormatter(
  context: ExtensionContext,
): Promise<void> {
  try {
    const editorConfig = workspace.getConfiguration("editor", {
      languageId: "markdown",
    });
    const current = editorConfig.get<string | null>("defaultFormatter");
    if (
      !shouldOfferFormatter({
        trusted: workspace.isTrusted,
        suppressed: context.workspaceState.get<boolean>(
          SUPPRESS_STATE_KEY,
          false,
        ),
        currentFormatter: current,
      })
    ) return;
    const pick = await window.showInformationMessage(
      formatterPromptMessage(current),
      ACTION_USE,
      ACTION_LATER,
      ACTION_NEVER,
    );
    if (pick === ACTION_USE) {
      await editorConfig.update(
        "defaultFormatter",
        EXTENSION_ID,
        ConfigurationTarget.Workspace,
        true,
      );
    } else if (pick === ACTION_NEVER) {
      await context.workspaceState.update(SUPPRESS_STATE_KEY, true);
    }
  } catch (err) {
    outputChannel?.appendLine(
      `Formatter prompt failed: ${err instanceof Error ? err.message : err}`,
    );
  }
}

/** Copy the bundled CLI to a folder on the user's PATH. */
async function installToPath(context: ExtensionContext): Promise<void> {
  const plan = planForHost(context.extensionPath);
  try {
    await performCopy(plan);
    const onPath = isDirOnPath(
      plan.targetDir,
      process.env.PATH ?? process.env.Path,
      nodePath.delimiter,
      process.platform,
    );
    if (onPath) {
      window.showInformationMessage(
        `MarkSpec CLI installed to ${plan.target}`,
      );
    } else {
      const hint = pathHint(plan.targetDir, process.platform);
      const pick = await window.showWarningMessage(
        `MarkSpec CLI copied to ${plan.target}, but ${plan.targetDir} is not on your PATH.`,
        "Copy PATH command",
      );
      if (pick === "Copy PATH command") {
        await env.clipboard.writeText(hint);
        window.showInformationMessage("PATH command copied to clipboard");
      }
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    window.showErrorMessage(`MarkSpec: install failed — ${reason}`);
  }
}

function startMarkspec(context: ExtensionContext): void {
  const config = workspace.getConfiguration("markspec");
  const traceLevel = config.get<string>("trace.server", "off");

  const workspaceFolder = workspace.workspaceFolders?.[0]?.uri.fsPath;

  let serverOptions: ReturnType<typeof resolveServerOptions>;
  try {
    serverOptions = resolveServerOptions({
      extensionPath: context.extensionPath,
      workspaceFolder,
      configuredServerPath: config.get<string>("server.path") || undefined,
      configuredServerArgs: config.get<string[]>("server.args"),
      logPath: config.get<string>("trace.logPath") || undefined,
      platform: process.platform,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    window.showErrorMessage(`MarkSpec: ${reason}`);
    return;
  }

  const clientOptions: LanguageClientOptions = {
    documentSelector: [...MARKSPEC_DOCUMENT_SELECTOR],
    synchronize: {
      fileEvents: workspace.createFileSystemWatcher(WATCHED_FILE_GLOB),
    },
    outputChannel,
    traceOutputChannel: traceLevel !== "off"
      ? window.createOutputChannel("MarkSpec LSP")
      : undefined,
  };

  client = new LanguageClient(
    "markspec",
    "MarkSpec",
    serverOptions,
    clientOptions,
  );

  context.subscriptions.push(
    // CodeLens command handlers — the LSP emits these from
    // `packages/markspec/lsp/code_lens.ts`. The "↓ Satisfies: ID — Title"
    // lens dispatches `markspec.openDefinition`; the "↑ N dependents"
    // lens dispatches `markspec.openReferences`. VS Code rehydrates the
    // LSP `Position` payload as a plain `{ line, character }` object,
    // so we validate the shape via `parseCodeLensTarget` before
    // calling into the editor API.
    commands.registerCommand(
      "markspec.openDefinition",
      async (...args: unknown[]) => {
        const target = parseCodeLensTarget(args);
        if (target.kind === "missing") {
          window.showInformationMessage(
            "MarkSpec: Satisfies target not found in workspace",
          );
          return;
        }
        const doc = await workspace.openTextDocument(Uri.parse(target.uri));
        const pos = new Position(target.line, target.character);
        await window.showTextDocument(doc, {
          selection: new Selection(pos, pos),
        });
      },
    ),
    commands.registerCommand(
      "markspec.openReferences",
      async (...args: unknown[]) => {
        const target = parseCodeLensTarget(args);
        if (target.kind === "missing") return;
        // The lens's own position sits at the entry's line start (not a
        // display-ID token), so it can't be re-resolved client-side via
        // `vscode.executeReferenceProvider` — the LSP already resolved the
        // referencing entries' locations when it built the lens
        // (`findReferencingEntries`); use those directly.
        const locations = parseReferenceLocations(args).map((loc) =>
          new Location(
            Uri.parse(loc.uri),
            new Position(loc.line, loc.character),
          )
        );
        await commands.executeCommand(
          "editor.action.showReferences",
          Uri.parse(target.uri),
          new Position(target.line, target.character),
          locations,
        );
      },
    ),
  );

  client.start();

  const statusBar = createStatusBar(context, client);

  const decorations = new DecorationManager(client);
  context.subscriptions.push(decorations);

  context.subscriptions.push(
    window.onDidChangeActiveTextEditor((ed) => {
      if (ed) void decorations.refresh(ed);
    }),
  );

  const debouncedRefresh = debounce((doc: TextDocument) => {
    const ed = window.activeTextEditor;
    if (ed && ed.document === doc) void decorations.refresh(ed);
  }, 100);
  context.subscriptions.push(
    workspace.onDidChangeTextDocument((ev) => debouncedRefresh(ev.document)),
  );

  // Single handler for markspec/indexed — updates both the status bar and
  // decorations. vscode-languageclient@9 only keeps one handler per method
  // (Map keyed by method name), so a second onNotification call for the same
  // method would silently replace the first. Consolidating here ensures both
  // consumers are notified.
  client.onNotification(
    "markspec/indexed",
    (params: { files: number; entries: number } | undefined) => {
      statusBar.notifyIndexed(params ?? { files: 0, entries: 0 });
      const ed = window.activeTextEditor;
      if (ed) void decorations.refresh(ed);
    },
  );

  // Single handler for markspec/version — forwards CLI release + workspace
  // toolchain floor + skew verdict to the status bar. Same one-handler-per-
  // method constraint as markspec/indexed.
  client.onNotification(
    "markspec/version",
    (
      params:
        | {
          release: string;
          coreSchemaVersion: number;
          minVersion: string | null;
          isBelow: boolean;
        }
        | undefined,
    ) => {
      if (params) statusBar.notifyVersion(params);
    },
  );

  // Initial paint for whatever is open at activation.
  if (window.activeTextEditor) {
    void decorations.refresh(window.activeTextEditor);
  }

  registerMcpProvider(context);

  // Inline AI completion provider. Gated by `markspec.inlineCompletion.enabled`.
  if (config.get<boolean>("inlineCompletion.enabled", true)) {
    const maxWorkspaceEntries = config.get<number>(
      "inlineCompletion.maxWorkspaceEntries",
      200,
    );

    const modelInvoker: ModelInvoker = async function* (messages, token) {
      const [model] = await lm.selectChatModels({ vendor: "copilot" });
      if (!model) return;
      const chatMessages = messages.map((m) =>
        LanguageModelChatMessage.User(m)
      );
      const response = await model.sendRequest(chatMessages, {}, token);
      for await (const chunk of response.text) {
        if (token.isCancellationRequested) return;
        yield chunk;
      }
    };

    const listDocumentSymbols = async (document: TextDocument) =>
      symbolsToEntryRefs(
        await commands
          .executeCommand(
            "vscode.executeDocumentSymbolProvider",
            document.uri,
          )
          .then((v) => v, () => undefined),
      );
    const listWorkspaceSymbols = async (query: string) =>
      symbolsToEntryRefs(
        await commands.executeCommand(
          "vscode.executeWorkspaceSymbolProvider",
          query,
        ),
      );

    const provider = new MarkspecInlineCompletionProvider({
      modelInvoker,
      listDocumentSymbols,
      listWorkspaceSymbols,
      maxWorkspaceEntries,
    });

    context.subscriptions.push(
      languages.registerInlineCompletionItemProvider(
        { scheme: "file", language: "markdown" },
        {
          provideInlineCompletionItems: async (
            document,
            position,
            ctx,
            token,
          ) => {
            const raw = await provider.provideInlineCompletionItems(
              document,
              position,
              ctx,
              token,
            );
            if (!raw) return null;
            return raw.map((r) => new InlineCompletionItem(r.insertText));
          },
        },
      ),
    );
  }

  context.subscriptions.push({
    dispose: () => {
      client?.stop();
    },
  });
}

/**
 * Register the MarkSpec MCP server definition provider with VS Code.
 *
 * Uses the stable `vscode.lm.registerMcpServerDefinitionProvider` API
 * (VS Code 1.101+, June 2025). The provider returns a single stdio
 * definition that spawns the same binary as the LSP client.
 *
 * Changes to `markspec.mcp.*` or `markspec.server.path` settings fire the
 * `didChange` event so VS Code re-queries the provider.
 */
function registerMcpProvider(context: ExtensionContext): void {
  const didChange = new EventEmitter<void>();
  context.subscriptions.push(didChange);
  const errors = createOnceReporter((message) =>
    window.showErrorMessage(`MarkSpec: ${message}`)
  );

  context.subscriptions.push(
    workspace.onDidChangeConfiguration((event) => {
      if (MCP_SETTING_KEYS.some((key) => event.affectsConfiguration(key))) {
        didChange.fire();
      }
    }),
  );

  context.subscriptions.push(
    lm.registerMcpServerDefinitionProvider(MCP_PROVIDER_ID, {
      onDidChangeMcpServerDefinitions: didChange.event,
      provideMcpServerDefinitions: () => {
        const cfg = workspace.getConfiguration("markspec");
        const workspaceFolder = workspace.workspaceFolders?.[0]?.uri.fsPath;
        let resolved: ReturnType<typeof resolveMcpDefinition>;
        try {
          resolved = resolveMcpDefinition({
            extensionPath: context.extensionPath,
            workspaceFolder,
            enabled: cfg.get<boolean>("mcp.enabled", true),
            configuredServerPath: cfg.get<string>("server.path") || undefined,
            configuredMcpArgs: cfg.get<string[]>("mcp.args"),
            platform: process.platform,
            extensionVersion: extensionVersion(context),
          });
        } catch (err) {
          errors.error(err instanceof Error ? err.message : String(err));
          return [];
        }
        errors.ok();
        if (!resolved) return [];
        const def = new McpStdioServerDefinition(
          resolved.label,
          resolved.command,
          [...resolved.args],
          {},
          resolved.version,
        );
        if (resolved.cwd) def.cwd = Uri.file(resolved.cwd);
        return [def];
      },
    }),
  );
}

/** Best-effort extension version lookup; falls back to "0.0.0". */
function extensionVersion(context: ExtensionContext): string {
  const pkg = (context.extension?.packageJSON ?? {}) as { version?: string };
  return pkg.version ?? "0.0.0";
}

export function deactivate(): Thenable<void> | undefined {
  return client?.stop();
}
