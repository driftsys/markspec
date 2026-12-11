/**
 * @module cli/commands/sync
 *
 * `markspec sync` — read-only commands surfacing bound-entry state.
 *
 *   sync status [<system>] [--state <state>]                      Group bound entries by remote_state
 *   sync log    [<system>] [--since DATE] [--op X] [--tail N]     Tail NDJSON log
 *   sync show   <displayId>                                        Per-entry detail
 *
 * `sync push` / `pull` / `resolve` / `init` are connector-side and land
 * in per-tool ADRs.
 */

import { Command } from "@cliffy/command";
import { join } from "@std/path";
import {
  aggregateStatusByState,
  type BoundEntryStatus,
  loadProfileForCommand,
  mergeMappingLayers,
  parseLockfile,
  parseLogLine,
  type RemoteState,
  type SyncLogEntry,
} from "../../core/mod.ts";
import {
  reportProfileDiagnosticsOrExit,
  requireCwdProjectRoot,
} from "../helpers.ts";

async function readFileOrUndefined(path: string): Promise<string | undefined> {
  try {
    return await Deno.readTextFile(path);
  } catch {
    return undefined;
  }
}

export const syncCmd = new Command()
  .description("Read-only sync state surface (status, log, show)")
  .command("status [system:string]")
  .description("Group bound entries by remote_state")
  .option("--state <state:string>", "Filter to one remote_state")
  .option("--format <format:string>", "Output format: json")
  .action(async (options, system) => {
    await runStatus(system, options.state, options.format);
  })
  .reset()
  .command("log [system:string]")
  .description("Tail the per-system sync log (NDJSON)")
  .option("--tail <n:number>", "Number of lines from the end", { default: 20 })
  .option("--op <op:string>", "Filter to one op (push|pull|conflict|resolve)")
  .option(
    "--since <date:string>",
    "Filter to entries at or after this RFC 3339 timestamp",
  )
  .option("--format <format:string>", "Output format: json")
  .action(async (options, system) => {
    await runLog(
      system,
      options.tail,
      options.op,
      options.since,
      options.format,
    );
  })
  .reset()
  .command("show <displayId:string>")
  .description("Show full sync state for one bound entry")
  .option("--format <format:string>", "Output format: json")
  .action(async (options, displayId) => {
    await runShow(displayId, options.format);
  });

/** List the effective systems and the selected lockfile bindings. */
async function runStatus(
  system: string | undefined,
  state: string | undefined,
  format: string | undefined,
): Promise<void> {
  const root = await requireCwdProjectRoot();
  const systems = (await listEffectiveSyncSystems(root)).filter((name) =>
    system === undefined || name === system
  );
  const entries = await collectBoundStatuses(root, system);
  const filtered = state
    ? entries.filter((e) => e.remoteState === state)
    : entries;
  if (format === "json") {
    console.log(JSON.stringify({
      command: "sync-status",
      ...(systems.length > 0 ? { systems } : {}),
      entries: filtered.map((e) => ({ ...e })),
    }));
    return;
  }
  if (systems.length > 0) console.log(`Systems: ${systems.join(", ")}`);
  const grouped = aggregateStatusByState(filtered);
  const order: RemoteState[] = [
    "conflict",
    "behind",
    "ahead",
    "unreachable",
    "deleted-upstream",
    "unbound",
    "ok",
  ];
  for (const st of order) {
    const list = grouped.get(st);
    if (!list || list.length === 0) continue;
    console.log(`${st} (${list.length}):`);
    for (const e of list) {
      console.log(`  ${e.displayId}  →  ${e.externalId}`);
    }
    console.log();
  }
}

async function runLog(
  system: string | undefined,
  tail: number,
  op: string | undefined,
  since: string | undefined,
  format: string | undefined,
): Promise<void> {
  const root = await requireCwdProjectRoot();
  // An explicit system never loads the effective mappings, so an unrelated
  // profile or mapping error cannot affect it. Without one, the systems of the
  // effective mappings (as `sync status` lists them) join the logged systems.
  const mapped = system ? [] : await listEffectiveSyncSystems(root);
  const systems = system
    ? [system]
    : [...new Set([...mapped, ...await listSyncLogDirectories(root)])].sort();
  const all: SyncLogEntry[] = [];
  const withoutRuns: string[] = [];
  for (const sys of systems) {
    const path = join(root, ".markspec", "sync", sys, "log.ndjson");
    const text = await readFileOrUndefined(path);
    const before = all.length;
    for (const line of (text ?? "").split("\n")) {
      if (line.trim().length === 0) continue;
      try {
        all.push(parseLogLine(line));
      } catch { /* skip malformed line */ }
    }
    if (
      all.length === before && (system !== undefined || mapped.includes(sys))
    ) withoutRuns.push(sys);
  }
  const filtered = all
    .filter((e) => op === undefined || e.op === op)
    .filter((e) => since === undefined || e.ts >= since);
  filtered.sort((a, b) => a.ts.localeCompare(b.ts));
  const tailed = filtered.slice(Math.max(0, filtered.length - tail));
  if (format === "json") {
    console.log(JSON.stringify({
      command: "sync-log",
      ...(systems.length > 0 ? { systems } : {}),
      entries: tailed,
    }));
    return;
  }
  for (const sys of withoutRuns) console.log(`${sys}: no runs are logged`);
  for (const e of tailed) {
    console.log(
      `${e.ts}  ${e.op.padEnd(8)} ${e.displayId}  ${e.externalId}  [${
        e.attrsChanged.join(", ")
      }]  ${e.remoteStateBefore}→${e.remoteStateAfter}  ${e.actor}`,
    );
  }
}

