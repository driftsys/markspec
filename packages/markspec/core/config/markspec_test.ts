/**
 * @module core/config/markspec_test
 *
 * Unit tests for .markspec.yaml loading.
 */

import { assertEquals, assertExists, assertStringIncludes } from "@std/assert";
import { join, resolve } from "@std/path";
import {
  addProfileSpecifier,
  DEFAULT_TOOL_CONFIG,
  discoverMarkspecRoot,
  effectiveFrontMatterKeys,
  loadToolConfig,
  MARKSPEC_YAML_FILENAME,
  parseMarkspecYaml,
  readMarkspecYaml,
} from "./markspec.ts";

function mockReadFile(map: Record<string, string>) {
  return (path: string): Promise<string | undefined> =>
    Promise.resolve(map[path]);
}

Deno.test("readMarkspecYaml: returns null when file absent", async () => {
  const result = await readMarkspecYaml(
    "/project",
    mockReadFile({}),
  );
  assertEquals(result, null);
});

Deno.test("readMarkspecYaml: returns contents when file present", async () => {
  const project = resolve("/project");
  const result = await readMarkspecYaml(
    project,
    mockReadFile({
      [join(project, MARKSPEC_YAML_FILENAME)]: "profiles: []\n",
    }),
  );
  assertEquals(result, "profiles: []\n");
});

Deno.test("parseMarkspecYaml: empty file produces empty config", () => {
  const result = parseMarkspecYaml("", "/project/.markspec.yaml");
  assertEquals(result.diagnostics, []);
  assertEquals(result.config?.profiles, []);
  assertEquals(result.config?.defaultAttributes, new Map());
});

Deno.test("parseMarkspecYaml: preserves the shape of default attribute values", () => {
  const result = parseMarkspecYaml(
    "default-attributes:\n  Unknown: draft\n  Labels: [one, two]\n",
    "/project/.markspec.yaml",
  );
  assertEquals(result.diagnostics, []);
  assertEquals(
    result.config?.defaultAttributes,
    new Map<string, string | readonly string[]>([["Unknown", "draft"], [
      "Labels",
      ["one", "two"],
    ]]),
  );
});

Deno.test("parseMarkspecYaml: reports malformed default attributes at line 1", () => {
  const file = "/project/.markspec.yaml";
  for (
    const value of [
      "null",
      "draft",
      "[draft]",
      "!!timestamp 2026-12-03",
      "{Status: 42}",
      "{Labels: [one, false]}",
    ]
  ) {
    const result = parseMarkspecYaml(`default-attributes: ${value}\n`, file);
    assertEquals(result.config, null, value);
    assertEquals(
      result.diagnostics.map(({ code, severity, location }) => ({
        code,
        severity,
        location,
      })),
      [{
        code: "MARKSPEC-YAML-003",
        severity: "error",
        location: { file, line: 1, column: 1 },
      }],
      value,
    );
  }
});

Deno.test("parseMarkspecYaml: single local profile parsed", () => {
  const result = parseMarkspecYaml(
    `profiles:\n  - ./profiles/custom\n`,
    "/project/.markspec.yaml",
  );
  assertEquals(result.diagnostics, []);
  assertEquals(result.config?.profiles, [
    { kind: "local", path: "./profiles/custom" },
  ]);
});

Deno.test("parseMarkspecYaml: git specifier parsed", () => {
  const result = parseMarkspecYaml(
    `profiles:\n  - git+https://github.com/acme/base.git#v1.0\n`,
    "/project/.markspec.yaml",
  );
  assertEquals(result.diagnostics, []);
  assertEquals(result.config?.profiles[0], {
    kind: "git",
    repo: "https://github.com/acme/base.git",
    subpath: undefined,
    tag: "v1.0",
  });
});

Deno.test("parseMarkspecYaml: YAML parse error emits MARKSPEC-YAML-002", () => {
  const result = parseMarkspecYaml(
    `profiles: [\n  unclosed`,
    "/project/.markspec.yaml",
  );
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-002");
  assertEquals(result.diagnostics[0].severity, "error");
});

