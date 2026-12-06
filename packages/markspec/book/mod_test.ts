import {
  assertEquals,
  assertStrictEquals,
  assertStringIncludes,
} from "@std/assert";
import { ulid } from "@std/ulid";
import { compile, parse } from "../core/mod.ts";
import {
  buildBook,
  detectSlugCollisions,
  effectiveEntryLookup,
  slugForChapterPath,
} from "./mod.ts";
import { parseSummary } from "./summary/mod.ts";

Deno.test("buildBook: matches a chapter with a './' prefix to its compiled entries", async () => {
  const file = "docs/requirements.md";
  const chapterPath = `./${file}`;
  const markdown = `- [STK_SYS_0001] Requirement

  The system shall record each command.

      Id: ${ulid()}
`;
  const compiled = await compile([file], {
    readFile: () => Promise.resolve(markdown),
    defaults: {
      project: {
        file: ".markspec.yaml",
        values: new Map([["Rationale", "Project rationale"]]),
      },
    },
  });
  const { chapters } = buildBook(
    parseSummary(`# Summary\n\n- [Requirements](${chapterPath})\n`),
    {
      files: new Map([[chapterPath, markdown]]),
      compiled,
      config: {
        name: "io.test.book",
        version: "1.0.0",
        dependencies: [],
        references: [],
      },
    },
  );
  assertEquals(chapters.length, 1);
  assertStringIncludes(
    chapters[0].html,
    '<span class="inherited">Rationale: <code>Project rationale</code>' +
      " (inherited from .markspec.yaml)</span>",
  );
});

Deno.test("book effectiveEntryLookup: matches the display ID at the parsed line", () => {
  const markdown = "- [STK_0001] Requirement\n\n  Requirement body.\n";
  const [compiled] = parse(markdown);
  const [matching] = parse(markdown);
  const [differentId] = parse(markdown.replace("STK_0001", "STK_0002"));
  const [differentLine] = parse(`\n${markdown}`);
  const lookup = effectiveEntryLookup([compiled]);

  assertStrictEquals(lookup(matching), compiled);
  assertStrictEquals(lookup(differentId), undefined);
  assertStrictEquals(lookup(differentLine), undefined);
});

Deno.test("slugForChapterPath: strips .md extension", () => {
  assertEquals(slugForChapterPath("index.md"), "index");
});

Deno.test("slugForChapterPath: flattens nested directory separators to hyphens", () => {
  assertEquals(
    slugForChapterPath("recipes/shipping-a-reference-architecture.md"),
    "recipes-shipping-a-reference-architecture",
  );
});

Deno.test("slugForChapterPath: normalizes a redundant './' prefix before slugifying", () => {
  assertEquals(slugForChapterPath("./index.md"), "index");
});

Deno.test("detectSlugCollisions: none when every chapter maps to a distinct slug", () => {
  assertEquals(
    detectSlugCollisions(["index.md", "recipes/deploy.md", "specs.md"]),
    [],
  );
});

Deno.test("detectSlugCollisions: flags two distinct source paths that flatten to one slug", () => {
  // The canonical #778 case: a nested path and a hyphenated top-level path
  // both slugify to "recipes-deploy" and would clobber each other on write.
  assertEquals(
    detectSlugCollisions(["recipes/deploy.md", "recipes-deploy.md"]),
    [{
      slug: "recipes-deploy",
      paths: ["recipes/deploy.md", "recipes-deploy.md"],
    }],
  );
});

Deno.test("detectSlugCollisions: reports colliding paths in the given order", () => {
  const [collision] = detectSlugCollisions([
    "recipes-deploy.md",
    "recipes/deploy.md",
  ]);
  assertEquals(collision.paths, ["recipes-deploy.md", "recipes/deploy.md"]);
});

Deno.test("detectSlugCollisions: a redundant './' spelling of the same file is not a collision", () => {
  // "./index.md" and "index.md" name the SAME file (both normalize to
  // "index.md"); reading it under two SUMMARY spellings must not be flagged
  // as two chapters clobbering each other.
  assertEquals(detectSlugCollisions(["./index.md", "index.md"]), []);
});

Deno.test("detectSlugCollisions: groups three-way collisions into a single entry", () => {
  assertEquals(
    detectSlugCollisions(["a/b.md", "a-b.md", "specs.md"]).map((c) => c.slug),
    ["a-b"],
  );
  const [collision] = detectSlugCollisions(["a/b.md", "a-b.md", "specs.md"]);
  assertEquals(collision.paths, ["a/b.md", "a-b.md"]);
});
