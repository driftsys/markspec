/**
 * @module tests/e2e/lint_q500_test
 *
 * Blackbox E2E tests for the MSL-Q500 xref-glossary-undefined rule.
 * Runs the CLI binary against fixture files and asserts JSON output.
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { markspec } from "./helpers.ts";

const PROJECT_YAML = `name: test-project
version: 0.0.1
`;

// ---------------------------------------------------------------------------
// Q500: undefined PascalCase fires
// ---------------------------------------------------------------------------

Deno.test("Q500 e2e: undefined PascalCase fires", async () => {
  const { stdout } = await markspec(
    ["lint", "--format", "json", "requirements.md"],
    {
      files: {
        "project.yaml": PROJECT_YAML,
        "requirements.md": `- [STK_BRK_0001] Emergency response

  The BrakeController shall apply pressure within 200 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: Requirement
`,
      },
    },
  );
  const parsed = JSON.parse(stdout) as {
    diagnostics: Array<{ code: string; message: string }>;
  };
  const q500 = parsed.diagnostics.find((d) => d.code === "MSL-Q500");
  assertEquals(q500 !== undefined, true);
  assertStringIncludes(q500!.message, "BrakeController");
});

// ---------------------------------------------------------------------------
// Q500: silent when DefinitionList defines it
// ---------------------------------------------------------------------------

Deno.test("Q500 e2e: silent when DefinitionList defines it", async () => {
  const { stdout } = await markspec(
    ["lint", "--format", "json", "requirements.md"],
    {
      files: {
        "project.yaml": PROJECT_YAML,
        "requirements.md": `- [STK_BRK_0001] Emergency response

  Brake Controller
  : the ECU responsible for brake actuation

  The Brake Controller shall apply pressure.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: Requirement
`,
      },
    },
  );
  const parsed = JSON.parse(stdout) as { diagnostics: Array<{ code: string }> };
  const q500s = parsed.diagnostics.filter((d) => d.code === "MSL-Q500");
  assertEquals(q500s.length, 0);
});

// ---------------------------------------------------------------------------
// Q500: exit code is 2 for warnings (without --strict)
// ---------------------------------------------------------------------------

Deno.test("Q500 e2e: exit code is 2 for warnings without --strict", async () => {
  const { code } = await markspec(
    ["lint", "--format", "json", "requirements.md"],
    {
      files: {
        "project.yaml": PROJECT_YAML,
        "requirements.md": `- [STK_BRK_0001] Emergency response

  The BrakeController shall apply pressure within 200 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: Requirement
`,
      },
    },
  );
  // Exit 2 = warnings present (no --strict, so not promoted to errors)
  assertEquals(code, 2);
});

// ---------------------------------------------------------------------------
// Q500: --strict promotes to error → exit code 1
// ---------------------------------------------------------------------------

Deno.test("Q500 e2e: --strict promotes warning to error → exit 1", async () => {
  const { code } = await markspec(
    ["lint", "--format", "json", "--strict", "requirements.md"],
    {
      files: {
        "project.yaml": PROJECT_YAML,
        "requirements.md": `- [STK_BRK_0001] Emergency response

  The BrakeController shall apply pressure within 200 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: Requirement
`,
      },
    },
  );
  // Exit 1 = errors present (promoted by --strict)
  assertEquals(code, 1);
});

// ---------------------------------------------------------------------------
// Q500: project glossary files (#1137)
// ---------------------------------------------------------------------------

const GLOSSARY_REQUIREMENT = `- [STK_BRK_0001] Emergency response

  The BrakeController shall apply pressure within 200 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: Requirement
`;

const GLOSSARY_BODY = `# Glossary

### BrakeController

The ECU that actuates the brakes.
`;

/** The MSL-Q500 diagnostics of a `--format json` lint run. */
function q500Diagnostics(stdout: string): Array<{ message: string }> {
  const parsed = JSON.parse(stdout) as {
    diagnostics: Array<{ code: string; message: string }>;
  };
  return parsed.diagnostics.filter((d) => d.code === "MSL-Q500");
}

Deno.test("Q500 e2e: silent when glossary.md defines the term (bare lint)", async () => {
  const { stdout } = await markspec(["lint", "--format", "json"], {
    files: {
      "project.yaml": PROJECT_YAML,
      "requirements.md": GLOSSARY_REQUIREMENT,
      "glossary.md": GLOSSARY_BODY,
    },
  });
  assertEquals(q500Diagnostics(stdout), []);
});

