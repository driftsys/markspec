import {
  assertEquals,
  assertNotMatch,
  assertStringIncludes,
} from "@std/assert";
import { join, relative, resolve } from "@std/path";
import { renderTypst } from "./mod.ts";
import {
  compile,
  type CompileResult,
  parse,
  type ProjectConfig,
} from "../core/mod.ts";

/** Minimal compiled result for testing. */
function emptyCompileResult(): CompileResult {
  return {
    entries: new Map(),
    links: [],
    forward: new Map(),
    reverse: new Map(),
    documents: new Map(),
    diagnostics: [],
    defaultDiagnostics: [],
    typeRegistry: { bindings: new Map(), typedefs: new Map() },
  };
}

/** Minimal project config for testing. */
function testConfig(): ProjectConfig {
  return {
    name: "io.test.project",
    version: "1.0.0",
    dependencies: [],
    references: [],
  };
}

Deno.test("renderTypst: generates valid Typst source", () => {
  const typst = renderTypst("# Hello World\n\nSome content.", {
    compiled: emptyCompileResult(),
    config: testConfig(),
    typstPackagePath: "/tmp/markspec-typst",
  });

  assertStringIncludes(typst, '#import "lib.typ": markspec-doc');
  assertStringIncludes(typst, '#import "vendor/cmarker/lib.typ": render');
  assertStringIncludes(typst, 'project: "io.test.project"');
  assertStringIncludes(typst, 'version: "1.0.0"');
  assertStringIncludes(typst, "# Hello World");
});

const SOURCE_FILE = "docs/requirements.md";
const REQUIREMENT = `- [STK_0001] Requirement

      Rationale: Authored rationale
      Status: draft
      Labels: authored
`;

function renderWithCompiledDefaults(file: string, markdown: string): string {
  const [entry] = parse(markdown, { file });
  return renderTypst(REQUIREMENT, {
    compiled: {
      ...emptyCompileResult(),
      entries: new Map([[entry.displayId, {
        ...entry,
        rawAttributes: [
          ...entry.rawAttributes,
          { key: "Priority", value: "1" },
          { key: "Labels", value: "document" },
        ],
        inheritedAttributes: [
          {
            key: "Priority",
            values: ["1"],
            source: { kind: "config", file: ".markspec.yaml" },
          },
          {
            key: "Labels",
            values: ["document"],
            source: { kind: "front-matter", file: SOURCE_FILE },
          },
        ],
      }]]),
    },
    config: testConfig(),
    typstPackagePath: "/tmp/markspec-typst",
    sourceFilePath: resolve(SOURCE_FILE),
  });
}

Deno.test("renderTypst: adds inherited Priority and Labels with their sources", () => {
  const typst = renderWithCompiledDefaults(SOURCE_FILE, REQUIREMENT);

  assertEquals(
    typst.match(/^ {2}attrs: (.*),$/m)?.[1],
    '(("Rationale", "Authored rationale", none), ("Status", "draft", none), ' +
      '("Priority", "1", "inherited from .markspec.yaml"), ' +
      '("Labels", "document", "inherited from docs/requirements.md"),)',
  );
  assertEquals(
    typst.match(/^ {2}labels: (.*),$/m)?.[1],
    '(("authored", false), ("document", true),)',
  );
});

Deno.test("renderTypst: looks up a file compiled from a relative path", async () => {
  const directory = await Deno.makeTempDir({ dir: Deno.cwd() });
  try {
    const sourceFilePath = join(directory, "requirements.md");
    const relativePath = relative(Deno.cwd(), sourceFilePath);
    const markdown = `---
labels: [document]
---

- [STK_0001] Requirement

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
    await Deno.writeTextFile(sourceFilePath, markdown);
    const compiled = await compile([relativePath], {
      readFile: Deno.readTextFile,
      defaults: { projectRoot: directory, sourceDirectory: Deno.cwd() },
      projectWide: false,
    });
    assertEquals(
      compiled.entries.values().next().value?.location.file,
      relativePath,
    );

    const typst = renderTypst(markdown, {
      compiled,
      config: testConfig(),
      typstPackagePath: "/tmp/markspec-typst",
      sourceFilePath,
    });

    assertStringIncludes(
      typst,
      '("Labels", "document", "inherited from requirements.md")',
    );
    assertNotMatch(typst, /labels: \[document\]/);
  } finally {
    await Deno.remove(directory, { recursive: true });
  }
});

Deno.test("renderTypst: keeps authored attributes when only another file matches", () => {
  const typst = renderWithCompiledDefaults("docs/other.md", REQUIREMENT);

  assertStringIncludes(typst, '("Rationale", "Authored rationale"');
  assertNotMatch(typst, /inherited from/);
});

Deno.test("renderTypst: ignores a compiled entry with a different display ID on the same line", () => {
  const typst = renderWithCompiledDefaults(
    SOURCE_FILE,
    REQUIREMENT.replace("STK_0001", "STK_0002"),
  );

  assertStringIncludes(typst, '("Rationale", "Authored rationale"');
  assertNotMatch(typst, /inherited from/);
});
