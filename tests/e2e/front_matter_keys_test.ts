import { assertEquals, assertMatch, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { markspec, markspecInDir, markspecPersist } from "./helpers.ts";

const project = "name: front-matter\nversion: 1.0.0\n";
const block = "---\nlayout: 1.10\n---\n\n";

const sources = {
  allowed: { ".markspec.yaml": "frontMatter: {allowedKeys: [layout]}\n" },
  profile: {
    ".markspec.yaml": "profiles: [./profiles/child]\n",
    "profiles/child/markspec.yaml": "id: child\nversion: 1.0.0\n" +
      "markspec-schema: '1'\nextends: ../parent\n" +
      "profile:\n  documents:\n    frontMatter:\n" +
      "      - {name: permalink, type: text, required: true}\n",
    "profiles/parent/markspec.yaml": "id: parent\nversion: 1.0.0\n" +
      "markspec-schema: '1'\nprofile:\n  documents:\n    frontMatter:\n" +
      "      - {name: layout, type: text}\n",
  },
};

for (const [source, files] of Object.entries(sources)) {
  Deno.test(`front matter: explicit and project-wide check accept the ${source} key`, async () => {
    const run = await markspecPersist(["check", "doc.md"], {
      "project.yaml": project,
      "doc.md": block + "# Document\n",
      ...files,
    });
    try {
      assertEquals(run.stderr.includes("MSL-D001"), false, run.stderr);
      assertEquals(run.code, 0, run.stderr);
      const check = await markspecInDir(run.dir, ["check"]);
      assertEquals(check.stderr.includes("MSL-D001"), false, check.stderr);
      assertEquals(check.stderr.includes("MSL-F010"), false, check.stderr);
      assertEquals(check.code, 0, check.stderr);
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });

  Deno.test(`front matter: fmt preserves the ${source} key's original bytes`, async () => {
    const run = await markspecPersist(["fmt", "doc.md"], {
      "project.yaml": project,
      "doc.md": block + "# Document",
      ...files,
    });
    try {
      assertEquals(run.stderr.includes("MSL-D001"), false, run.stderr);
      assertEquals(run.code, 0, run.stderr);
      const path = join(run.dir, "doc.md");
      assertEquals(await Deno.readTextFile(path), block + "# Document\n");
      const second = await markspecInDir(run.dir, ["fmt"]);
      assertEquals(second.stderr.includes("MSL-D001"), false, second.stderr);
      assertEquals(second.code, 0, second.stderr);
      assertEquals(await Deno.readTextFile(path), block + "# Document\n");
      const drift = await markspecInDir(run.dir, ["fmt", "--check"]);
      assertEquals(drift.code, 0, drift.stderr);
    } finally {
      await Deno.remove(run.dir, { recursive: true });
    }
  });
}

Deno.test("front matter: check rejects an undeclared key alongside an allowed key", async () => {
  const run = await markspec(["check", "doc.md"], {
    "project.yaml": project,
    ...sources.allowed,
    "doc.md": "---\nlayout: page\nunknown: true\n---\n\n# Document\n",
  });
  assertEquals(run.code, 1, run.stderr);
  assertStringIncludes(run.stderr, "MSL-D001");
  assertStringIncludes(run.stderr, "unknown front matter key 'unknown'");
  assertEquals(run.stderr.includes("unknown front matter key 'layout'"), false);
});

Deno.test("front matter: a nested project has its own allowed keys", async () => {
  const run = await markspec(["check"], {
    "project.yaml": project,
    ...sources.allowed,
    "parent.md": block + "# Document\n",
    "nested/project.yaml": "name: nested\nversion: 1.0.0\n",
    "nested/.markspec.yaml": "frontMatter: {allowedKeys: [permalink]}\n",
    "nested/child.md": block + "# Document\n",
    "nested/accepted.md": "---\npermalink: /child\n---\n\n# Document\n",
  });
  assertEquals(run.code, 1, run.stderr);
  assertEquals(run.stderr.match(/MSL-D001/g)?.length, 1, run.stderr);
  assertStringIncludes(run.stderr, join("nested", "child.md"));
  assertStringIncludes(run.stderr, "unknown front matter key 'layout'");
});

const nestedFiles = {
  "project.yaml": project,
  ...sources.allowed,
  "parent.md": block + "# Document\n",
  "nested/project.yaml": "name: child\nversion: 1.0.0\n",
  "nested/.markspec.yaml": "profiles: [./profile]\n",
  "nested/profile/markspec.yaml":
    "id: child\nversion: 1.0.0\nmarkspec-schema: '1'\nprofile:\n" +
    "  documents:\n    frontMatter: [{name: permalink, type: text}]\n",
  "nested/child.md": "---\npermalink: /child\n---\n\n# Child\n",
};

Deno.test("front matter: compile uses each explicit file's project keys without pooling them", async () => {
  const run = await markspec(
    ["compile", "parent.md", "nested/child.md", "nested/rejected.md"],
    { ...nestedFiles, "nested/rejected.md": block + "# Rejected\n" },
  );
  assertEquals(run.code, 0, run.stderr);
  assertEquals(run.stderr.match(/MSL-D001/g)?.length, 1, run.stderr);
  assertMatch(
    run.stderr,
    /nested[/\\]rejected\.md.*unknown front matter key 'layout'/,
  );
});

Deno.test("front matter: fmt uses each explicit file's project keys", async () => {
  const run = await markspec(
    ["fmt", "parent.md", "nested/child.md"],
    nestedFiles,
  );
  assertEquals(run.code, 0, run.stderr);
  assertEquals(run.stderr.includes("MSL-D001"), false, run.stderr);
});

Deno.test("front matter: compile uses only allowed keys when an explicit file's other project has an invalid profile", async () => {
  const run = await markspec(["compile", "nested/child.md"], {
    ...nestedFiles,
    "nested/.markspec.yaml": nestedFiles["nested/.markspec.yaml"] +
      "frontMatter: {allowedKeys: [layout]}\n",
    "nested/profile/markspec.yaml":
      nestedFiles["nested/profile/markspec.yaml"] +
      "  attributes: [{name: Id, type: text}]\n",
    "nested/child.md": "---\nlayout: page\npermalink: /child\n---\n\n# Child\n",
  });
  assertEquals(run.code, 0, run.stderr);
  assertMatch(
    run.stderr.trim(),
    /^error\[MSL-D001\]: [^\n]*unknown front matter key 'permalink'[^\n]*$/,
  );
});

Deno.test("front matter: compile keeps allowed keys when another project's profile loader throws", async () => {
  // The CLI helper withholds environment access, which npm cache lookup needs.
  const run = await markspec(["compile", "nested/child.md"], {
    "project.yaml": project,
    "nested/project.yaml": nestedFiles["nested/project.yaml"],
    "nested/.markspec.yaml": "profiles: ['npm:@example/profile@1.0.0']\n" +
      "frontMatter: {allowedKeys: [layout]}\n",
    "nested/child.md": block + "# Child\n",
  });
  assertEquals(run.code, 0, run.stderr);
  assertEquals(run.stderr, "");
});

const bothKeys = "---\nlayout: 1.10\npermalink: /reference\n---\n\n";
const deliveredFiles = {
  "project.yaml": project,
  ".markspec.yaml": "profiles: [./profile]\nexclude: [profile/]\n" +
    "frontMatter: {allowedKeys: [layout]}\n",
  "doc.md": bothKeys + "# Document\n",
  "profile/markspec.yaml":
    "id: local\nversion: 1.0.0\nmarkspec-schema: '1'\nprofile:\n" +
    "  documents:\n    frontMatter: [{name: permalink, type: text}]\n" +
    "  delivers: [{path: corpus.md, corpus: true}]\n",
  "profile/corpus.md": bothKeys + "# Reference\n",
};

for (const args of [["check"], ["compile", "doc.md"], ["lint", "doc.md"]]) {
  Deno.test(`front matter: ${args[0]} accepts project and profile keys in local and delivered documents`, async () => {
    const run = await markspec(args, deliveredFiles);
    assertEquals(run.code, 0, run.stderr);
    assertEquals(run.stderr.includes("MSL-D001"), false, run.stderr);
  });
}
