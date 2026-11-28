import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { verifyUpstreamCache } from "./cache_check.ts";
import { sha256Bytes } from "./hash.ts";
import type { UpstreamRegistry } from "./model.ts";
import type { ReadFile } from "./resolve.ts";

const enc = new TextEncoder();

/** Cache dirs used across the fixtures below, built via `join()` rather
 * than a hardcoded forward-slash literal — `verifyUpstreamCache` reads
 * `join(dir, "manifest.json")` / `join(dir, entriesFile)` internally
 * (via `probeCacheSnapshot`), which normalises to backslashes on
 * Windows. A hardcoded literal `"/root/upstreams/refhub/manifest.json"`
 * map key would never match that request on Windows; building both
 * sides with `join()` keeps them in exact agreement on every platform. */
const REFHUB_DIR = join("/root/upstreams", "refhub");
const GOOD_DIR = join("/root/upstreams", "good");

/** In-memory bytes reader over a path → bytes map (missing → `{error}`). */
function makeReadFile(files: ReadonlyMap<string, Uint8Array>): ReadFile {
  return (path) => {
    const bytes = files.get(path);
    return Promise.resolve(bytes ?? { error: "not found" });
  };
}

function registryRow(
  id: string,
  snapshot: string | undefined,
): UpstreamRegistry {
  return {
    kind: "registry",
    id,
    api: `https://x.example/${id}`,
    resolvedManifestHash: "sha256:0",
    markspecSchema: 1,
    snapshot,
    lockedAt: "2026-07-04T00:00:00Z",
  };
}

Deno.test("verifyUpstreamCache: intact cache emits nothing", async () => {
  const dataBytes = enc.encode(JSON.stringify({ entries: {} }));
  const snapshot = await sha256Bytes(dataBytes);
  const files = new Map<string, Uint8Array>([
    [
      join(REFHUB_DIR, "manifest.json"),
      enc.encode(JSON.stringify({ entries: { file: "compiled.json" } })),
    ],
    [join(REFHUB_DIR, "compiled.json"), dataBytes],
  ]);
  const row = registryRow("refhub", snapshot);

  const diags = await verifyUpstreamCache(
    [row],
    "/root/upstreams",
    makeReadFile(files),
  );

  assertEquals(diags, []);
});

Deno.test("verifyUpstreamCache: missing manifest fails with one MSL-L212 naming the id", async () => {
  const row = registryRow("refhub", "sha256:deadbeef");

  const diags = await verifyUpstreamCache(
    [row],
    "/root/upstreams",
    makeReadFile(new Map()),
  );

  assertEquals(diags.length, 1);
  assertEquals(diags[0].code, "MSL-L212");
  assertEquals(diags[0].message.includes("refhub"), true);
  assertEquals(
    diags[0].message.includes("markspec lock --update=refhub"),
    true,
  );
});

Deno.test("verifyUpstreamCache: hash mismatch fails with one MSL-L212", async () => {
  const dataBytes = enc.encode(JSON.stringify({ entries: {} }));
  const files = new Map<string, Uint8Array>([
    [
      join(REFHUB_DIR, "manifest.json"),
      enc.encode(JSON.stringify({ entries: { file: "compiled.json" } })),
    ],
    [join(REFHUB_DIR, "compiled.json"), dataBytes],
  ]);
  // Deliberately wrong — does not match the sha256 of dataBytes.
  const row = registryRow("refhub", "sha256:0000000000000000");

  const diags = await verifyUpstreamCache(
    [row],
    "/root/upstreams",
    makeReadFile(files),
  );

  assertEquals(diags.length, 1);
  assertEquals(diags[0].code, "MSL-L212");
  assertEquals(
    diags[0].message.includes("markspec lock --update=refhub"),
    true,
  );
});

Deno.test("verifyUpstreamCache: rows without a snapshot (legacy) are skipped", async () => {
  const row = registryRow("legacy", undefined);

  const diags = await verifyUpstreamCache(
    [row],
    "/root/upstreams",
    makeReadFile(new Map()),
  );

  assertEquals(diags, []);
});

Deno.test("verifyUpstreamCache: an unsafe entries-file path in the manifest fails with one MSL-L212", async () => {
  // The manifest names an entries file that escapes the cache directory
  // (`../escape`) — probeCacheSnapshot's isUnsafeRelPath guard rejects it,
  // which must surface here as a cache miss, not a thrown error or a
  // silent pass. Self-guarding coverage for cache_check.ts rather than
  // relying only on upstream_refs_test.ts's transitive coverage (Task 5).
  const files = new Map<string, Uint8Array>([
    [
      join(REFHUB_DIR, "manifest.json"),
      enc.encode(JSON.stringify({ entries: { file: "../escape" } })),
    ],
  ]);
  const row = registryRow("refhub", "sha256:deadbeef");

  const diags = await verifyUpstreamCache(
    [row],
    "/root/upstreams",
    makeReadFile(files),
  );

  assertEquals(diags.length, 1);
  assertEquals(diags[0].code, "MSL-L212");
  assertEquals(diags[0].message.includes("refhub"), true);
});

Deno.test("verifyUpstreamCache: multiple rows only report the broken one", async () => {
  const dataBytes = enc.encode(JSON.stringify({ entries: {} }));
  const snapshot = await sha256Bytes(dataBytes);
  const files = new Map<string, Uint8Array>([
    [
      join(GOOD_DIR, "manifest.json"),
      enc.encode(JSON.stringify({ entries: { file: "compiled.json" } })),
    ],
    [join(GOOD_DIR, "compiled.json"), dataBytes],
  ]);
  const good = registryRow("good", snapshot);
  const broken = registryRow("broken", "sha256:mismatch");

  const diags = await verifyUpstreamCache(
    [good, broken],
    "/root/upstreams",
    makeReadFile(files),
  );

  assertEquals(diags.length, 1);
  assertEquals(diags[0].message.includes("broken"), true);
  assertEquals(
    diags[0].message.includes("markspec lock --update=broken"),
    true,
  );
});
