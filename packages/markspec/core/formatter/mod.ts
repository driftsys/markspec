/**
 * @module formatter
 *
 * Markdown formatter and ULID assigner. Handles write-back operations:
 * ULID stamping, indentation normalization, trailing backslash enforcement,
 * and requirement block insertion.
 */

import { extname } from "@std/path";
import { ulid as defaultUlid } from "@std/ulid";
import { stringify as stringifyYaml } from "@std/yaml";
import type {
  Attribute,
  Diagnostic,
  DocumentAttributes,
  EffectiveProfile,
  Entry,
} from "../model/mod.ts";
import {
  attributeSpec,
  CSV_SPLITTABLE_TYPES,
  IDENTITY_KEY,
} from "../model/mod.ts";
import { MARKDOWN_EXTENSIONS } from "../discovery/mod.ts";
import {
  ATTR_LINE_RE,
  findTrailerStart,
  parseAttributes,
} from "../parser/attributes.ts";
import { extractFrontMatter } from "../parser/frontmatter.ts";
import {
  parseMarkdown,
  startsWithIdentityOrTraceKey,
} from "../parser/markdown.ts";
import { findIdLikeLine } from "../parser/attributes.ts";
import { fencedCodeLines } from "../util/fence.ts";
import { splitTraceValues } from "../refs/split.ts";
import {
  applyLineEnding,
  detectLineEnding,
  normalizeLineEndings,
} from "../util/line_endings.ts";
import {
  isSentenceInitial as _isSentenceInitial,
  normalizeProseModals,
} from "../util/modals.ts";
import { synthesizedUlid } from "./synth_ulid.ts";
import { buildBodyAst } from "../ast/build.ts";
import type { BodyBlock } from "../ast/nodes.ts";
import { render as renderBodyAst } from "../ast/render.ts";
import { normalizeBodyAst } from "../ast/normalize.ts";
import { astEquivalent } from "../ast/equivalence.ts";
import { type EntryExtent, formatProseSegments } from "./prose.ts";
import { contentColumn } from "./entry_body.ts";
import {
  entryListDepths,
  entryListItems,
  protectedTabRanges,
  tabMarkers,
} from "./tab_markers.ts";
import {
  MARKSPEC_MARKDOWN_GLOBAL_CONFIG,
  type ProseFormatter,
} from "./dprint.ts";
import { markdownSemanticallyEquivalent } from "./md_equiv.ts";
import { exceedsWidth, wrapEntryTitles } from "./title_wrap.ts";

/**
 * Decide whether the EARS keyword at `offset` in `line` is at sentence
 * start (return value true). Delegates to the shared implementation in
 * `core/util/modals.ts`; re-exported here for backward compatibility with
 * existing callers and tests that import from `formatter/mod.ts`.
 */
export function isSentenceInitial(line: string, offset: number): boolean {
  return _isSentenceInitial(line, offset);
}

/**
 * Normalise modal keywords to canonical case in body prose (§3.4.1):
 *
 *   - RFC 2119 (`SHALL`, `SHOULD`, `MAY`, `MUST`, optionally `… NOT`) —
 *     always lowercased.
 *   - EARS (`When`, `While`, `Where`, `Unless`) — lowercased mid-sentence,
 *     preserved sentence-initial.
 *
 * The pass skips:
 *
 *   - CommonMark fenced code blocks and inline-code spans — code is
 *     verbatim per round-trip invariants (spec §5.1).
 *   - Link destinations, titles and reference labels, autolinks, images
 *     (path and alt text), link reference definitions, footnote labels, HTML
 *     tags and HTML blocks (#1009). The visible text of a `[text](url)` or
 *     `[text][label]` link is prose and is lowercased.
 *   - Lines indented by four or more spaces (or a tab) — conservatively
 *     captures indented code blocks and attribute trailers, both of which
 *     are not prose.
 *
 * @remarks Not called by `format()` as of SP3 Task 5 — body modal
 * normalization moved to `normalizeBodyAst` in the AST pass (spec-correct
 * verbatim-boundary handling). Retained as an exported symbol because
 * `mod_test.ts` tests it directly. Both entry points delegate to the same
 * AST-backed prose normalizer. Do NOT
 * delete — external callers may depend on this export.
 */
export function normalizeModalKeywords(markdown: string): string {
  return normalizeProseModals(markdown);
}

/**
 * Canonical front-matter key order per ADR-007. Core keys first, then
 * `metadata` (reserved free-form map), then `extra` (allowlisted ecosystem
 * keys / profile keys) are emitted verbatim at the end.
 */
const FRONT_MATTER_CORE_ORDER: readonly string[] = [
  "document-id",
  "document-type",
  "labels",
  "default-attributes",
  "deprecated",
  "external-id",
  "supersedes",
  "references",
];

/**
 * Canonical trailer ordering per spec §3.3.2 (six-group rule).
 *
 * Groups, top → bottom:
 *   1. Identity & classification — `Id`, `Type`, `Source`, `Origin`.
 *   2. Reference-shape navigation — `Reference-document`, `Reference-url`.
 *   3. Trace upstream relations — authored trace edges (`Part-of`,
 *      `Derived-from`, `Satisfies`, …).
 *   4. Type-specific data — payload attributes per concrete type
 *      (`Schema-language`, `License`, `Manufacturer`, …).
 *   5. Universal trailing — `References`, `External-id`, `Labels`,
 *      `Supersedes`, `Deprecated`.
 *   6. Profile-declared / unknown attributes — preserved in source order
 *      at the bottom (§3.3.6: fmt never deletes a key it doesn't own).
 *
 * Generated-origin attributes (`Superseded-by`, every inverse from ADR-003
 * §Part 3) are stripped from this list; the formatter rejects them with
 * MSL-A030 when found in source (current code keeps `Superseded-by:` to
 * round-trip historical fixtures — that hardening lands in a later slice).
 */
const CANONICAL_ORDER: readonly string[] = [
  // Group 1 — identity & classification
  "Id",
  "Type",
  "Source",
  "Origin",
  // Group 2 — reference-shape navigation
  "Reference-document",
  "Reference-url",
  // Group 3 — trace upstream (authored relations)
  "Part-of",
  "Derived-from",
  "Satisfies",
  "Verifies",
  "Tests",
  "Realizes",
  "Provides",
  "Requires",
  "Depends-on",
  "Caused-by",
  "Mitigated-by",
  "Allocated-to",
  "Affects",
  // Group 4 — type-specific data
  "Schema-language",
  "License",
  "Build-manifest",
  "Package-manager",
  "Manufacturer",
  "Part-number",
  "Datasheet",
  "Bus-protocol",
  "Connector-type",
  "Voltage-level",
  "Signal-direction",
  "Symbol",
  "Language",
  "Footprint",
  "Value",
  "Aliases",
  "See-also",
  // Group 5 — universal trailing
  "References",
  "External-id",
  "Labels",
  "Supersedes",
  "Superseded-by",
  "Deprecated",
  // Group 6 — profile-declared / unknown keys are appended in source order
  // after this list by sortAttributes().
];

/**
 * How `fmt` treats keyword casing in entry bodies, from the profile's
 * `modal-keywords.casing`: `"keep"` for `preserve` (no rewrite),
 * `"rfc8174"` to uppercase `shall` and `must` (and a following `not`) and
 * leave every other keyword as written, `"lower"` otherwise (the §3.4.1
 * rule).
 */
function modalCasingMode(
  conventions: EffectiveProfile["conventions"] | undefined,
): "lower" | "keep" | "rfc8174" {
  const casing = conventions?.get("modal-keywords")?.value.settings["casing"];
  if (casing === "preserve") return "keep";
  return casing === "rfc8174" ? "rfc8174" : "lower";
}