Deno.test("parseMarkspecYaml: non-mapping root emits MARKSPEC-YAML-003", () => {
  const result = parseMarkspecYaml("42", "/project/.markspec.yaml");
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
});

Deno.test("parseMarkspecYaml: 'profiles' must be a list", () => {
  const result = parseMarkspecYaml(
    `profiles: "oops"\n`,
    "/project/.markspec.yaml",
  );
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
});

Deno.test("parseMarkspecYaml: non-string specifier in profiles errors", () => {
  const result = parseMarkspecYaml(
    `profiles:\n  - 42\n`,
    "/project/.markspec.yaml",
  );
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
});

Deno.test("parseMarkspecYaml: unknown top-level key warns", () => {
  const result = parseMarkspecYaml(
    `profiles: []\nbogus: 1\n`,
    "/project/.markspec.yaml",
  );
  // config still produced (warning, not error)
  assertEquals(result.config?.profiles, []);
  assertEquals(result.diagnostics.length, 1);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-001");
  assertEquals(result.diagnostics[0].severity, "warning");
  const msg = result.diagnostics[0].message;
  if (!msg.includes("bogus")) {
    throw new Error(`expected 'bogus' in message, got: ${msg}`);
  }
});

Deno.test("parseMarkspecYaml: malformed specifier errors", () => {
  const result = parseMarkspecYaml(
    `profiles:\n  - "oops-not-local-or-git"\n`,
    "/project/.markspec.yaml",
  );
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
});

Deno.test("parseMarkspecYaml: git+file:// specifier parsed", () => {
  const result = parseMarkspecYaml(
    `profiles:\n  - "git+file:///tmp/foo.git#v1.0"\n`,
    "/project/.markspec.yaml",
  );
  assertEquals(result.diagnostics, []);
  assertEquals(result.config?.profiles[0], {
    kind: "git",
    repo: "file:///tmp/foo.git",
    subpath: undefined,
    tag: "v1.0",
  });
});

Deno.test("parseMarkspecYaml: git+file:// with subpath parsed", () => {
  const result = parseMarkspecYaml(
    `profiles:\n  - "git+file:///tmp/foo.git/sub#v1.0"\n`,
    "/project/.markspec.yaml",
  );
  assertEquals(result.diagnostics, []);
  assertEquals(result.config?.profiles[0], {
    kind: "git",
    repo: "file:///tmp/foo.git",
    subpath: "sub",
    tag: "v1.0",
  });
});

Deno.test("parseMarkspecYaml: npm scoped specifier parsed", () => {
  const result = parseMarkspecYaml(
    'profiles:\n  - "npm:@markspec/profile-default@^1.0"',
    "/project/.markspec.yaml",
  );
  assertEquals(result.diagnostics.length, 0);
  assertExists(result.config);
  assertEquals(result.config.profiles.length, 1);
  const spec = result.config.profiles[0];
  assertEquals(spec.kind, "npm");
  if (spec.kind === "npm") {
    assertEquals(spec.scope, "@markspec");
    assertEquals(spec.name, "profile-default");
    assertEquals(spec.range, "^1.0");
  }
});

Deno.test("parseMarkspecYaml: npm unscoped specifier parsed", () => {
  const result = parseMarkspecYaml(
    'profiles:\n  - "npm:my-profile@1.2.3"',
    "/project/.markspec.yaml",
  );
  assertEquals(result.diagnostics.length, 0);
  assertExists(result.config);
  assertEquals(result.config.profiles.length, 1);
  const spec = result.config.profiles[0];
  assertEquals(spec.kind, "npm");
  if (spec.kind === "npm") {
    assertEquals(spec.scope, undefined);
    assertEquals(spec.name, "my-profile");
    assertEquals(spec.range, "1.2.3");
  }
});

