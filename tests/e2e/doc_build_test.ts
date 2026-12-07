import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { extractText } from "unpdf";
import { markspec, markspecInDir, markspecPersist } from "./helpers.ts";

const PROJECT_YAML = `\
name: io.test.project
version: "1.0.0"
`;

const SIMPLE_DOC = `\
# Test Document

This is a simple test document with **bold** and *italic* text.

## Section Two

A second section with a list:

- Item one
- Item two
- Item three
`;

// `markspec doc build` works on Windows even when the source document
// lives on a different drive than the bundled markspec-typst package
// (e.g., installed CLI on C:, docs on D:) — see `stageTypstPackage` in
// cli/commands/doc.ts for the cross-drive staging behaviour.
Deno.test("doc build: produces PDF from Markdown", async () => {
  const { code, stderr } = await markspec(["doc", "build", "doc.md"], {
    files: {
      "project.yaml": PROJECT_YAML,
      "doc.md": SIMPLE_DOC,
    },
    permissions: ["--allow-env", "--allow-ffi"],
  });

  assertEquals(code, 0, `expected exit 0, stderr: ${stderr}`);
  assertStringIncludes(stderr, "wrote");
});

Deno.test("doc build: output file has PDF magic bytes", async () => {
  // Create a temp dir manually to inspect the output file
  const dir = await Deno.makeTempDir();
  try {
    await Deno.writeTextFile(`${dir}/project.yaml`, PROJECT_YAML);
    await Deno.writeTextFile(`${dir}/doc.md`, SIMPLE_DOC);

    const cmd = new Deno.Command("deno", {
      args: [
        "run",
        "--allow-read",
        "--allow-write",
        "--allow-env",
        "--allow-ffi",
        fromFileUrl(
          new URL("../../packages/markspec/main.ts", import.meta.url),
        ),
        "doc",
        "build",
        "doc.md",
      ],
      cwd: dir,
      stdout: "piped",
      stderr: "piped",
    });
    const result = await cmd.output();
    assertEquals(
      result.code,
      0,
      `exit ${result.code}: ${new TextDecoder().decode(result.stderr)}`,
    );

    // Check the output PDF exists and has valid header
    const pdf = await Deno.readFile(`${dir}/doc.pdf`);
    assert(
      pdf.length > 1000,
      `expected non-trivial PDF, got ${pdf.length} bytes`,
    );

    const header = new TextDecoder().decode(pdf.slice(0, 5));
    assertEquals(header, "%PDF-");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("doc build: --output flag writes to custom path", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.writeTextFile(`${dir}/project.yaml`, PROJECT_YAML);
    await Deno.writeTextFile(`${dir}/doc.md`, SIMPLE_DOC);

    const cmd = new Deno.Command("deno", {
      args: [
        "run",
        "--allow-read",
        "--allow-write",
        "--allow-env",
        "--allow-ffi",
        fromFileUrl(
          new URL("../../packages/markspec/main.ts", import.meta.url),
        ),
        "doc",
        "build",
        "--output",
        "custom-output.pdf",
        "doc.md",
      ],
      cwd: dir,
      stdout: "piped",
      stderr: "piped",
    });
    const result = await cmd.output();
    assertEquals(
      result.code,
      0,
      `exit ${result.code}: ${new TextDecoder().decode(result.stderr)}`,
    );

    const pdf = await Deno.readFile(`${dir}/custom-output.pdf`);
    const header = new TextDecoder().decode(pdf.slice(0, 5));
    assertEquals(header, "%PDF-");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("doc build <file>: a Satisfies target in another file reports no MSL-L006 (#950)", async () => {
  const { code, stderr } = await markspec(["doc", "build", "doc.md"], {
    files: {
      "project.yaml": PROJECT_YAML,
      ".markspec.yaml": "profiles:\n  - ./profiles/p\n",
      "profiles/p/markspec.yaml": `id: "@acme/doc-trace"
version: 0.1.0
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      traceability:
        Satisfies:
          target: [requirement]
          cardinality: 0..3
          required: false
`,
      "doc.md": `# Doc

- [REQ-0001] First

  The system shall respond.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: requirement
      Satisfies: REQ-0900
`,
      "other.md": `- [REQ-0900] Elsewhere

  The system shall exist.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
      Type: requirement
`,
    },
    permissions: ["--allow-env", "--allow-ffi"],
  });
  assertEquals(code, 0, stderr);
  assertEquals(stderr.includes("MSL-L006"), false, stderr);
});

const ENTRY_ID = "01HGW2Q8MNP3RSTVWXYZABCDEF";
const ENTRY_DOC = `# Command log

- [REQ-0001] Record commands

  The system shall record each command.

      Id: ${ENTRY_ID}
      Labels: authored-label
`;

const HIDE_ATTRIBUTES_CONFIG = `default-profile: false
default-attributes:
  Labels: inherited-label
render:
  hide-attributes: [Id]
`;

for (
  const [name, render, showId, showLabels] of [
    ["project settings hide Id", undefined, false, true],
    ["an empty list restores Id", "render:\n  hide-attributes: []", true, true],
    [
      "a replacement list hides authored and inherited labels",
      "render:\n  hide-attributes:\n    - Labels",
      true,
      false,
    ],
    ["an empty mapping keeps the project list", "render: {}", false, true],
  ] as const
) {
  Deno.test(`doc build: ${name}`, async () => {
    const markdown = render === undefined
      ? ENTRY_DOC
      : `---\n${render}\n---\n\n${ENTRY_DOC}`;
    const run = await markspecPersist(["doc", "build", "doc.md"], {
      files: {
        "project.yaml": PROJECT_YAML,
        ".markspec.yaml": HIDE_ATTRIBUTES_CONFIG,
        "doc.md": markdown,
      },
      permissions: ["--allow-env", "--allow-ffi"],
    });
    try {
      assertEquals(run.code, 0, run.stderr);
      const { text } = await extractText(
        await Deno.readFile(join(run.dir, "doc.pdf")),
        { mergePages: true },
      );
      assertStringIncludes(text, "REQ-0001");
      assertEquals(text.includes("render:"), false, text);
      assertEquals(text.includes("hide-attributes"), false, text);
      assertEquals(text.includes("Id:"), showId, text);
      assertEquals(text.includes(ENTRY_ID), showId, text);
      assertEquals(text.includes("authored-label"), showLabels, text);
      assertEquals(text.includes("inherited-label"), showLabels, text);
      assertEquals(text.includes("Labels:"), showLabels, text);
      assertEquals(await Deno.readTextFile(join(run.dir, "doc.md")), markdown);

      const check = await markspecInDir(run.dir, ["check"]);
      assertEquals(check.code, 0, check.stderr);
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

for (
  const [location, files, code] of [
    [
      "front matter",
      {
        ".markspec.yaml": HIDE_ATTRIBUTES_CONFIG,
        "doc.md": `---\nrender:\n  hide-attributes: Id\n---\n\n${ENTRY_DOC}`,
      },
      "MSL-D001",
    ],
    [
      ".markspec.yaml",
      {
        ".markspec.yaml": "render:\n  hide-attributes: Id\n",
        "doc.md": ENTRY_DOC,
      },
      "MARKSPEC-YAML-003",
    ],
  ] as const
) {
  Deno.test(`doc build: rejects invalid render settings in ${location}`, async () => {
    const run = await markspecPersist(["doc", "build", "doc.md"], {
      files: { "project.yaml": PROJECT_YAML, ...files },
      permissions: ["--allow-env", "--allow-ffi"],
    });
    try {
      assertEquals(run.code, 1, run.stderr);
      assertStringIncludes(run.stderr, `error[${code}]`);
      assertStringIncludes(run.stderr, "hide-attributes");
      await assertRejects(
        () => Deno.stat(join(run.dir, "doc.pdf")),
        Deno.errors.NotFound,
      );
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

Deno.test("check: reports invalid PDF attribute visibility settings", async () => {
  const project = await markspec(["check", "doc.md"], {
    "project.yaml": PROJECT_YAML,
    ".markspec.yaml": "render:\n  hide-attributes: Id\n",
    "doc.md": ENTRY_DOC,
  });
  assert(project.code !== 0);
  assertStringIncludes(project.stderr, "error[MARKSPEC-YAML-003]");
  assertStringIncludes(project.stderr, "hide-attributes");

  const document = await markspec(["check"], {
    "project.yaml": PROJECT_YAML,
    "doc.md": `---\nrender:\n  hide-attributes: Id\n---\n\n${ENTRY_DOC}`,
  });
  assert(document.code !== 0);
  assertStringIncludes(document.stderr, "error[MSL-D001]");
  assertStringIncludes(document.stderr, "hide-attributes");
});

Deno.test("doc build: uses the owning project's metadata and attribute visibility", async () => {
  const permissions = ["--allow-env", "--allow-ffi"];
  const run = await markspecPersist(["--version"], {
    files: {
      "project.yaml": "name: outer-project\nversion: 7.8.9\n",
      ".markspec.yaml": "render:\n  hide-attributes: [Labels]\n",
      "nested/project.yaml": "name: nested-project\nversion: 2.3.4\n",
      "nested/.markspec.yaml": HIDE_ATTRIBUTES_CONFIG,
      "nested/doc.md": ENTRY_DOC,
      "nested/invalid.md":
        `---\nrender:\n  hide-attributes: Id\n---\n\n${ENTRY_DOC}`,
    },
  });
  try {
    for (
      const [cwd, file] of [
        [run.dir, "nested/doc.md"],
        [join(run.dir, "nested"), "doc.md"],
      ]
    ) {
      const { code, stderr } = await markspecInDir(
        cwd,
        ["doc", "build", file],
        permissions,
      );
      assertEquals(code, 0, stderr);
      assertStringIncludes(stderr, `wrote ${file.replace(/\.md$/, ".pdf")}`);
      const pdf = join(run.dir, "nested", "doc.pdf");
      const { text } = await extractText(await Deno.readFile(pdf), {
        mergePages: true,
      });
      assertStringIncludes(text, "nested-project 2.3.4");
      assertStringIncludes(text, "authored-label");
      assertStringIncludes(text, "inherited-label");
      assertEquals(text.includes("outer-project"), false, text);
      assertEquals(text.includes(ENTRY_ID), false, text);
      await Deno.remove(pdf);
    }

    const { code, stderr } = await markspecInDir(
      run.dir,
      ["doc", "build", "./nested/invalid.md"],
      permissions,
    );
    assertEquals(code, 1, stderr);
    assertStringIncludes(stderr, "error[MSL-D001]: ./nested/invalid.md:");
    await assertRejects(
      () => Deno.stat(join(run.dir, "nested", "invalid.pdf")),
      Deno.errors.NotFound,
    );
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

for (
  const [scenario, outerFiles, version, showsEntryId] of [
    [".markspec.yaml-only project", {}, "0.0.0", false],
    [
      "project.yaml above a nested .markspec.yaml",
      { "project.yaml": "name: outer-project\nversion: 7.8.9\n" },
      "outer-project 7.8.9",
      true,
    ],
  ] as const
) {
  Deno.test(`doc build: uses the owning config with ${scenario}`, async () => {
    const run = await markspecPersist(["doc", "build", "nested/doc.md"], {
      files: {
        ...outerFiles,
        "nested/.markspec.yaml": HIDE_ATTRIBUTES_CONFIG,
        "nested/doc.md": ENTRY_DOC,
      },
      permissions: ["--allow-env", "--allow-ffi"],
    });
    try {
      assertEquals(run.code, 0, run.stderr);
      const { text } = await extractText(
        await Deno.readFile(join(run.dir, "nested", "doc.pdf")),
        { mergePages: true },
      );
      assertStringIncludes(text, version);
      assertStringIncludes(text, "authored-label");
      assertEquals(text.includes("inherited-label"), !showsEntryId, text);
      assertEquals(text.includes(ENTRY_ID), showsEntryId, text);
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

Deno.test("doc build: uses the cwd project's settings for an unowned document", async () => {
  const run = await markspecPersist(["doc", "build", "../../outside/doc.md"], {
    cwd: "project/subdir",
    files: {
      "project/project.yaml": "name: fallback-project\nversion: 7.8.9\n",
      "project/.markspec.yaml": HIDE_ATTRIBUTES_CONFIG,
      "outside/doc.md": ENTRY_DOC,
    },
    permissions: ["--allow-env", "--allow-ffi"],
  });
  try {
    assertEquals(run.code, 0, run.stderr);
    const { text } = await extractText(
      await Deno.readFile(join(run.dir, "outside", "doc.pdf")),
      { mergePages: true },
    );
    assertStringIncludes(text, "fallback-project 7.8.9");
    assertStringIncludes(text, "inherited-label");
    assertEquals(text.includes(ENTRY_ID), false, text);
  } finally {
    await Deno.remove(run.dir, { recursive: true });
  }
});

Deno.test("doc build: warns about a hidden project config unless quiet", async () => {
  const files = {
    "project.yaml": PROJECT_YAML,
    ".markspec.yaml": "exclude: [nested/]\n",
    "nested/project.yaml": PROJECT_YAML,
    "nested/doc.md": SIMPLE_DOC,
  };
  for (const flags of [[], ["-q"]]) {
    const { code, stderr } = await markspec(
      ["doc", "build", ...flags, "nested/doc.md"],
      { files, permissions: ["--allow-env", "--allow-ffi"] },
    );
    assertEquals(code, 0, stderr);
    assertEquals(
      stderr.includes("the project config in nested/ is ignored"),
      flags.length === 0,
      stderr,
    );
    assertStringIncludes(stderr, "wrote nested/doc.pdf");
  }
});
