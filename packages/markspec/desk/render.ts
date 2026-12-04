/**
 * @module desk/render
 *
 * Read-path helpers for the desk API: the project-file allowlist, and the
 * HTML views of a document and of one entry. Pure over a compiled graph and
 * a file reader, so `desk/api.ts` stays free of `Deno.*` calls.
 *
 * Only `markspec desk` loads this module: it is reachable from `desk/api.ts`,
 * which `desk/server.ts` imports lazily. The book renderer it imports is
 * shared with `markspec book build`.
 */

import type {
  CompileResult,
  EffectiveProfile,
  Entry,
  ProfileChain,
} from "../core/mod.ts";
import {
  effectiveAttributeRows,
  formatEntryOrigin,
  isCorpusEntry,
  sha256String,
} from "../core/mod.ts";
import {
  effectiveEntryLookup,
  renderChapterHtml,
  renderEntryHtml,
} from "../book/mod.ts";

/** `GET /api/v1/documents` response. */
export interface DocumentView {
  readonly apiVersion: number;
  /** Project-relative path with `/` separators. */
  readonly path: string;
  /** Rendered HTML fragment. */
  readonly html: string;
  /** Entries of the file in source order, with the element id of each block. */
  readonly entries: readonly { displayId: string; anchor: string }[];
}

/** `GET /api/v1/entries/{id}/html` response. */
export interface EntryHtmlView {
  readonly apiVersion: number;
  readonly displayId: string;
  readonly html: string;
  /** `"<id>@<version>"` when the entry is not authored in the project. */
  readonly origin?: string;
}

/** `GET /api/v1/files` response. */
export interface SourceText {
  readonly apiVersion: number;
  readonly path: string;
  readonly text: string;
}

/**
 * Convert a file path from the compiled graph to the API path form:
 * relative to `projectRoot`, with `/` separators. Accepts POSIX and Windows
 * separators on either argument, whatever the host platform. A path outside
 * the root, or one that is already relative, is returned with only its
 * separators normalised.
 */
export function toApiPath(projectRoot: string, file: string): string {
  const root = projectRoot.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalised = file.replace(/\\/g, "/");
  return normalised.startsWith(`${root}/`)
    ? normalised.slice(root.length + 1)
    : normalised;
}

/** Whether an entry is authored in the project (no delivered or upstream origin). */
function isProjectEntry(entry: Entry): boolean {
  return !isCorpusEntry(entry);
}

/**
 * The project entries located in `path`, in source order. An empty result
 * means the path is not on the allowlist: the file holds no project entry.
 */
export function projectEntriesOf(
  compiled: CompileResult,
  projectRoot: string,
  path: string,
): Entry[] {
  return [...compiled.entries.values()]
    .filter((e) =>
      isProjectEntry(e) && toApiPath(projectRoot, e.location.file) === path
    )
    .sort((a, b) => a.location.line - b.location.line);
}

/** Build the `DocumentView` of one allowed Markdown file. */
export function buildDocumentView(
  apiVersion: number,
  compiled: CompileResult,
  profileChain: ProfileChain | null | undefined,
  path: string,
  entries: readonly Entry[],
  text: string,
): DocumentView {
  const { html } = renderChapterHtml(text, {
    file: path,
    profile: profileChain?.effective,
    effectiveEntry: effectiveEntryLookup(entries),
    knownDisplayIds: knownDisplayIds(compiled),
  });
  return {
    apiVersion,
    path,
    html,
    entries: entries.map((e) => ({
      displayId: e.displayId,
      anchor: `entry-${e.displayId}`,
    })),
  };
}

