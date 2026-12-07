/**
 * @module cli/commands/doctor
 *
 * `markspec doctor` — project health check.
 */

import { Command } from "@cliffy/command";
import { isAbsolute, relative, SEPARATOR } from "@std/path";
import {
  detectOfflineEdgeDrift,
  type Diagnostic,
  effectiveFrontMatterKeys,
  formatEdgeDriftMessage,
  isBelowFloor,
  isCorpusEntry,
  loadProfileForCommand,
  parseLockfile,
  validateMappings,
  VERSION,
} from "../../core/mod.ts";
import {
  cliProjectRootResolver,
  collectProjectEntriesOrExit,
  compileProject,
  denoDiscoveryIO,
  projectCollectOptions,
  readFile,
  requireProjectConfig,
} from "../helpers.ts";

export const doctorCmd = new Command()
  .description("Project health check")
  .option("--format <format:string>", "Output format (json|text)", {
    default: "text",
  })
  .action(async (options: { format?: string }) => {
    const { projectRoot } = await requireProjectConfig();
    // Resolve default allocation targets across the whole project.
    const { result, chain, config, toolConfig } = await compileProject([
      projectRoot,
    ], {
      projectRoot,
      projectWide: true,
      printDiagnostics: false,
    });

    // Read markspec.lock once — its floor feeds the toolchain-skew check
    // (slice F) and its generated-cache feeds the lockfile edge-drift check
    // (#658). A missing/unreadable file means "no lockfile"; a present-but-
    // malformed one reports parse diagnostics without a floor / drift check.
    // The lockfile sits where `markspec lock` writes it (#860): the root a
    // bare `check` resolves, which can differ from the nearest project.yaml
    // (a config hidden by an enclosing project).
    const resolver = await cliProjectRootResolver();
    const lockRoot = await resolver.ownerOf(Deno.cwd()) ?? projectRoot;
    let floor: string | undefined;
    let lockfilePresent = false;
    let lockfileDiagnostics: readonly Diagnostic[] = [];
    let parsedLock: ReturnType<typeof parseLockfile>["lockfile"];
    try {
      const lockRaw = await Deno.readTextFile(`${lockRoot}/markspec.lock`);
      lockfilePresent = true;
      const lockParse = parseLockfile(lockRaw);
      parsedLock = lockParse.lockfile;
      lockfileDiagnostics = lockParse.diagnostics;
      floor = parsedLock?.meta.toolchain?.minVersion;
    } catch {
      // No lockfile (or unreadable) → no floor, no drift check.
    }
    const belowFloor = isBelowFloor(VERSION, floor);

    const diagnostics: Array<
      { severity: string; code: string; message: string }
    > = lockfileDiagnostics.map((d) => ({
      severity: "warning",
      code: d.code,
      message: d.message,
    }));
    if (belowFloor) {
      diagnostics.push({
        severity: "warning",
        code: "toolchain-below-floor",
        message: `CLI version ${VERSION} is below the workspace floor ${floor}`,
      });
    }

    // Doctor never fetches a profile it did not already load: when the lock
    // root is different, read its profile only from the cache or a local path.
    // A cache miss leaves the lock root without a profile for this command.
    const profileNotes: Diagnostic[] = [];
    let lockProfile = chain?.effective;
    let profileCacheMiss = false;
    if (lockRoot !== projectRoot) {
      const outer = await loadProfileForCommand(lockRoot, readFile, {
        cacheOnly: true,
      });
      profileNotes.push(...outer.diagnostics);
      lockProfile = outer.chain?.effective;
      if (outer.cacheMiss) {
        profileCacheMiss = true;
        profileNotes.push({
          severity: "info",
          code: "sync-mappings-profile-not-cached",
          message:
            `profile mappings of ${lockRoot} were not read (profile cache miss)`,
          location: undefined,
        });
      }
    }

    // Lockfile edge-drift (#658): surface the same offline drift `check`'s
    // MSL-L212 gate errors on, but as a non-blocking warning — the proactive
    // onramp so a post-upgrade `check` isn't a surprise red build. Only runs
    // when a parseable lockfile exists.
    let edgeDrift = false;
    let lockedEdges = 0;
    let currentEdges = 0;
    if (parsedLock) {
      // The shared collectProjectEntries walk with projectCollectOptions is
      // exactly what `markspec lock` pinned with, so the two edge sets cannot
      // diverge. Corpus-blind, mirroring `check`'s MSL-L212 gate: the
      // lockfile never counts delivered-corpus edges (ADR-030), so neither
      // do we.
      const projectEntries = await collectProjectEntriesOrExit(
        lockRoot,
        denoDiscoveryIO(),
        await projectCollectOptions(lockRoot, resolver, lockProfile),
      );
      const drift = await detectOfflineEdgeDrift(
        projectEntries.filter((e) => !isCorpusEntry(e)),
        parsedLock.generatedCache,
      );
      edgeDrift = drift.drifted;
      lockedEdges = drift.lockedCount;
      currentEdges = drift.currentCount;
      if (edgeDrift) {
        diagnostics.push({
          severity: "warning",
          code: "lockfile-edge-drift",
          message: formatEdgeDriftMessage(lockedEdges, currentEdges),
        });
      }
    }

    const leaf = chain ? chain.tiers[chain.tiers.length - 1] : null;
    const tierCount = chain ? chain.tiers.length : 0;
    const effective = chain?.effective;
    const modeInfo = effective?.disciplineMode;

    const { loadAllMappings } = await import("./lock.ts");
    const { mappings, diagnostics: mappingDiagnostics } = await loadAllMappings(
      lockRoot,
      resolver,
      lockProfile,
      {
        folder: (path) => relative(lockRoot, path),
        profile: ({ profileId, profileVersion, path }) =>
          `${profileId}@${profileVersion} ${path}`,
      },
      profileCacheMiss,
    );
    const syncMappings = mappings.map(({ system, sources }) => ({
      system,
      sources,
    }));
    const mappingIssues = [
      ...profileNotes,
      ...mappingDiagnostics,
      ...validateMappings(mappings),
    ]
      .map(({ severity, code, location, message }) => ({
        severity,
        code,
        message: location ? `${location.file}: ${message}` : message,
      }));

    // Count compiled entries by discipline, with "system" as the fallback.
    const counts: Record<string, number> = {};
    if (effective) {
      for (const e of result.entries.values()) {
        const k = e.derivedDiscipline ?? "system";
        counts[k] = (counts[k] ?? 0) + 1;
      }
    }

    // Delivered-document health (ADR-030): re-load the corpus to report a
    // per-document count + any surviving corpus diagnostics. compileProject()
    // above already exited(1) on any error-severity corpus finding, so only
    // warning/info issues reach here — a missing docs-only file
    // (PROFILE-DELIVERS-002) or a corpus-file parse warning. Every diagnostic
    // loadDeliveredCorpus emits is a delivered-document concern by
    // construction (a missing declared file or a `delivered by …`-attributed
    // parse finding), so none is filtered out; an earlier `PROFILE-DELIVERS`
    // prefix filter dropped corpus parse warnings and left this section only
    // ever able to show the docs-only-missing case.
    let corpusEntryCount = 0;
    const corpusIssues: Array<
      { severity: string; code: string; message: string }
    > = [];
    if (effective && effective.delivers.length > 0) {
      const { loadDeliveredCorpus } = await import("../../core/mod.ts");
      const corpus = await loadDeliveredCorpus(
        effective.delivers,
        readFile,
        (p) => Deno.realPath(p),
        effectiveFrontMatterKeys(toolConfig, effective),
      );
      corpusEntryCount = corpus.entries.length;
      for (const d of corpus.diagnostics) {
        corpusIssues.push({
          severity: d.severity,
          code: d.code,
          message: d.message,
        });
      }
    }
    const defaultIssues = result.defaultDiagnostics.map(
      ({ severity, code, location, message }) => {
        if (!location) return { severity, code, message };
        const { file } = location;
        const path = isAbsolute(file) ? relative(projectRoot, file) : file;
        const outside = isAbsolute(path) || path === ".." ||
          path.startsWith(`..${SEPARATOR}`);
        return {
          severity,
          code,
          message: `${outside ? file : path}: ${message}`,
        };
      },
    );
    // Include these issues in the JSON diagnostics array. The text report
    // prints each issue under its corresponding section.
    diagnostics.push(...corpusIssues, ...mappingIssues, ...defaultIssues);

    if (options.format === "json") {
      const output: Record<string, unknown> = {
        project: {
          name: config.name,
          version: config.version,
          root: projectRoot,
        },
        profile: leaf
          ? {
            id: leaf.id,
            version: leaf.version,
            tiers: tierCount,
            ...(modeInfo
              ? {
                disciplineMode: {
                  value: modeInfo.value,
                  origin: modeInfo.origin,
                },
              }
              : {}),
          }
          : null,
        diagnostics,
        defaults: { issues: defaultIssues.length },
        syncMappings,
        toolchain: {
          cliVersion: VERSION,
          floor: floor ?? null,
          belowFloor,
        },
        // Drift fields only when a lockfile was actually compared (parsedLock)
        // — a present-but-malformed lockfile reports `present: true` without
        // the drift fields, mirroring the text output's `parsedLock` guard, so
        // a JSON consumer never reads `edgeDrift: false` as "in sync" when no
        // comparison ran. Parse failures appear in `diagnostics` as warnings.
        lockfile: parsedLock
          ? { present: true, edgeDrift, lockedEdges, currentEdges }
          : { present: lockfilePresent },
        ...(modeInfo ? { disciplineCounts: counts } : {}),
        ...(effective && effective.delivers.length > 0
          ? {
            delivers: {
              documents: effective.delivers.length,
              corpusEntries: corpusEntryCount,
              issues: corpusIssues.length,
            },
          }
          : {}),
      };
      console.log(JSON.stringify(output, null, 2));
    } else {
      console.error(`Project: ${config.name} (${config.version})`);
      console.error(`Root: ${projectRoot}`);
      if (leaf) {
        console.error(
          `Profile: ${leaf.id}@${leaf.version} (${tierCount} tier(s))`,
        );
      } else {
        console.error("Profile: no profile configured");
      }
      if (floor === undefined) {
        console.error(
          `Toolchain: CLI ${VERSION} · no workspace floor declared`,
        );
      } else if (belowFloor) {
        console.error(
          `⚠ Toolchain: CLI ${VERSION} below workspace floor ${floor} — upgrade markspec`,
        );
      } else {
        console.error(`Toolchain: CLI ${VERSION} · workspace floor ${floor} ✓`);
      }
      for (const d of lockfileDiagnostics) {
        console.error(`⚠ Lockfile: warning[${d.code}]: ${d.message}`);
      }
      // Only a parseable lockfile can report edge-drift status.
      if (parsedLock) {
        if (edgeDrift) {
          console.error(
            `⚠ Lockfile: ${formatEdgeDriftMessage(lockedEdges, currentEdges)}`,
          );
        } else {
          console.error("Lockfile: traceability edges in sync ✓");
        }
      }
      if (modeInfo) {
        console.error(
          `Discipline mode: ${modeInfo.value} (${modeInfo.origin})`,
        );
        const countsLine = Object.entries(counts)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}: ${v}`)
          .join(", ");
        console.error(`Entries by discipline: ${countsLine || "(none)"}`);
      }
      const defaultStatus = defaultIssues.length === 0
        ? "ok"
        : `${defaultIssues.length} issue(s)`;
      console.error(`Default attributes: ${defaultStatus}`);
      for (const { severity, code, message } of defaultIssues) {
        console.error(`  ${severity}[${code}]: ${message}`);
      }
      if (effective && effective.delivers.length > 0) {
        console.error(
          `Delivered documents: ${effective.delivers.length} ` +
            `(${corpusEntryCount} corpus entries` +
            `${
              corpusIssues.length > 0 ? `, ${corpusIssues.length} issue(s)` : ""
            })`,
        );
        for (const d of corpusIssues) {
          console.error(`  ${d.severity}[${d.code}]: ${d.message}`);
        }
      }
      console.error("Sync mappings:");
      if (syncMappings.length === 0) console.error("  (none)");
      for (const { system, sources } of syncMappings) {
        console.error(`  ${system}: ${sources.join(", ")}`);
      }
      for (const { severity, code, message } of mappingIssues) {
        console.error(`  ${severity}[${code}]: ${message}`);
      }
    }

    // A completed health report exits 2 for any issue, including mapping
    // errors and lockfile drift. An info note (for example, profile mappings
    // not read on a cache miss) is not an issue. Fatal setup failures exit 1
    // earlier.
    if (diagnostics.some((d) => d.severity !== "info")) Deno.exit(2);
  });
