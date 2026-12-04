/**
 * @module core/profile/chain
 *
 * Profile chain loader. Walks the `extends:` pointer from a leaf specifier
 * up to the root, producing a multi-tier {@linkcode ProfileChain} ordered
 * root → leaf.
 *
 * Supports local, git and npm specifiers, with cycle + depth detection. Git
 * specifiers route through {@linkcode resolveGitSpecifier} (per-project
 * shallow clone cache, sparse for a subpath); npm specifiers route through
 * `resolveNpmSpecifier` (unpacked-package cache); local specifiers route
 * through {@linkcode resolveLocalSpecifier}. A local `extends:` in the
 * manifest of a git tier is the exception: it becomes a git specifier for
 * the same repository and tag (#1002), and routes through
 * {@linkcode resolveGitSpecifier}. A local `extends:` in the manifest of an
 * npm tier, or of a local tier loaded from inside an npm package, resolves
 * inside the unpacked package; a path that leaves the package root is
 * rejected (#1006), because the parent must then be its own package,
 * extended with an `npm:` specifier. The chain's {@linkcode EffectiveProfile}
 * is produced by {@linkcode mergeChain}.
 */

import { isAbsolute, relative, resolve as resolvePath } from "@std/path";
import {
  join as joinPosix,
  normalize as normalizePosix,
} from "@std/path/posix";
import type { ReadFile } from "../config/mod.ts";
import type {
  Diagnostic,
  EffectiveProfile,
  LoadedProfile,
  ProfileChain,
  ProfileSpecifier,
} from "../model/mod.ts";
import type { AppendFile, RunGit } from "./git-cache.ts";
import type { RunNpm } from "./npm.ts";
import { parseManifest } from "./manifest.ts";
import { mergeChain } from "./merge.ts";
import {
  BUILTIN_DEFAULT_SOURCE_PATH,
  BUILTIN_DEFAULT_SPECIFIER,
  DEFAULT_PROFILE_MANIFEST,
} from "./default_profile.ts";
import {
  type ResolvedProfileSource,
  resolveGitSpecifier,
  resolveLocalSpecifier,
} from "./resolver.ts";

/** Maximum number of tiers allowed in an `extends:` chain. */
const MAX_CHAIN_DEPTH = 20;

/** Result of loading a profile chain. */
export interface LoadChainResult {
  readonly chain: ProfileChain | null;
  readonly diagnostics: readonly Diagnostic[];
  /** Cache-only loading stopped because a remote tier was unavailable. */
  readonly cacheMiss?: true;
}

/** Options accepted by {@linkcode loadChain}. */
export interface LoadChainOptions {
  readonly runGit?: RunGit;
  readonly appendFile?: AppendFile;
  /** Injectable npm runner for npm specifiers — defaults to real `npm`. */
  readonly runNpm?: RunNpm;
  /** Global cache root for npm specifiers — defaults to `cacheDir()`. */
  readonly npmCacheRoot?: string;
  /** Resolve local and cached profiles without acquiring remote profiles. */
  readonly cacheOnly?: boolean;
  /**
   * When true, the bundled default profile is spliced as the implicit
   * root of the chain (the ultimate `extends:` parent of any tier that
   * declares none). Default false — only `loadProfileForCommand` enables
   * it, so direct `loadChain` callers (e.g. `profile add` validation)
   * keep core-only behaviour.
   */
  readonly bundledDefault?: boolean;
}

/**
 * Load a profile chain from a specifier, walking the `extends:` pointer up
 * to the root. The returned chain's tiers are ordered root → leaf, so
 * `tiers[0]` is the ultimate ancestor and `tiers[last]` is the leaf
 * specified by the caller.
 *
 * @param specifier - The leaf specifier (from `.markspec.yaml`)
 * @param contextDir - Directory the specifier was declared in (for local
 *                     path resolution)
 * @param projectRoot - Absolute path of the project root (used to locate
 *                     the `.markspec/cache/` directory for git specifiers)
 * @param readFile - File reader abstraction
 * @param opts - Profile resolution options (optional)
 */