Deno.test("Q500 e2e: silent when a markspec:glossary file defines the term", async () => {
  const { stdout } = await markspec(["lint", "--format", "json"], {
    files: {
      "project.yaml": PROJECT_YAML,
      "requirements.md": GLOSSARY_REQUIREMENT,
      "terms.md": `<!-- markspec:glossary -->\n\n${GLOSSARY_BODY}`,
    },
  });
  assertEquals(q500Diagnostics(stdout), []);
});

Deno.test("Q500 e2e: explicit files use a glossary only when it is named", async () => {
  const files = {
    "project.yaml": PROJECT_YAML,
    "requirements.md": GLOSSARY_REQUIREMENT,
    "glossary.md": GLOSSARY_BODY,
  };
  const named = await markspec(
    ["lint", "--format", "json", "requirements.md", "glossary.md"],
    { files },
  );
  assertEquals(q500Diagnostics(named.stdout), []);
  // Explicit arguments are the exact scope: an unnamed glossary is not read.
  const unnamed = await markspec(
    ["lint", "--format", "json", "requirements.md"],
    { files },
  );
  const q500 = q500Diagnostics(unnamed.stdout);
  assertEquals(q500.length, 1);
  assertStringIncludes(q500[0].message, "BrakeController");
});

Deno.test("Q500 e2e: a Markdown file that is not a glossary does not define terms", async () => {
  // Same H3 shape as a glossary, but the file has neither the `glossary.md`
  // name nor a `markspec:glossary` directive.
  const { stdout } = await markspec(["lint", "--format", "json"], {
    files: {
      "project.yaml": PROJECT_YAML,
      "requirements.md": GLOSSARY_REQUIREMENT,
      "notes.md": GLOSSARY_BODY,
    },
  });
  const q500 = q500Diagnostics(stdout);
  assertEquals(q500.length, 1);
  assertStringIncludes(q500[0].message, "BrakeController");
});

/** The MSL-Q500 lines of a text-format `check` run. */
function q500Lines(stderr: string): string[] {
  return stderr.split("\n").filter((line) => line.includes("MSL-Q500"));
}

Deno.test("Q500 e2e: bare check uses the project glossary", async () => {
  const run = (extra: Record<string, string>) =>
    markspec(["check"], {
      files: {
        "project.yaml": PROJECT_YAML,
        "requirements.md": GLOSSARY_REQUIREMENT,
        ...extra,
      },
    });
  // Control: with no glossary, and with a non-glossary file of the same
  // shape, the term is reported.
  for (
    const extra of [{}, { "notes.md": GLOSSARY_BODY }] as Record<
      string,
      string
    >[]
  ) {
    const { stderr } = await run(extra);
    const lines = q500Lines(stderr);
    assertEquals(lines.length, 1, stderr);
    assertStringIncludes(lines[0], "BrakeController");
  }
  // A glossary, by filename or by directive, silences it.
  for (
    const extra of [
      { "glossary.md": GLOSSARY_BODY },
      { "terms.md": `<!-- markspec:glossary -->\n\n${GLOSSARY_BODY}` },
    ] as Record<string, string>[]
  ) {
    const { stderr } = await run(extra);
    assertEquals(q500Lines(stderr), [], stderr);
  }
});

// ---------------------------------------------------------------------------
// Q500: glossary files delivered by a profile (#1156)
// ---------------------------------------------------------------------------

/** A project whose profile delivers `path` (next to its manifest). */
function deliveredFixture(
  path: string,
  content: string,
  corpus: boolean,
  /** More `corpus: true` files, by path. */
  more: Record<string, string> = {},
): Record<string, string> {
  return {
    "project.yaml": PROJECT_YAML,
    ".markspec.yaml": "profiles:\n  - ./profile\nexclude:\n  - profile/\n",
    "profile/markspec.yaml": `id: shared-terms
version: 1.2.0
markspec-schema: "1"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ_{n:04d}"
  delivers:
    - path: ${path}
      corpus: ${corpus}
${
      Object.keys(more).map((p) => `    - path: ${p}\n      corpus: true\n`)
        .join("")
    }`,
    [`profile/${path}`]: content,
    ...Object.fromEntries(
      Object.entries(more).map(([p, text]) => [`profile/${p}`, text]),
    ),
    "requirements.md": `- [REQ_0001] Emergency response

  The BrakeController shall apply pressure within 200 ms.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: requirement
`,
  };
}