/**
 * Post-pass: route each entry's body through the canonical body-AST
 * (the load-bearing §5.2 emission path — SP3 Task 5 cutover).
 *
 * Called on the post-collapse `lines` array (after attribute-block
 * splicing and `collapseBlankLines`). The body modal-keyword §3.4.1
 * pass is NO LONGER applied as a pre-parse whole-body string pass; it
 * is now AST-native via `normalizeBodyAst` here (more spec-correct:
 * the AST pass respects §2.5 verbatim boundaries and per-node
 * sentence-initial context that the whole-body string pass could get
 * wrong inside Code/Math blocks). Re-parses the lines to get entries
 * with correct post-collapse line numbers, then for each entry:
 *
 *   1. Takes `entry.body` — the body string from the parser
 *      (indent-stripped, trimmed, attrs split off).
 *   2. Builds the body AST, applies `normalizeBodyAst` (the §3.4.1 /
 *      §5.2 canonicalization pass), and emits via `render`.
 *   3. Guards the emit with the formal §5 `astEquivalent` relation:
 *      `render`-ing the emitted body and re-building must be AST-equal
 *      to the canonical AST. If not, this is an SP3 residual — keep
 *      the original body lines untouched and raise a LOUD diagnostic
 *      (MSL-F900). This branch is RETAINED for safety; over the
 *      idempotence corpus and real project docs it never fires.
 *   4. Reconstructs the body segment in `lines` from the emitted
 *      string, preserving the leading/trailing blank-line delimiters
 *      that separate the body from the title and attr block.
 *
 * When `proseFormat` (ADR-029) is supplied, the AST-canonical body is
 * further polished by the whole-document Markdown formatter (dprint),
 * gated by GFM-semantic equivalence plus unchanged body block kinds at
 * every list level (#1010) — NOT the strict ADR-015
 * relation above, which is byte-verbatim on inline markup and would
 * reject every legitimate re-wrap. A rejected polish keeps the
 * AST-canonical body and raises an info diagnostic (MSL-F012) naming
 * the entry.
 *
 * Returns `true` when any entry body was rewritten (so `format()` can
 * keep `changed` accurate for `--check` mode); `false` when every body
 * was already §5.2-canonical.
 *
 * `Entry.body` stays `string`; no other module is affected.
 * `normalizeBodyAst` is FORMATTER-ONLY — the validate/parse path must
 * never call it.
 */
function emitBodyViaAst(
  lines: string[],
  file: string,
  diagnostics: Diagnostic[],
  cachedEntries: Entry[] | undefined,
  proseFormat: ProseFormatter | undefined,
  lineWidth: number = MARKSPEC_MARKDOWN_GLOBAL_CONFIG.lineWidth,
  // The result of `modalCasingMode(conventions)`.
  modalCasing: "lower" | "keep" | "rfc8174" = "lower",
): boolean {
  // When the caller supplies pre-parsed entries whose line numbers are still
  // valid in `lines` (i.e., no line-count-changing operations occurred before
  // this call), skip the re-parse entirely — the common hot path for files
  // that are already in canonical form. When the caller passes undefined the
  // re-parse is performed as before.
  let entries: Entry[];
  if (cachedEntries !== undefined) {
    entries = cachedEntries;
  } else {
    // Diagnostics from this re-parse are intentionally discarded: the
    // input is already canonical (post-collapse) output.
    entries = parseMarkdown(lines.join("\n"), { file }).entries;
  }
  // An entry with a nested entry-shaped item (MSL-P024) is left as it is.
  entries = entries.filter(formattable);
  if (entries.length === 0) return false;

  let bodyChanged = false;

  // Process bottom-to-top so splices don't shift earlier entry positions.
  const sorted = [...entries].sort((a, b) => b.location.line - a.location.line);

  for (const entry of sorted) {
    const protectedRanges = protectedTabRanges(lines);
    const start = entry.location.line - 1;
    if (
      protectedRanges.some((range) => start >= range.start && start < range.end)
    ) continue;
    const children = protectedRanges.filter((range, index) =>
      range.start > start && range.start < (entry.endLine ?? start) &&
      !protectedRanges.some((outer, other) =>
        other !== index &&
        outer.start < range.start && outer.end >= range.end
      )
    );
    if (children.length > 0) {
      // Format the parent's prose with each refused child represented by a
      // verbatim block, then restore the original child lines.
      const end = entry.endLine!;
      const fragment = lines.slice(start, end);
      const indent = contentColumn(lines[start], entry.location.column - 1);
      const replacements: { token: string; original: string[] }[] = [];
      for (const child of children.toReversed()) {
        const childEnd = Math.min(child.end, end);
        let token = "<!-- markspec-preserved-child -->";
        while (
          lines.some((line) => line.includes(token)) ||
          replacements.some((r) => r.token === token)
        ) token = token.replace(" -->", "- -->");
        replacements.push({
          token,
          original: lines.slice(child.start, childEnd),
        });
        fragment.splice(
          child.start - start,
          childEnd - child.start,
          " ".repeat(indent) + token,
          "",
        );
      }
      const nestedDiagnostics: Diagnostic[] = [];
      emitBodyViaAst(
        fragment,
        file,
        nestedDiagnostics,
        undefined,
        proseFormat,
        lineWidth,
        modalCasing,
      );
      for (const { token, original } of replacements) {
        const at = fragment.findIndex((line) => line.trim() === token);
        if (at < 0) throw new Error("Preserved child placeholder was lost");
        let after = at + 1;
        while (after < fragment.length && fragment[after].trim() === "") {
          after++;
        }
        fragment.splice(at, after - at, ...original);
      }
      diagnostics.push(
        ...nestedDiagnostics.map((d) => ({
          ...d,
          location: d.location
            ? { ...d.location, line: d.location.line + start }
            : undefined,
        })),
      );
      if (fragment.join("\n") !== lines.slice(start, end).join("\n")) {
        lines.splice(start, end - start, ...fragment);
        bodyChanged = true;
      }
      continue;
    }
    if (!entry.body.trim()) continue; // empty or whitespace-only body

    // List-item continuation indent: the item's content column, which
    // counts every space and tab after the marker (#865).
    const indent = contentColumn(
      lines[entry.location.line - 1] ?? "",
      entry.location.column - 1,
    );
    const indentStr = " ".repeat(indent);
    const titleLineIdx = entry.location.line - 1; // 0-based

    // Locate the body segment in `lines` — between the title line and
    // the attr block start (or item end when there is no attr block).
    const itemEndFloor = entry.endLine ?? 0;
    const range = findAttributeBlockRange(
      lines,
      entry.location.line,
      indent,
      itemEndFloor,
    );
    const bodyStart = titleLineIdx + 1;
    const bodyEnd = range
      ? range.start
      : findItemEnd(lines, titleLineIdx, indent, itemEndFloor);

    if (bodyEnd <= bodyStart) continue; // no body lines to replace

    // Route the body through the canonical AST: build → normalize
    // (§3.4.1 / §5.2) → render. The §5 equivalence relation guards the
    // emit; `render`+`build` is the inverse on canonical input for
    // every body shape under the equivalence gate.
    const ast0 = buildBodyAst(entry.body);
    // `modalCasingMode`: `preserve` keeps the source keyword casing;
    // `rfc8174` only uppercases `shall` and `must`.
    const canonical = modalCasing === "keep"
      ? ast0
      : normalizeBodyAst(ast0, modalCasing);
    const emittedBody = renderBodyAst(canonical);

    if (!astEquivalent(buildBodyAst(emittedBody), canonical)) {
      // SP3 residual. The build/render inverse is not yet total over
      // every valid Markdown body construct; for a body where the
      // emitted form does not re-build AST-equivalent to the canonical
      // AST we cannot guarantee a lossless §5.2 re-emission. Keep the
      // original body lines EXACTLY as-is — zero corruption, zero
      // spurious rewrites — and raise a LOUD diagnostic so the residual
      // is visible (it never fires over the idempotence corpus or real
      // project docs). This safe-fallback branch is RETAINED by design;
      // only its criterion changed (byte-identity → astEquivalent) and
      // it now diagnoses instead of silently degrading.
      diagnostics.push({
        code: "MSL-F900",
        severity: "error",
        message: `${entry.displayId}: body not AST-equivalent after ` +
          `canonicalization (SP3 residual — formatter kept the ` +
          `original body)`,
        location: entry.location,
      });
      continue;
    }

    // Text-loss guard (#989). The check above compares the emission with
    // `canonical`, which is derived from the original body: text that the
    // AST build itself dropped is missing from both sides, so that check
    // cannot see it. Parse the original body text and the emission as
    // Markdown with the GFM extensions (remark-parse and remark-gfm) and
    // compare the two trees; keep the original body when they differ.
    // Three intended rewrites are allowed: modal keyword casing (text nodes
    // compare case-insensitively), ordered-list renumbering (the list
    // `start` is ignored) and the `feature` fence language, which the
    // emitter writes as `gherkin` (#1011). The info-string text after the
    // language is compared as written in the source (#1008). URLs, code and
    // HTML stay byte-exact, so a changed link or code span is a difference.
    if (
      !markdownSemanticallyEquivalent(entry.body, emittedBody, {
        ignoreTextCase: true,
        ignoreListStart: true,
        featureLangAlias: true,
      })
    ) {
      diagnostics.push({
        code: "MSL-F900",
        severity: "error",
        message: `${entry.displayId}: canonical body is not equivalent to ` +
          `the original body (formatter kept the original body)`,
        location: entry.location,
      });
      continue;
    }

    const rawSegment = lines.slice(bodyStart, bodyEnd);
    // Preserve the blank delimiter lines at the start/end of the segment.
    const leadBlanks: string[] = [];
    const trailBlanks: string[] = [];
    let si = 0;
    while (si < rawSegment.length && rawSegment[si].trim() === "") {
      leadBlanks.push(rawSegment[si++]);
    }
    let ei = rawSegment.length - 1;
    while (ei >= si && rawSegment[ei].trim() === "") {
      trailBlanks.unshift(rawSegment[ei--]);
    }
    const reindentBody = (text: string): string[] => [
      ...leadBlanks,
      ...text.split("\n").map((line) => line ? indentStr + line : line),
      ...trailBlanks,
    ];

    // ADR-029: polish the canonical body with the whole-document
    // Markdown formatter. Gated by GFM-semantic equivalence —
    // NOT the strict ADR-015 relation, which is byte-verbatim on
    // inline markup and would reject every legitimate re-wrap. On
    // rejection keep the AST-canonical body and say so (info).
    let finalBody = emittedBody;
    if (proseFormat !== undefined) {
      // The body is formatted DEDENTED and re-indented afterwards, so the
      // width budget must shrink by the indent — otherwise a wrap point
      // landing near the line width dedented exceeds it re-indented, and an
      // external whole-file dprint view (which sees the indent) re-wraps
      // it: a formatter ping-pong. Floor of 20 keeps a pathological indent
      // from degenerating into one-word-per-line output. The rewrite is
      // gated below by GFM-semantic equivalence and the body block kinds.
      let polished: string | undefined;
      try {
        polished = proseFormat(emittedBody, {
          lineWidth: Math.max(20, lineWidth - indent),
        }).replace(/\n$/, "");
      } catch {
        // The dprint WASM formatter can throw on a pathological body.
        // Treat a throw exactly like a rejected rewrite: keep the
        // canonical body and report the fallback (never crash the run).
        diagnostics.push({
          code: "MSL-F012",
          severity: "info",
          message: `${entry.displayId}: Markdown pass errored — kept ` +
            `the canonical body`,
          location: entry.location,
        });
      }
      if (polished !== undefined && polished !== emittedBody) {
        // CommonMark has no definition lists: `Term\n: def` and `Term : def`
        // are both one paragraph, so the GFM gate alone accepts a rewrap
        // that joins them. The rewrap must also keep the MarkSpec body
        // block kinds (#1010).
        if (
          polished.split("\n").some(startsWithIdentityOrTraceKey) &&
          trailerInterpretationChanged(
            lines.slice(titleLineIdx, bodyStart),
            reindentBody(emittedBody),
            reindentBody(polished),
            lines.slice(bodyEnd, range?.end ?? bodyEnd),
          )
        ) {
          diagnostics.push({
            code: "MSL-F012",
            severity: "info",
            message: `${entry.displayId}: Markdown pass changed how MarkSpec ` +
              `reads the trailer — kept the canonical body`,
            location: entry.location,
          });
        } else if (
          markdownSemanticallyEquivalent(emittedBody, polished) &&
          sameBlockKinds(emittedBody, polished)
        ) {
          finalBody = polished;
        } else {
          diagnostics.push({
            code: "MSL-F012",
            severity: "info",
            message: `${entry.displayId}: Markdown pass produced a ` +
              `non-equivalent body — kept the canonical body`,
            location: entry.location,
          });
        }
      }
    }

    // The emitted body is the §5.2-canonical body and re-builds
    // AST-equivalent to the canonical AST. Splice it back into the
    // document — the AST is the load-bearing emission path.
    // Reconstruct the body segment: re-add the continuation indent to
    // each non-blank line, preserving the blank-line delimiters that
    // separate the body from the title and attr block.
    const newSegment = reindentBody(finalBody);
    // `changed` accuracy: only flag a body rewrite when the spliced
    // segment actually differs from the original lines (a §5.2-canonical
    // body splices back byte-identically — a pure no-op).
    if (
      newSegment.length !== rawSegment.length ||
      newSegment.some((l, i) => l !== rawSegment[i])
    ) {
      bodyChanged = true;
    }
    lines.splice(bodyStart, bodyEnd - bodyStart, ...newSegment);
  }

  return bodyChanged;
}

