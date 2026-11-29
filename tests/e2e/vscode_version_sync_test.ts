import { assertEquals } from "@std/assert";

const VSCODE_DIR = new URL("../../editors/vscode/", import.meta.url);

async function readJson(name: string) {
  return JSON.parse(await Deno.readTextFile(new URL(name, VSCODE_DIR)));
}

// `git-std bump` rewrites the lock through two patterns in .git-std.toml and
// only warns when a pattern stops matching. This test fails on such drift.
Deno.test("vscode package-lock.json versions match package.json", async () => {
  const manifest = await readJson("package.json");
  const lock = await readJson("package-lock.json");
  assertEquals(lock.version, manifest.version, "lock root version");
  assertEquals(
    lock.packages[""].version,
    manifest.version,
    'lock packages[""] version',
  );
});