Deno.test("parseMarkspecYaml: npm specifier missing version range errors", () => {
  const result = parseMarkspecYaml(
    'profiles:\n  - "npm:@markspec/profile-default"',
    "/project/.markspec.yaml",
  );
  assertEquals(result.config, null);
  assertEquals(result.diagnostics.length, 1);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
});

Deno.test("addProfileSpecifier: creates file when absent", async () => {
  const project = resolve("/project");
  const writes: Record<string, string> = {};
  await addProfileSpecifier(
    "npm:@markspec/profile-default@^1.0",
    () => Promise.resolve(undefined),
    (path, content) => {
      writes[path] = content;
      return Promise.resolve();
    },
    project,
  );
  const written = writes[join(project, ".markspec.yaml")];
  assertExists(written);
  assertStringIncludes(written, "profiles:");
  assertStringIncludes(written, "npm:@markspec/profile-default@^1.0");
});

Deno.test("addProfileSpecifier: appends to existing profiles list", async () => {
  const project = resolve("/project");
  const existing = 'profiles:\n  - "./local-profile"\n';
  const writes: Record<string, string> = {};
  await addProfileSpecifier(
    "npm:@markspec/profile-default@^1.0",
    () => Promise.resolve(existing),
    (path, content) => {
      writes[path] = content;
      return Promise.resolve();
    },
    project,
  );
  const written = writes[join(project, ".markspec.yaml")];
  assertExists(written);
  assertStringIncludes(written, "./local-profile");
  assertStringIncludes(written, "npm:@markspec/profile-default@^1.0");
});

Deno.test("addProfileSpecifier: adds profiles key when missing", async () => {
  const project = resolve("/project");
  const existing = "# some comment\n";
  const writes: Record<string, string> = {};
  await addProfileSpecifier(
    "./my-profile",
    () => Promise.resolve(existing),
    (path, content) => {
      writes[path] = content;
      return Promise.resolve();
    },
    project,
  );
  const written = writes[join(project, ".markspec.yaml")];
  assertExists(written);
  assertStringIncludes(written, "# some comment");
  assertStringIncludes(written, "profiles:");
  assertStringIncludes(written, "./my-profile");
});

Deno.test("parseMarkspecYaml: default-profile false parsed", () => {
  const result = parseMarkspecYaml(
    "profiles: []\ndefault-profile: false\n",
    "/p/.markspec.yaml",
  );
  assertExists(result.config);
  assertEquals(result.config.defaultProfile, false);
  assertEquals(result.diagnostics, []);
});

Deno.test("parseMarkspecYaml: default-profile true parsed", () => {
  const result = parseMarkspecYaml(
    "default-profile: true\n",
    "/p/.markspec.yaml",
  );
  assertExists(result.config);
  assertEquals(result.config.defaultProfile, true);
});

Deno.test("parseMarkspecYaml: default-profile absent leaves field undefined", () => {
  const result = parseMarkspecYaml(
    "profiles:\n  - ./profiles/x\n",
    "/p/.markspec.yaml",
  );
  assertExists(result.config);
  assertEquals(result.config.defaultProfile, undefined);
});

Deno.test("parseMarkspecYaml: non-boolean default-profile emits MARKSPEC-YAML-003", () => {
  const result = parseMarkspecYaml(
    'default-profile: "no"\n',
    "/p/.markspec.yaml",
  );
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
});

Deno.test("addProfileSpecifier: preserves an existing default-profile key", async () => {
  const p = resolve("/p");
  const yamlPath = join(p, ".markspec.yaml");
  const store: Record<string, string> = {
    [yamlPath]: "default-profile: false\nprofiles:\n  - ./a\n",
  };
  await addProfileSpecifier(
    "./b",
    (path: string) => Promise.resolve(store[path]),
    (path: string, content: string) => {
      store[path] = content;
      return Promise.resolve();
    },
    p,
  );
  assertStringIncludes(store[yamlPath], "default-profile: false");
  assertStringIncludes(store[yamlPath], '- "./b"');
});

// ---------------------------------------------------------------------------
// discoverMarkspecRoot — the "is this a MarkSpec project?" membership test (#609)
// ---------------------------------------------------------------------------