/**
 * A CommonMark-equivalent wrap can change where the trailer starts or
 * make body text look like a malformed trailer. Compare the interpretation
 * of the full entry, including its title and trailer.
 */
function trailerInterpretationChanged(
  title: readonly string[],
  before: readonly string[],
  after: readonly string[],
  trailer: readonly string[],
): boolean {
  const parse = (body: readonly string[]) =>
    parseMarkdown([...title, ...body, ...trailer].join("\n"));
  const original = parse(before);
  const candidate = parse(after);
  const oldEntry = original.entries[0];
  const newEntry = candidate.entries[0];
  if (oldEntry === undefined || newEntry === undefined) return true;
  if (
    oldEntry.unreadIdentityLine === undefined &&
    newEntry.unreadIdentityLine !== undefined
  ) return true;
  if (
    JSON.stringify(oldEntry.rawAttributes) !==
      JSON.stringify(newEntry.rawAttributes)
  ) return true;
  const diagnosticKey = (d: Diagnostic) => `${d.code}: ${d.message}`;
  const existing = new Set(original.diagnostics.map(diagnosticKey));
  return candidate.diagnostics.some((d) =>
    d.code.startsWith("MSL-P02") && !existing.has(diagnosticKey(d))
  );
}

/** Options for {@linkcode format}. */
export interface FormatOptions {
  /** File path for diagnostic messages. */
  readonly file?: string;
  /**
   * Effective profile conventions. `modal-keywords.casing: preserve` keeps
   * the source casing of modal and EARS keywords in entry bodies instead of
   * the §3.4.1 canonical casing. `rfc8174` uppercases `shall` and `must`
   * (and a following `not`) and keeps every other keyword as written.
   */
  readonly conventions?: EffectiveProfile["conventions"];
  /**
   * Profile typed keys, in canonical case: the result of `profileTypedKeys`
   * for the effective profile. The value of a trailer attribute whose
   * canonical key is in this set is trimmed of all whitespace, as the
   * parser trims a typed core value, so a U+FEFF or a non-breaking space at
   * either end is removed from the file (#990). When absent, such a value
   * is kept as the parser read it (free text).
   */
  readonly typedProfileKeys?: ReadonlySet<string>;
  /** ULID generator override (for testing). */
  readonly generateUlid?: () => string;
  /**
   * Override the "today" date used by the Discipline-frozen: stamper.
   * Returned value must be a `YYYY-MM-DD` string in UTC. Default: today.
   * Injectable for deterministic tests.
   */
  readonly today?: () => string;
  /**
   * Whole-document Markdown formatter (ADR-029). When supplied, prose
   * segments outside entry blocks, each entry body, and each entry title
   * wider than the line width (#984) are routed through it
   * (dprint-markdown), gated by GFM-semantic
   * equivalence (entry bodies also by their body block kinds, #1010).
   * When absent, format() is entry-only — the exact
   * pre-ADR-029 behaviour. The entry-body polish passes a per-call
   * `lineWidth` reduced by the body indent (see `emitBodyViaAst`);
   * one-arg formatter callbacks simply ignore it.
   *
   * The pass is Markdown-only: it runs only when {@linkcode file} has a
   * Markdown extension (`.md`). A source-file (or absent) `file` disables
   * it even when this callback is set — a source file's doc comment must
   * never be reflowed as Markdown, and the semantic gate cannot catch
   * that class of corruption. Callers that format Markdown held in memory
   * must therefore pass a `.md`-suffixed `file`.
   */
  readonly formatMarkdownProse?: ProseFormatter;
  /**
   * Line width of the Markdown pass, in columns. Default 80. The CLI and
   * the LSP resolve it from the `max_line_length` key of the nearest
   * `.editorconfig` files (see `resolveEditorConfigStyle`). An entry body
   * is formatted at this width minus its indent, and an entry title is
   * wrapped at this width.
   */
  readonly lineWidth?: number;
  /**
   * Line ending of the output. When absent, the output keeps the line
   * ending detected in the input. The CLI and the LSP always pass it,
   * resolved from the `end_of_line` key of the nearest `.editorconfig`
   * files (LF when the key is not set or there is no `.editorconfig`).
   */
  readonly endOfLine?: "lf" | "crlf";
}

/** Result of a format operation. */
export interface FormatResult {
  /** The formatted Markdown text. */
  readonly output: string;
  /** Diagnostics emitted during formatting (e.g., ULID assignments). */
  readonly diagnostics: readonly Diagnostic[];
  /** Whether any changes were made. */
  readonly changed: boolean;
  /** Output line spans (0-based, end exclusive) kept unchanged after refusal. */
  readonly preservedRanges?: readonly EntryExtent[];
}

