/**
 * @module render
 *
 * Rendering subsystem — converts preprocessed Markdown to PDF via
 * Typst. Uses cmarker for CommonMark-to-Typst conversion and the
 * markspec-doc template for page layout and IBM Plex typography.
 * With `sourceFilePath` set, entry blocks use effective attributes from
 * matching compiled entries. Without it, entries show their authored attributes.
 *
 * This module is lazy-imported by CLI commands that produce rendered
 * output (doc build, book build). It is never loaded by parse,
 * validate, or compile commands.
 */

import type {
  CompileResult,
  Diagnostic,
  EffectiveProfile,
  ProjectConfig,
} from "../core/mod.ts";
import { effectiveEntryLookup, parse, stripFrontMatter } from "../core/mod.ts";
import { generateTypstDocument } from "./typst/template.ts";
import type { DocumentMetadata } from "./typst/template.ts";
import { compileTypst } from "./typst/mod.ts";
import type { TypstDiagnostic } from "./typst/mod.ts";
import {
  common,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "@std/path";

/** Options for rendering a Markdown document. */
export interface RenderOptions {
  /** Compiled project model supplying effective attributes when `sourceFilePath` is set. */
  readonly compiled: CompileResult;
  /** Project configuration from project.yaml. */
  readonly config: ProjectConfig;
  /**
   * Absolute path to the markspec-typst package directory.
   * Contains lib.typ, fonts/, and vendor/cmarker/.
   */
  readonly typstPackagePath: string;
  /**
   * Absolute path to the source Markdown file on disk.
   *
   * Identifies the file in the compiled model for effective attribute lookup.
   * When omitted, entries show their authored attributes.
   * The Typst compiler resolves relative paths in the source
   * (`![image](./asset.svg)`, etc.) against this file's directory.
   * When omitted, relative paths resolve against `typstPackagePath`
   * and image references outside the package will not load.
   */
  readonly sourceFilePath?: string;
  /**
   * Active effective profile, used to resolve entry colors.
   * When omitted, identified entries fall back to "blue".
   */
  readonly profile?: EffectiveProfile;
  /** Exact attribute keys to omit from entry blocks. Hiding Labels also omits pills. */
  readonly hideAttributes?: readonly string[];
}

/** Result of a render operation. */
export interface RenderResult {
  /** PDF bytes. Empty if compilation failed. */
  readonly output: Uint8Array;
  /** Diagnostics from rendering. */
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Render a Markdown document to PDF.
 *
 * Generates a Typst document from the Markdown content using the
 * markspec-doc template and cmarker, then compiles it to PDF via the
 * Typst compiler. When `sourceFilePath` is provided, image references
 * relative to the source Markdown resolve correctly.
 *
 * @param markdown - Preprocessed Markdown content
 * @param options - Render options with compiled model and config
 * @returns PDF bytes and diagnostics
 */
export function renderPdf(
  markdown: string,
  options: RenderOptions,
): RenderResult {
  const typstPackagePath = ensureTrailingSlash(
    resolve(options.typstPackagePath),
  );
  const sourceAbsPath = options.sourceFilePath
    ? resolve(options.sourceFilePath)
    : undefined;

  // Workspace must contain both the markspec-typst package (for
  // lib.typ, vendor/cmarker, themes) and the source Markdown (for
  // relative image references). Use the longest common ancestor.
  const workspace = sourceAbsPath
    ? longestCommonDirectory(typstPackagePath, sourceAbsPath)
    : typstPackagePath;

  // Build the Typst package import prefix as a workspace-absolute path
  // (Typst recognizes a leading `/` as "from workspace root").
  const typstPackageImportPrefix = "/" +
    ensureTrailingSlash(
      relative(workspace, typstPackagePath).replaceAll("\\", "/"),
    );

  // Build the image-path base prefix: a workspace-absolute path to the
  // source document's directory. cmarker's `image()` calls are written
  // inside its own `lib.typ`, so relative image paths otherwise resolve
  // against cmarker rather than the source doc; prefixing with this path
  // (in a scope-provided wrapper) fixes that.
  const imageBasePrefix = sourceAbsPath
    ? "/" +
      ensureTrailingSlash(
        relative(workspace, dirname(sourceAbsPath)).replaceAll("\\", "/"),
      )
    : "";

  const typstSource = renderTypst(
    markdown,
    options,
    typstPackageImportPrefix,
    imageBasePrefix,
  );

  // When compiling from a source file on disk, register the generated
  // Typst source as a shadow file next to the Markdown so Typst
  // resolves relative paths against the source directory.
  const mainFilePath = sourceAbsPath
    ? join(dirname(sourceAbsPath), "__markspec_render__.typ")
    : undefined;

  const fontPath = join(typstPackagePath, "fonts");
  const result = compileTypst(typstSource, {
    workspace,
    fontPaths: [fontPath],
    mainFilePath,
  });

  const diagnostics: Diagnostic[] = result.diagnostics.map(
    typstToDiagnostic,
  );

  return {
    output: result.pdf ?? new Uint8Array(0),
    diagnostics,
  };
}

/**
 * Render a Markdown document to Typst source.
 *
 * Generates the Typst document without compiling to PDF. Useful for
 * debugging and inspection. YAML front matter is omitted from the output.
 * With `sourceFilePath` set, parsed entries use
 * effective attributes from a compiled match when available. Entries otherwise
 * show their authored attributes.
 *
 * @param markdown - Preprocessed Markdown content
 * @param options - Render options with compiled model and config
 * @param typstPackageImportPrefix - Optional workspace-absolute prefix
 *   to use for the markspec-typst package imports (e.g. `"/"` or
 *   `"/path/to/markspec-typst/"`). Defaults to empty (imports
 *   resolved relative to workspace root).
 * @param imageBasePrefix - Optional workspace-absolute image path prefix
 * @returns Typst source string
 */
export function renderTypst(
  markdown: string,
  options: RenderOptions,
  typstPackageImportPrefix: string = "",
  imageBasePrefix: string = "",
): string {
  const metadata: DocumentMetadata = {
    project: options.config.name,
    version: options.config.version,
  };

  const body = stripFrontMatter(markdown);
  const entries = parse(body);
  const sourceFile = options.sourceFilePath && resolve(options.sourceFilePath);
  const effectiveEntry = sourceFile
    ? effectiveEntryLookup(
      [...options.compiled.entries.values()].filter((entry) =>
        resolve(entry.location.file) === sourceFile
      ),
    )
    : undefined;

  return generateTypstDocument(
    body,
    metadata,
    entries,
    typstPackageImportPrefix,
    imageBasePrefix,
    options.profile,
    effectiveEntry,
    options.hideAttributes,
  );
}

/** Convert a Typst diagnostic to a MarkSpec diagnostic. */
function typstToDiagnostic(d: TypstDiagnostic): Diagnostic {
  return {
    severity: d.severity,
    code: d.severity === "error" ? "R001" : "R002",
    message: `typst: ${d.message}`,
    location: undefined,
  };
}

/**
 * Longest-common-directory of two absolute paths. Used to compute a
 * Typst workspace that includes both the markspec-typst package and
 * an arbitrary source document's directory. Delegates to `@std/path`'s
 * `common`, which uses the host platform's separator (so Windows paths
 * with backslashes are handled correctly).
 */
function longestCommonDirectory(a: string, b: string): string {
  if (!isAbsolute(a) || !isAbsolute(b)) {
    throw new Error("longestCommonDirectory requires absolute paths");
  }
  const result = common([a, b]);
  return result === "" ? "/" : result;
}

/** Ensure a directory path ends with a single `/`. */
function ensureTrailingSlash(p: string): string {
  return p.endsWith("/") ? p : `${p}/`;
}