/**
 * The strong entity tag of the `DocumentView` that {@linkcode buildDocumentView}
 * builds from the same arguments: a quoted SHA-256 hex digest of the inputs
 * that can change the view.
 *
 * The render reads the document text, the compiled entry types and effective
 * attribute rows, the set of known display IDs, and the current profile.
 * The tag includes each row's key, value, and inherited source, if present.
 * The profile field is a digest of the loaded chain or empty without a profile.
 * The whole known-ID set is hashed, not only the IDs found in the raw text:
 * the renderer links an ID after Markdown unescaping (`STK\_0001` renders as
 * `STK_0001`), so a text search would miss some links. Adding or removing any
 * entry therefore changes the tag of every document.
 */
export async function documentEtag(
  apiVersion: number,
  compiled: CompileResult,
  profileChain: ProfileChain | null | undefined,
  path: string,
  entries: readonly Entry[],
  text: string,
): Promise<string> {
  // Each field is length-prefixed, so two fields can never run into each
  // other whatever characters they contain.
  const input = [
    String(apiVersion),
    path,
    entries.map((e) => e.displayId).join("\n"),
    JSON.stringify(
      entries.map((entry) => [
        entry.type,
        effectiveAttributeRows(entry).map((
          { key, value, inherited },
        ) => [
          key,
          value,
          inherited?.kind,
          inherited?.file,
          inherited?.profile,
        ]),
      ]),
    ),
    await knownIdsDigest(compiled),
    profileChain ? await profileDigest(profileChain) : "",
    text,
  ].map((field) => `${field.length}:${field}`).join("");
  return await quotedDigest(input);
}

/**
 * Strong entity tag of `input`: its quoted SHA-256 hex digest. Shared by the
 * document and tree tags so both keep one format.
 */
export async function quotedDigest(input: string): Promise<string> {
  // `sha256String` returns `sha256:<hex>`; the tag is the quoted hex alone.
  const digest = await sha256String(input);
  return `"${digest.slice(digest.indexOf(":") + 1)}"`;
}

/** Digest of the sorted known display IDs, computed once per graph. */
const knownIdsDigests = new WeakMap<CompileResult, Promise<string>>();

function knownIdsDigest(compiled: CompileResult): Promise<string> {
  let digest = knownIdsDigests.get(compiled);
  if (digest === undefined) {
    digest = sha256String([...knownDisplayIds(compiled)].sort().join("\n"));
    knownIdsDigests.set(compiled, digest);
  }
  return digest;
}

/** Digest of the ordered profile tiers, computed once per loaded chain. */
const profileDigests = new WeakMap<ProfileChain, Promise<string>>();

function profileDigest(chain: ProfileChain): Promise<string> {
  let digest = profileDigests.get(chain);
  if (digest === undefined) {
    const tiers = chain.tiers.map(({ id, version, manifest }) => [
      id,
      version,
      manifest,
    ]);
    // The parsed manifest keeps types and colors in maps. Serialize their
    // entries in declaration order, which the profile merge preserves.
    digest = sha256String(JSON.stringify(
      tiers,
      (_key, value: unknown) => value instanceof Map ? [...value] : value,
    ));
    profileDigests.set(chain, digest);
  }
  return digest;
}

/** Build the `EntryHtmlView` of one entry. */
export function buildEntryHtmlView(
  apiVersion: number,
  compiled: CompileResult,
  profile: EffectiveProfile | undefined,
  entry: Entry,
): EntryHtmlView {
  const html = renderEntryHtml(entry, {
    profile,
    knownDisplayIds: knownDisplayIds(compiled),
  });
  return {
    apiVersion,
    displayId: entry.displayId,
    html,
    ...(isCorpusEntry(entry)
      ? { origin: formatEntryOrigin(entry.origin) }
      : {}),
  };
}

const knownIdSets = new WeakMap<CompileResult, ReadonlySet<string>>();

/** Every display ID in the graph, cached for the lifetime of that graph. */
export function knownDisplayIds(compiled: CompileResult): ReadonlySet<string> {
  let ids = knownIdSets.get(compiled);
  if (!ids) {
    ids = new Set<string>(compiled.entries.keys());
    knownIdSets.set(compiled, ids);
  }
  return ids;
}