/**
 * UTC `YYYY-MM-DD` for today. Used as the default for the
 * Discipline-frozen: stamper.
 */
function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * If `value` is a bare discipline kind (no `@`), return
 * `<kind> @ <today>`. Otherwise return the value unchanged. Used by
 * `format()` to auto-stamp `Discipline-frozen:` lines per ADR-017 Slice 3.
 *
 * The bare-kind regex deliberately matches the same shape the validator
 * accepts in {@linkcode parseFrozenValue}; anything that doesn't match
 * (e.g. uppercase kinds, already-dated forms) is left alone — the
 * validator handles malformed values via MSL-T026.
 */
function stampDisciplineFrozen(value: string, today: string): string {
  if (/^[a-z][a-z0-9-]*\s*$/.test(value)) {
    return `${value.trim()} @ ${today}`;
  }
  return value;
}

/**
 * Normalize tab markers before any pass can stamp or splice their entries.
 * Compare whole documents so a neighbouring list cannot become a child.
 */
function normalizeTabMarkers(
  markdown: string,
  options: FormatOptions | undefined,
  diagnostics: Diagnostic[],
): string {
  const lines = markdown.split("\n");
  const original = [...lines];
  const markers = tabMarkers(lines).sort((a, b) => b.start - a.start);
  if (markers.length === 0) return markdown;
  const accepted = new Set<number>();
  const refused = new Set<number>();
  for (const marker of markers) {
    const before = lines.join("\n");
    const candidate = [...lines];
    const title = lines[marker.start];
    const indent = contentColumn(title, marker.column);
    const delta = indent - (marker.column + 2);
    candidate[marker.start] = title.slice(0, marker.column) + "- " +
      title.slice(marker.column + 1 + marker.whitespace.length);
    for (let i = marker.start + 1; i < marker.end; i++) {
      if (candidate[i].startsWith(" ".repeat(indent))) {
        candidate[i] = candidate[i].slice(delta);
      }
    }
    const after = candidate.join("\n");
    const beforeEntries = parseMarkdown(before).entries;
    const afterEntries = parseMarkdown(after).entries;
    const identitiesKept = beforeEntries.length === afterEntries.length &&
      beforeEntries.every((entry, i) =>
        entry.displayId === afterEntries[i].displayId &&
        entry.id === afterEntries[i].id
      );
    const containsRefused = [...refused].some((start) =>
      start > marker.start && start < marker.end
    );
    if (
      containsRefused || !markdownSemanticallyEquivalent(before, after) ||
      !identitiesKept
    ) {
      // Refusing an enclosing entry must also undo admitted changes to its
      // descendants. No identities have been stamped at this point.
      lines.splice(
        marker.start,
        marker.end - marker.start,
        ...original.slice(marker.start, marker.end),
      );
      for (const start of accepted) {
        if (start >= marker.start && start < marker.end) accepted.delete(start);
      }
      refused.add(marker.start);
      diagnostics.push({
        code: "MSL-F013",
        severity: "warning",
        message: "Tab-separated entry marker cannot be normalized without " +
          "changing CommonMark structure; kept the entry unchanged",
        location: {
          file: options?.file ?? "<unknown>",
          line: marker.start + 1,
          column: marker.column + 1,
        },
      });
      continue;
    }
    lines.splice(0, lines.length, ...candidate);
    accepted.add(marker.start);
  }
  const indexedStarts = new Set(
    parseMarkdown(lines.join("\n")).entries.map((entry) =>
      entry.location.line - 1
    ),
  );
  for (const start of [...accepted].sort((a, b) => b - a)) {
    // Re-read extents after each nested splice. Admission itself never
    // changes line counts, so earlier title positions remain valid.
    const marker = entryListItems(lines).find((item) => item.start === start)!;
    // Nested entries are outside the parser's top-level entry index. Format
    // their normalized item separately, then restore the enclosing indent.
    if (
      marker.container.start !== marker.start &&
      !indexedStarts.has(marker.container.start)
    ) {
      const prefix = " ".repeat(marker.column);
      const fragment = lines.slice(marker.start, marker.end)
        .map((line) =>
          line.startsWith(prefix) ? line.slice(prefix.length) : line
        )
        .join("\n");
      // The fragment is dedented by the marker column and re-indented
      // afterwards, so it is formatted at the line width minus that column:
      // re-indented lines then stay within the line width (floor 20, as for
      // entry bodies).
      const width = options?.lineWidth ??
        MARKSPEC_MARKDOWN_GLOBAL_CONFIG.lineWidth;
      const nested = formatEntries(fragment, {
        ...options,
        lineWidth: Math.max(20, width - marker.column),
      });
      const replacement = nested.output.split("\n")
        .map((line) => line === "" ? "" : prefix + line);
      lines.splice(marker.start, marker.end - marker.start, ...replacement);
      diagnostics.push(...nested.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        ...(diagnostic.location
          ? {
            location: {
              ...diagnostic.location,
              line: diagnostic.location.line + marker.start,
              column: diagnostic.location.column + marker.column,
            },
          }
          : {}),
      })));
    }
  }
  return lines.join("\n");
}

/**
 * Format a Markdown string — normalize attribute blocks,
 * fix indentation, enforce canonical ordering.
 *
 * @param markdown - Markdown source text
 * @param options - Format options
 * @returns Format result with output text and diagnostics
 */
export function format(
  markdown: string,
  options?: FormatOptions,
): FormatResult {
  // A `.feature` file is Gherkin, not Markdown: neither the entry formatter
  // nor the prose pass may touch it. Its Id stamping is `formatFeatureText`.
  if (extname(options?.file ?? "").toLowerCase() === ".feature") {
    return { output: markdown, diagnostics: [], changed: false };
  }
  const diagnostics: Diagnostic[] = [];
  const ending = detectLineEnding(markdown);
  const prepared = normalizeTabMarkers(
    normalizeLineEndings(markdown),
    options,
    diagnostics,
  );
  const result = formatEntries(prepared, options);
  const output = applyLineEnding(result.output, options?.endOfLine ?? ending);
  return {
    output,
    diagnostics: [...diagnostics, ...result.diagnostics],
    changed: output !== markdown,
    preservedRanges: protectedTabRanges(
      normalizeLineEndings(output).split("\n"),
    ),
  };
}

/**
 * `false` for an entry that holds a nested entry-shaped item (MSL-P024): no
 * entry-level formatter pass changes such an entry, because its lines would
 * then move or lose the nested item's text. Tab-marker normalization of its
 * own list marker and the ADR-026 trace-value canonicalization of `fmt` still
 * apply.
 */
function formattable(entry: Entry): boolean {
  return entry.unreadIdentityLine === undefined && canRepairTrailer(entry);
}

function canRepairTrailer(entry: Entry): boolean {
  // An `Id:`-like line (`id:`, `Id :`, MSL-I009) is the author's
  // identity written wrongly: stamping a second `Id:` would hide it.
  // Content after the trailer (MSL-P025): the trailer was not read, so
  // stamping an `Id:` would add a second one.
  return entry.nestedEntryLines === undefined &&
    entry.contentAfterTrailerLine === undefined &&
    findIdLikeLine(entry) === undefined;
}