const DIRECTIVE_GLOSSARY = `<!-- markspec:glossary -->\n\n${GLOSSARY_BODY}`;

for (
  const [label, path, content, corpus, silent] of [
    ["a corpus glossary.md", "ref/glossary.md", GLOSSARY_BODY, true, true],
    ["a corpus directive file", "ref/t.md", DIRECTIVE_GLOSSARY, true, true],
    ["a docs-only glossary.md", "ref/glossary.md", GLOSSARY_BODY, false, false],
    ["a corpus file of no listing", "ref/t.md", GLOSSARY_BODY, true, false],
  ] as [string, string, string, boolean, boolean][]
) {
  Deno.test(
    `Q500 e2e: delivered glossary: ${label} ${
      silent ? "defines" : "does not define"
    } terms`,
    async () => {
      const files = deliveredFixture(path, content, corpus);
      const expected = silent ? 0 : 1;
      const bare = await markspec(["lint", "--format", "json"], { files });
      assertEquals(q500Diagnostics(bare.stdout).length, expected, bare.stdout);
      // The profile applies to explicit files too, and so does its glossary.
      const explicit = await markspec(
        ["lint", "--format", "json", "requirements.md"],
        { files },
      );
      assertEquals(q500Diagnostics(explicit.stdout).length, expected);
      const check = await markspec(["check"], { files });
      assertEquals(q500Lines(check.stderr).length, expected, check.stderr);
      // The fixture glossary has no H2 group. Listing checks other than
      // MSL-L042 belong to the profile author and never fail the consumer.
      assertEquals(check.code, silent ? 0 : 2, check.stderr);
    },
  );
}

Deno.test("Q500 e2e: project and delivered glossaries apply together", async () => {
  const files = deliveredFixture("ref/glossary.md", GLOSSARY_BODY, true, {
    "ref/more.md": DIRECTIVE_GLOSSARY.replace("BrakeController", "PumpDriver"),
  });
  files["glossary.md"] = `# Glossary

## C

### ClutchDriver

The clutch actuator.
`;
  files["requirements.md"] = files["requirements.md"].replace(
    "The BrakeController shall",
    "The BrakeController drives a PumpDriver with a ClutchDriver near a ValveMotor and shall",
  );
  // Only the term that no glossary defines is reported.
  const lint = await markspec(["lint", "--format", "json"], { files });
  const q500 = q500Diagnostics(lint.stdout);
  assertEquals(q500.length, 1, lint.stdout);
  assertStringIncludes(q500[0].message, "'ValveMotor'");
  const check = await markspec(["check"], { files });
  const lines = q500Lines(check.stderr);
  assertEquals(lines.length, 1, check.stderr);
  assertStringIncludes(lines[0], "'ValveMotor'");
});

Deno.test("Q500 e2e: a delivered glossary applies only to its own project", async () => {
  const files = deliveredFixture("ref/glossary.md", GLOSSARY_BODY, true);
  files["other/project.yaml"] = PROJECT_YAML;
  files["other/requirements.md"] = GLOSSARY_REQUIREMENT;
  const { stdout } = await markspec(["lint", "--format", "json"], { files });
  assertEquals(q500Diagnostics(stdout).length, 1, stdout);
});

/** An entry block with display ID `id`. */
const deliveredEntry = (id: string, ulid: string) => `
- [${id}] Delivered entry

  The system shall report its state within 10 ms.

      Id: ${ulid}
      Type: requirement
`;

for (
  const [path, glossary] of [
    ["ref/glossary.md", GLOSSARY_BODY],
    ["ref/terms.md", DIRECTIVE_GLOSSARY],
  ]
) {
  Deno.test(`check e2e: an entry in the delivered ${path} is an MSL-L042 warning`, async () => {
    // The second corpus file is not a glossary: its entry is correct.
    const files = deliveredFixture(
      path,
      glossary + deliveredEntry("REQ_0900", "01ARZ3NDEKTSV4RRFFQ69G5FAV"),
      true,
      {
        "ref/platform.md": deliveredEntry(
          "REQ_0901",
          "01ARZ3NDEKTSV4RRFFQ69G5FB0",
        ),
      },
    );
    for (const args of [["check"], ["check", "--strict"]]) {
      const { code, stderr } = await markspec(args, { files });
      const lines = stderr.split("\n").filter((l) => l.includes("MSL-L042"));
      assertEquals(lines.length, 1, stderr);
      assertStringIncludes(lines[0], "[REQ_0900]");
      // The consumer cannot fix the file: a warning, also under --strict.
      // The message shows the path in the profile, not the cache path.
      assertStringIncludes(lines[0], "warning");
      assertStringIncludes(
        lines[0],
        `delivered by shared-terms@1.2.0: ${path}:`,
      );
      assertEquals(code, 2, stderr);
    }
    const json = await markspec(["check", "--format", "json"], { files });
    const found = (JSON.parse(json.stdout) as Array<
      { code: string; severity: string }
    >).filter((d) => d.code === "MSL-L042");
    assertEquals(found.map((d) => d.severity), ["warning"]);
    // A file-local check does not load the delivered files.
    const local = await markspec(["check", "requirements.md"], { files });
    assertEquals(local.stderr.includes("MSL-L042"), false, local.stderr);
  });
}

