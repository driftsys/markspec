/**
 * @module core/profile/delivered
 *
 * Loader for profile-delivered documents (ADR-030). Checks every delivered
 * file's existence (PROFILE-DELIVERS-001/002), parses the `corpus: true`
 * files, and stamps each parsed entry with its profile origin. Pure — all
 * I/O via the injected {@linkcode ReadFile}.
 */

import type { ReadFile } from "../config/mod.ts";
import type {
  DeliveredDocument,
  Diagnostic,
  Entry,
  EntryOrigin,
} from "../model/mod.ts";
import { parseFile } from "../parser/mod.ts";
import { type RealPath, realPathIsContained } from "../util/paths.ts";

export type { RealPath } from "../util/paths.ts";

/** Result of {@linkcode loadDeliveredCorpus}. */
export interface LoadDeliveredCorpusResult {
  readonly entries: readonly Entry[];
  /** The text of each `corpus: true` file that was read. Callers use it to
   * find the delivered glossaries (#1156). */
  readonly documents: readonly DeliveredText[];
  readonly diagnostics: readonly Diagnostic[];
}

/** The text of one delivered corpus file. */
export interface DeliveredText {
  /** Absolute path of the file. */
  readonly file: string;
  readonly content: string;
}

/** Human-facing label of a delivered document's providing tier. */
export function corpusOriginLabel(doc: DeliveredDocument): string {
  return `${doc.profileId}@${doc.profileVersion}`;
}

/** Index delivered documents by absolute path — used by CLI/LSP callers to
 * recognise corpus locations when rendering diagnostics. */
export function buildCorpusIndex(
  delivers: readonly DeliveredDocument[],
): ReadonlyMap<string, DeliveredDocument> {
  const out = new Map<string, DeliveredDocument>();
  for (const d of delivers) out.set(d.absPath, d);
  return out;
}

/**
 * Load the delivered corpus of an effective profile chain. Iterates
 * `delivers` in order (parent-first + manifest order — the deterministic
 * injection order), so the returned entry order is stable across runs.
 * Use the activating project's extra front matter keys for its corpus.
 */
export async function loadDeliveredCorpus(
  delivers: readonly DeliveredDocument[],
  readFile: ReadFile,
  realPath?: RealPath,
  frontMatterKeys?: readonly string[],
): Promise<LoadDeliveredCorpusResult> {
  const entries: Entry[] = [];
  const documents: DeliveredText[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const doc of delivers) {
    if (realPath && !(await deliveredPathIsContained(doc, realPath))) {
      diagnostics.push({
        code: "PROFILE-DELIVERS-005",
        severity: "error",
        message: `delivered ${doc.corpus ? "corpus" : "document"} file ` +
          `'${doc.path}' declared by ${corpusOriginLabel(doc)} resolves ` +
          `outside the profile package (symlink escape) and was not read`,
        location: { file: doc.absPath, line: 1, column: 1 },
      });
      continue;
    }
    const content = await readFile(doc.absPath);
    if (content === undefined) {
      diagnostics.push({
        code: doc.corpus ? "PROFILE-DELIVERS-001" : "PROFILE-DELIVERS-002",
        severity: doc.corpus ? "error" : "warning",
        message: `delivered ${doc.corpus ? "corpus" : "document"} file ` +
          `'${doc.path}' declared by ${corpusOriginLabel(doc)} is missing ` +
          `from the profile package`,
        location: { file: doc.absPath, line: 1, column: 1 },
      });
      continue;
    }
    if (!doc.corpus) continue; // docs-only: existence check only, never parsed
    documents.push({ file: doc.absPath, content });
    const parsed = await parseFile(content, {
      file: doc.absPath,
      frontMatterKeys,
    });
    for (const d of parsed.diagnostics) {
      diagnostics.push({
        ...d,
        message: `delivered by ${corpusOriginLabel(doc)}: ${d.message}`,
      });
    }
    const origin: EntryOrigin = {
      kind: "profile",
      profileId: doc.profileId,
      profileVersion: doc.profileVersion,
    };
    entries.push(...parsed.entries.map((e) => ({ ...e, origin })));
  }
  return { entries, documents, diagnostics };
}

/**
 * True when the delivered file's real path stays within its profile's
 * `baseDir` — the delivered-path containment guard (#699). A malicious profile
 * (pulled via `extends: git+…`, which preserves symlinks) can deliver a `.md`
 * that is actually a symlink to an arbitrary local file (`~/.ssh/id_rsa`); the
 * string-level path checks (PROFILE-DELIVERS-003/004) validate the declared
 * path, not the symlink target, so a real-path containment check is the only
 * thing that stops the read.
 *
 * Returns `true` when the file carries no `baseDir` or when the
 * paths cannot be canonicalised (e.g. the file is missing) — a missing file is
 * left to the existing PROFILE-DELIVERS-001/002 checks. Shared by the MCP
 * `readDeliveredDocument` read path, which faces the same vector.
 */
export function deliveredPathIsContained(
  doc: DeliveredDocument,
  realPath: RealPath,
): Promise<boolean> {
  return doc.baseDir === undefined
    ? Promise.resolve(true)
    : realPathIsContained(doc.baseDir, doc.absPath, realPath);
}
