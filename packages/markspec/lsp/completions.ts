/**
 * @module lsp/completions
 *
 * Completion providers for MarkSpec entry blocks and ID references.
 *
 * Four triggers:
 * 1. Block scaffold — `- [` at line start → full entry block snippet
 * 2. Trailer attribute key — indented blank or partial capitalized key → key list
 * 3. ID reference — trace attribute keyword (e.g., `Satisfies:`) → display ID list
 * 4. Type: attribute value — `Type:` keyword → core and profile type list
 *
 * Block-scaffold items receive a fresh ULID from a `ulidProvider` callback so
 * insertions don't need a follow-up `markspec format` pass.
 *
 * All functions in this module are pure and testable without LSP connection.
 * The server module calls these and wraps results in LSP CompletionItem.
 */

import { CORE_ABSTRACT_TYPES, CORE_CONCRETE_TYPES } from "../core/model/mod.ts";
import { formatDisplayId } from "../core/mod.ts";
import type { DisplayIdEntry } from "./workspace.ts";

/** Block scaffold trigger pattern: `- [` at the start of a list item. */
const BLOCK_SCAFFOLD_RE = /^\s*-\s*\[$/;

/**
 * Mid-typed scaffold trigger pattern: `- [` followed by at least one
 * display-ID prefix character (letters, digits, underscore, hyphen),
 * with the cursor at the end. Fires once the author has started typing
 * a prefix by hand (e.g. `- [STK_`), where the bare-bracket
 * {@linkcode BLOCK_SCAFFOLD_RE} no longer matches. The captured group
 * is the typed partial.
 */
const MID_TYPED_SCAFFOLD_RE = /^\s*-\s*\[([A-Za-z0-9_-]+)$/;

/** Pattern matching a trace attribute keyword at line start. */
const TRACE_ATTR_RE =
  /^\s*(Satisfies|Derived-from|Verifies|References|Tests|Depends-on|Part-of|Allocated-to|Realizes|Provides|Requires|Generated-from|Supersedes)\s*:/;

/** Pattern matching the `Type:` attribute keyword at line start. */
const TYPE_ATTR_RE = /^\s*Type\s*:/;

/**
 * Trailer attribute keys offered as completions inside an entry's
 * trailer region. Includes the thirteen trace-link keys (whose pattern
 * also appears in `TRACE_ATTR_RE` and in `TRACE_KEYWORDS_RE` in
 * `context.ts`), plus the cardinal `Labels:` and `Type:` keys. When
 * the trace-keyword set changes here, also update those two regexes.
 *
 * The authored link is `Verifies`. `Verified-by` is generated and a
 * hand-written one is MSL-A030, so it is not offered.
 *
 * `Id:` is intentionally excluded — the formatter stamps it
 * automatically, and hand-written ULIDs fail validation.
 */
export const TRAILER_KEYS: readonly string[] = [
  "Satisfies",
  "Derived-from",
  "Verifies",
  "References",
  "Tests",
  "Depends-on",
  "Part-of",
  "Allocated-to",
  "Realizes",
  "Provides",
  "Requires",
  "Generated-from",
  "Supersedes",
  "Labels",
  "Type",
] as const;

/**
 * Trailer-region context: indent ≥4 whitespace chars (matches the
 * parser's lenient leading-whitespace acceptance; the formatter
 * canonicalises to 6 spaces), optional partial capitalized key.
 */
const TRAILER_KEY_CONTEXT_RE = /^\s{4,}([A-Z][A-Za-z-]*)?$/;

/**
 * Check whether the text before the cursor is in an entry's trailer
 * region and ready to receive an attribute key. Matches a line that
 * starts with at least 4 spaces of indent and contains nothing or a
 * partial capitalized key.
 */
export function isTrailerKeyContext(textBefore: string): boolean {
  return TRAILER_KEY_CONTEXT_RE.test(textBefore);
}

/**
 * Check if the text before cursor triggers a block scaffold completion.
 * Matches `- [` (with optional leading whitespace) at line start.
 */
export function isBlockScaffoldTrigger(textBefore: string): boolean {
  return BLOCK_SCAFFOLD_RE.test(textBefore);
}

/**
 * Check if the text before the cursor triggers a mid-typed scaffold
 * completion — `- [` followed by ≥1 prefix character, cursor at end.
 * This is more specific than {@linkcode isBlockScaffoldTrigger} (which
 * matches only the bare `- [`); the server tries this trigger first.
 */
export function isMidTypedScaffoldTrigger(textBefore: string): boolean {
  return MID_TYPED_SCAFFOLD_RE.test(textBefore);
}

/**
 * Extract the partially-typed display-ID prefix from a mid-typed
 * scaffold line. Returns the captured partial (e.g. `"STK_"` from
 * `"- [STK_"`), or the empty string when the line is not a mid-typed
 * scaffold trigger.
 */
export function extractMidTypedPartial(textBefore: string): string {
  return MID_TYPED_SCAFFOLD_RE.exec(textBefore)?.[1] ?? "";
}

/**
 * Check if the text before cursor triggers an ID reference completion.
 * Matches a trace attribute keyword followed by `:` at line start.
 */
export function isTraceAttributeTrigger(textBefore: string): boolean {
  return TRACE_ATTR_RE.test(textBefore);
}

/**
 * Check if the text before cursor triggers a `Type:` completion.
 * Matches the `Type:` attribute keyword at line start, optionally
 * followed by partial value text.
 */
export function isTypeAttributeTrigger(textBefore: string): boolean {
  return TYPE_ATTR_RE.test(textBefore);
}

/**
 * Extract the relation name from a line containing a trace attribute trigger.
 * Returns the attribute name (e.g., "Satisfies", "Derived-from").
 */
export function extractRelationName(textBefore: string): string | undefined {
  const match = TRACE_ATTR_RE.exec(textBefore);
  return match?.[1];
}

/**
 * Extract the partial display-ID the user is currently typing on a
 * trace-attribute line, for server-side prefix filtering.
 *
 * Handles both the canonical single-value form (`Satisfies: SY`) and
 * the legacy CSV form (`Satisfies: STK_001, SY`). In the CSV case the
 * partial is the text after the last comma — earlier complete values
 * must not narrow the suggestion list.
 *
 * Returns an empty string when nothing has been typed after the
 * colon yet. Callers MUST treat the empty result as "no prefix
 * filter" rather than "no matches"; a `startsWith("")` would still
 * match every ID, but the handler typically skips the filter step
 * entirely to set the `isIncomplete` flag correctly.
 */
export function extractTracePartial(textBefore: string): string {
  const colonIdx = textBefore.indexOf(":");
  if (colonIdx < 0) return "";
  const afterColon = textBefore.slice(colonIdx + 1);
  const lastComma = afterColon.lastIndexOf(",");
  const last = lastComma < 0 ? afterColon : afterColon.slice(lastComma + 1);
  return last.trim();
}

/**
 * The edit an ID-reference completion item applies: the span of the
 * partially typed ID and the text to put before the ID.
 */
export interface IdReferenceEdit {
  readonly range: ReplacementRange;
  /** `" "` when the replaced span directly follows the `:` of the key,
   * else the empty string. */
  readonly prefix: string;
}

/**
 * Compute the replacement span for an ID-reference completion on a trace
 * attribute line. The span starts after the last `,` (or after the first
 * `:` when there is no comma), skips whitespace, and ends at the cursor.
 * The prefix is a single space when the character directly before the span
 * is `:`, so that accepting an item right after the colon gives
 * `Satisfies: ID` instead of `Satisfies:ID`.
 *
 * @param textBefore - The line text before the cursor.
 * @param lspLine - The 0-based line of the cursor.
 */
export function idReferenceEdit(
  textBefore: string,
  lspLine: number,
): IdReferenceEdit {
  const colonIdx = textBefore.indexOf(":");
  const lastComma = textBefore.lastIndexOf(",");
  let start = Math.max(colonIdx, lastComma) + 1;
  while (start < textBefore.length && /\s/.test(textBefore[start])) start++;
  return {
    range: {
      start: { line: lspLine, character: start },
      end: { line: lspLine, character: textBefore.length },
    },
    prefix: start > 0 && textBefore[start - 1] === ":" ? " " : "",
  };
}

/**
 * Remove the entry with display ID `excludedId` from a display-ID list.
 * An entry cannot trace to itself, so the enclosing entry's own ID is not
 * offered as a target.
 */
export function excludeDisplayId<T extends { readonly displayId: string }>(
  displayIds: readonly T[],
  excludedId: string | undefined,
): T[] {
  return excludedId === undefined
    ? [...displayIds]
    : displayIds.filter((e) => e.displayId !== excludedId);
}

/**
 * Extend a replacement range that ends at the cursor over a `]` that
 * directly follows the cursor, when that `]` is the last non-blank character
 * of the line. Editors that auto-close the bracket leave that `]` after the
 * cursor, and the scaffold snippet writes its own `]`. A `]` that is followed
 * by more text (`- [|] existing`) belongs to that text and is kept.
 *
 * @param lineText - The full text of the cursor line.
 */
export function extendOverClosingBracket(
  range: ReplacementRange,
  lineText: string,
): ReplacementRange {
  if (lineText[range.end.character] !== "]") return range;
  if (lineText.slice(range.end.character + 1).trim() !== "") return range;
  return {
    start: range.start,
    end: { line: range.end.line, character: range.end.character + 1 },
  };
}

/** A completion item — protocol-independent for testability. */
export interface CompletionItemData {
  readonly label: string;
  readonly detail?: string;
  /** Snippet insert text (LSP snippet syntax with `${}` placeholders). */
  readonly insertText?: string;
  /** Whether insertText is a snippet. */
  readonly isSnippet: boolean;
  /** LSP CompletionItemKind numeric value. */
  readonly kind: number;
  /**
   * The entry type a block-scaffold item renders. Set on the items that
   * {@linkcode buildBlockScaffoldItems} builds from profile types, so the
   * server attaches the resolve payload of the right type after the
   * recommended-first sort (#1038). Absent on the generic fallback item.
   */
  readonly type?: EntryTypeInfo;
  /** Replaces the typed span on accept; set on ID-reference items. */
  readonly textEdit?: {
    readonly range: ReplacementRange;
    readonly newText: string;
  };
}

/** CompletionItemKind.Snippet = 15, CompletionItemKind.Reference = 18 */
const KIND_SNIPPET = 15;
const KIND_REFERENCE = 18;
/** LSP `CompletionItemKind.Property` numeric value (10). */
const KIND_PROPERTY = 10;

/** Entry type info for block scaffold completion. */
export interface EntryTypeInfo {
  readonly name: string;
  readonly prefix: string;
  /**
   * Width of the zero-padded numeric segment from the profile's
   * `display-id-pattern`. Patterns declared as `{n:6d}` produce
   * 6-character IDs (`STK_000007`); a hardcoded 4-digit pad would
   * silently violate the pattern and fail validation.
   */
  readonly width: number;
  /** Literal text after the `{n:Nd}` placeholder (often empty). */
  readonly suffix: string;
  readonly nextNumber: number;
  /**
   * `true` when this type is the recommended scaffold for the active
   * profile's discipline mode (ADR-017 Slice 5). `buildBlockScaffoldItems`
   * sorts recommended items first and appends ' (recommended)' to their
   * `detail` field. `undefined` or `false` → no special treatment.
   */
  readonly modeRecommended?: boolean;
  /**
   * `true` for a named (counter-less) type (ADR-025) whose IDs are named,
   * not numbered — e.g. `sw-component: "SWC_{name}"`. `prefix` carries the
   * literal anchor (`SWC_`); `width` / `suffix` / `nextNumber` are unused.
   * The scaffold inserts a `${1:NAME}` tab stop after the prefix instead of
   * a minted number (#598).
   */
  readonly named?: boolean;
  /**
   * Set for the fill-in template of a type whose pattern has a `{scope}`
   * placeholder (#1038), on either side of the counter. `prefix` holds the
   * pattern text before the first placeholder, which mid-typed matching
   * uses. The scaffold inserts `beforeScope`, a `${1:SCOPE}` tab stop, and
   * `afterScope`, where the counter is written as one `N` per digit. The
   * template is not mintable: `width`, `suffix` and `nextNumber` are unused,
   * and the item carries no resolve payload. A type's per-scope items have
   * `{scope}` already replaced and leave this field unset.
   */
  readonly scopeTemplate?: ScopeTemplate;
  /**
   * The scope value of a per-scope item of a `{scope}` pattern (#1038). The
   * resolve handler uses it so that IDs `displayIdScope` reads under another
   * scope do not raise the minted number.
   */
  readonly scope?: string;
}

/** The display-ID text on each side of the `SCOPE` tab stop of a scope
 * template, with the counter written as one `N` per digit. */
export interface ScopeTemplate {
  readonly beforeScope: string;
  readonly afterScope: string;
}

/**
 * Build completion items for the ID reference trigger.
 * Returns one item per display ID in the workspace. Delivered-corpus
 * entries (ADR-030) get an `— from <origin>` badge appended to their
 * detail so authors can see the ID is read-only, sourced from a profile.
 */
export function buildIdReferenceItems(
  displayIds: readonly DisplayIdEntry[],
  edit?: IdReferenceEdit,
): CompletionItemData[] {
  return displayIds.map((entry) => ({
    label: entry.displayId,
    detail: entry.origin
      ? `${entry.title} — from ${entry.origin}`
      : entry.title,
    isSnippet: false,
    kind: KIND_REFERENCE,
    textEdit: edit
      ? { range: edit.range, newText: `${edit.prefix}${entry.displayId}` }
      : undefined,
  }));
}

/**
 * Build completion items for a `Type:` attribute trigger. Lists the
 * 16 core types (4 abstract + 12 concrete) followed by any
 * profile-declared type names. Core types come first so authors see
 * the spec-defined vocabulary before profile extensions.
 */
export function buildTypeAttributeItems(
  profileTypeNames: readonly string[],
): CompletionItemData[] {
  const items: CompletionItemData[] = [];
  for (const name of CORE_ABSTRACT_TYPES) {
    items.push({
      label: name,
      detail: "core abstract type",
      isSnippet: false,
      kind: KIND_REFERENCE,
    });
  }
  for (const name of CORE_CONCRETE_TYPES) {
    items.push({
      label: name,
      detail: "core concrete type",
      isSnippet: false,
      kind: KIND_REFERENCE,
    });
  }
  for (const name of profileTypeNames) {
    items.push({
      label: name,
      detail: "profile-declared type",
      isSnippet: false,
      kind: KIND_REFERENCE,
    });
  }
  return items;
}

/**
 * Build completion items for the trailer-key trigger. One item per
 * entry in {@linkcode TRAILER_KEYS}, each inserting `<Key>: ` with
 * the cursor placed after the colon.
 *
 * Kept as a zero-arg function (rather than a precomputed constant) for
 * naming symmetry with the other `build*Items` helpers and so future
 * profile-aware filtering can be added without changing the API.
 */
export function buildTrailerKeyItems(): CompletionItemData[] {
  return TRAILER_KEYS.map((key) => ({
    label: key,
    detail: "trailer attribute",
    insertText: `${key}: `,
    isSnippet: false,
    kind: KIND_PROPERTY,
  }));
}

/** Inputs to {@linkcode renderScaffoldSnippet}. */
export interface ScaffoldSnippetInput {
  readonly typeName: string;
  readonly prefix: string;
  readonly width: number;
  readonly suffix: string;
  readonly nextNumber: number;
  readonly ulid: string;
  /**
   * `true` to render a named (counter-less) scaffold: a `${1:NAME}` tab stop
   * after the literal `prefix` instead of a minted display ID. `width`,
   * `suffix`, and `nextNumber` are ignored in this mode (#598).
   */
  readonly named?: boolean;
  /**
   * Set to render the fill-in template of a `{scope}` pattern (#1038):
   * `beforeScope`, a `${1:SCOPE}` tab stop, and `afterScope`. `prefix`,
   * `width`, `suffix`, and `nextNumber` are ignored in this mode.
   */
  readonly scopeTemplate?: ScopeTemplate;
}

/**
 * Discriminator value for scaffold completions' resolve-time `data` payload.
 *
 * @internal Exported only so `server.ts` can attach and recognise the
 *   payload across the `onCompletion` / `onCompletionResolve` boundary.
 */
export const SCAFFOLD_COMPLETION_KIND = "scaffold";

/**
 * `data` payload attached to scaffold completion items so the
 * `completionItem/resolve` handler can re-query the workspace index
 * and regenerate the snippet with the freshest display ID + ULID.
 *
 * @internal Exported only so `server.ts` can attach and recognise the
 *   payload across the `onCompletion` / `onCompletionResolve` boundary.
 */
export interface ScaffoldCompletionData {
  readonly kind: typeof SCAFFOLD_COMPLETION_KIND;
  readonly typeName: string;
  readonly prefix: string;
  readonly width: number;
  readonly suffix: string;
  /**
   * `true` for a named (counter-less) type (#598). The resolve handler skips
   * the number-minting path and re-renders the `${1:NAME}` snippet with a
   * fresh ULID; `width` / `suffix` are unused.
   */
  readonly named?: boolean;
  /**
   * Present only for mid-typed scaffold items (see
   * {@linkcode buildMidTypedScaffoldItems}): the exact range the
   * accepted edit must replace — the typed partial. When set, the
   * resolve handler rebuilds a `textEdit` (range + freshly rendered
   * snippet) instead of plain `insertText`, so the editor replaces the
   * partial rather than inserting after it. Absent for bare `- [`
   * block-scaffold items, which keep the plain-insertText resolve path.
   */
  readonly replacementRange?: ReplacementRange;
  /**
   * URI of the document the completion was requested in. The resolve
   * handler uses it to mint the display ID from the index of the project
   * that owns the document (#840). When absent, the primary project is
   * used.
   */
  readonly uri?: string;
  /**
   * The scope value of a per-scope item of a `{scope}` pattern (#1038), so
   * the resolve handler leaves out the IDs of other scopes when it mints.
   */
  readonly scope?: string;
}

/**
 * Escape user-provided text for inclusion in LSP snippet syntax. `$` and
 * `\` are the only metacharacters in the LSP snippet grammar (§Snippet
 * Syntax). Profile-declared prefixes / type names flow in from user-edited
 * `project.yaml` and must not be able to inject tab stops or placeholders
 * into the rendered snippet.
 */
function escapeSnippet(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\$/g, "\\$");
}

/**
 * Render the label + snippet text for one scaffold completion. Shared
 * by the build-time path (`buildBlockScaffoldItems`) and the resolve-
 * time path (`onCompletionResolve` in `server.ts`) so both render the
 * same shape from the same primitives.
 *
 * @returns An object with `label` and `insertText`. The `insertText`
 *   field uses LSP snippet syntax with `${}` placeholders for tab stops.
 */
export function renderScaffoldSnippet(
  input: ScaffoldSnippetInput,
): { label: string; insertText: string } {
  const safeTypeName = escapeSnippet(input.typeName);
  // Scope template (#1038): the author types the scope into the first tab
  // stop; the number stays a placeholder, since a scope is needed to mint
  // it. The later stops shift one place, as for a named type.
  if (input.scopeTemplate) {
    const { beforeScope, afterScope } = input.scopeTemplate;
    return {
      label: `New ${safeTypeName} (${beforeScope}SCOPE${afterScope})`,
      insertText: `${escapeSnippet(beforeScope)}\${1:SCOPE}${
        escapeSnippet(afterScope)
      }] \${2:Title}\n\n  \${3:Body.}\n\n      Id: ${input.ulid}\n      \${4:Satisfies: }`,
    };
  }
  // Named (counter-less) type (#598): no number to mint. The author types
  // the identifier into the first tab stop after the literal prefix, so the
  // Title/Body/Satisfies stops shift one place to avoid colliding with it.
  if (input.named) {
    const safePrefix = escapeSnippet(input.prefix);
    return {
      label: `New ${safeTypeName} (${input.prefix}<name>)`,
      insertText:
        `${safePrefix}\${1:NAME}] \${2:Title}\n\n  \${3:Body.}\n\n      Id: ${input.ulid}\n      \${4:Satisfies: }`,
    };
  }
  // Format the display ID via the shared `formatDisplayId` so width
  // + suffix come straight from the profile's pattern, then escape
  // the result for snippet syntax. Escaping AFTER formatting is
  // safe because formatDisplayId only concatenates the pieces.
  const displayId = escapeSnippet(
    formatDisplayId(
      { prefix: input.prefix, width: input.width, suffix: input.suffix },
      input.nextNumber,
    ),
  );
  return {
    label: `New ${safeTypeName} (${displayId})`,
    insertText:
      `${displayId}] \${1:Title}\n\n  \${2:Body.}\n\n      Id: ${input.ulid}\n      \${3:Satisfies: }`,
  };
}

/**
 * Build completion items for the entry block scaffold trigger.
 *
 * @param types - Entry types declared by the active profile. Each element
 *   carries the type `name`, its display-ID `prefix`, and the `nextNumber`
 *   to use for the pre-filled display ID.
 * @param ulidProvider - Zero-argument callback that returns a fresh ULID
 *   string. Called once per item when `types` is non-empty; the returned
 *   string is baked directly into the snippet so the author does not need
 *   to run a follow-up `markspec format` pass.
 *
 * When `types` is non-empty, returns one snippet item per type with a
 * pre-filled display ID and attribute skeleton. The typed-profile path
 * calls `ulidProvider()` once per item and bakes the real ULID into the
 * snippet text.
 *
 * Each item carries the {@linkcode EntryTypeInfo} it renders in `type`, so
 * the caller can attach the resolve payload after the recommended-first
 * sort. A scope template ({@linkcode EntryTypeInfo.scopeTemplate}) renders a
 * `${1:SCOPE}` tab stop instead of a number (#1038).
 *
 * When `types` is empty (no profile loaded), returns a single generic
 * scaffold item that retains the literal `${ULID}` placeholder. The
 * `ulidProvider` is accepted but unused in the zero-types branch — there
 * is no profile context to anchor a real ULID against, so the user must
 * run `markspec format` afterwards.
 */
export function buildBlockScaffoldItems(
  types: readonly EntryTypeInfo[],
  ulidProvider: () => string,
): CompletionItemData[] {
  if (types.length === 0) {
    // The fallback intentionally keeps the literal `${ULID}` placeholder —
    // there is no profile context to anchor a real ULID against, so the user
    // must run `markspec format` afterwards. The `ulidProvider` is accepted
    // but unused in this branch.
    return [
      {
        label: "New entry",
        insertText:
          "${1:PREFIX_NNNN}] ${2:Title}\n\n  ${3:Body.}\n\n      Id: \\${ULID}",
        isSnippet: true,
        kind: KIND_SNIPPET,
      },
    ];
  }

  // ADR-017 Slice 5: sort modeRecommended first, stable within each
  // group (don't re-alphabetize — preserve caller's order so
  // server.ts/getEntryTypes can control overall ordering).
  const sorted = [...types]
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      const aRec = a.t.modeRecommended === true ? 1 : 0;
      const bRec = b.t.modeRecommended === true ? 1 : 0;
      if (aRec !== bRec) return bRec - aRec; // recommended first
      return a.i - b.i; // stable within group
    })
    .map(({ t }) => t);

  return sorted.map((type) => {
    const rendered = renderScaffoldSnippet({
      typeName: type.name,
      prefix: type.prefix,
      width: type.width,
      suffix: type.suffix,
      nextNumber: type.nextNumber,
      ulid: ulidProvider(),
      named: type.named,
      scopeTemplate: type.scopeTemplate,
    });
    const detail = type.modeRecommended === true
      ? `${type.name} (recommended)`
      : type.name;
    return {
      label: rendered.label,
      detail,
      insertText: rendered.insertText,
      isSnippet: true,
      kind: KIND_SNIPPET,
      type,
    };
  });
}

