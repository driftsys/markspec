/**
 * @module mcp/resources/mod
 *
 * Wires MCP resource handlers. Exposes:
 *
 * - {@linkcode listResourceDescriptors} — pure function returning the
 *   resources/list payload for unit-test verification.
 * - {@linkcode readResource} — pure function returning the resources/read
 *   payload for a given URI.
 * - {@linkcode registerResources} — attaches both handlers to a Server
 *   instance.
 */

import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  ListResourcesRequestSchema,
  type ReadResourceRequest,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import type { Project } from "../project.ts";
import {
  type McpWorkspace,
  resolveWorkspace,
  type WorkspaceSource,
} from "../workspace.ts";
import { perProject } from "../tools/fan_out.ts";
import {
  deliveredUri,
  ENTRIES_URI,
  entryUri,
  isDeliveredUri,
  isEntryUri,
  isProfileDetailUri,
  parseDeliveredUri,
  parseEntryUri,
  parseProfileDetailUri,
  PROFILE_URI,
  profileDetailUri,
} from "../uri.ts";
import {
  buildProfileView,
  renderProfile,
  renderProfileDetail,
} from "./profile.ts";
import { renderEntriesIndex } from "./entries.ts";
import { renderEntry } from "./entry.ts";
import { makeDisplayId } from "../../core/mod.ts";
import { extname } from "@std/path";

/**
 * Map a delivered document's file extension to a MIME type. Delivered
 * documents (ADR-030) can be any readable file — not just Markdown — so the
 * `markspec://delivered/...` resource reports the file's actual type rather
 * than a blanket `text/markdown`. Unknown extensions fall back to
 * `text/plain`.
 */
function mimeTypeForPath(path: string): string {
  switch (extname(path).toLowerCase()) {
    case ".md":
    case ".markdown":
      return "text/markdown";
    case ".json":
      return "application/json";
    case ".yaml":
    case ".yml":
      return "application/yaml";
    case ".csv":
      return "text/csv";
    case ".html":
    case ".htm":
      return "text/html";
    default:
      return "text/plain";
  }
}

/** A resource descriptor as returned by resources/list. */
export interface ResourceDescriptor {
  readonly uri: string;
  readonly name: string;
  readonly description: string;
  readonly mimeType: string;
}

/**
 * Build the resources/list payload across every project of the workspace.
 * Each URI appears once; when several projects provide the same URI, the
 * descriptor comes from the first one in label order. With one project the
 * list is that project's list. The projects compile at the same time; the
 * entry URIs are sorted, so the order does not depend on which compile ends
 * first. With several, a project whose compile fails contributes no entry
 * URIs; with one, the compile error propagates.
 */
export async function listResourceDescriptors(
  workspace: McpWorkspace,
): Promise<ResourceDescriptor[]> {
  const projects = workspace.projects();
  if (projects.length === 0) return [];
  // Capture each profile when its compile settles. A concurrent refresh can
  // change that profile while other projects are still compiling.
  const results = await Promise.all(
    projects.map(async ({ project }) => {
      const [compile] = await Promise.allSettled([project.getCompiled()]);
      return {
        compile,
        profileChain: project.profileChain,
        delivers: project.delivers,
      };
    }),
  );
  const first = results[0].compile;
  if (projects.length === 1 && first.status === "rejected") {
    throw first.reason;
  }
  const seen = new Set<string>();
  const add = (list: ResourceDescriptor[], d: ResourceDescriptor) => {
    if (seen.has(d.uri)) return;
    seen.add(d.uri);
    list.push(d);
  };
  const out: ResourceDescriptor[] = [];
  add(out, {
    uri: PROFILE_URI,
    name: "Active profile",
    description:
      "Distilled profile manifest: declared entry types, attribute definitions, link relations, validation rules. Read once to understand the project's domain vocabulary.",
    mimeType: "text/markdown",
  });
  // Profile detail URIs — one per element in each project's profile.
  for (const { profileChain } of results) {
    const overview = buildProfileView(profileChain).overview();
    for (const ref of overview.elements) {
      add(out, {
        uri: profileDetailUri(ref.kind, ref.name),
        name: `${ref.kind}: ${ref.name}`,
        description: ref.summary,
        mimeType: "text/markdown",
      });
    }
  }
  // Delivered documents (ADR-030) — one descriptor per profile-delivered
  // file, whether or not its entries join the graph.
  for (const { delivers } of results) {
    for (const doc of delivers) {
      add(out, {
        uri: deliveredUri(doc.profileId, doc.path),
        name: `delivered: ${doc.path}`,
        description: doc.description ??
          (doc.corpus
            ? `Corpus document delivered by ${doc.profileId} — its entries are in the graph`
            : `Reference document delivered by ${doc.profileId}`),
        mimeType: "text/markdown",
      });
    }
  }
  add(out, {
    uri: ENTRIES_URI,
    name: "Entry index",
    description:
      "All entries grouped by type. Read for an overview of a small project (<50 entries); for larger projects use the entry_search tool instead.",
    mimeType: "text/markdown",
  });
  // Entry URIs — each distinct display ID once, sorted.
  const titles = new Map<string, string>();
  for (const { compile } of results) {
    if (compile.status === "rejected") continue;
    for (const [id, entry] of compile.value.entries) {
      if (!titles.has(id)) titles.set(id, entry.title);
    }
  }
  for (const id of [...titles.keys()].sort()) {
    add(out, {
      uri: entryUri(id),
      name: id,
      description: titles.get(id)!,
      mimeType: "text/markdown",
    });
  }
  return out;
}

