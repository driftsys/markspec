/**
 * Decides whether the extension offers to become the default Markdown
 * formatter, and builds the notification text. This module has no `vscode`
 * import, so the decision logic is testable outside the extension host.
 */

/** Extension id, `<publisher>.<name>` from package.json. */
export const EXTENSION_ID = "driftsys.markspec-ide";

/** Key in `workspaceState` that records the "Don't ask again" choice. */
export const SUPPRESS_STATE_KEY = "markspec.formatterPrompt.suppressed";

/** Button labels of the notification. */
export const ACTION_USE = "Use MarkSpec";
export const ACTION_LATER = "Not now";
export const ACTION_NEVER = "Don't ask again";

/** Inputs to {@linkcode shouldOfferFormatter}. */
export interface FormatterPromptInput {
  /** `workspace.isTrusted`. */
  readonly trusted: boolean;
  /** `true` after the user chose "Don't ask again" in this workspace. */
  readonly suppressed: boolean;
  /** Effective `editor.defaultFormatter` for Markdown, if any. */
  readonly currentFormatter: string | null | undefined;
}

/**
 * `true` when the notification must be shown: the workspace is trusted, the
 * user did not suppress it, and MarkSpec is not already the Markdown
 * formatter.
 */
export function shouldOfferFormatter(input: FormatterPromptInput): boolean {
  if (!input.trusted || input.suppressed) return false;
  return input.currentFormatter !== EXTENSION_ID;
}

/** The notification text, naming the current formatter when one is set. */
export function formatterPromptMessage(
  currentFormatter: string | null | undefined,
): string {
  const base =
    "This project uses MarkSpec. Use MarkSpec to format Markdown files in this workspace?";
  return currentFormatter ? `${base} (Currently: ${currentFormatter})` : base;
}
