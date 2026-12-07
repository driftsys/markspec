/**
 * @module tests/e2e/fmt_stale_lockfile_test
 *
 * E2E: `markspec fmt` prints the MSL-L311 notice when `markspec.lock` is more
 * than 60 days old, and only then.
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { markspec } from "./helpers.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Run `markspec fmt` in a project whose lockfile is `days` days old. */
function fmtWithLockfileAge(days: number) {
  const lockedAt = new Date(Date.now() - days * DAY_MS).toISOString();
  return markspec(["fmt"], {
    "project.yaml": "name: test\nversion: '0.0.0'\n",
    "reqs.md": "# Requirements\n",
    "markspec.lock":
      `schema = 1\n\n[meta]\nmarkspec-schema = 1\nlocked-at = "${lockedAt}"\n\n[generated-cache]\nedges-hash = "sha256:0"\nedges-count = 0\n`,
  });
}

Deno.test("fmt: a lockfile more than 60 days old prints MSL-L311", async () => {
  const { code, stderr } = await fmtWithLockfileAge(61);
  assertEquals(code, 0, stderr);
  assertStringIncludes(stderr, "info: MSL-L311: markspec.lock is 61 days old");
  assertEquals(stderr.includes("MSL-L011"), false, stderr);
});

Deno.test("fmt: a lockfile 59 days old prints no MSL-L311", async () => {
  const { code, stderr } = await fmtWithLockfileAge(59);
  assertEquals(code, 0, stderr);
  assertEquals(stderr.includes("MSL-L311"), false, stderr);
});