/** Run the entry and prose passes after tab-marker admission. */
function formatEntries(
  markdown: string,
  options?: FormatOptions,
): FormatResult {
  const file = options?.file ?? "<unknown>";

  // Detect the source file's line-ending convention up front so we can
  // restore it on write-back. The rest of the formatter operates on a
  // pure-LF buffer; any `\r` characters from a CRLF (or legacy Mac CR)
  // source would otherwise leak into trailers and AST nodes.
  const sourceLineEnding = detectLineEnding(markdown);
  const normalisedMarkdown = sourceLineEnding === "lf"
    ? markdown
    : normalizeLineEndings(markdown);

  // Extract any YAML front matter first so entries are parsed against the
  // body only (front-matter `---` could be confused with horizontal rules).
  const fm = extractFrontMatter(normalisedMarkdown, { file });
  const rawBody = fm.hadFrontMatter ? fm.markdown : normalisedMarkdown;
  // The §3.4.1 modal-keyword pass is NO LONGER a pre-parse whole-body
  // string pass. It is AST-native in `emitBodyViaAst` via
  // `normalizeBodyAst` (more spec-correct: respects §2.5 verbatim
  // boundaries and per-node sentence-initial context). `normalizeModalKeywords`
  // stays exported/defined for other callers/tests but is not invoked here.
  const diagnostics: Diagnostic[] = [...fm.diagnostics];
  // Drop empty-valued trailer lines (`Id:`, `Satisfies:`) before the main
  // pass; left in place they demote the whole trailer block to body code.
  const originalEntries = parseMarkdown(rawBody, { file }).entries;
  const repaired = removeEmptyTrailerLines(
    rawBody,
    originalEntries.filter(canRepairTrailer),
    diagnostics,
  );
  const body = repaired?.output ?? rawBody;
  const allEntries = repaired
    ? parseMarkdown(body, { file }).entries
    : originalEntries;
  const entries = allEntries.filter(formattable);
  const hasNestedEntries = allEntries.length !== entries.length;
  const frontMatterLines = normalisedMarkdown.slice(
    0,
    normalisedMarkdown.length - rawBody.length,
  ).split("\n").length - 1;
  for (const entry of originalEntries) {
    if (
      entry.unreadIdentityLine === undefined || repaired?.entries.has(entry)
    ) continue;
    diagnostics.push({
      code: "MSL-F014",
      severity: "warning",
      message: `${entry.displayId}: an Id: line appears outside the ` +
        `trailer; move the intended Id: into the trailer`,
      location: {
        file,
        line: entry.unreadIdentityLine + frontMatterLines,
        column: 1,
      },
    });
  }

  // ADR-029: the whole-document Markdown pass is Markdown-only. Gate on the
  // file extension HERE so the invariant has one home — a caller that wires
  // formatMarkdownProse without its own guard (e.g. a future write tool
  // forwarding options with a source-file label) cannot silently
  // reflow a source file's doc comment as Markdown. The GFM-semantic
  // gate cannot catch that class, so it must be prevented, not detected. The
  // CLI/LSP call-site guards remain as defense-in-depth.
  const isMarkdownFile = MARKDOWN_EXTENSIONS.has(extname(file).toLowerCase());
  const lineWidth = options?.lineWidth ??
    MARKSPEC_MARKDOWN_GLOBAL_CONFIG.lineWidth;
  const rawProseFormat = isMarkdownFile
    ? options?.formatMarkdownProse
    : undefined;
  // Prose segments are formatted at the resolved line width; an entry body
  // passes its own, smaller width (see `emitBodyViaAst`).
  const proseFormat: ProseFormatter | undefined = rawProseFormat === undefined
    ? undefined
    : (text, opts) =>
      rawProseFormat(text, { lineWidth: opts?.lineWidth ?? lineWidth });
  if (
    allEntries.length === 0 && !fm.hadFrontMatter && proseFormat === undefined
  ) {
    // No entries and no front matter — nothing to format except the final
    // newline of a Markdown file. Otherwise returning the original
    // `markdown` preserves the source's exact byte sequence, including its
    // line-ending convention.
    const withNewline = isMarkdownFile
      ? ensureFinalNewline(normalisedMarkdown)
      : normalisedMarkdown;
    if (withNewline === normalisedMarkdown) {
      return { output: markdown, diagnostics, changed: false };
    }
    return {
      output: applyLineEnding(withNewline, sourceLineEnding),
      diagnostics,
      changed: true,
    };
  }

  const lines = body.split("\n");
  let changed = repaired !== undefined;

  // Process bottom-to-top so line splicing doesn't shift earlier entries.
  const sorted = [...entries].sort((a, b) => b.location.line - a.location.line);

  const genUlid = options?.generateUlid ?? defaultUlid;

  const protectedRanges = protectedTabRanges(lines);
  for (const entry of sorted) {
    if (
      protectedRanges.some((range) =>
        entry.location.line - 1 >= range.start &&
        entry.location.line - 1 < range.end
      )
    ) continue;
    const indent = contentColumn(
      lines[entry.location.line - 1] ?? "",
      entry.location.column - 1,
    );
    // `entry.endLine` comes from the parse of the unedited buffer. Entries
    // are processed bottom to top, so only this entry's own edits move its
    // end; the change in line count since here measures them.
    const lengthAtStart = lines.length;
    const itemEndFloor = () =>
      entry.endLine === undefined
        ? 0
        : entry.endLine + (lines.length - lengthAtStart);
    const existingTrailer = protectedRanges.length > 0
      ? findAttributeBlockRange(
        lines,
        entry.location.line,
        indent,
        itemEndFloor(),
        protectedRanges,
      )
      : undefined;
    let attrs = protectedRanges.length > 0
      ? existingTrailer
        ? parseAttributes(
          lines.slice(existingTrailer.start, existingTrailer.end),
        )
        : []
      : [...entry.rawAttributes];
    // A profile typed value loses the whitespace the parser kept (#990).
    const typedProfileKeys = options?.typedProfileKeys;
    if (typedProfileKeys !== undefined && typedProfileKeys.size > 0) {
      // A value of only such characters never gets here: the empty-line
      // pass above (`removeEmptyTrailerLines`) already removed its line.
      attrs = attrs.map((a) =>
        typedProfileKeys.has(canonicalizeKey(a.key))
          ? { key: a.key, value: a.value.trim() }
          : a
      );
    }

    const titleLineIdx = entry.location.line - 1;

    // #686: a title that soft-wraps onto extra physical lines is a single
    // Markdown paragraph, but the line-based passes here and in
    // `emitBodyViaAst` (which takes `titleLineIdx + 1` as the body start)
    // assume the title occupies one physical line. Collapse the wrapped
    // title onto a single line so Id stamping and body splicing land on the
    // right lines and the continuation is not clobbered or dropped. The
    // parser already folded the title text on the model side; this repairs
    // the raw buffer to match. The scan runs from the title line to the
    // first blank line (the title/body separator), bounded above by the
    // attribute block so a malformed entry with no blank line before its
    // trailer cannot swallow it.
    if (titleLineIdx >= 0 && titleLineIdx < lines.length) {
      const attrRange = findAttributeBlockRange(
        lines,
        entry.location.line,
        indent,
        itemEndFloor(),
      );
      const limit = attrRange ? attrRange.start : lines.length;
      let titleEnd = titleLineIdx;
      while (titleEnd + 1 < limit && lines[titleEnd + 1].trim() !== "") {
        titleEnd++;
      }
      if (titleEnd > titleLineIdx) {
        const collapsed = lines[titleLineIdx].replace(/\s+$/, "") + " " +
          lines
            .slice(titleLineIdx + 1, titleEnd + 1)
            .map((l) => l.trim())
            .join(" ");
        lines.splice(titleLineIdx, titleEnd - titleLineIdx + 1, collapsed);
        changed = true;
      }
    }

    // Title-line bullet canonicalisation per spec §3.2: rewrite `*`
    // or `+` to `-`. The list-item position from the parser is the
    // line carrying the bullet marker; we only touch the marker
    // character itself, leaving the rest of the title alone.
    if (titleLineIdx >= 0 && titleLineIdx < lines.length) {
      const titleLine = lines[titleLineIdx];
      const markerCol = entry.location.column - 1;
      const markerChar = titleLine.charAt(markerCol);
      if (markerChar === "*" || markerChar === "+") {
        lines[titleLineIdx] = titleLine.slice(0, markerCol) +
          "-" + titleLine.slice(markerCol + 1);
        changed = true;
      }
    }

    // Assign a bare ULID `Id:` to identified entries that carry no
    // identity yet. Referenced entries are left alone — their `Id:` is a
    // URI that must be author-provided.
    //
    // For `Origin: synthesized` entries (spec §3.5), derive the ULID
    // deterministically from `Source:` so re-running `fmt` on the same
    // input reproduces the same identity. Falls back to fresh random
    // when `Source:` is missing — synthesizing without a source pointer
    // makes no sense, but the formatter never fails a stamp.
    // A trailer holding a line the attribute parser cannot read (a
    // continuation of a value) is left exactly as it is: rewriting it
    // would drop that line, and stamping an Id would replace the
    // identity the author wrote. The parser reports the line as MSL-P021.
    const trailerRange = findAttributeBlockRange(
      lines,
      entry.location.line,
      indent,
      itemEndFloor(),
      protectedRanges,
    );
    if (
      trailerRange &&
      lines.slice(trailerRange.start, trailerRange.end).some((l) =>
        l.trim() !== "" && !ATTR_LINE_RE.test(l.trim())
      )
    ) continue;

    // `ID:` is the same key in another case: the key pass below
    // canonicalises it, so no second `Id:` is stamped.
    const hasIdentity = attrs.some((a) => a.key.toLowerCase() === "id");
    if (!hasIdentity && entry.shape === "Authored") {
      const origin = attrs.find((a) => a.key === "Origin")?.value.trim();
      const source = attrs.find((a) => a.key === "Source")?.value.trim();
      const newId = origin === "synthesized" && source && source.length > 0
        ? synthesizedUlid(source)
        : genUlid();
      attrs = [{ key: IDENTITY_KEY, value: newId }, ...attrs];
      diagnostics.push({
        code: "MSL-F001",
        severity: "info",
        message: `assigned Id: ${newId} to ${entry.displayId}`,
        location: entry.location,
      });
    }

    // Discipline-frozen: date stamping (ADR-017 Slice 3). Walk attrs;
    // if any Discipline-frozen: value is a bare kind, rewrite it with
    // today's UTC date. Idempotent on already-dated values.
    const todayFn = options?.today ?? todayUtc;
    const todayStr = todayFn();
    let stampedCount = 0;
    attrs = attrs.map((a) => {
      if (a.key !== "Discipline-frozen") return a;
      const newValue = stampDisciplineFrozen(a.value, todayStr);
      if (newValue !== a.value) {
        stampedCount++;
        return { key: a.key, value: newValue };
      }
      return a;
    });
    if (stampedCount > 0) {
      diagnostics.push({
        code: "MSL-F001",
        severity: "info",
        message:
          `stamped Discipline-frozen: with ${todayStr} on ${entry.displayId}`,
        location: entry.location,
      });
      changed = true;
    }

    if (attrs.length === 0) continue;

    const normalized = sortAttributes(expandCsvValues(attrs));
    const range = findAttributeBlockRange(
      lines,
      entry.location.line,
      indent,
      itemEndFloor(),
      protectedRanges,
    );

    if (range) {
      // Replace existing attribute block.
      const newBlock = renderAttributeBlock(normalized, indent);
      const oldBlock = lines.slice(range.start, range.end).join("\n");

      // A block directly under body prose (no blank line), indented or
      // not, is not a code block in CommonMark: it continues the
      // paragraph. The canonical layout separates it (#916). A line above
      // that belongs to a preserved range (a refused child entry) is left
      // as it is.
      const above = range.start - 1;
      const needsBlank = above > titleLineIdx &&
        lines[above].trim() !== "" &&
        !protectedRanges.some((r) => above >= r.start && above < r.end);
      if (newBlock !== oldBlock || needsBlank) {
        lines.splice(
          range.start,
          range.end - range.start,
          ...(needsBlank ? [""] : []),
          ...newBlock.split("\n"),
        );
        changed = true;
      }
    } else {
      // No attribute block — insert one after the entry body.
      const insertLine = findEntryBodyEnd(
        lines,
        entry,
        indent,
        itemEndFloor(),
      );
      const newBlock = renderAttributeBlock(normalized, indent);
      lines.splice(insertLine, 0, "", ...newBlock.split("\n"));
      changed = true;
    }
  }

  // Spec §3.4.3 / §5.2 — collapse consecutive blank lines to one.
  // Runs after entry-block splicing so the in-progress line indices
  // stay aligned with parser-reported positions. Operates inside
  // fenced code regions only outside-code; verbatim regions keep
  // their blank-line counts.
  const collapsedLines = collapseBlankLines(
    lines,
    hasNestedEntries
      ? parseMarkdown(lines.join("\n"), { file }).entries
        .filter((entry) => !formattable(entry))
        .map((entry) => ({
          start: entry.location.line - 1,
          end: entry.endLine ?? entry.location.line,
        }))
      : [],
  );
  if (collapsedLines.length !== lines.length) changed = true;

  // SP3 §5.2-via-AST cutover: route each entry's body through the
  // canonical AST — build → normalizeBodyAst (§3.4.1 / §5.2) → render,
  // guarded by the formal §5 `astEquivalent` relation. This is the
  // load-bearing body-emission path AND the body modal-keyword pass
  // (the pre-parse whole-body string pass was removed above). It
  // returns whether any body was rewritten so `changed` stays accurate
  // for `--check`.
  //
  // D6 optimization: when neither attribute-block splicing nor blank-line
  // collapse altered any line positions, the first-parse entry line numbers
  // are still valid in `collapsedLines` — pass the cached entries so
  // emitBodyViaAst skips its re-parse (the hot path for already-formatted
  // files). When `changed` is true, any splicing or collapse may have
  // shifted positions, so pass undefined to trigger the normal re-parse.
  if (
    emitBodyViaAst(
      collapsedLines,
      file,
      diagnostics,
      changed ? undefined : entries,
      proseFormat,
      lineWidth,
      modalCasingMode(options?.conventions),
    )
  ) changed = true;

  // ADR-029 whole-document Markdown pass: prose segments outside entry
  // blocks through dprint, gated per segment. Entry bodies were already
  // polished inside emitBodyViaAst. Re-parse for fresh extents when any
  // earlier pass changed line positions.
  let proseLines = collapsedLines;
  if (proseFormat !== undefined) {
    const proseEntries = changed
      ? parseMarkdown(collapsedLines.join("\n"), { file }).entries
      : allEntries;
    const extents = proseEntries.map((e) => {
      const start = e.location.line - 1;
      const entryIndent = contentColumn(
        collapsedLines[start] ?? "",
        e.location.column - 1,
      );
      return {
        start,
        end: findItemEnd(collapsedLines, start, entryIndent, e.endLine ?? 0),
      };
    });
    let listItems: ReturnType<typeof entryListItems> | undefined;
    const hasTabMarkers = tabMarkers(collapsedLines).length > 0;
    if (hasTabMarkers) {
      // Title-only entry items are outside the entry index. Keep their list
      // context too: isolated prose formatting can move adjacent entries.
      const indexedStarts = new Set(
        proseEntries.map((entry) => entry.location.line - 1),
      );
      extents.push(
        ...(listItems ??= entryListItems(collapsedLines))
          .filter((item) => !indexedStarts.has(item.start))
          .map((item) => item.listContext),
      );
      extents.push(...protectedTabRanges(collapsedLines, true));
    }
    let prose = formatProseSegments(
      collapsedLines,
      mergeExtents(extents),
      proseFormat,
    );
    // #904: formatting a plain list item without the entries next to it can
    // change its indentation and so the nesting of an entry. When an entry's
    // list depth changed, format again with every list that holds an entry
    // kept out of the prose pass. With a tab marker, those lists are already
    // kept out above (`listContext`), so the check does not run.
    if (
      !hasTabMarkers &&
      !sameNumbers(
        entryListDepths(collapsedLines),
        entryListDepths(prose.lines),
      )
    ) {
      prose = formatProseSegments(
        collapsedLines,
        mergeExtents([
          ...extents,
          ...(listItems ??= entryListItems(collapsedLines)).map((item) =>
            item.listSpan
          ),
        ]),
        proseFormat,
      );
    }
    if (prose.changed) changed = true;
    for (const fallback of prose.fallbacks) {
      const cause = fallback.reason === "error"
        ? "errored"
        : "produced non-equivalent output";
      diagnostics.push({
        code: "MSL-F012",
        severity: "info",
        message: `Markdown pass ${cause} for this prose segment — kept ` +
          `the original text`,
        location: { file, line: fallback.line + 1, column: 1 },
      });
    }
    proseLines = prose.lines;

    // #984: wrap entry titles at the line width, as prim does. The #686
    // join above kept each title on one line for the line-based passes.
    // Entries that fmt leaves unchanged (`formattable`) keep their titles.
    if (proseLines.some((line) => exceedsWidth(line, lineWidth))) {
      const titled = parseMarkdown(proseLines.join("\n"), { file }).entries
        .filter(formattable);
      const wrapped = wrapEntryTitles(
        proseLines,
        titled.map((e) => ({
          line: e.location.line - 1,
          column: e.location.column - 1,
        })),
        proseFormat,
        lineWidth,
      );
      if (wrapped.changed) changed = true;
      for (const line of wrapped.rejected) {
        diagnostics.push({
          code: "MSL-F012",
          severity: "info",
          message: "Markdown pass produced non-equivalent output for this " +
            "entry title — kept the title on one line",
          location: { file, line: line + 1, column: 1 },
        });
      }
      proseLines = wrapped.lines;
    }
  }

  let formattedBody = proseLines.join("\n");
  // A Markdown file ends with a final newline, as `.editorconfig`
  // `insert_final_newline` and prim do. `collapseBlankLines` already collapses trailing blank lines; only a
  // refused tab-marker context (MSL-F013) keeps them.
  const withNewline = isMarkdownFile
    ? ensureFinalNewline(formattedBody)
    : formattedBody;
  if (withNewline !== formattedBody) {
    formattedBody = withNewline;
    changed = true;
  }

  if (fm.hadFrontMatter) {
    const frontMatter = fm.preserveFrontMatter
      ? normalisedMarkdown.slice(0, normalisedMarkdown.length - rawBody.length)
      : renderFrontMatter(fm.attributes);
    const outputLf = frontMatter + formattedBody;
    if (outputLf !== normalisedMarkdown) changed = true;
    const output = applyLineEnding(outputLf, sourceLineEnding);
    return { output, diagnostics, changed };
  }

  const output = applyLineEnding(formattedBody, sourceLineEnding);
  return { output, diagnostics, changed };
}