/** Result of reading a resource. */
export interface ReadResourceResult {
  readonly uri: string;
  readonly mimeType: string;
  readonly text: string;
}

/** `true` when `project` delivers the document at `path` from `profileId`. */
function deliversDocument(
  project: Project,
  profileId: string,
  path: string,
): boolean {
  return project.delivers.some((d) =>
    d.profileId === profileId && d.path === path
  );
}

/**
 * Read a single resource by URI across the workspace. Throws on
 * unrecognized URIs.
 *
 * Profile, profile-element, entries-index and entry URIs read every project
 * that provides them: one project gives its text unchanged, several give
 * one `## Project: <label>` section each. A delivered document is read from
 * the first project, in label order, whose delivered documents include that
 * profile ID and path; a project that uses the same profile but does not
 * deliver the path (for example another profile version) is skipped.
 */
export async function readResource(
  uri: string,
  workspace: McpWorkspace,
): Promise<ReadResourceResult> {
  if (workspace.softGateMessage !== undefined) {
    return {
      uri,
      mimeType: "text/plain",
      text: workspace.softGateMessage,
    };
  }
  const markdown = (text: string): ReadResourceResult => ({
    uri,
    mimeType: "text/markdown",
    text,
  });

  if (uri === PROFILE_URI) {
    return markdown(
      await perProject(
        workspace,
        undefined,
        async ({ project }) => {
          // Use the available profile even if compilation fails.
          await project.getCompiled().catch(() => undefined);
          return renderProfile(
            buildProfileView(project.profileChain),
            project.delivers,
          );
        },
        "",
      ),
    );
  }

  if (isProfileDetailUri(uri)) {
    const parsed = parseProfileDetailUri(uri)!;
    const text = await perProject(
      workspace,
      undefined,
      async ({ project }) => {
        // Use the available profile even if compilation fails.
        await project.getCompiled().catch(() => undefined);
        const detail = buildProfileView(project.profileChain).describe(
          parsed.kind,
          parsed.name,
        );
        return detail && renderProfileDetail(detail);
      },
      "",
    );
    if (text === "") {
      throw new Error(
        `profile element not found: ${parsed.kind}/${parsed.name}`,
      );
    }
    return markdown(text);
  }

  if (uri === ENTRIES_URI) {
    return markdown(
      await perProject(
        workspace,
        undefined,
        async ({ project }) => {
          const result = await project.getCompiled();
          return renderEntriesIndex([...result.entries.values()]);
        },
        "",
      ),
    );
  }

  if (isEntryUri(uri)) {
    const rawDisplayId = parseEntryUri(uri)!;
    const displayId = makeDisplayId(rawDisplayId);
    const text = await perProject(
      workspace,
      undefined,
      async ({ project }) => {
        const result = await project.getCompiled();
        const entry = result.entries.get(displayId);
        if (!entry) return undefined;
        const titles = new Map<string, string>();
        for (const [id, e] of result.entries) titles.set(id, e.title);
        return renderEntry(
          entry,
          result.forward.get(displayId) ?? [],
          result.reverse.get(displayId) ?? [],
          titles,
          project.projectRoot,
        );
      },
      "",
    );
    if (text === "") {
      throw new Error(`entry not found: ${rawDisplayId}`);
    }
    return markdown(text);
  }

  if (isDeliveredUri(uri)) {
    const parsed = parseDeliveredUri(uri)!;
    const projects = workspace.projects();
    await Promise.all(
      projects.map(({ project }) =>
        project.getCompiled().catch(() => undefined)
      ),
    );
    const holder = projects.find(({ project }) =>
      deliversDocument(project, parsed.profileId, parsed.path)
    );
    const text = await holder?.project.readDeliveredDocument(
      parsed.profileId,
      parsed.path,
    );
    if (text === undefined) {
      throw new Error(
        `delivered document not found: ${parsed.profileId}/${parsed.path}`,
      );
    }
    return { uri, mimeType: mimeTypeForPath(parsed.path), text };
  }

  throw new Error(`unknown resource URI: ${uri}`);
}

/**
 * Attach resources/list and resources/read handlers to a Server. When
 * `workspace` is a loader, each request waits for its current discovery
 * attempt, or starts a new one after a failure.
 */
export function registerResources(
  server: Server,
  workspace: WorkspaceSource,
): void {
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: await listResourceDescriptors(
      await resolveWorkspace(workspace),
    ),
  }));

  server.setRequestHandler(
    ReadResourceRequestSchema,
    async (req: ReadResourceRequest) => {
      const uri = req.params.uri;
      const result = await readResource(uri, await resolveWorkspace(workspace));
      return {
        contents: [
          {
            uri: result.uri,
            mimeType: result.mimeType,
            text: result.text,
          },
        ],
      };
    },
  );
}