Deno.test("discoverMarkspecRoot: finds .markspec.yaml in current directory", async () => {
  const a = resolve("/a");
  const yamlPath = join(a, MARKSPEC_YAML_FILENAME);
  const readFile = (path: string) =>
    Promise.resolve(path === yamlPath ? "profiles: []\n" : undefined);
  assertEquals(await discoverMarkspecRoot(a, readFile), a);
});

Deno.test("discoverMarkspecRoot: finds .markspec.yaml several levels up", async () => {
  const a = resolve("/a");
  const yamlPath = join(a, MARKSPEC_YAML_FILENAME);
  const deep = join(a, "b", "c", "d");
  const readFile = (path: string) =>
    Promise.resolve(path === yamlPath ? "profiles: []\n" : undefined);
  assertEquals(await discoverMarkspecRoot(deep, readFile), a);
});

Deno.test("discoverMarkspecRoot: returns undefined when no .markspec.yaml exists", async () => {
  const readFile = () => Promise.resolve(undefined);
  assertEquals(await discoverMarkspecRoot("/a/b/c", readFile), undefined);
});

Deno.test("discoverMarkspecRoot: ignores a sibling project.yaml (marker is .markspec.yaml only)", async () => {
  const a = resolve("/a");
  const readFile = (path: string) =>
    Promise.resolve(
      path === join(a, "project.yaml") ? "name: test\n" : undefined,
    );
  assertEquals(await discoverMarkspecRoot(a, readFile), undefined);
});

// ---------------------------------------------------------------------------
// exclude (Task 8: migrated from project.yaml)
// ---------------------------------------------------------------------------

Deno.test("parseMarkspecYaml: exclude parses as string array", () => {
  const result = parseMarkspecYaml(
    `exclude:\n  - "skills/"\n  - "*.gen.md"\n`,
    "/p/.markspec.yaml",
  );
  assertEquals(result.diagnostics, []);
  assertEquals(result.config?.exclude, ["skills/", "*.gen.md"]);
});

Deno.test("parseMarkspecYaml: exclude defaults to empty", () => {
  const result = parseMarkspecYaml("profiles: []\n", "/p/.markspec.yaml");
  assertEquals(result.config?.exclude, []);
});

Deno.test("parseMarkspecYaml: non-array exclude emits MARKSPEC-YAML-003", () => {
  const result = parseMarkspecYaml("exclude: nope\n", "/p/.markspec.yaml");
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
});

Deno.test("parseMarkspecYaml: empty-string exclude entry emits MARKSPEC-YAML-003", () => {
  const result = parseMarkspecYaml(
    `exclude:\n  - ""\n`,
    "/p/.markspec.yaml",
  );
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
  assertStringIncludes(result.diagnostics[0].message, "exclude[0]");
});

// ---------------------------------------------------------------------------
// caption-conventions (Task 8: migrated from project.yaml)
// ---------------------------------------------------------------------------

Deno.test("parseMarkspecYaml: caption-conventions parses valid mapping", () => {
  const result = parseMarkspecYaml(
    "caption-conventions:\n  Figure: above\n  Table: below\n",
    "/p/.markspec.yaml",
  );
  assertEquals(result.diagnostics, []);
  assertEquals(result.config?.captionConventions, {
    Figure: "above",
    Table: "below",
  });
});

Deno.test("parseMarkspecYaml: caption-conventions defaults to empty", () => {
  const result = parseMarkspecYaml("profiles: []\n", "/p/.markspec.yaml");
  assertEquals(result.config?.captionConventions, {});
});

Deno.test("parseMarkspecYaml: unknown caption keyword emits MARKSPEC-YAML-003", () => {
  const result = parseMarkspecYaml(
    "caption-conventions:\n  unknown-keyword: above\n",
    "/p/.markspec.yaml",
  );
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
  assertStringIncludes(result.diagnostics[0].message, "unknown-keyword");
});