Deno.test("profile show e2e: only a corpus glossary is listed as a glossary", async () => {
  const show = async (
    path: string,
    content: string,
    corpus: boolean,
  ): Promise<string> => {
    const { stdout } = await markspec(["profile", "show"], {
      files: deliveredFixture(path, content, corpus),
    });
    return stdout.split("\n").find((l) => l.includes(`- ${path}`)) ?? stdout;
  };
  const entry = deliveredEntry("REQ_0900", "01ARZ3NDEKTSV4RRFFQ69G5FAV");
  for (
    const [path, content, corpus, expected] of [
      ["ref/glossary.md", GLOSSARY_BODY, true, "corpus   glossary   ["],
      ["ref/t.md", DIRECTIVE_GLOSSARY, true, "corpus   glossary   ["],
      ["ref/glossary.md", GLOSSARY_BODY + entry, true, "glossary, 1 entries"],
      ["ref/t.md", GLOSSARY_BODY, true, "corpus   0 entries"],
      ["ref/glossary.md", GLOSSARY_BODY, false, "   doc"],
    ] as [string, string, boolean, string][]
  ) {
    assertStringIncludes(await show(path, content, corpus), expected);
  }
});

// ---------------------------------------------------------------------------
// Q500: the profile capitalized-allow lexicon silences the rule (#1175)
// ---------------------------------------------------------------------------

/** A project whose local profile `capitalized-allow` list is `[allowed]`. */
function allowProject(allowed: string): Record<string, string> {
  return {
    "project.yaml": PROJECT_YAML,
    ".markspec.yaml": "profiles:\n  - ./profiles/p\n",
    "profiles/p/markspec.yaml": `id: "@acme/allow"
version: 0.1.0
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:03d}"
  prose:
    lexicons:
      capitalized-allow: [${allowed}]
`,
    "req.md": `- [REQ-001] Image start

  On Monday, the head unit shall start the Android image within 2 s.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`,
  };
}

function q500Messages(stdout: string): string[] {
  const parsed = JSON.parse(stdout) as {
    diagnostics: Array<{ code: string; message: string }>;
  };
  return parsed.diagnostics.filter((d) => d.code === "MSL-Q500").map((d) =>
    d.message
  );
}

Deno.test("Q500 e2e: lint reports a word the profile does not allow (#1175)", async () => {
  const { stdout, stderr } = await markspec(
    ["lint", "--format", "json", "req.md"],
    { files: allowProject("Appendix") },
  );
  const messages = q500Messages(stdout);
  assertEquals(messages.length, 1, stderr);
  assertStringIncludes(messages[0], "'Android'");
});

Deno.test("Q500 e2e: lint is silent for a word the profile allows (#1175)", async () => {
  const { stdout, stderr } = await markspec(
    ["lint", "--format", "json", "req.md"],
    { files: allowProject("Appendix, Android") },
  );
  // Android comes from the profile list, Monday from the core baseline.
  assertEquals(q500Messages(stdout), [], stderr);
});

Deno.test("Q500 e2e: check is silent for a word the profile allows (#1175)", async () => {
  const { stdout, stderr } = await markspec(
    ["check", "--format", "json"],
    { files: allowProject("Android") },
  );
  assertEquals(stdout.includes("MSL-Q500"), false, stdout + stderr);
});

Deno.test("Q500 e2e: check reports a word the profile does not allow (#1175)", async () => {
  const { stdout, stderr } = await markspec(
    ["check", "--format", "json"],
    { files: allowProject("Appendix") },
  );
  assertStringIncludes(stdout + stderr, "'Android'");
});