/** Sort `extents` and merge the ones that overlap or touch. */
function mergeExtents(extents: readonly EntryExtent[]): EntryExtent[] {
  const merged: { start: number; end: number }[] = [];
  for (const extent of [...extents].sort((a, b) => a.start - b.start)) {
    const previous = merged.at(-1);
    if (previous && extent.start <= previous.end) {
      previous.end = Math.max(previous.end, extent.end);
    } else merged.push({ ...extent });
  }
  return merged;
}

/** `true` when both lists hold the same numbers in the same order. */
function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * End a non-empty LF text with exactly one final newline. When the text has
 * no final newline, trailing spaces and tabs of the last line are removed
 * first, so a whitespace-only last line disappears. A text that already
 * ends with a newline is returned unchanged.
 */
function ensureFinalNewline(text: string): string {
  if (text === "" || text.endsWith("\n")) return text;
  const trimmed = text.replace(/[ \t]+$/, "");
  if (trimmed === "") return "";
  return trimmed.endsWith("\n") ? trimmed : `${trimmed}\n`;
}

/**
 * Render {@linkcode DocumentAttributes} as a canonical YAML front matter
 * block. Keys are emitted in canonical order (core → metadata → extra);
 * an `extra` subtree is flattened to top-level keys per ADR-007
 * allowlist conventions.
 */
