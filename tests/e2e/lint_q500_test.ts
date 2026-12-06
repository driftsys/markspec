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