/**
 * A zero-based LSP range (start/end line + character) — the span a
 * mid-typed scaffold completion replaces. Matches the shape of the LSP
 * `Range` type so callers can hand it straight to a `TextEdit`.
 */
export interface ReplacementRange {
  readonly start: { readonly line: number; readonly character: number };
  readonly end: { readonly line: number; readonly character: number };
}

/**
 * One mid-typed scaffold completion item. Unlike
 * {@linkcode CompletionItemData}, it always carries a `textEdit` so the
 * editor replaces exactly the typed partial (not whatever its
 * word-boundary heuristic would pick). `typeName`, `prefix`, `width`,
 * and `suffix` are surfaced so the server can attach the resolve-time
 * {@linkcode ScaffoldCompletionData} payload.
 */
export interface MidTypedScaffoldItem {
  readonly label: string;
  readonly detail: string;
  readonly typeName: string;
  readonly prefix: string;
  readonly width: number;
  readonly suffix: string;
  /** `true` for a named (counter-less) type — the server passes this into
   * the resolve-time {@linkcode ScaffoldCompletionData} so it skips minting
   * a number (#598). */
  readonly named?: boolean;
  /** Set for the fill-in template of a `{scope}` pattern; the server
   * attaches no resolve payload to it, so it never mints a number (#1038). */
  readonly scopeTemplate?: ScopeTemplate;
  /** The scope value of a per-scope item of a `{scope}` pattern (#1038). */
  readonly scope?: string;
  readonly textEdit: {
    readonly range: ReplacementRange;
    readonly newText: string;
  };
}

