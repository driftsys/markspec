import { assert, assertEquals } from "@std/assert";
import { parse as parseToml } from "@std/toml";
import { parse as parseYaml } from "@std/yaml";

// This is a repository-level test, not a CLI test: it reads repository files
// directly. `deno.json` has no better location that `just test` runs.

const ROOT = new URL("../../", import.meta.url);
const LOCK_PATH = "editors/vscode/package-lock.json";
const SENTINEL = "9.9.9";

function read(path: string): Promise<string> {
  return Deno.readTextFile(new URL(path, ROOT));
}

// Emulates git-std: the first match of the regex has its first capture group
// replaced. A leading `(?m)` is the Rust inline flag for JavaScript's `m`.
function applyPattern(text: string, regex: string, value: string): string {
  const multiline = regex.startsWith("(?m)");
  const source = multiline ? regex.slice("(?m)".length) : regex;
  const match = new RegExp(source, multiline ? "m" : "").exec(text);
  assert(match, `pattern no longer matches ${LOCK_PATH}: ${regex}`);
  const start = match.index + match[0].lastIndexOf(match[1]);
  return text.slice(0, start) + value + text.slice(start + match[1].length);
}

// Every "version" value in the JSON, keyed by its path.
function versions(node: unknown, path = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (node && typeof node === "object") {
    for (const [key, child] of Object.entries(node)) {
      const childPath = `${path}/${key}`;
      if (key === "version") out[childPath] = child;
      Object.assign(out, versions(child, childPath));
    }
  }
  return out;
}

async function lockPatterns(): Promise<string[]> {
  const config = parseToml(await read(".git-std.toml")) as {
    version_files?: { path: string; regex?: string }[];
  };
  return (config.version_files ?? [])
    .filter((f) => f.path === LOCK_PATH)
    .map((f) => f.regex ?? "");
}

// `git-std bump` warns, and still commits and tags, when a pattern stops
// matching. This test fails before that happens.
Deno.test("vscode package-lock.json root versions match package.json and project.yaml", async () => {
  const manifest = JSON.parse(await read("editors/vscode/package.json"));
  const lock = JSON.parse(await read(LOCK_PATH));
  const project = parseYaml(await read("project.yaml")) as { version: string };
  assertEquals(manifest.version, project.version, "package.json version");
  assertEquals(lock.version, project.version, "lock root version");
  assertEquals(
    lock.packages[""].version,
    project.version,
    'lock packages[""] version',
  );
});

Deno.test("vscode package-lock.json patterns rewrite exactly the two root versions", async () => {
  const patterns = await lockPatterns();
  assert(patterns.length >= 2, "expected two lockfile version patterns");
  const original = await read(LOCK_PATH);
  let text = original;
  for (const regex of patterns) text = applyPattern(text, regex, SENTINEL);
  const before = JSON.parse(original);
  const after = JSON.parse(text);
  assertEquals(after.version, SENTINEL, "lock root version");
  assertEquals(after.packages[""].version, SENTINEL, 'lock packages[""]');
  const expected = versions(before);
  expected["/version"] = SENTINEL;
  expected["/packages//version"] = SENTINEL;
  assertEquals(versions(after), expected);
});