export async function loadChain(
  specifier: ProfileSpecifier,
  contextDir: string,
  projectRoot: string,
  readFile: ReadFile,
  opts: LoadChainOptions = {},
): Promise<LoadChainResult> {
  const diagnostics: Diagnostic[] = [];

  // Walk extends: chain. Accumulate tiers leaf-first, reverse at the end.
  const tiersLeafFirst: LoadedProfile[] = [];
  const visited = new Set<string>(); // canonical specifier key
  let cursorSpec: ProfileSpecifier | undefined = specifier;
  let cursorDir = contextDir;
  // The npm package the current tier was loaded from: the npm tier itself,
  // or a local tier that a relative `extends:` reached inside it (#1006).
  let npmPackage:
    | { readonly root: string; readonly spec: ProfileSpecifier }
    | undefined;

  while (cursorSpec !== undefined) {
    const key = specifierKey(cursorSpec, cursorDir);
    if (visited.has(key)) {
      diagnostics.push({
        code: "PROFILE-LOAD-004",
        severity: "error",
        message:
          `profile extends: cycle detected at ${stringifySpec(cursorSpec)} ` +
          `(already visited in this chain)`,
        location: { file: "<specifier>", line: 1, column: 1 },
      });
      return { chain: null, diagnostics };
    }
    visited.add(key);

    if (tiersLeafFirst.length >= MAX_CHAIN_DEPTH) {
      diagnostics.push({
        code: "PROFILE-LOAD-005",
        severity: "error",
        message:
          `profile extends: chain exceeds maximum depth (${MAX_CHAIN_DEPTH})`,
        location: { file: "<specifier>", line: 1, column: 1 },
      });
      return { chain: null, diagnostics };
    }

    let resolved: ResolvedProfileSource | null;
    if (cursorSpec.kind === "git") {
      resolved = await resolveGitSpecifier(
        cursorSpec,
        projectRoot,
        readFile,
        diagnostics,
        {
          runGit: opts.runGit,
          appendFile: opts.appendFile,
          cacheOnly: opts.cacheOnly,
        },
      );
    } else if (cursorSpec.kind === "npm") {
      const { resolveNpmSpecifier } = await import("./npm.ts");
      const { cacheDir } = await import("./cache.ts");
      let cacheRoot: string;
      try {
        cacheRoot = opts.npmCacheRoot ?? cacheDir();
      } catch (error) {
        if (!opts.cacheOnly) throw error;
        return { chain: null, diagnostics, cacheMiss: true };
      }
      resolved = await resolveNpmSpecifier(
        cursorSpec,
        diagnostics,
        {
          cacheRoot,
          readFile,
          runNpm: opts.runNpm,
          cacheOnly: opts.cacheOnly,
        },
      );
    } else if (cursorSpec.kind === "builtin") {
      resolved = {
        rawYaml: DEFAULT_PROFILE_MANIFEST,
        sourcePath: BUILTIN_DEFAULT_SOURCE_PATH,
        baseDir: BUILTIN_DEFAULT_SOURCE_PATH,
      };
    } else {
      resolved = await resolveLocalSpecifier(
        cursorSpec,
        cursorDir,
        readFile,
        diagnostics,
      );
    }
    if (!resolved) {
      if (
        opts.cacheOnly &&
        (cursorSpec.kind === "git" || cursorSpec.kind === "npm")
      ) {
        return { chain: null, diagnostics, cacheMiss: true };
      }
      return { chain: null, diagnostics };
    }

    const parsed = parseManifest(resolved.rawYaml, resolved.sourcePath);
    diagnostics.push(...parsed.diagnostics);
    if (!parsed.manifest) {
      return { chain: null, diagnostics };
    }

    const tier: LoadedProfile = {
      id: parsed.manifest.id,
      version: parsed.manifest.version,
      specifier: cursorSpec,
      manifest: parsed.manifest,
      sourcePath: resolved.sourcePath,
      baseDir: resolved.baseDir,
    };
    tiersLeafFirst.push(tier);
    // A later npm tier replaces the package. A git tier never has a local
    // parent, and the builtin tier has no parent, so neither needs a reset.
    if (cursorSpec.kind === "npm") {
      npmPackage = { root: resolved.baseDir, spec: cursorSpec };
    }

    // Advance cursor to the parent, if any. When the tier declares no
    // explicit parent, splice the bundled default as the implicit root
    // (once — never below the builtin itself).
    if (parsed.manifest.extends !== undefined) {
      const parent: ProfileSpecifier = parsed.manifest.extends;
      if (cursorSpec.kind === "git" && parent.kind === "local") {
        // A sparse clone holds only the child's subpath, so a relative
        // parent is resolved in the same repository at the same tag
        // (#1002) instead of inside the child's cache directory.
        const sibling = gitSiblingSpecifier(cursorSpec, parent.path);
        if (!sibling) {
          diagnostics.push({
            code: "PROFILE-LOAD-001",
            severity: "error",
            message: `profile specifier '${parent.path}' cannot be resolved: ` +
              `the relative path leaves the repository root of ` +
              `${cursorSpec.repo}#${cursorSpec.tag} ` +
              `(declared in subpath '${cursorSpec.subpath ?? "."}')`,
            location: { file: resolved.sourcePath, line: 1, column: 1 },
          });
          return { chain: null, diagnostics };
        }
        cursorSpec = sibling;
      } else if (
        npmPackage !== undefined && parent.kind === "local" &&
        leavesDirectory(
          npmPackage.root,
          resolvePath(resolved.baseDir, parent.path),
        )
      ) {
        // Only the requested package is unpacked into the cache, so a
        // relative parent outside it would read another cached package or
        // nothing (#1006).
        diagnostics.push({
          code: "PROFILE-LOAD-001",
          severity: "error",
          message: `profile specifier '${parent.path}' cannot be resolved: ` +
            `the relative path leaves the package root of ` +
            `${
              stringifySpec(npmPackage.spec)
            }; publish the parent profile as ` +
            `its own package and extend it with an npm: specifier`,
          location: { file: resolved.sourcePath, line: 1, column: 1 },
        });
        return { chain: null, diagnostics };
      } else {
        cursorSpec = parent;
      }
      cursorDir = resolved.baseDir;
    } else if (opts.bundledDefault && cursorSpec.kind !== "builtin") {
      cursorSpec = BUILTIN_DEFAULT_SPECIFIER;
      cursorDir = resolved.baseDir;
    } else {
      cursorSpec = undefined;
    }
  }

  // Reverse so tiers[0] = root parent, tiers[last] = leaf child.
  const tiers = tiersLeafFirst.reverse();

  // Build a temporary chain shape to feed into mergeChain. It reads only
  // .tiers; the placeholder effective is ignored by merge.
  const stubChain: ProfileChain = {
    tiers,
    effective: buildPlaceholderEffective(tiers),
  };
  const mergeResult = mergeChain(stubChain);
  diagnostics.push(...mergeResult.diagnostics);
  if (!mergeResult.effective) {
    return { chain: null, diagnostics };
  }

  return {
    chain: { tiers, effective: mergeResult.effective },
    diagnostics,
  };
}

