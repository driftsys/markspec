/**
 * @module tests/e2e/create_test
 *
 * E2E tests for `markspec create <type> <paths...>` — scaffolds a
 * new entry block on stdout, using the active profile's
 * display-id-pattern and the next available number.
 */

import {
  assertEquals,
  assertNotMatch,
  assertStringIncludes,
} from "@std/assert";
import { join } from "@std/path";
import { markspec, markspecInDir, markspecPersist } from "./helpers.ts";

const PROJECT_YAML = `name: phase5-e2e\nversion: 0.1.0\n`;

const PROFILE_YAML = `id: "@velnora/phase5-typed"
version: 0.1.0
markspec-schema: "1"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`;

const BASE_FILES = {
  "project.yaml": PROJECT_YAML,
  ".markspec.yaml": `profiles:\n  - ./profiles/typed\n`,
  "profiles/typed/markspec.yaml": PROFILE_YAML,
};

const ULID_RE = /Id: [0-9A-HJKMNP-TV-Z]{26}/;
const OWNER_PROFILE_YAML = PROFILE_YAML + `      required: [Owner]
      attributes:
        - name: Owner
          type: text
`;

Deno.test("create: empty project scaffolds REQ-0001 with assigned ULID", async () => {
  const { code, stdout } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Empty\n`,
      },
    },
  );
  assertEquals(code, 0);
  assertStringIncludes(stdout, "REQ-0001");
  // ULID is stamped, not a placeholder.
  assertEquals(
    ULID_RE.test(stdout),
    true,
    `expected an Id: with a real ULID, got: ${stdout}`,
  );
});

Deno.test("create: with existing entries, scaffolds the next display ID", async () => {
  const { code, stdout } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Example

- [REQ-0001] First

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF

- [REQ-0002] Second

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
`,
      },
    },
  );
  assertEquals(code, 0);
  assertStringIncludes(stdout, "REQ-0003");
});

Deno.test("create: unknown type fails with error", async () => {
  const { code, stderr } = await markspec(
    ["create", "no-such-type", "req.md"],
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

Deno.test("create: prints the scaffold with no inferred Type trailer", async () => {
  const { code, stdout } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Empty\n`,
      },
    },
  );
  assertEquals(code, 0);
  assertEquals(
    stdout.replace(ULID_RE, "Id: <ULID>"),
    "- [REQ-0001] Requirement title\n\n  Body text.\n\n      Id: <ULID>\n\n",
  );
});

Deno.test("create: reports missing Owner even when an input file has a document default", async () => {
  const { code, stdout, stderr } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "profiles/typed/markspec.yaml": OWNER_PROFILE_YAML,
        "req.md":
          "---\ndefault-attributes:\n  Owner: Alex\n---\n\n# Requirements\n",
      },
    },
  );
  assertEquals(code, 0, stderr);
  assertStringIncludes(
    stderr,
    "create: REQ-0001 needs required attributes: Owner\n",
  );
  assertNotMatch(stdout, /^ +Owner:|needs required attributes/m);
});

Deno.test("create: a project default satisfies required Owner for the draft and existing entries", async () => {
  const { code, stdout, stderr } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "profiles/typed/markspec.yaml": OWNER_PROFILE_YAML,
        ".markspec.yaml": BASE_FILES[".markspec.yaml"] +
          "default-attributes:\n  Owner: Alex\n",
        "req.md": `# Requirements

- [REQ-0001] First

  The recorder shall retain the event.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
      },
    },
  );
  assertEquals(code, 0, stderr);
  assertEquals(stderr, "");
  assertStringIncludes(stdout, "- [REQ-0002] Requirement title");
  assertNotMatch(stdout, /^ +Owner:/m);
});

Deno.test("create: reports Owner when its project default is invalid", async () => {
  const { code, stderr } = await markspec(
    ["create", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "profiles/typed/markspec.yaml": OWNER_PROFILE_YAML,
        ".markspec.yaml": BASE_FILES[".markspec.yaml"] +
          "default-attributes:\n  Owner: [Alex, Jules]\n",
        "req.md": "# Requirements\n",
      },
    },
  );
  assertEquals(code, 0, stderr);
  assertEquals(stderr, "create: REQ-0001 needs required attributes: Owner\n");
});

Deno.test("create: prints authored MSL-L006 while suppressing MSL-L006 from a default", async () => {
  const { code, stderr } = await markspec(["create", "requirement", "req.md"], {
    files: {
      ...BASE_FILES,
      ".markspec.yaml": BASE_FILES[".markspec.yaml"] +
        "default-attributes:\n  Allocated-to: SWC-0001\n",
      "profiles/typed/markspec.yaml": PROFILE_YAML +
        `      required: [Allocated-to]
      traceability:
        Allocated-to: {target: [software-component]}
        Satisfies: {target: [requirement]}
    software-component:
      extends: SoftwareComponent
      display-id-pattern: "SWC-{n:04d}"
`,
      "req.md": `- [REQ-0001] First

  The recorder shall retain the event.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Satisfies: REQ-0900
`,
    },
  });
  assertEquals(code, 0, stderr);
  assertStringIncludes(stderr, "warning[MSL-L006]: req.md:");
  assertStringIncludes(stderr, "target 'REQ-0900' does not resolve");
  assertNotMatch(stderr, /default 'Allocated-to'/);
  assertStringIncludes(
    stderr,
    "create: REQ-0002 needs required attributes: Allocated-to\n",
  );
});

