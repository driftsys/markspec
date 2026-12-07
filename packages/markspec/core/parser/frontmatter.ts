/**
 * @module parser/frontmatter
 *
 * YAML front-matter parser per ADR-007.
 *
 * Extracts a `---`-delimited YAML block at the top of a Markdown file,
 * classifies keys into core / `metadata` / allowlisted ecosystem, and rejects
 * forbidden keys (MSL-D001). Returns a {@linkcode DocumentAttributes} record
 * and the markdown content with the front matter stripped.
 *
 * This module handles extraction, key classification and the shape of entry
 * defaults. The validator handles attribute value semantics.
 */

import { parse as parseYaml } from "@std/yaml";
import type { Diagnostic, DocumentAttributes } from "../model/mod.ts";
import {
  type DefaultAttributeValues,
  isDefaultAttributeMapping,
  isStringOrStringList,
} from "../util/default_attributes.ts";
import { normalizeLineEndings } from "../util/line_endings.ts";
import { parseRenderSettings } from "../util/render_settings.ts";

/**
 * The closing `---` must occupy its own line, with optional spaces or tabs.
 * Consume trailing blank lines so the stripped Markdown begins cleanly.
 * Empty YAML body (`---\n---\n`) is accepted.
 */
const FRONT_MATTER_RE =
  /^---(?:\r\n?|\n)([\s\S]*?)(?:\r\n?|\n)?(?<=[\r\n])---[ \t]*(?:\r\n?|\n|$)(?:\r\n?|\n)*/;

/**
 * Ignore hashes in simple scalars. Preserve the block when it contains a hash
 * and uses syntax this scan cannot classify, such as a multiline quote.
 */