/**
 * The git specifier for a relative `extends:` path declared by the manifest
 * of the git tier `child`: the same repository and tag, with the path
 * joined to the child's subpath. Returns `undefined` when the joined path
 * leaves the repository root.
 */
function gitSiblingSpecifier(
  child: Extract<ProfileSpecifier, { kind: "git" }>,
  relativePath: string,
): Extract<ProfileSpecifier, { kind: "git" }> | undefined {
  const joined = normalizePosix(joinPosix(child.subpath ?? ".", relativePath))
    .replace(/\/$/, "");
  if (joined === ".." || joined.startsWith("../")) return undefined;
  return {
    kind: "git",
    repo: child.repo,
    subpath: joined === "." || joined === "" ? undefined : joined,
    tag: child.tag,
  };
}

/**
 * `true` when the absolute path `target` lies outside `root`. `relative`
 * returns `..` for the parent of `root` itself, and a path that starts with
 * `../` (POSIX) or `..\` (Windows) for any other path outside `root`. The
 * npm escape tests in `chain_test.ts` reach these clauses; on the Windows CI
 * runner they reach the `..\` clause. On Windows, `relative` returns an
 * absolute path when `target` has another root (another drive, or another
 * UNC server or share). A local specifier must start with `./` or `../`, so
 * it cannot reach another root, and that clause is a defensive check that
 * no test reaches.
 */