function renderFrontMatter(attrs: DocumentAttributes): string {
  const ordered: Record<string, unknown> = {};
  const a = attrs as Record<string, unknown>;

  for (const key of FRONT_MATTER_CORE_ORDER) {
    if (a[key] !== undefined) ordered[key] = a[key];
  }
  if (a.metadata !== undefined) ordered.metadata = a.metadata;
  if (a.extra && typeof a.extra === "object") {
    for (const [key, value] of Object.entries(a.extra)) {
      ordered[key] = value;
    }
  }

  if (Object.keys(ordered).length === 0) {
    return "---\n---\n\n";
  }

  const yaml = stringifyYaml(ordered).trimEnd();
  return `---\n${yaml}\n---\n\n`;
}

/**
 * Collapse consecutive blank lines to a single blank line per spec
 * §3.4.3 (caption boundary) / §5.2 (general body rule). Fenced code
 * regions are preserved verbatim — blank-line counts inside fenced
 * blocks are author intent, not noise.
 */
function collapseBlankLines(
  lines: readonly string[],
  keptRanges: readonly EntryExtent[] = [],
): string[] {
  const out: string[] = [];
  const fencedLines = fencedCodeLines(lines.join("\n"));
  const protectedRanges = protectedTabRanges(lines, true);
  let prevBlank = false;
  for (const [i, line] of lines.entries()) {
    if (
      fencedLines.has(i) ||
      protectedRanges.some((range) => i >= range.start && i < range.end) ||
      keptRanges.some((range) => i >= range.start && i < range.end)
    ) {
      out.push(line);
      prevBlank = false;
      continue;
    }
    const isBlank = line.trim() === "";
    if (isBlank && prevBlank) continue;
    out.push(line);
    prevBlank = isBlank;
  }
  return out;
}

/**
 * Expand CSV values on repeatable-type attributes into one entry per value
 * per ADR-002 §2.6. `id-list` / `tag-list` / `external-id` accept CSV input
 * but must round-trip as multi-line output; `citation` is left alone
 * because locators may contain commas. `id-list` values split with
 * {@linkcode splitTraceValues}, so a comma inside a scenario locator does
 * not split.
 */
export function expandCsvValues(attrs: Attribute[]): Attribute[] {
  const result: Attribute[] = [];
  for (const attr of attrs) {
    const spec = attributeSpec(attr.key);
    if (
      spec && CSV_SPLITTABLE_TYPES.has(spec.type) && attr.value.includes(",")
    ) {
      // An id-list value keeps commas inside a bracket locator
      // (`A [x, y], B`, #915); the locator text is kept as authored.
      const values = spec.type === "id-list"
        ? splitTraceValues(attr.value)
        : attr.value
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
      for (const value of values) {
        result.push({ key: attr.key, value });
      }
    } else {
      result.push(attr);
    }
  }
  return result;
}

/**
 * Canonicalise a trailer key to TitleCase-Hyphenated per spec §3.3.4.
 * First character of the key uppercase, every other character
 * lowercase; hyphens preserved. Examples (from the spec):
 *
 *   `Id`, `Derived-from`, `Reference-url`, `Bus-protocol`.
 *
 * Inputs like `ID`, `BUS-PROTOCOL`, `reference-URL`, `Derived-From`
 * all canonicalise to the spec form regardless of casing in source.
 */
export function canonicalizeKey(key: string): string {
  if (key.length === 0) return key;
  return key[0].toUpperCase() + key.slice(1).toLowerCase();
}

/**
 * Sort attributes to canonical trailer order per spec §3.3.2 and
 * re-case each key per spec §3.3.4.
 *
 * Known core keys appear in their {@linkcode CANONICAL_ORDER} slot
 * (lookup is case-insensitive via {@linkcode canonicalizeKey}).
 * Unknown / profile-declared keys (group 6) are appended at the end
 * in source order — `fmt` never deletes a key it doesn't own
 * (§3.3.6). Every emitted attribute carries the canonical key form.
 */
export function sortAttributes(
  attributes: Attribute[],
): Attribute[] {
  const known: (Attribute[] | undefined)[] = new Array(CANONICAL_ORDER.length);
  const unknown: Attribute[] = [];

  for (const attr of attributes) {
    const canonical = canonicalizeKey(attr.key);
    const recased: Attribute = canonical === attr.key
      ? attr
      : { ...attr, key: canonical };
    const idx = CANONICAL_ORDER.indexOf(canonical);
    if (idx >= 0) {
      // Preserve duplicates — keep all occurrences of the same key.
      if (!known[idx]) known[idx] = [];
      known[idx]!.push(recased);
    } else {
      unknown.push(recased);
    }
  }

  const result: Attribute[] = [];
  for (let i = 0; i < known.length; i++) {
    if (known[i] != null) {
      result.push(...known[i]!);
    }
  }
  result.push(...unknown);
  return result;
}

/**
 * Render attributes as an indented code block.
 * Each line is `Key: Value` at (indent + 4) absolute columns;
 * no trailing line-continuation characters.
 *
 * @param attributes - The attributes to render, in canonical order.
 * @param indent - The 0-based list item content column, or 0 inside
 *   source-file doc comments.
 */
export function renderAttributeBlock(
  attributes: Attribute[],
  indent: number,
): string {
  const prefix = " ".repeat(indent + 4);
  return attributes
    .map((attr) => `${prefix}${attr.key}: ${attr.value}`)
    .join("\n");
}

/**
 * Find the 0-based line index where a list item's content ends.
 * Exported for the ADR-029 prose pass (entry-extent computation).
 * Scans forward from the later of the line after the entry start and
 * `itemEndFloor` until a line has less indent than the content column, a
 * conventional sibling marker is found, or EOF. Pass the parser's
 * `Entry.endLine` as `itemEndFloor` so that a lazy continuation line
 * inside the item does not end the scan early; the default `0` keeps
 * the indentation-only scan.
 */
export function findItemEnd(
  lines: readonly string[],
  startIdx: number,
  indent: number,
  itemEndFloor = 0,
): number {
  const indentStr = " ".repeat(indent);
  // Recognize sibling bullets with one space after the marker.
  const markerPrefix = " ".repeat(Math.max(0, indent - 2)) + "- ";

  // `itemEndFloor` is the 0-based index just after the item's last content
  // line, from the parser's `Entry.endLine`. The scan starts there, because
  // an indentation scan ends the item early at a lazy continuation line
  // (a paragraph line indented less than the item content).
  for (let i = Math.max(startIdx + 1, itemEndFloor); i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") continue;
    // Sibling with a one-space marker; wider markers use the indent check.
    if (line.startsWith(markerPrefix)) return i;
    // Line with less indent than continuation
    if (!line.startsWith(indentStr)) return i;
  }
  return lines.length;
}

/** A trailer-shaped line whose value may be empty: `Key:` or `Key: value`. */
const TRAILER_SHAPED_RE = /^[A-Z][A-Za-z-]*:(?:\s.*)?$/;

/** A trailer-shaped line with no value: `Key:` (spec §2 makes it MSL-P021). */
const EMPTY_TRAILER_RE = /^([A-Z][A-Za-z-]*):\s*$/;

