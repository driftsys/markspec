/**
 * @module lsp/hover
 *
 * Hover-content helpers for the MarkSpec LSP. Two pure, testable
 * functions:
 *
 *   - {@linkcode displayIdAtPosition}: extract the display-ID token
 *     under a cursor position on a line, if any.
 *   - {@linkcode formatHoverContent}: render an {@linkcode Entry} as
 *     a short Markdown block suitable for an LSP `MarkupContent`
 *     payload.
 *
 * The server module composes these with the workspace index to
 * implement `connection.onHover`.
 */

import {
  classifyEntry,
  DISPLAY_ID_CHAR_RE,
  DISPLAY_ID_TOKEN_RE,
  type EffectiveProfile,
  type Entry,
  formatInheritedSource,
} from "../core/mod.ts";
import { isInsideLocator } from "./locators.ts";

/**
 * Return the display-ID token at the given column on `line`, or
 * `undefined` when the column lies on whitespace, past the line end,
 * on a token that doesn't look like a display ID, or inside a closed
 * scenario locator of a trailer line (scenario text, not a reference).
 * Set `featureFile` for a `.feature` file, whose trailers are `# Key:`
 * comment lines.
 */
export function displayIdAtPosition(
  line: string,
  column: number,
  featureFile = false,
): string | undefined {
  if (column < 0 || column >= line.length) return undefined;
  if (/\s/.test(line[column])) return undefined;
  if (isInsideLocator(line, column, featureFile)) return undefined;
  // Scan left and right for the token boundaries — anything in the
  // grammar's character set continues the token.
  let start = column;
  while (start > 0 && DISPLAY_ID_CHAR_RE.test(line[start - 1])) start--;
  let end = column;
  while (end < line.length && DISPLAY_ID_CHAR_RE.test(line[end])) end++;
  const token = line.slice(start, end);
  return DISPLAY_ID_TOKEN_RE.test(token) ? token : undefined;
}

/**
 * Format an entry for hover display. Produces a short Markdown block:
 * a heading with the display ID + title, a metadata line listing the
 * resolved type (when set) and the `Id:` (ULID/URI), and the first
 * body paragraph as preview prose. Lists inherited values with their sources.
 *
 * The workspace index holds unclassified entries, so the type is
 * `entry.type`, else the type that `classifyEntry` gives under `profile`,
 * else the value of the authored `Type:` attribute.
 */
export function formatHoverContent(
  entry: Entry,
  profile?: EffectiveProfile,
): string {
  const lines: string[] = [];
  lines.push(`### ${entry.displayId} — ${entry.title}`);
  const metadata: string[] = [];
  const type = entry.type ??
    (profile ? classifyEntry(entry, profile).type : undefined) ??
    entry.rawAttributes.find((a) => a.key === "Type")?.value.trim();
  if (type) metadata.push(`**Type:** ${type}`);
  if (entry.id) metadata.push(`**Id:** \`${entry.id}\``);
  if (metadata.length > 0) {
    lines.push("");
    lines.push(metadata.join(" · "));
  }
  const firstParagraph = entry.body.split(/\n\s*\n/)[0]?.trim();
  if (firstParagraph) {
    lines.push("");
    lines.push(firstParagraph);
  }
  if (entry.inheritedAttributes?.length) {
    lines.push("");
    for (const { key, values, source } of entry.inheritedAttributes) {
      lines.push(
        `- ${key}: ${values.join(", ")} (from ${
          formatInheritedSource(source)
        })`,
      );
    }
  }
  return lines.join("\n");
}
