/**
 * @module tests/e2e/no_types_hint_test
 *
 * E2E tests for the error that `next-id`, `insert`, and `create` print when
 * the active profile declares no entry types (#1076).
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { markspec } from "./helpers.ts";

const BARE_FILES = {
  "project.yaml": "name: bare\nversion: 0.1.0\n",
  ".markspec.yaml": "profiles: []\n",
  "docs/req.md": "# Empty\n",
};

const COMMANDS: Record<string, string[]> = {
  "next-id": ["next-id", "requirement", "docs/req.md"],
  "insert": ["insert", "requirement", "docs/req.md"],
  "create": ["create", "requirement", "docs/req.md"],
};

for (const [name, args] of Object.entries(COMMANDS)) {
  Deno.test(`${name}: profile without types explains how to declare one`, async () => {
    const { code, stderr } = await markspec(args, BARE_FILES);
    assertEquals(code, 1);
    assertStringIncludes(stderr, "type 'requirement' is not declared");
    assertStringIncludes(stderr, "declares no entry types");
    assertStringIncludes(stderr, "@markspec/profile-default");
    assertStringIncludes(stderr, "RFC 2119 baseline");
    assertStringIncludes(stderr, "display-id-pattern");
    assertStringIncludes(stderr, "profiles:");
    assertStringIncludes(
      stderr,
      "driftsys.github.io/markspec/guide/profiles.html#declare-a-type-for-insert-create-and-next-id",
    );
  });
}

Deno.test("insert: profile with types keeps the short message", async () => {
  const { code, stderr } = await markspec(
    ["insert", "no-such-type", "docs/req.md"],
    {
      "project.yaml": "name: typed\nversion: 0.1.0\n",
      ".markspec.yaml": "profiles:\n  - ./profile\n",
      "profile/markspec.yaml": `id: "@local/project"
version: 0.1.0
markspec-schema: "1"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`,
      "docs/req.md": "# Empty\n",
    },
  );
  assertEquals(code, 1);
  assertStringIncludes(stderr, "type 'no-such-type' is not declared");
  assertEquals(stderr.includes("declares no entry types"), false);
});

Deno.test("insert: local profile without types omits the baseline sentence", async () => {
  const { code, stderr } = await markspec(
    ["insert", "requirement", "docs/req.md"],
    {
      "project.yaml": "name: empty\nversion: 0.1.0\n",
      ".markspec.yaml": "profiles:\n  - ./profile\n",
      "profile/markspec.yaml": `id: "@local/empty"
version: 0.1.0
markspec-schema: "1"
profile:
  types: {}
`,
      "docs/req.md": "# Empty\n",
    },
  );
  assertEquals(code, 1);
  assertStringIncludes(stderr, "@local/empty@0.1.0 declares no entry types");
  assertEquals(stderr.includes("RFC 2119"), false);
});

const EXAMPLE_PROFILE = `id: "@local/project"
version: 0.1.0
markspec-schema: "1"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`;

const MAIN_TS = new URL("../../packages/markspec/main.ts", import.meta.url)
  .pathname;

/**
 * Run the wrong-case command on a fresh project, check the suggested
 * command text, apply the example profile, and run the suggested command
 * through `sh -c` as a user would (#1086).
 */
async function assertSuggestedCommandWorks(
  args: string[],
  file: string,
  expectedSuggestion: string,
): Promise<void> {
  const dir = await Deno.makeTempDir();
  try {
    const target = `${dir}/${file}`;
    await Deno.mkdir(target.slice(0, target.lastIndexOf("/")), {
      recursive: true,
    });
    await Deno.writeTextFile(
      `${dir}/project.yaml`,
      "name: b\nversion: 0.1.0\n",
    );
    await Deno.writeTextFile(`${dir}/.markspec.yaml`, "profiles: []\n");
    await Deno.writeTextFile(target, "# Empty\n");
    const sh = async (script: string) => {
      const out = await new Deno.Command("sh", {
        args: ["-c", script],
        cwd: dir,
        env: { MAIN_TS },
        stdout: "piped",
        stderr: "piped",
      }).output();
      return {
        code: out.code,
        stderr: new TextDecoder().decode(out.stderr),
      };
    };
    const wrapper = 'markspec() { deno run -A "$MAIN_TS" "$@"; }; ';
    const quoted = args.map((a) => `'${a.replaceAll("'", `'\\''`)}'`).join(" ");
    const first = await sh(`${wrapper}markspec ${quoted}`);
    assertEquals(first.code, 1);
    assertStringIncludes(first.stderr, "Type names are case-sensitive");
    assertStringIncludes(first.stderr, `\`${expectedSuggestion}\``);

    await Deno.mkdir(`${dir}/profile`);
    await Deno.writeTextFile(`${dir}/profile/markspec.yaml`, EXAMPLE_PROFILE);
    await Deno.writeTextFile(
      `${dir}/.markspec.yaml`,
      "profiles:\n  - ./profile\n",
    );
    const second = await sh(`${wrapper}${expectedSuggestion}`);
    assertEquals(second.code, 0, second.stderr);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

Deno.test("insert: wrong-case type name suggests the working command (#1086)", async () => {
  await assertSuggestedCommandWorks(
    ["insert", "Requirement", "docs/reqs.md"],
    "docs/reqs.md",
    "markspec insert requirement docs/reqs.md",
  );
});

Deno.test("insert: suggested command quotes a path with a space (#1086)", async () => {
  await assertSuggestedCommandWorks(
    ["insert", "Requirement", "docs/my dir/r s.md"],
    "docs/my dir/r s.md",
    "markspec insert requirement 'docs/my dir/r s.md'",
  );
});

Deno.test("insert: suggested command quotes a path that starts with = (#1086)", async () => {
  await assertSuggestedCommandWorks(
    ["insert", "Requirement", "=notes.md"],
    "=notes.md",
    "markspec insert requirement '=notes.md'",
  );
});

Deno.test("create: suggested command works after applying the profile (#1086)", async () => {
  await assertSuggestedCommandWorks(
    ["create", "Requirement", "docs"],
    "docs/reqs.md",
    "markspec create requirement docs",
  );
});

Deno.test("next-id: suggested command works after applying the profile (#1086)", async () => {
  await assertSuggestedCommandWorks(
    ["next-id", "Requirement", "docs"],
    "docs/reqs.md",
    "markspec next-id requirement docs",
  );
});

Deno.test("insert: lower-case type name gets no case hint (#1086)", async () => {
  const { code, stderr } = await markspec(
    ["insert", "requirement", "docs/req.md"],
    BARE_FILES,
  );
  assertEquals(code, 1);
  assertStringIncludes(stderr, "declares no entry types");
  assertEquals(stderr.includes("case-sensitive"), false);
});
