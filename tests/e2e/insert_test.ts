/**
 * @module tests/e2e/insert_test
 *
 * E2E tests for `markspec insert <type> <file>` — the agent write
 * path. Appends a scaffolded entry block to an existing file.
 */

import {
  assert,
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

Deno.test("insert: omits the inferred Type trailer from the file", async () => {
  const run = await markspecPersist(["insert", "requirement", "req.md"], {
    files: { ...BASE_FILES, "req.md": "# Requirements\n" },
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    const text = await Deno.readTextFile(join(run.dir, "req.md"));
    assertStringIncludes(text, "- [REQ-0001] Requirement title");
    assertNotMatch(text, /^ +Type:/m);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("insert: reports missing Owner after appending without a placeholder", async () => {
  const run = await markspecPersist(["insert", "requirement", "req.md"], {
    files: {
      ...BASE_FILES,
      "profiles/typed/markspec.yaml": OWNER_PROFILE_YAML,
      "req.md": "# Requirements\n",
    },
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(
      run.stderr,
      "insert: appended REQ-0001 to req.md\n" +
        "insert: REQ-0001 needs required attributes: Owner\n",
    );
    assertEquals(run.stdout, "");
    const text = await Deno.readTextFile(join(run.dir, "req.md"));
    assertNotMatch(text, /^ +Owner:/m);
    const checked = await markspecInDir(run.dir, ["check", "req.md"]);
    assertEquals(checked.code, 1, checked.stdout + checked.stderr);
    assertStringIncludes(checked.stdout + checked.stderr, "MSL-A001");
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

const OWNER_DEFAULT = "default-attributes:\n  Owner: Alex\n";

const ALLOCATION_PROFILE_YAML = PROFILE_YAML +
  `      required: [Allocated-to, Owner]
      attributes:
        - name: Owner
          type: text
      traceability:
        Allocated-to: {target: [software-component]}
    software-component:
      extends: SoftwareComponent
      display-id-pattern: "SWC-{n:04d}"
    test:
      extends: Test
      display-id-pattern: "TST-{n:04d}"
`;

for (
  const { scenario, target, entries, missing, diagnostic } of [
    {
      scenario: "a default allocation to the wrong type in another file",
      target: "TST-0001",
      entries: block("TST-0001", 1),
      missing: "Allocated-to, Owner",
      diagnostic: "MSL-R083",
    },
    {
      scenario: "an unresolved default allocation",
      target: "SWC-0002",
      entries: block("SWC-0001", 1),
      missing: "Allocated-to, Owner",
      diagnostic: "MSL-L006",
    },
    {
      scenario: "a valid default allocation to another file",
      target: "SWC-0001",
      entries: block("SWC-0001", 1),
      missing: "Owner",
    },
  ]
) {
  Deno.test(`insert: matches check for ${scenario}`, async () => {
    const run = await markspecPersist(["insert", "requirement", "req.md"], {
      files: {
        ...BASE_FILES,
        ".markspec.yaml": BASE_FILES[".markspec.yaml"] +
          `default-attributes:\n  Allocated-to: ${target}\n`,
        "profiles/typed/markspec.yaml": ALLOCATION_PROFILE_YAML,
        "req.md": "# Requirements\n",
        "targets.md": entries,
      },
    });
    try {
      const checked = await markspecInDir(run.dir, [
        "check",
        "--format",
        "json",
      ]);
      assertEquals(checked.code, 1, checked.stderr);
      const diagnostics = JSON.parse(checked.stdout);
      if (diagnostic) {
        assert(
          diagnostics.some(({ code }: { code: string }) => code === diagnostic),
        );
      }
      assertEquals(missingRequiredAttributes(diagnostics), missing.split(", "));
      assertEquals(run.code, 0, run.stderr);
      assertEquals(
        run.stderr,
        "insert: appended REQ-0001 to req.md\n" +
          `insert: REQ-0001 needs required attributes: ${missing}\n`,
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

Deno.test("insert: matches check when a front-matter default is invalid for another type in the target file", async () => {
  const run = await markspecPersist(["insert", "requirement", "req.md"], {
    files: {
      ...BASE_FILES,
      "profiles/typed/markspec.yaml": OWNER_PROFILE_YAML + `    test:
      extends: Test
      display-id-pattern: "TST-{n:04d}"
      attributes:
        - name: Owner
          type: integer
`,
      "req.md": `---\n${OWNER_DEFAULT}---\n\n${block("TST-0001", 1)}`,
    },
  });
  try {
    const checked = await markspecInDir(run.dir, ["check", "--format", "json"]);
    assertEquals(checked.code, 1, checked.stderr);
    const diagnostics = JSON.parse(checked.stdout);
    assert(
      diagnostics.some(({ code }: { code: string }) => code === "MSL-A062"),
    );
    assertEquals(missingRequiredAttributes(diagnostics), ["Owner"]);
    assertEquals(run.code, 0, run.stderr);
    assertEquals(
      run.stderr,
      "insert: appended REQ-0001 to req.md\n" +
        "insert: REQ-0001 needs required attributes: Owner\n",
    );
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

function missingRequiredAttributes(
  diagnostics: { code: string; message: string }[],
): string[] {
  return diagnostics
    .filter(({ code, message }) =>
      code === "MSL-A001" && message.startsWith("REQ-0001:")
    )
    .map(({ message }) =>
      /^REQ-0001: required attribute '(.+)' is missing$/.exec(message)![1]
    );
}

for (
  const [source, overrides] of [
    ["project default", {
      ".markspec.yaml": BASE_FILES[".markspec.yaml"] + OWNER_DEFAULT,
    }],
    ["front-matter default", {
      "req.md": `---\n${OWNER_DEFAULT}---\n\n# Requirements\n`,
    }],
    ["front-matter default in a file with CR line endings", {
      "req.md": `---\n${OWNER_DEFAULT}---\n\n# Requirements\n`.replaceAll(
        "\n",
        "\r",
      ),
    }],
  ] as const
) {
  Deno.test(`insert: a ${source} satisfies required Owner`, async () => {
    const run = await markspecPersist(["insert", "requirement", "req.md"], {
      files: {
        ...BASE_FILES,
        "profiles/typed/markspec.yaml": OWNER_PROFILE_YAML,
        "req.md": "# Requirements\n",
        ...overrides,
      },
    });
    try {
      assertEquals(run.code, 0, run.stderr);
      assertNotMatch(run.stderr, /needs required attributes/);
      const text = await Deno.readTextFile(join(run.dir, "req.md"));
      assertNotMatch(text, /^ {6}Owner:/m);
      const checked = await markspecInDir(run.dir, ["check", "req.md"]);
      assertEquals(checked.code, 0, checked.stdout + checked.stderr);
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

Deno.test("insert: keeps Type when two types share a display ID pattern", async () => {
  const { code, stdout, stderr } = await markspec(
    ["insert", "requirement", "req.md", "--print"],
    {
      files: {
        ...BASE_FILES,
        "profiles/typed/markspec.yaml": PROFILE_YAML + `    request:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`,
        "req.md": "# Requirements\n",
      },
    },
  );
  assertEquals(code, 0, stderr);
  assertStringIncludes(stdout, "      Type: requirement\n");
});

Deno.test("insert: appends a new entry to the target file", async () => {
  const initial = `# Requirements

- [REQ-0001] First

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const { code, stderr } = await markspec(
    ["insert", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": initial,
      },
    },
  );
  assertEquals(code, 0, `expected exit 0; stderr: ${stderr}`);

  // Re-run to validate; should still be 0 errors. We can't easily
  // read the file back through the helper, so assert via a follow-up
  // validate run on the modified file inside the helper's temp dir.
  // Instead, assert the success message + new display ID surfaced.
  assertStringIncludes(stderr, "REQ-0002");
  assertStringIncludes(stderr, "req.md");
});

Deno.test("insert: starts from REQ-0001 when target file is empty/no entries", async () => {
  const { code, stderr } = await markspec(
    ["insert", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Empty\n`,
      },
    },
  );
  assertEquals(code, 0);
  assertStringIncludes(stderr, "REQ-0001");
});

Deno.test("insert: emits a real ULID (not a placeholder)", async () => {
  const { code, stdout, stderr } = await markspec(
    ["insert", "requirement", "req.md", "--print"],
    {
      files: {
        ...BASE_FILES,
        "req.md": `# Empty\n`,
      },
    },
  );
  assertEquals(code, 0, `expected exit 0; stderr: ${stderr}`);
  // --print echoes the inserted block to stdout for inspection.
  assert(ULID_RE.test(stdout), `expected a ULID in stdout, got: ${stdout}`);
});

Deno.test("insert: unknown type fails with error", async () => {
  const { code, stderr } = await markspec(
    ["insert", "no-such-type", "req.md"],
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

Deno.test("insert: target file missing fails with error", async () => {
  const { code, stderr } = await markspec(
    ["insert", "requirement", "does-not-exist.md"],
    {
      files: BASE_FILES,
    },
  );
  assertEquals(code, 1);
  assertStringIncludes(stderr, "does-not-exist.md");
});

Deno.test("insert: a Satisfies target in another file reports no MSL-L006 (#950)", async () => {
  const { code, stderr } = await markspec(
    ["insert", "requirement", "req.md"],
    {
      files: {
        ...BASE_FILES,
        "profiles/typed/markspec.yaml": `${PROFILE_YAML}      traceability:
        Satisfies:
          target: [requirement]
          cardinality: 0..3
          required: false
`,
        "req.md": `# Requirements

- [REQ-0001] First

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Satisfies: REQ-0900
`,
        "other.md": `# Other

- [REQ-0900] Elsewhere

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
`,
      },
    },
  );
  assertEquals(code, 0, stderr);
  assertEquals(stderr.includes("MSL-L006"), false, stderr);
});

// ---------------------------------------------------------------------------
// The IDs of the whole project count (#1047)
// ---------------------------------------------------------------------------

const PROJECT_PROFILE_YAML = `id: "@acme/project-ids"
version: 0.1.0
profile:
  types:
    software-requirement:
      extends: Requirement
      display-id-pattern: "SRS_{scope}_{n:04d}"
    stakeholder-requirement:
      extends: Requirement
      display-id-pattern: "STK_{n:04d}"
`;

/** One entry block with display ID `id` and a fixed ULID suffix `n`. */
function block(id: string, n: number): string {
  return `- [${id}] Request ${n}

  The controller shall respond within ${n}00 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCD${String(n).padStart(2, "0")}
`;
}

const A_MD = `# A\n\n${
  [
    block("SRS_BRK_0001", 1),
    block("SRS_BRK_0002", 2),
    block("STK_0001", 3),
    block("STK_0002", 4),
  ].join("\n")
}`;
const B_MD = `# B\n\n${
  [block("SRS_BRK_0001", 5), block("STK_0001", 6)].join("\n")
}`;

/** A project whose profile is at the project root. */
function projectFiles(root: string): Record<string, string> {
  const at = (name: string) => root === "" ? name : `${root}/${name}`;
  return {
    [at("project.yaml")]: PROJECT_YAML,
    [at(".markspec.yaml")]: `profiles:\n  - ./profiles/acme\n`,
    [at("profiles/acme/markspec.yaml")]: PROJECT_PROFILE_YAML,
  };
}

Deno.test("insert --scope: an ID in another file of the project counts (#1047)", async () => {
  const run = await markspecPersist(
    ["insert", "software-requirement", "--scope", "BRK", "b.md"],
    { files: { ...projectFiles(""), "a.md": A_MD, "b.md": B_MD } },
  );
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(run.stderr, "appended SRS_BRK_0003 to b.md");
    const text = await Deno.readTextFile(`${run.dir}/b.md`);
    assertEquals(text.startsWith(B_MD), true, text);
    assertStringIncludes(text.slice(B_MD.length), "- [SRS_BRK_0003] ");
    // The other file is never written.
    assertEquals(await Deno.readTextFile(`${run.dir}/a.md`), A_MD);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("insert: an ID in another file of the project counts for a pattern without {scope} (#1047)", async () => {
  const run = await markspecPersist(
    ["insert", "stakeholder-requirement", "b.md"],
    { files: { ...projectFiles(""), "a.md": A_MD, "b.md": B_MD } },
  );
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(run.stderr, "appended STK_0003 to b.md");
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("insert: uses the profile and entries of a .markspec.yaml-only owner (#1047, #1151)", async () => {
  // The command runs in project a. Project b declares the type and has
  // SRS_BRK_0002 in another file.
  const targetProject = projectFiles("b");
  delete targetProject["b/project.yaml"];
  const run = await markspecPersist(
    ["insert", "software-requirement", "--scope", "BRK", "../b/b.md"],
    {
      files: {
        "a/project.yaml": PROJECT_YAML,
        ...targetProject,
        "b/a.md": A_MD,
        "b/b.md": B_MD,
      },
      cwd: "a",
    },
  );
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(run.stderr, "appended SRS_BRK_0003");
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("insert: a .markspec.yaml below project.yaml uses the enclosing profile and ID namespace", async () => {
  const run = await markspecPersist(
    ["insert", "requirement", "nested/target.md"],
    {
      ...BASE_FILES,
      "outer.md": block("REQ-0004", 4),
      "nested/.markspec.yaml": BASE_FILES[".markspec.yaml"],
      "nested/profiles/typed/markspec.yaml": PROFILE_YAML.replace(
        "REQ-{n:04d}",
        "INNER-{n:03d}",
      ),
      "nested/target.md": "# Target\n",
    },
  );
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(
      await Deno.readTextFile(join(run.dir, "nested", "target.md")),
      "- [REQ-0005]",
    );
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("insert: a file excluded by .markspec.yaml exclude: is not read (#1047)", async () => {
  const run = await markspecPersist(
    ["insert", "software-requirement", "--scope", "BRK", "b.md"],
    {
      files: {
        ...projectFiles(""),
        ".markspec.yaml":
          `profiles:\n  - ./profiles/acme\nexclude:\n  - archive/\n`,
        "archive/a.md": A_MD,
        "b.md": B_MD,
      },
    },
  );
  try {
    assertEquals(run.code, 0, run.stderr);
    // archive/a.md holds SRS_BRK_0002, but a bare `check` skips it too.
    assertStringIncludes(run.stderr, "appended SRS_BRK_0002 to b.md");
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("insert: a target file with no project config above it reads only its own entries (#1047)", async () => {
  // The profile comes from the project.yaml of the current directory, as
  // before; the target file lies outside that project, so neither the other
  // file next to it nor the files of the current directory's project
  // (SRS_BRK_0005 in proj/x.md) are read.
  const run = await markspecPersist(
    ["insert", "software-requirement", "--scope", "BRK", "../loose/b.md"],
    {
      files: {
        ...projectFiles("proj"),
        "proj/x.md": `# X\n\n${block("SRS_BRK_0005", 7)}`,
        "loose/a.md": A_MD,
        "loose/b.md": B_MD,
      },
      cwd: "proj",
    },
  );
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(run.stderr, "appended SRS_BRK_0002");
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("insert: a file of a nested project that the outer .gitignore hides is not read (#1047)", async () => {
  // `inner/` is a project nested in `outer/`. The walk of `inner/` applies
  // the `.gitignore` files of the outermost project, as a bare `check` does,
  // so `inner/hidden/a.md` (SRS_BRK_0002) does not count.
  const run = await markspecPersist(
    ["insert", "software-requirement", "--scope", "BRK", "inner/b.md"],
    {
      files: {
        "outer/project.yaml": PROJECT_YAML,
        "outer/.gitignore": "inner/hidden/\n",
        ...projectFiles("outer/inner"),
        "outer/inner/hidden/a.md": A_MD,
        "outer/inner/b.md": B_MD,
      },
      cwd: "outer",
    },
  );
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(run.stderr, "appended SRS_BRK_0002 to inner/b.md");
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("insert: an enclosing project owns a target whose nearer config it hides (#1047)", async () => {
  // The outer project excludes `inner/`, so `inner/project.yaml` is not a
  // root and `inner/b.md` belongs to the outer project, whose `a.md` holds
  // SRS_BRK_0002 (the walk of the outer project skips `inner/`).
  const run = await markspecPersist(
    ["insert", "software-requirement", "--scope", "BRK", "inner/b.md"],
    {
      files: {
        ...projectFiles(""),
        ".markspec.yaml":
          `profiles:\n  - ./profiles/acme\nexclude:\n  - inner/\n`,
        "a.md": A_MD,
        "inner/project.yaml": PROJECT_YAML,
        "inner/b.md": B_MD,
      },
    },
  );
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(run.stderr, "appended SRS_BRK_0003 to inner/b.md");
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("insert: a project file whose content does not parse does not stop it (#1047)", async () => {
  // a.md has a malformed trailer (an empty `Satisfies:`) and an unclosed
  // fence after its entries; its SRS_BRK_0002 still counts.
  const broken = `${A_MD}\n- [SRS_BRK_0009 Unclosed title bracket\n\n` +
    "  Body.\n\n      Satisfies:\n\n```text\nan unclosed fence\n";
  const run = await markspecPersist(
    ["insert", "software-requirement", "--scope", "BRK", "b.md"],
    { files: { ...projectFiles(""), "a.md": broken, "b.md": B_MD } },
  );
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(run.stderr, "appended SRS_BRK_0003 to b.md");
  } finally {
    await Deno.remove(run.dir, { recursive: true });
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
    "insert: an unreadable discovered project file exits 1 and writes nothing (#1047)",
  ignore: skipDeniedRead,
  fn: async () => {
    const setup = await markspecPersist(["version"], {
      files: { ...projectFiles(""), "a.md": A_MD, "b.md": B_MD },
    });
    try {
      assertEquals(setup.code, 0, setup.stderr);
      const unreadable = await Deno.realPath(join(setup.dir, "a.md"));
      // Listing the folder stays allowed; reading a.md is denied.
      const run = await markspecInDir(
        setup.dir,
        ["insert", "software-requirement", "--scope", "BRK", "b.md"],
        [`--deny-read=${unreadable}`],
      );
      assertEquals(run.code, 1, run.stderr);
      assertStringIncludes(run.stderr, unreadable);
      assertEquals(await Deno.readTextFile(join(setup.dir, "b.md")), B_MD);
    } finally {
      await Deno.remove(setup.dir, { recursive: true });
    }
  },
});

Deno.test("insert: a malformed .markspec.yaml of the target project exits 1 and writes nothing (#1047)", async () => {
  // The target is in project b, whose `.markspec.yaml` has an empty
  // exclude pattern. The command runs in project a.
  const run = await markspecPersist(
    ["insert", "software-requirement", "--scope", "BRK", "../b/b.md"],
    {
      files: {
        ...projectFiles("a"),
        "b/project.yaml": PROJECT_YAML,
        "b/.markspec.yaml": `exclude:\n  - ""\n`,
        "b/b.md": B_MD,
      },
      cwd: "a",
    },
  );
  try {
    assertEquals(run.code, 1, run.stderr);
    assertStringIncludes(run.stderr, "exclude[0]");
    assertEquals(await Deno.readTextFile(join(run.dir, "b/b.md")), B_MD);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

for (const withDefault of [true, false]) {
  Deno.test(`insert: uses nested profile and defaults (nested Owner default: ${withDefault})`, async () => {
    const run = await markspecPersist(
      ["insert", "requirement", "nested/target.md", "--print"],
      {
        files: {
          ...BASE_FILES,
          ".markspec.yaml": BASE_FILES[".markspec.yaml"] + OWNER_DEFAULT,
          "profiles/typed/markspec.yaml": OWNER_PROFILE_YAML,
          "nested/project.yaml": PROJECT_YAML,
          "nested/.markspec.yaml": BASE_FILES[".markspec.yaml"] +
            (withDefault ? OWNER_DEFAULT : ""),
          "nested/profiles/typed/markspec.yaml": OWNER_PROFILE_YAML.replace(
            "REQ-{n:04d}",
            "INNER-{n:03d}",
          ),
          "nested/other.md": block("INNER-004", 4),
          "nested/target.md": "# Target\n",
        },
      },
    );
    try {
      assertEquals(run.code, 0, run.stderr);
      assertStringIncludes(run.stdout, "- [INNER-005]");
      assertEquals(
        run.stderr.includes("needs required attributes: Owner"),
        !withDefault,
      );
      if (!withDefault) assertStringIncludes(run.stderr, "Owner");
      assertStringIncludes(
        await Deno.readTextFile(join(run.dir, "nested", "target.md")),
        "- [INNER-005]",
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

for (const packageDir of ["profiles/typed", ".markspec/cache/typed"]) {
  Deno.test(`insert: refuses a delivered file under ${packageDir} with its own project.yaml`, async () => {
    const target = `${packageDir}/reference.md`;
    const original = block("REQ-0001", 1);
    const run = await markspecPersist(
      ["insert", "requirement", target, "--print"],
      {
        files: {
          "project.yaml": PROJECT_YAML,
          ".markspec.yaml": `profiles:\n  - ./${packageDir}\n`,
          [`${packageDir}/project.yaml`]: PROJECT_YAML,
          [`${packageDir}/.markspec.yaml`]: "default-profile: false\n",
          [`${packageDir}/markspec.yaml`]: PROFILE_YAML +
            "  delivers:\n    - path: reference.md\n      corpus: true\n",
          [target]: original,
        },
      },
    );
    try {
      assertEquals(run.code, 1, run.stderr);
      assertEquals(run.stdout, "");
      assertStringIncludes(
        run.stderr,
        "profile-delivered documents are read-only",
      );
      assertEquals(await Deno.readTextFile(join(run.dir, target)), original);
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

for (
  const [scenario, cwd, packagePath, enclosingFiles] of [
    ["a profile-only cwd", "project", "../package", {}],
    [
      "a cwd hidden by its enclosing project",
      "project/hidden",
      "../../package",
      {
        "project/project.yaml": PROJECT_YAML,
        "project/.markspec.yaml": BASE_FILES[".markspec.yaml"] +
          "exclude: [hidden/]\n",
        "project/profiles/typed/markspec.yaml": PROFILE_YAML,
        "project/hidden/project.yaml": PROJECT_YAML,
      },
    ],
  ] as const
) {
  Deno.test(`insert: refuses a file delivered by ${scenario}`, async () => {
    const original = block("INNER-001", 1);
    const run = await markspecPersist(
      ["insert", "requirement", `${packagePath}/reference.md`, "--print"],
      {
        cwd,
        files: {
          ...enclosingFiles,
          [`${cwd}/.markspec.yaml`]: `profiles: [${packagePath}]\n`,
          "package/markspec.yaml": PROFILE_YAML +
            "  delivers:\n    - path: reference.md\n      corpus: true\n",
          "package/project.yaml": PROJECT_YAML,
          "package/.markspec.yaml": "profiles: [./own-profile]\n",
          "package/own-profile/markspec.yaml": PROFILE_YAML
            .replace("@velnora/phase5-typed", "@velnora/package-project")
            .replace("REQ-{n:04d}", "INNER-{n:03d}"),
          "package/reference.md": original,
        },
      },
    );
    try {
      assertEquals(
        await Deno.readTextFile(join(run.dir, "package/reference.md")),
        original,
      );
      assertEquals(run.code, 1, run.stderr);
      assertEquals(run.stdout, "");
      assertStringIncludes(
        run.stderr,
        "profile-delivered documents are read-only",
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

Deno.test("insert: a broken cwd profile does not block writing to a sibling project", async () => {
  const run = await markspecPersist(
    ["insert", "requirement", "../sibling/target.md"],
    {
      cwd: "broken",
      files: {
        "broken/project.yaml": PROJECT_YAML,
        "broken/.markspec.yaml": "profiles: [./missing-profile]\n",
        "sibling/project.yaml": PROJECT_YAML,
        "sibling/.markspec.yaml": BASE_FILES[".markspec.yaml"],
        "sibling/profiles/typed/markspec.yaml": PROFILE_YAML,
        "sibling/target.md": "# Target\n",
      },
    },
  );
  try {
    assertEquals(run.code, 0, run.stderr);
    assertStringIncludes(
      await Deno.readTextFile(join(run.dir, "sibling/target.md")),
      "- [REQ-0001]",
    );
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("insert: warns about a hidden project config unless quiet", async () => {
  for (const flags of [[], ["-q"]]) {
    const run = await markspecPersist(
      ["insert", ...flags, "requirement", "nested/target.md"],
      {
        files: {
          ...BASE_FILES,
          ".markspec.yaml": BASE_FILES[".markspec.yaml"] +
            "exclude: [nested/]\n",
          "nested/project.yaml": PROJECT_YAML,
          "nested/.markspec.yaml": "default-profile: false\n",
          "nested/target.md": "# Target\n",
        },
      },
    );
    try {
      assertEquals(run.code, 0, run.stderr);
      assertEquals(
        run.stderr.includes("the project config in nested/ is ignored"),
        flags.length === 0,
        run.stderr,
      );
      assertStringIncludes(
        await Deno.readTextFile(join(run.dir, "nested/target.md")),
        "- [REQ-0001]",
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  }
});