Deno.test("parseMarkspecYaml: bad caption-conventions position value emits MARKSPEC-YAML-003", () => {
  const result = parseMarkspecYaml(
    "caption-conventions:\n  Figure: sideways\n",
    "/p/.markspec.yaml",
  );
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
});

Deno.test("parseMarkspecYaml: non-mapping caption-conventions emits MARKSPEC-YAML-003", () => {
  const result = parseMarkspecYaml(
    "caption-conventions: nope\n",
    "/p/.markspec.yaml",
  );
  assertEquals(result.config, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-003");
});

// ---------------------------------------------------------------------------
// loadToolConfig
// ---------------------------------------------------------------------------

Deno.test("loadToolConfig: defaults when .markspec.yaml is absent", async () => {
  const result = await loadToolConfig(
    "/proj",
    () => Promise.resolve(undefined),
  );
  assertEquals(result.config, DEFAULT_TOOL_CONFIG);
  assertEquals(result.config.renderOptions.hideAttributes, []);
  assertEquals(result.config.defaultAttributes, new Map());
  assertEquals(result.diagnostics, []);
});

Deno.test("loadToolConfig: reads PDF attribute visibility settings", async () => {
  const project = resolve("/project");
  const { config, diagnostics } = await loadToolConfig(
    project,
    mockReadFile({
      [join(project, MARKSPEC_YAML_FILENAME)]:
        "render:\n  hide-attributes: [Id, Owner-team, Safety2]\n",
    }),
  );
  assertEquals(diagnostics, []);
  assertEquals(config.renderOptions.hideAttributes, [
    "Id",
    "Owner-team",
    "Safety2",
  ]);
});

Deno.test("parseMarkspecYaml: absent render list defaults to empty", () => {
  for (const yaml of ["", "profiles: []", "render: {}"]) {
    const { config, diagnostics } = parseMarkspecYaml(yaml, ".markspec.yaml");
    assertEquals(diagnostics, []);
    assertEquals(config?.renderOptions.hideAttributes, []);
  }
});

Deno.test("parseMarkspecYaml: rejects invalid render settings", async (t) => {
  for (
    const yaml of [
      "render: null",
      "render: []",
      "render: Id",
      "render: {show-attributes: []}",
      "render: {hide-attributes: null}",
      "render: {hide-attributes: Id}",
      "render: {hide-attributes: [Id, 1]}",
      "render: {hide-attributes: [owner-team]}",
      "render: {hide-attributes: [Owner_team]}",
    ]
  ) {
    await t.step(yaml, () => {
      const { config, diagnostics } = parseMarkspecYaml(yaml, ".markspec.yaml");
      assertEquals(config, null);
      assertEquals(diagnostics.map(({ code, severity }) => [code, severity]), [
        ["MARKSPEC-YAML-003", "error"],
      ]);
    });
  }
});

Deno.test("loadToolConfig: exposes default attributes from .markspec.yaml", async () => {
  const project = resolve("/proj");
  const { config, diagnostics } = await loadToolConfig(
    project,
    mockReadFile({
      [join(project, MARKSPEC_YAML_FILENAME)]:
        "default-attributes:\n  Allocated-to: SWC_X\n",
    }),
  );
  assertEquals(diagnostics, []);
  assertEquals(
    config.defaultAttributes,
    new Map([["Allocated-to", "SWC_X"]]),
  );
});

Deno.test("loadToolConfig: reads exclude + captionConventions", async () => {
  const project = resolve("/proj");
  const yaml =
    `exclude:\n  - "skills/"\ncaption-conventions:\n  Figure: below\n`;
  const result = await loadToolConfig(
    project,
    (path) =>
      Promise.resolve(
        path === join(project, MARKSPEC_YAML_FILENAME) ? yaml : undefined,
      ),
  );
  assertEquals(result.config.exclude, ["skills/"]);
  assertEquals(result.config.captionConventions, { Figure: "below" });
  assertEquals(result.diagnostics, []);
});

Deno.test("loadToolConfig: malformed .markspec.yaml yields defaults + error diagnostics", async () => {
  const project = resolve("/proj");
  const yaml = "exclude: nope\n";
  const result = await loadToolConfig(
    project,
    (path) =>
      Promise.resolve(
        path === join(project, MARKSPEC_YAML_FILENAME) ? yaml : undefined,
      ),
  );
  assertEquals(result.config, DEFAULT_TOOL_CONFIG);
  assertEquals(
    result.diagnostics.some((d) => d.severity === "error"),
    true,
  );
});

Deno.test("parseMarkspecYaml: empty files get independent default attribute maps", () => {
  const first = parseMarkspecYaml("", ".markspec.yaml").config;
  const second = parseMarkspecYaml("", ".markspec.yaml").config;
  assertEquals(first?.defaultAttributes === second?.defaultAttributes, false);
  assertEquals(first?.defaultAttributes, new Map());
});

Deno.test("loadToolConfig: reads allowed front matter keys", async () => {
  const root = resolve("/project");
  const result = await loadToolConfig(
    root,
    mockReadFile({
      [join(root, MARKSPEC_YAML_FILENAME)]:
        "frontMatter:\n  allowedKeys: [layout, permalink]\n",
    }),
  );
  assertEquals(result.diagnostics, []);
  assertEquals(result.config.frontMatterAllowedKeys, [
    "layout",
    "permalink",
  ]);
});

Deno.test("parseMarkspecYaml: absent allowed front matter keys default to empty", () => {
  for (const yaml of ["", "profiles: []", "frontMatter: {}"]) {
    const { config, diagnostics } = parseMarkspecYaml(yaml, ".markspec.yaml");
    assertEquals(diagnostics, []);
    assertExists(config);
    assertEquals(config.frontMatterAllowedKeys, []);
  }
  assertEquals(DEFAULT_TOOL_CONFIG.frontMatterAllowedKeys, []);
});

Deno.test("parseMarkspecYaml: rejects invalid front matter settings", async (t) => {
  for (
    const yaml of [
      "frontMatter: null",
      "frontMatter: []",
      "frontMatter: layout",
      "frontMatter: 2026-12-08",
      "frontMatter: {unknown: []}",
      "frontMatter: {allowedKeys: null}",
      "frontMatter: {allowedKeys: layout}",
      "frontMatter: {allowedKeys: [layout, 1]}",
      "frontMatter: {allowedKeys: ['']}",
    ]
  ) {
    await t.step(yaml, () => {
      const { config, diagnostics } = parseMarkspecYaml(yaml, ".markspec.yaml");
      assertEquals(config, null);
      assertEquals(diagnostics.map(({ code, severity }) => [code, severity]), [
        ["MARKSPEC-YAML-003", "error"],
      ]);
    });
  }
});

Deno.test("effectiveFrontMatterKeys: combines the project and all merged profile keys", async () => {
  const { loadProfileForCommand } = await import("../profile/load.ts");
  const root = resolve("/project");
  const read = mockReadFile({
    [join(root, MARKSPEC_YAML_FILENAME)]: "profiles: [./child]\n",
    [join(root, "child", "markspec.yaml")]:
      "id: child\nversion: 1.0.0\nmarkspec-schema: '1'\nextends: ../parent\n" +
      "profile:\n  documents:\n    frontMatter: [{name: permalink, type: text}]\n",
    [join(root, "parent", "markspec.yaml")]:
      "id: parent\nversion: 1.0.0\nmarkspec-schema: '1'\n" +
      "profile:\n  documents:\n    frontMatter: [{name: layout, type: text}]\n",
  });
  const { chain, diagnostics } = await loadProfileForCommand(root, read);
  assertEquals(diagnostics, []);
  assertExists(chain);
  assertEquals(
    effectiveFrontMatterKeys(
      { ...DEFAULT_TOOL_CONFIG, frontMatterAllowedKeys: ["layout", "draft"] },
      chain.effective,
    ),
    ["draft", "layout", "permalink"],
  );
  assertEquals(effectiveFrontMatterKeys(), []);
});