function hasPossibleYamlComment(yaml: string): boolean {
  if (!yaml.includes("#")) return false;

  let blockIndent: number | undefined;
  let inBlockContent = false;
  for (const line of yaml.split(/\r\n?|\n/)) {
    const indent = /^ */.exec(line)![0].length;
    if (blockIndent !== undefined) {
      if (!inBlockContent) blockIndent = Math.max(blockIndent, indent);
      if (indent === line.length) continue;
      if (indent >= blockIndent) {
        inBlockContent = true;
        continue;
      }
      blockIndent = undefined;
    }
    if (indent === line.length) continue;

    const mapping = /^ *[\w-]+:(?:[ \t]+|$)(.*)$/.exec(line);
    if (!mapping) return true;
    const value = mapping[1].trimEnd();
    if (/^[|>][+-]?$/.test(value)) {
      blockIndent = indent + 1;
      inBlockContent = false;
    } else if (
      value !== "" &&
      !/^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')$/.test(value) &&
      !(/^[\w][^:[\]{}]*$/.test(value) && !/[ \t]#/.test(value))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Normalize line endings and replace the YAML front matter with blank lines.
 * The remaining Markdown keeps its original source line numbers.
 */
export function stripFrontMatter(markdown: string): string {
  return normalizeLineEndings(markdown).replace(
    FRONT_MATTER_RE,
    (block) => block.replace(/[^\n]/g, ""),
  );
}

/**
 * Core document-level attribute keys per ADR-007. Kebab-case by convention.
 */
const CORE_KEYS: ReadonlySet<string> = new Set([
  "document-id",
  "document-type",
  "labels",
  "default-attributes",
  "render",
  "deprecated",
  "external-id",
  "supersedes",
  "references",
  "metadata",
]);

/**
 * Keys forbidden in front matter per ADR-007 — already expressed natively in
 * Markdown (H1, body, images) or in git history (authors, dates).
 */
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  "title",
  "description",
  "toc",
  "authors",
  "author",
  "date",
  "created",
  "modified",
  "cover",
  "images",
  "sections",
]);

/** Options for {@linkcode extractFrontMatter}. */
export interface ExtractFrontMatterOptions {
  /** Set to false to skip the entry defaults mapping. */
  readonly readDefaultAttributes?: boolean;
  /** File path used in diagnostic source locations. */
  readonly file?: string;
  /**
   * Profile-declared keys. Accepted alongside core keys, passed through on
   * {@linkcode FrontMatterResult.attributes.extra}.
   */
  readonly profileKeys?: readonly string[];
  /**
   * Allowlisted ecosystem keys from `.markspec.yaml`
   * (`frontMatter.allowedKeys`). Accepted and passed through on
   * {@linkcode FrontMatterResult.attributes.extra}.
   */
  readonly allowedKeys?: readonly string[];
}

/** Result of front-matter extraction. */
export interface FrontMatterResult {
  /** Parsed document attributes. Empty when no front matter is present. */
  readonly attributes: DocumentAttributes;
  /** Diagnostics (forbidden keys, unknown keys, YAML errors). */
  readonly diagnostics: readonly Diagnostic[];
  /** Markdown content with front matter stripped. */
  readonly markdown: string;
  /** Whether front matter was present. */
  readonly hadFrontMatter: boolean;
  /** Whether the formatter must keep the original block to avoid losing text. */
  readonly preserveFrontMatter?: boolean;
}

/**
 * Extract YAML front matter from a Markdown source, validate its keys, and
 * return structured attributes plus the stripped markdown.
 *
 * No front matter → {@linkcode FrontMatterResult.hadFrontMatter} is `false`
 * and attributes are empty.
 *
 * @param markdown - Full source text, including any leading front matter.
 * @param options - Key allowlists and file path for diagnostics.
 */
export function extractFrontMatter(
  markdown: string,
  options?: ExtractFrontMatterOptions,
): FrontMatterResult {
  const file = options?.file ?? "<unknown>";

  const match = FRONT_MATTER_RE.exec(markdown);
  if (!match) {
    return {
      attributes: {},
      diagnostics: [],
      markdown,
      hadFrontMatter: false,
    };
  }

  const yamlBody = match[1];
  const remaining = markdown.slice(match[0].length);
  const diagnostics: Diagnostic[] = [];

  let raw: unknown;
  try {
    raw = parseYaml(yamlBody);
  } catch (err) {
    diagnostics.push({
      code: "MSL-D001",
      severity: "error",
      message: `front matter: invalid YAML — ${
        err instanceof Error ? err.message : String(err)
      }`,
      location: { file, line: 1, column: 1 },
    });
    return {
      attributes: {},
      diagnostics,
      markdown: remaining,
      hadFrontMatter: true,
      preserveFrontMatter: true,
    };
  }

  if (raw == null) {
    return {
      attributes: {},
      diagnostics,
      markdown: remaining,
      hadFrontMatter: true,
      preserveFrontMatter: yamlBody.trim() !== "",
    };
  }

  if (typeof raw !== "object" || Array.isArray(raw)) {
    diagnostics.push({
      code: "MSL-D001",
      severity: "error",
      message: "front matter must be a YAML mapping",
      location: { file, line: 1, column: 1 },
    });
    return {
      attributes: {},
      diagnostics,
      markdown: remaining,
      hadFrontMatter: true,
      preserveFrontMatter: true,
    };
  }

  const entries = raw as Record<string, unknown>;
  const profileKeys = new Set(options?.profileKeys ?? []);
  const allowedKeys = new Set(options?.allowedKeys ?? []);

  const core: Record<string, unknown> = {};
  const extra: Record<string, unknown> = {};
  let metadata: Record<string, unknown> | undefined;
  // YAML can decode a scalar into an object, such as a timestamp into a Date.
  // When the whole block or `metadata` is one, preserve the block without
  // changing how extraction reports or exposes it.
  let preserveFrontMatter = hasPossibleYamlComment(yamlBody) ||
    Object.getPrototypeOf(raw) !== Object.prototype;

  for (const [key, value] of Object.entries(entries)) {
    if (FORBIDDEN_KEYS.has(key)) {
      diagnostics.push({
        code: "MSL-D001",
        severity: "error",
        message:
          `front matter key '${key}' is forbidden — express it in Markdown or git history instead`,
        location: { file, line: 1, column: 1 },
      });
      continue;
    }

    if (key === "metadata") {
      if (
        value == null || typeof value !== "object" || Array.isArray(value)
      ) {
        diagnostics.push({
          code: "MSL-D001",
          severity: "error",
          message: "front matter 'metadata' must be a mapping",
          location: { file, line: 1, column: 1 },
        });
        preserveFrontMatter = true;
        continue;
      }
      metadata = value as Record<string, unknown>;
      preserveFrontMatter ||= Object.getPrototypeOf(value) !== Object.prototype;
      continue;
    }

    // Transitional: status: was removed in favor of Labels: DRAFT / deprecated:
    if (key === "status") {
      diagnostics.push({
        code: "MSL-D002",
        severity: "warning",
        message: `front-matter key 'status' is no longer recognized; ` +
          `use 'Labels: DRAFT' for draft state or 'deprecated: "<reason>"' for retirement`,
        location: { file, line: 1, column: 1 },
      });
      preserveFrontMatter = true;
      continue;
    }

    if (CORE_KEYS.has(key)) {
      if (key === "render") {
        const render = parseRenderSettings(value);
        if ("error" in render) {
          diagnostics.push({
            code: "MSL-D001",
            severity: "error",
            message: `front matter: ${render.error}`,
            location: { file, line: 1, column: 1 },
          });
          preserveFrontMatter = true;
          continue;
        }
        core[key] = render.value;
        continue;
      }
      if (key === "labels" && !isStringOrStringList(value)) {
        diagnostics.push({
          code: "MSL-D001",
          severity: "error",
          message:
            "front matter 'labels' must be a string or a list of strings",
          location: { file, line: 1, column: 1 },
        });
        preserveFrontMatter = true;
        continue;
      }
      if (
        key === "default-attributes" && options?.readDefaultAttributes === false
      ) {
        continue;
      }
      if (key === "default-attributes" && !isDefaultAttributeMapping(value)) {
        diagnostics.push({
          code: "MSL-D001",
          severity: "error",
          message:
            "front matter 'default-attributes' must be a mapping from attribute keys to strings or lists of strings",
          location: { file, line: 1, column: 1 },
        });
        preserveFrontMatter = true;
        continue;
      }
      core[key] = value;
      continue;
    }

    if (profileKeys.has(key) || allowedKeys.has(key)) {
      extra[key] = value;
      // A YAML round trip can change the spelling of an extra value.
      preserveFrontMatter = true;
      continue;
    }

    diagnostics.push({
      code: "MSL-D001",
      severity: "error",
      message:
        `unknown front matter key '${key}' — must be core, profile-declared, 'metadata', or allowlisted in .markspec.yaml`,
      location: { file, line: 1, column: 1 },
    });
    preserveFrontMatter = true;
  }

  const attributes: DocumentAttributes = {};
  const mutable = attributes as Record<string, unknown>;
  for (const [key, value] of Object.entries(core)) {
    mutable[key] = value;
  }
  if (metadata !== undefined) mutable.metadata = metadata;
  if (Object.keys(extra).length > 0) mutable.extra = extra;

  const defaults = attributes["default-attributes"];
  if (
    defaults !== undefined && Object.hasOwn(defaults, "Labels") &&
    Object.hasOwn(attributes, "labels")
  ) {
    diagnostics.push({
      code: "MSL-A065",
      severity: "error",
      message:
        "front matter sets both 'labels' and 'default-attributes.Labels'",
      location: { file, line: 1, column: 1 },
    });
  }

  return {
    attributes,
    diagnostics,
    markdown: remaining,
    hadFrontMatter: true,
    preserveFrontMatter,
  };
}

/**
 * Return the document's entry defaults with `labels` folded into `Labels`.
 * Omit `Labels` when both spellings are present.
 */
export function frontMatterDefaults(
  attributes: DocumentAttributes,
): DefaultAttributeValues {
  const defaults = new Map(
    Object.entries(attributes["default-attributes"] ?? {}),
  );
  if (Object.hasOwn(attributes, "labels")) {
    if (defaults.has("Labels")) {
      defaults.delete("Labels");
    } else {
      const labels = attributes.labels;
      if (isStringOrStringList(labels)) {
        defaults.set("Labels", labels);
      }
    }
  }
  return defaults;
}