async function runShow(
  displayId: string,
  format: string | undefined,
): Promise<void> {
  const root = await requireCwdProjectRoot();
  const entries = await collectBoundStatuses(root, undefined);
  const matches = entries.filter((e) => e.displayId === displayId);
  if (matches.length === 0) {
    console.error(`error: ${displayId} is not bound to any external system`);
    Deno.exit(1);
  }
  if (format === "json") {
    console.log(JSON.stringify({
      command: "sync-show",
      displayId,
      bindings: matches,
    }));
    return;
  }
  console.log(displayId);
  console.log();
  console.log("Bindings:");
  for (const m of matches) {
    console.log(
      `  ${m.externalId}   system: ${m.system}   state: ${m.remoteState}`,
    );
    if (m.lastSyncedAt !== undefined) {
      console.log(`    last synced: ${m.lastSyncedAt}`);
    }
    if (m.lastConflictAt !== undefined) {
      console.log(`    last conflict: ${m.lastConflictAt}`);
    }
  }
}

/**
 * Derive bound-entry status from the lockfile. MVP: `remoteState` is
 * always `"unbound"` until a real connector wires observed events into
 * the entry-properties pipeline (post-MVP).
 */
async function collectBoundStatuses(
  root: string,
  systemFilter: string | undefined,
): Promise<BoundEntryStatus[]> {
  const raw = await readFileOrUndefined(join(root, "markspec.lock"));
  if (raw === undefined) return [];
  const parsed = parseLockfile(raw);
  if (!parsed.lockfile) return [];
  const out: BoundEntryStatus[] = [];
  for (const be of parsed.lockfile.boundEntries) {
    for (const b of be.bindings) {
      if (systemFilter !== undefined && b.system !== systemFilter) continue;
      out.push({
        displayId: be.displayId,
        system: b.system,
        externalId: b.externalId,
        remoteState: "unbound",
        lockedAttributes: [...b.lockedAttributes.keys()],
      });
    }
  }
  return out;
}

/** List candidate log directories in the current project. */
async function listSyncLogDirectories(root: string): Promise<string[]> {
  const systems: string[] = [];
  try {
    for await (const entry of Deno.readDir(join(root, ".markspec", "sync"))) {
      if (
        entry.isDirectory &&
        await readFileOrUndefined(
            join(root, ".markspec", "sync", entry.name, "log.ndjson"),
          ) !== undefined
      ) systems.push(entry.name);
    }
  } catch { /* no sync dir */ }
  return systems.sort();
}

/** Return the declared systems using only locally available profiles. */
async function listEffectiveSyncSystems(root: string): Promise<string[]> {
  const { loadAllMappings, loadFolderMappingLayers, reportMappingDiagnostics } =
    await import("./lock.ts");
  const profile = await loadProfileForCommand(root, readFileOrUndefined, {
    cacheOnly: true,
  });
  reportProfileDiagnosticsOrExit(profile.diagnostics);
  if (profile.cacheMiss) {
    console.error("note: profile mappings were not read (profile cache miss)");
    const folders = await loadFolderMappingLayers(root);
    const invalidFolders = reportMappingDiagnostics(folders.diagnostics);
    const { diagnostics } = mergeMappingLayers(folders.groups, {
      deferIncomplete: true,
    });
    const invalid = reportMappingDiagnostics(
      diagnostics.filter((d) => d.severity === "error"),
    );
    if (invalidFolders || invalid) Deno.exit(1);
    // A folder layer can name a system even when it needs a profile base.
    return [
      ...new Set(
        folders.groups.flatMap((group) => group.map((layer) => layer.system)),
      ),
    ];
  }

  const { mappings, diagnostics } = await loadAllMappings(
    root,
    undefined,
    profile.chain?.effective,
  );
  if (reportMappingDiagnostics(diagnostics)) Deno.exit(1);
  return mappings.map((mapping) => mapping.system);
}
