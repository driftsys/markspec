/**
 * @module tests/e2e/next_id_test
 *
 * E2E tests for `markspec next-id <type> <paths...>` — prints the next
 * available display ID for a profile-declared type by scanning the
 * project's existing entries.
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { basename, join } from "@std/path";
import { markspec, markspecInDir, markspecPersist } from "./helpers.ts";

const PROJECT_YAML = `name: phase5-e2e\nversion: 0.1.0\n`;

const PROFILE_YAML = `id: "@acme/phase5-typed"
version: 0.1.0
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
    note:
      extends: Item
      display-id-pattern: "NOTE-{n:03d}"
`;

const BASE_FILES = {
  "project.yaml": PROJECT_YAML,
  ".markspec.yaml": `profiles:\n  - ./profiles/typed\n`,
  "profiles/typed/markspec.yaml": PROFILE_YAML,
};

Deno.test("next-id: empty project returns REQ-0001 for requirement type", async () => {
  const { code, stdout } = await markspec(
    ["next-id", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Empty\n`,
      },
    },
  );
  assertEquals(code, 0);
  assertEquals(stdout.trim(), "REQ-0001");
});

Deno.test("next-id: with existing REQ entries returns next number", async () => {
  const { code, stdout } = await markspec(
    ["next-id", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Example

- [REQ-0001] First

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF

- [REQ-0003] Third

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
`,
      },
    },
  );
  assertEquals(code, 0);
  // Max of {0001, 0003} = 3 → next is 0004 (gaps preserved).
  assertEquals(stdout.trim(), "REQ-0004");
});

Deno.test("next-id: NOTE-{n:03d} pattern uses 3-digit padding", async () => {
  const { code, stdout } = await markspec(["next-id", "note", "req.md"], {
    files: {
      ...BASE_FILES,
      "req.md": `# Example

- [NOTE-005] An existing note

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
    },
  });
  assertEquals(code, 0);
  assertEquals(stdout.trim(), "NOTE-006");
});

Deno.test("next-id: unknown type fails with error", async () => {
  const { code, stderr } = await markspec(
    ["next-id", "no-such-type", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Empty\n`,
      },
    },
  );
  assertEquals(code, 1);
  assertStringIncludes(stderr, "no-such-type");
});

Deno.test("next-id: --format json emits a JSON object", async () => {
  const { code, stdout } = await markspec(
    ["next-id", "requirement", "--format", "json", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Empty\n`,
      },
    },
  );
  assertEquals(code, 0);
  const parsed = JSON.parse(stdout);
  assertEquals(parsed.type, "requirement");
  assertEquals(parsed.displayId, "REQ-0001");
});

const NESTED_FILES = {
  ...BASE_FILES,
  "outer.md": "# Outer\n",
  "nested/project.yaml": PROJECT_YAML,
  "nested/.markspec.yaml": BASE_FILES[".markspec.yaml"],
  "nested/profiles/typed/markspec.yaml": PROFILE_YAML.replace(
    "REQ-{n:04d}",
    "INNER-{n:03d}",
  ),
  "nested/doc.md": `- [INNER-004] A requirement

  The system shall respond within 200 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
};

Deno.test("next-id: a nested file or directory uses the nested profile", async () => {
  for (const path of ["nested/doc.md", "nested"]) {
    const { code, stdout, stderr } = await markspec(
      ["next-id", "requirement", path],
      NESTED_FILES,
    );
    assertEquals(code, 0, stderr);
    assertEquals(stdout.trim(), "INNER-005");
  }
});

Deno.test("next-id: loads locked upstream entries from the input's owner", async () => {
  const cache = "nested/.markspec/cache/upstreams/up";
  const { code, stdout, stderr } = await markspec(
    ["next-id", "requirement", "nested/doc.md"],
    {
      ...NESTED_FILES,
      "nested/markspec.lock": `schema = 1

[meta]
markspec-schema = 1
locked-at = "2026-05-25T12:00:00Z"

[[upstream.registry]]
id = "up"
api = "https://registry.example"
resolved-manifest-hash = "sha256:a"
markspec-schema = 1
version = "1.0.0"
snapshot = "sha256:b"

[generated-cache]
edges-hash = "sha256:0"
edges-count = 0
`,
      [`${cache}/manifest.json`]: JSON.stringify({
        markspecSchemaVersion: 1,
        generator: { coreSchema: 1 },
        entries: { format: "inline", file: "compiled.json" },
      }),
      [`${cache}/compiled.json`]: JSON.stringify({
        entries: {
          "INNER-009": {
            displayId: "INNER-009",
            title: "Upstream requirement",
            body: "The system shall retain records.",
            id: "01HGW2Q8MNP3RSTVWXYZABCDEG",
            shape: "Authored",
            location: { file: "req.md", line: 1, column: 1 },
            source: { kind: "markdown" },
            rawAttributes: [{ key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEG" }],
          },
        },
      }),
    },
  );
  assertEquals(code, 0, stderr);
  assertEquals(stdout.trim(), "INNER-010");
});

for (const command of ["create", "next-id"]) {
  Deno.test(`${command}: uses a visible nested .markspec.yaml when neither root has project.yaml`, async () => {
    const files: Record<string, string> = { ...NESTED_FILES };
    delete files["project.yaml"];
    delete files["nested/project.yaml"];
    const { code, stdout, stderr } = await markspec(
      [command, "requirement", "nested/doc.md"],
      files,
    );
    assertEquals(code, 0, stderr);
    if (command === "create") {
      assertStringIncludes(stdout, "- [INNER-005]");
    } else {
      assertEquals(stdout.trim(), "INNER-005");
    }
  });
}

for (const command of ["create", "next-id"]) {
  Deno.test(`${command}: rejects paths owned by two projects before writing stdout`, async () => {
    const run = await markspecPersist(
      [command, "requirement", "outer.md", "nested/doc.md"],
      NESTED_FILES,
    );
    try {
      // Compare from the temp folder's own name: macOS symlinks and Windows
      // short names change the path above it.
      const root = basename(run.dir);
      assertEquals(run.code, 1, run.stderr);
      assertEquals(run.stdout, "");
      assertEquals(run.stderr.trim().split("\n").length, 1);
      assertStringIncludes(run.stderr, `error: ${command}:`);
      assertStringIncludes(run.stderr, `${root}, `);
      assertStringIncludes(run.stderr, `${join(root, "nested")}.`);
      assertStringIncludes(run.stderr, "pass paths of one project");
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

Deno.test("next-id: an absolute path works from outside any project", async () => {
  const run = await markspecPersist(["--version"], {
    files: {
      ...Object.fromEntries(
        Object.entries(NESTED_FILES).map(([path, contents]) => [
          `project/${path}`,
          contents,
        ]),
      ),
      "outside/loose.md": "# No project\n",
    },
  });
  try {
    const outside = join(run.dir, "outside");
    const { code, stdout, stderr } = await markspecInDir(outside, [
      "next-id",
      "requirement",
      join(run.dir, "project", "nested", "doc.md"),
    ]);
    assertEquals(code, 0, stderr);
    assertEquals(stdout.trim(), "INNER-005");

    const unowned = await markspecInDir(outside, [
      "next-id",
      "requirement",
      "loose.md",
    ]);
    assertEquals(unowned.code, 1, unowned.stderr);
    assertEquals(unowned.stdout, "");
    assertStringIncludes(unowned.stderr, "error: no project.yaml found");

    const fallback = await markspecInDir(join(run.dir, "project"), [
      "next-id",
      "requirement",
      "outer.md",
      "../outside/loose.md",
    ]);
    assertEquals(fallback.code, 0, fallback.stderr);
    assertEquals(fallback.stdout.trim(), "REQ-0001");
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("next-id: rejects an unowned path from a .markspec.yaml-only cwd", async () => {
  const { code, stdout, stderr } = await markspec(
    ["next-id", "requirement", "../outside/loose.md"],
    {
      cwd: "project",
      files: {
        "project/.markspec.yaml": BASE_FILES[".markspec.yaml"],
        "project/profiles/typed/markspec.yaml": PROFILE_YAML,
        "outside/loose.md": "# No project\n",
      },
    },
  );
  assertEquals(stdout, "");
  assertEquals(code, 1, stderr);
  assertStringIncludes(stderr, "error: no project.yaml found");
});

for (const command of ["create", "next-id"]) {
  Deno.test(`${command}: rejects an unowned path when its fallback differs from the nested owner`, async () => {
    const run = await markspecPersist(
      [command, "requirement", "../outside/loose.md", "nested/doc.md"],
      {
        cwd: "project",
        files: {
          ...Object.fromEntries(
            Object.entries(NESTED_FILES).map(([path, contents]) => [
              `project/${path}`,
              contents,
            ]),
          ),
          "outside/loose.md": "# No project\n",
        },
      },
    );
    try {
      const root = join(basename(run.dir), "project");
      assertEquals(run.stdout, "");
      assertEquals(run.code, 1, run.stderr);
      assertStringIncludes(
        run.stderr,
        `error: ${command}: paths resolve to different project roots: `,
      );
      assertStringIncludes(run.stderr, `${root}, `);
      assertStringIncludes(run.stderr, `${join(root, "nested")}.`);
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

Deno.test("next-id: resolves a missing path from its parent directory", async () => {
  const file = "../project/missing.md";
  const { code, stdout, stderr } = await markspec(
    ["next-id", "requirement", file],
    {
      cwd: "outside",
      files: {
        "project/project.yaml": PROJECT_YAML,
        "project/.markspec.yaml": BASE_FILES[".markspec.yaml"],
        "project/profiles/typed/markspec.yaml": PROFILE_YAML,
      },
    },
  );
  assertEquals(code, 1, stderr);
  assertEquals(stdout, "");
  assertStringIncludes(stderr, `failed to read file: ${file}`);
});

Deno.test("next-id: matches check's warnings once per hidden config, unless quiet", async () => {
  const files = {
    ...NESTED_FILES,
    ".markspec.yaml": BASE_FILES[".markspec.yaml"] +
      "exclude: [nested/, vendor/]\n",
    "nested/doc.md": "# Hidden\n",
    "nested/docs/other.md": "# Also hidden\n",
    "vendor/project.yaml": PROJECT_YAML,
    "vendor/doc.md": "# Another hidden project\n",
  };
  const paths = ["nested/doc.md", "nested/docs/other.md", "vendor/doc.md"];
  const check = await markspec(["check", ...paths], files);
  const warnings = (stderr: string) =>
    stderr.split("\n").filter((line) => line.includes("the project config in"));
  const { code, stdout, stderr } = await markspec(
    ["next-id", "requirement", ...paths],
    files,
  );
  assertEquals(code, 0, stderr);
  assertEquals(stdout.trim(), "REQ-0001");
  assertEquals(warnings(check.stderr).length, 2);
  assertStringIncludes(warnings(stderr)[0], "project config in nested/");
  assertStringIncludes(warnings(stderr)[1], "project config in vendor/");
  assertEquals(warnings(stderr), warnings(check.stderr));

  for (const quiet of ["-q", "--quiet"]) {
    const run = await markspec(
      ["next-id", quiet, "requirement", ...paths],
      files,
    );
    assertEquals(run.code, 0, run.stderr);
    assertEquals(run.stdout.trim(), "REQ-0001");
    assertEquals(warnings(run.stderr), []);
  }
});

Deno.test("next-id: warns for an excluded directory argument that check skips", async () => {
  const files = {
    ...NESTED_FILES,
    ".markspec.yaml": BASE_FILES[".markspec.yaml"] + "exclude: [nested/]\n",
  };
  const check = await markspec(["check", "nested"], files);
  assertEquals(check.code, 0, check.stderr);
  const warning = "the project config in nested/ is ignored";
  assertEquals(check.stderr.includes(warning), false, check.stderr);

  const { code, stdout, stderr } = await markspec(
    ["next-id", "requirement", "nested"],
    files,
  );
  assertEquals(code, 0, stderr);
  assertEquals(stdout.trim(), "REQ-0001");
  assertStringIncludes(stderr, warning);
});