/**
 * Build mid-typed scaffold completion items for a partially-typed
 * display-ID prefix.
 *
 * A profile type matches the `partial` when its `prefix` is a (non-
 * strict) prefix of the partial, or the partial is a (non-strict)
 * prefix of its `prefix` — i.e. `prefix.startsWith(partial) ||
 * partial.startsWith(prefix)`. This covers both directions: the author
 * has typed a strict prefix of a declared prefix (`STK_` → `STK_AEB_`),
 * or the author has already typed the full prefix and possibly more
 * (`STK_AEB_0001`). Matching is case-sensitive — display IDs are.
 *
 * Each matched type's snippet is rendered via
 * {@linkcode renderScaffoldSnippet} (filling the missing prefix suffix,
 * the next sequential number, a freshly provided ULID and the trailer
 * skeleton) and wrapped in a `textEdit` whose range is the supplied
 * `replacementRange` (the span covering the typed partial). Items whose
 * `prefix` exactly equals the partial sort first; remaining matches keep
 * the caller's order.
 *
 * A scope template ({@linkcode EntryTypeInfo.scopeTemplate}) matches by
 * the pattern text before its first placeholder, which its `prefix` holds,
 * and renders a `${1:SCOPE}` tab stop instead of a number (#1038).
 *
 * Returns an empty array when no profile type matches (including when
 * `types` is empty), so the server falls back to no completion — the
 * pre-existing behaviour for a mid-typed bracket.
 *
 * @param ulidProvider - Called once per matched item; the returned ULID
 *   is baked into the snippet so no follow-up `markspec format` is
 *   needed. The resolve handler re-renders with a fresh ULID on accept.
 */