Deno.test("create: a nested project's required allocation can use a default target outside the input paths", async () => {
  const { code, stdout, stderr } = await markspec([
    "create",
    "requirement",
    "nested/req.md",
  ], {
    files: {
      ...BASE_FILES,
      "nested/project.yaml": PROJECT_YAML,
      "nested/.markspec.yaml": BASE_FILES[".markspec.yaml"] +
        "default-attributes:\n  Allocated-to: SWC-0001\n",
      "nested/profiles/typed/markspec.yaml": PROFILE_YAML.replace(
        "REQ-{n:04d}",
        "INNER-{n:03d}",
      ) +
        `      required: [Allocated-to]
      traceability:
        Allocated-to: {target: [software-component]}
    software-component:
      extends: SoftwareComponent
      display-id-pattern: "SWC-{n:04d}"
`,
      "nested/req.md": "# Requirements\n",
      "nested/components.md": `- [SWC-0001] Recorder

  The recorder retains events.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
    },
  });
  assertEquals(code, 0, stderr);
  assertStringIncludes(stdout, "- [INNER-001]");
  assertEquals(stderr, "");
});

Deno.test("create: uses the cwd project's profile for an unowned path", async () => {
  const { code, stdout, stderr } = await markspec(
    ["create", "requirement", "../../outside/loose.md"],
    {
      cwd: "project/subdir",
      files: {
        "project/project.yaml": PROJECT_YAML,
        "project/.markspec.yaml": BASE_FILES[".markspec.yaml"],
        "project/profiles/typed/markspec.yaml": PROFILE_YAML,
        "outside/loose.md": `- [REQ-0004] Fourth requirement

  The recorder shall retain the event.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
      },
    },
  );
  assertEquals(code, 0, stderr);
  assertStringIncludes(stdout, "- [REQ-0005]");
});

Deno.test("create: warns about a hidden project config unless quiet", async () => {
  const files = {
    ...BASE_FILES,
    ".markspec.yaml": BASE_FILES[".markspec.yaml"] + "exclude: [nested/]\n",
    "nested/project.yaml": PROJECT_YAML,
    "nested/.markspec.yaml": "default-profile: false\n",
    "nested/doc.md": "# Hidden\n",
  };
  for (const flags of [[], ["-q"]]) {
    const { code, stdout, stderr } = await markspec(
      ["create", ...flags, "requirement", "nested/doc.md"],
      files,
    );
    assertEquals(code, 0, stderr);
    assertEquals(
      stderr.includes("the project config in nested/ is ignored"),
      flags.length === 0,
      stderr,
    );
    assertStringIncludes(stdout, "- [REQ-0001]");
  }
});

/** `true` where `--deny-read` cannot make a file unreadable for the test. */
const skipDeniedRead = Deno.build.os === "windows" ||
  new TextDecoder().decode(
      new Deno.Command("id", { args: ["-u"], stdout: "piped" }).outputSync()
        .stdout,
    ).trim() === "0";

Deno.test({
  name:
    "create: an unreadable discovered project file exits 1 and prints no block (#1153)",
  ignore: skipDeniedRead,
  fn: async () => {
    const setup = await markspecPersist(["--version"], {
      ...BASE_FILES,
      "req.md": "# Requirements\n",
      "other.md": "# Other requirements\n",
    });
    try {
      const unreadable = await Deno.realPath(join(setup.dir, "other.md"));
      const run = await markspecInDir(
        setup.dir,
        ["create", "requirement", "req.md"],
        [`--deny-read=${unreadable}`],
      );
      assertEquals(run.code, 1, run.stderr);
      assertEquals(run.stdout, "");
      assertEquals(
        run.stderr,
        `error: Cannot read discovered project file: ${unreadable}\n`,
      );
    } finally {
      await Deno.remove(setup.dir, { recursive: true });
    }
  },
});

Deno.test({
  name:
    "create: an unreadable file outside the owning project's walk does not stop it (#1153)",
  ignore: skipDeniedRead,
  fn: async () => {
    // Run from the outer project; the nested project owns the input path.
    const setup = await markspecPersist(["--version"], {
      ...BASE_FILES,
      "outer.md": "# Outer\n",
      "nested/project.yaml": PROJECT_YAML,
      "nested/.markspec.yaml":
        "profiles:\n  - ../profiles/typed\nexclude:\n  - skipped.md\n",
      "nested/req.md": "# Requirements\n",
      "nested/skipped.md": "# Skipped\n",
    });
    try {
      const root = await Deno.realPath(setup.dir);
      const denied = [
        join(root, "outer.md"),
        join(root, "nested", "skipped.md"),
      ];
      const run = await markspecInDir(
        setup.dir,
        ["create", "requirement", "nested/req.md"],
        [`--deny-read=${denied.join(",")}`],
      );
      assertEquals(run.code, 0, run.stderr);
      assertStringIncludes(run.stdout, "- [REQ-0001]");
    } finally {
      await Deno.remove(setup.dir, { recursive: true });
    }
  },
});
