import { assertEquals } from "@std/assert";

// This is a repository-level test, not a CLI test: it reads repository files
// directly. `git std hook enable <name>` keeps the bytes of a disabled
// `.githooks/<name>.off` shim, so a shim that calls a git-std subcommand that
// no longer exists fails only when someone enables it. git-std 0.11.0 renamed
// `hooks` to `hook`.

const HOOKS_DIR = new URL("../../.githooks/", import.meta.url);

/** Hook names git-std writes a shim for: an enabled `<name>` or a disabled
 * `<name>.off` file next to `<name>.hooks`. */
async function shimFiles(): Promise<{ file: string; hook: string }[]> {
  const shims: { file: string; hook: string }[] = [];
  for await (const entry of Deno.readDir(HOOKS_DIR)) {
    if (!entry.isFile || entry.name.endsWith(".hooks")) continue;
    const hook = entry.name.replace(/\.off$/, "");
    shims.push({ file: entry.name, hook });
  }
  return shims.sort((a, b) => a.file.localeCompare(b.file));
}

Deno.test("githooks: every shim dispatches with `git std hook run <name>`", async () => {
  const shims = await shimFiles();
  assertEquals(shims.length > 0, true, "no shims found in .githooks/");
  for (const { file, hook } of shims) {
    const text = await Deno.readTextFile(new URL(file, HOOKS_DIR));
    const exec = text.split("\n").find((line) => line.startsWith("exec "));
    assertEquals(
      exec,
      `exec git std hook run ${hook} -- "$@"`,
      `.githooks/${file} does not dispatch through \`git std hook run\``,
    );
  }
});