export function buildMidTypedScaffoldItems(
  types: readonly EntryTypeInfo[],
  partial: string,
  ulidProvider: () => string,
  replacementRange: ReplacementRange,
): MidTypedScaffoldItem[] {
  const matched = types.filter((t) =>
    t.prefix.startsWith(partial) || partial.startsWith(t.prefix)
  );

  // Exact prefix match first; otherwise preserve the caller's order.
  const sorted = matched
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      const aExact = a.t.prefix === partial ? 1 : 0;
      const bExact = b.t.prefix === partial ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return a.i - b.i;
    })
    .map(({ t }) => t);

  return sorted.map((type) => {
    const rendered = renderScaffoldSnippet({
      typeName: type.name,
      prefix: type.prefix,
      width: type.width,
      suffix: type.suffix,
      nextNumber: type.nextNumber,
      ulid: ulidProvider(),
      named: type.named,
      scopeTemplate: type.scopeTemplate,
    });
    return {
      label: rendered.label,
      detail: type.name,
      typeName: type.name,
      prefix: type.prefix,
      width: type.width,
      suffix: type.suffix,
      named: type.named,
      scopeTemplate: type.scopeTemplate,
      scope: type.scope,
      textEdit: { range: replacementRange, newText: rendered.insertText },
    };
  });
}