function leavesDirectory(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === ".." || rel.startsWith("../") || rel.startsWith("..\\") ||
    isAbsolute(rel);
}

/**
 * Canonical cycle-detection key for a resolved specifier. Two specifiers that
 * resolve to the same tier are canonicalized to the same key:
 *
 * - Local specifiers key on the absolute resolved directory (after
 *   normalization of `.` / `..`).
 * - Git specifiers key on `(repo, tag, subpath)`, which is what the git cache
 *   itself uses — two specifiers that hit the same cache entry are the same
 *   tier.
 *
 * Note: this does NOT canonicalize symlinks for local specifiers. Two
 * different symlinked paths pointing at the same profile will only be caught
 * by MAX_CHAIN_DEPTH, which emits PROFILE-LOAD-005 instead of
 * PROFILE-LOAD-004. Acceptable for v1 since `Deno.realPath` would require an
 * additional I/O round-trip and a filesystem shim for the test mock reader.
 */
function specifierKey(
  spec: ProfileSpecifier,
  contextDir: string,
): string {
  if (spec.kind === "local") {
    return `local:${resolvePath(contextDir, spec.path)}`;
  }
  if (spec.kind === "git") {
    return `git:${spec.repo}#${spec.tag}|${spec.subpath ?? ""}`;
  }
  if (spec.kind === "npm") {
    const pkg = spec.scope ? `${spec.scope}/${spec.name}` : spec.name;
    return `npm:${pkg}@${spec.range}`;
  }
  if (spec.kind === "builtin") {
    return "builtin:@markspec/profile-default";
  }
  const _exhaustive: never = spec;
  throw new Error(`Unknown specifier kind`);
}

/** Human-readable one-liner for a specifier (used in diagnostic messages). */
function stringifySpec(spec: ProfileSpecifier): string {
  if (spec.kind === "local") {
    return spec.path;
  }
  if (spec.kind === "git") {
    return `git+${spec.repo}#${spec.tag}`;
  }
  if (spec.kind === "npm") {
    const pkg = spec.scope ? `${spec.scope}/${spec.name}` : spec.name;
    return `npm:${pkg}@${spec.range}`;
  }
  if (spec.kind === "builtin") {
    return "@markspec/profile-default (bundled)";
  }
  const _exhaustive: never = spec;
  throw new Error(`Unknown specifier kind`);
}

/**
 * Build a placeholder EffectiveProfile used only as a stub input when
 * constructing the {@linkcode ProfileChain} shape we hand to
 * {@linkcode mergeChain}. `mergeChain` reads only `.tiers`, so the stub
 * contents are irrelevant.
 */
function buildPlaceholderEffective(
  tiers: readonly LoadedProfile[],
): EffectiveProfile {
  const _leafOrigin = tiers[tiers.length - 1]?.id ?? "<unknown>";
  return {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map(),
    documents: { types: new Map(), frontMatter: new Map() },
    delivers: [],
    sync: [],
    kinds: new Map(),
    prose: {
      lexicons: {
        "capitalized-allow": { value: [], origin: "" },
        "sentence-abbrev": { value: [], origin: "" },
      },
    },
    disciplineMode: { value: "none", origin: "inferred" },
  };
}