/**
 * Remove empty-valued `Key:` lines from each entry's trailing trailer block.
 *
 * An empty-valued line is not a valid trailer (spec §2, MSL-P021), so the
 * parser treats the whole trailing block as body code. Left alone, the
 * main pass would fence that block and append a fresh `Id:`, silently
 * turning real trace links into inert body text. An empty value carries no
 * information, so dropping the line is lossless: an `Id:` placeholder then
 * gets stamped in place and the remaining trailers stay trailers.
 *
 * Only touches a block of contiguous lines at the very end of an entry,
 * indented at least four columns past the entry body, in which every line
 * is trailer-shaped. Emits one MSL-F001 info diagnostic per removed line.
 *
 * @returns The repaired text and entries, or `undefined` when nothing was removed.
 */
function removeEmptyTrailerLines(
  body: string,
  entries: readonly Entry[],
  diagnostics: Diagnostic[],
): { output: string; entries: ReadonlySet<Entry> } | undefined {
  const lines = body.split("\n");
  const repaired = new Set<Entry>();
  const sorted = [...entries].sort((a, b) => b.location.line - a.location.line);
  const protectedRanges = protectedTabRanges(lines);
  for (const entry of sorted) {
    if (
      protectedRanges.some((range) =>
        entry.location.line - 1 >= range.start &&
        entry.location.line - 1 < range.end
      )
    ) continue;
    const indent = contentColumn(
      lines[entry.location.line - 1] ?? "",
      entry.location.column - 1,
    );
    const startIdx = entry.location.line - 1;
    let end = findItemEnd(lines, startIdx, indent, entry.endLine ?? 0);
    while (end > startIdx && lines[end - 1].trim() === "") end--;
    let start = end;
    while (
      start - 1 > startIdx && lines[start - 1].trim() !== "" &&
      !protectedRanges.some((range) =>
        start - 1 >= range.start && start - 1 < range.end
      )
    ) start--;
    if (start >= end || start - 1 <= startIdx) continue;
    // Repair every valid attribute and empty placeholder in a canonical
    // final trailer block together. An unread Id outside it stays untouched.
    if (
      entry.unreadIdentityLine !== undefined &&
      (entry.unreadIdentityLine <= start || entry.unreadIdentityLine > end)
    ) continue;
    const trailerIndent = " ".repeat(indent + 4);
    const block = lines.slice(start, end);
    if (
      protectedRanges.some((range) =>
        range.start > startIdx && start < range.end && end > range.start
      )
    ) continue;
    const isTrailerBlock = block.every((l) =>
      l.startsWith(trailerIndent) && TRAILER_SHAPED_RE.test(l.trim())
    );
    if (!isTrailerBlock) continue;
    const kept = block.filter((l) => !EMPTY_TRAILER_RE.test(l.trim()));
    if (kept.length === block.length) continue;
    for (const l of block) {
      const key = EMPTY_TRAILER_RE.exec(l.trim())?.[1];
      if (key === undefined) continue;
      diagnostics.push({
        code: "MSL-F001",
        severity: "info",
        message: `removed empty '${key}:' trailer line from ${entry.displayId}`,
        location: entry.location,
      });
    }
    if (kept.length > 0) {
      lines.splice(start, end - start, ...kept);
    } else {
      // Whole block was placeholders: drop it and its leading blank line.
      const from = lines[start - 1].trim() === "" ? start - 1 : start;
      lines.splice(from, end - from);
    }
    repaired.add(entry);
  }
  return repaired.size > 0
    ? { output: lines.join("\n"), entries: repaired }
    : undefined;
}

/**
 * Find the 0-based line range [start, end) of the attribute block
 * for an entry starting at the given line.
 *
 * Scans forward from the entry start to find the list item boundary,
 * then passes the entry content below the last preserved range, with the
 * list-item indent removed, to the parser's {@linkcode findTrailerStart}.
 * The formatter and the parser therefore agree on which lines are the
 * trailer, so `markspec fmt` never rewrites a line that the parser read as
 * body, and never drops an attribute line that the parser read (#916).
 * The LSP MSL-P023 quick fix uses it too.
 *
 * @param lines - Raw lines of the whole file.
 * @param entryStartLine - 1-based line of the entry's title (`- [ID] ...`).
 * @param indent - Content column of the list item: the 0-based column of
 *   the `[` that opens the display ID.
 * @param itemEndFloor - Pass the parser's `Entry.endLine` (0 when unknown):
 *   the item end scan starts no earlier than this line index, so a lazy
 *   continuation line does not end the item early (see `findItemEnd`).
 * @param preservedRanges - Ranges inside the entry that are kept verbatim
 *   (children whose tab marker was refused); the trailer is searched below
 *   the last one.
 * @param nestedEntryLines - The parser's `Entry.nestedEntryLines`: 1-based
 *   line ranges of nested entry-shaped items (MSL-P024). Their lines are not
 *   part of the entry, so the search skips them, as the parser does.
 * @returns The 0-based, half-open line range `[start, end)` of the trailer
 *   over `lines`, or `undefined` when the entry has no trailer, or when a
 *   nested item splits the trailer lines.
 */
export function findAttributeBlockRange(
  lines: readonly string[],
  entryStartLine: number,
  indent: number,
  itemEndFloor = 0,
  preservedRanges: readonly EntryExtent[] = [],
  nestedEntryLines?: readonly {
    readonly start: number;
    readonly end: number;
  }[],
): { start: number; end: number } | undefined {
  const startIdx = entryStartLine - 1;
  const itemEnd = findItemEnd(lines, startIdx, indent, itemEndFloor);

  // Walk backwards from itemEnd, skip trailing blank lines.
  let scanEnd = itemEnd;
  while (scanEnd > startIdx && lines[scanEnd - 1].trim() === "") {
    scanEnd--;
  }

  if (scanEnd <= startIdx) return undefined;

  // Content lines of the entry body, below the last preserved range, with
  // the list-item indent removed as the parser does. The shared trailer
  // detection decides where the attribute block starts (#916).
  let floor = startIdx + 1;
  for (let i = startIdx + 1; i < scanEnd; i++) {
    if (preservedRanges.some((range) => i >= range.start && i < range.end)) {
      floor = i + 1;
    }
  }
  const indentStr = " ".repeat(indent);
  const lineAt = (i: number) =>
    lines[i].startsWith(indentStr) ? lines[i].slice(indent) : lines[i];
  // The lines of a nested entry-shaped item are not part of this entry
  // (MSL-P024), as in the parser: its trailer is never this entry's.
  const kept: number[] = [];
  for (let i = floor; i < scanEnd; i++) {
    if (nestedEntryLines?.some((r) => i >= r.start - 1 && i <= r.end - 1)) {
      continue;
    }
    kept.push(i);
  }
  const content = kept.map(lineAt);
  let contentEnd = content.length;
  while (contentEnd > 0 && content[contentEnd - 1].trim() === "") {
    contentEnd--;
  }
  const trailerAt = findTrailerStart(content);
  if (trailerAt >= contentEnd) return undefined;
  const start = kept[trailerAt];
  const end = kept[contentEnd - 1] + 1;
  // A trailer that a nested item splits cannot be rewritten in place.
  if (end - start !== contentEnd - trailerAt) return undefined;
  return { start, end };
}

/**
 * Find the 0-based line index where a new attribute block should be inserted
 * (after the last non-blank body line of the entry).
 */
function findEntryBodyEnd(
  lines: readonly string[],
  entry: Entry,
  indent: number,
  itemEndFloor = 0,
): number {
  const startIdx = entry.location.line - 1;
  const itemEnd = findItemEnd(lines, startIdx, indent, itemEndFloor);

  let insertAt = itemEnd;
  while (insertAt > startIdx && lines[insertAt - 1].trim() === "") {
    insertAt--;
  }

  return insertAt;
}

/**
 * `true` when `a` and `b` build to MarkSpec body ASTs with the same block
 * kinds, in the same order, at every level: list item blocks are compared
 * too. Catches a prose rewrap that turns a MarkSpec-only block, such as a
 * definition list, into a plain paragraph, which a CommonMark comparison
 * cannot see (#1010). A body that fails to build compares as different.
 */
function sameBlockKinds(a: string, b: string): boolean {
  try {
    return blockKindTree(buildBodyAst(a)) === blockKindTree(buildBodyAst(b));
  } catch {
    return false;
  }
}

/** The block kinds of `blocks` as one string, with list item blocks
 * nested in brackets. */
function blockKindTree(blocks: readonly BodyBlock[]): string {
  return blocks.map((block) =>
    block.kind === "list"
      ? `list[${
        block.items.map((item) => `(${blockKindTree(item.blocks)})`).join("")
      }]`
      : block.kind
  ).join(",");
}
