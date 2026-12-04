/**
 * @module util/paths
 *
 * Path-containment guard shared by every loader that joins an
 * externally-controlled relative path onto a trusted base directory
 * (upstream snapshot cache, files delivered by profiles).
 */

import { SEPARATOR } from "@std/path";

/** Absolute path prefix — a POSIX `/…` root, a leading backslash (Windows
 * drive-root-relative `\foo` and UNC `\\server\share`), or a Windows
 * drive-letter prefix `C:` (drive-absolute `C:\…` / `C:/…` and
 * drive-relative `C:foo`). */
const ABSOLUTE_PATH_RE = /^(\/|\\|[A-Za-z]:)/;

/** A `..` path segment anywhere in the string, POSIX or Windows separators. */
const PARENT_SEGMENT_RE = /(^|[\\/])\.\.([\\/]|$)/;

/**
 * Reject an externally-controlled relative path that could escape its
 * base directory when joined as `${base}/${relPath}` — an absolute path
 * or any `..` segment both qualify.
 */
export function isUnsafeRelPath(relPath: string): boolean {
  return ABSOLUTE_PATH_RE.test(relPath) || PARENT_SEGMENT_RE.test(relPath);
}

/** Resolve a path and any symlinks using the caller's filesystem. */
export type RealPath = (path: string) => Promise<string>;

/** Check that the resolved file is within the resolved base directory.
 * If resolution fails, let the caller's file reader report a missing file. */
export async function realPathIsContained(
  baseDir: string,
  filePath: string,
  realPath: RealPath,
): Promise<boolean> {
  let realBase: string;
  let realTarget: string;
  try {
    realBase = await realPath(baseDir);
    realTarget = await realPath(filePath);
  } catch {
    return true;
  }
  return resolvedPathIsContained(realBase, realTarget);
}

/** Check containment between canonical paths. */
export function resolvedPathIsContained(
  realBase: string,
  realTarget: string,
): boolean {
  if (realTarget === realBase) return true;
  const prefix = realBase.endsWith(SEPARATOR) ? realBase : realBase + SEPARATOR;
  return realTarget.startsWith(prefix);
}
