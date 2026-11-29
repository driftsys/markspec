/**
 * @module core/profile/load_test
 *
 * Unit tests for the loadProfileForCommand orchestrator.
 */

import { assertEquals } from "@std/assert";
import { join, resolve } from "@std/path";
import { CORE_ABSTRACT_TYPES, CORE_TYPES } from "../model/mod.ts";
import { loadProfileForCommand } from "./load.ts";

function mockReadFile(map: Record<string, string>) {
  return (path: string): Promise<string | undefined> =>
    Promise.resolve(map[path]);
}

Deno.test("loadProfileForCommand: no .markspec.yaml yields the bundled default chain", async () => {
  const project = resolve("/project");
  const result = await loadProfileForCommand(project, mockReadFile({}));
  // Filter to errors: a builtin-only chain routes through mergeChain,
  // which may legitimately emit non-error (info/warning) diagnostics.
  assertEquals(
    result.diagnostics.filter((d) => d.severity === "error"),
    [],
  );
  assertEquals(result.chain?.tiers.length, 1);
  assertEquals(result.chain?.tiers[0].id, "@markspec/profile-default");
});

Deno.test("loadProfileForCommand: empty profiles list yields the bundled default chain", async () => {
  const project = resolve("/project");
  const result = await loadProfileForCommand(
    project,
    mockReadFile({ [join(project, ".markspec.yaml")]: "profiles: []\n" }),
  );
  assertEquals(result.chain?.tiers.length, 1);
  assertEquals(result.chain?.tiers[0].id, "@markspec/profile-default");
});

Deno.test(
  "loadProfileForCommand: default-profile false yields core-only (null chain)",
  async () => {
    const project = resolve("/project");
    const result = await loadProfileForCommand(
      project,
      mockReadFile({
        [join(project, ".markspec.yaml")]:
          "profiles: []\ndefault-profile: false\n",
      }),
    );
    assertEquals(result.chain, null);
    assertEquals(result.diagnostics, []);
  },
);

Deno.test(
  "loadProfileForCommand: single local profile is spliced onto the bundled default",
  async () => {
    const project = resolve("/project");
    const result = await loadProfileForCommand(
      project,
      mockReadFile({
        [join(project, ".markspec.yaml")]: `profiles:\n  - ./profiles/custom\n`,
        [join(project, "profiles", "custom", "markspec.yaml")]:
          `id: "@acme/custom"\nversion: 1.0.0\nmarkspec-schema: "1"\n`,
      }),
    );
    assertEquals(result.diagnostics, []);
    assertEquals(result.chain?.tiers.length, 2);
    assertEquals(result.chain?.tiers[0].id, "@markspec/profile-default");
    assertEquals(result.chain?.tiers[1].id, "@acme/custom");
  },
);

Deno.test(
  "loadProfileForCommand: default-profile false keeps a single-tier chain",
  async () => {
    const project = resolve("/project");
    const result = await loadProfileForCommand(
      project,
      mockReadFile({
        [join(project, ".markspec.yaml")]:
          `default-profile: false\nprofiles:\n  - ./profiles/custom\n`,
        [join(project, "profiles", "custom", "markspec.yaml")]:
          `id: "@acme/custom"\nversion: 1.0.0\nmarkspec-schema: "1"\n`,
      }),
    );
    assertEquals(result.diagnostics, []);
    assertEquals(result.chain?.tiers.length, 1);
    assertEquals(result.chain?.tiers[0].id, "@acme/custom");
  },
);

Deno.test(
  "loadProfileForCommand: explicit default-profile true still splices the bundled default",
  async () => {
    const project = resolve("/project");
    const result = await loadProfileForCommand(
      project,
      mockReadFile({
        [join(project, ".markspec.yaml")]:
          `default-profile: true\nprofiles:\n  - ./profiles/custom\n`,
        [join(project, "profiles", "custom", "markspec.yaml")]:
          `id: "@acme/custom"\nversion: 1.0.0\nmarkspec-schema: "1"\n`,
      }),
    );
    assertEquals(result.diagnostics, []);
    assertEquals(result.chain?.tiers.length, 2);
    assertEquals(result.chain?.tiers[0].id, "@markspec/profile-default");
    assertEquals(result.chain?.tiers[1].id, "@acme/custom");
  },
);

Deno.test("loadProfileForCommand: multiple profiles emits PROFILE-LOAD-006", async () => {
  const project = resolve("/project");
  const result = await loadProfileForCommand(
    project,
    mockReadFile({
      [join(project, ".markspec.yaml")]:
        `profiles:\n  - ./profiles/a\n  - ./profiles/b\n`,
    }),
  );
  assertEquals(result.chain, null);
  assertEquals(result.diagnostics.length, 1);
  assertEquals(result.diagnostics[0].code, "PROFILE-LOAD-006");
});

Deno.test("loadProfileForCommand: .markspec.yaml YAML error surfaces", async () => {
  const project = resolve("/project");
  const result = await loadProfileForCommand(
    project,
    mockReadFile({
      [join(project, ".markspec.yaml")]: `profiles: [\n  unclosed`,
    }),
  );
  assertEquals(result.chain, null);
  assertEquals(result.diagnostics[0].code, "MARKSPEC-YAML-002");
});

Deno.test("loadProfileForCommand: unknown key warning does not block loading", async () => {
  const project = resolve("/project");
  const result = await loadProfileForCommand(
    project,
    mockReadFile({
      [join(project, ".markspec.yaml")]:
        `profiles:\n  - ./profiles/custom\nbogus: true\n`,
      [join(project, "profiles", "custom", "markspec.yaml")]:
        `id: "@acme/custom"\nversion: 1.0.0\nmarkspec-schema: "1"\n`,
    }),
  );
  // Loading succeeded despite the warning; builtin spliced as root.
  assertEquals(result.chain?.tiers.length, 2);
  assertEquals(result.chain?.tiers[0].id, "@markspec/profile-default");
  assertEquals(result.chain?.tiers[1].id, "@acme/custom");
  const warnings = result.diagnostics.filter((d) =>
    d.code === "MARKSPEC-YAML-001"
  );
  assertEquals(warnings.length, 1);
  assertEquals(warnings[0].severity, "warning");
});

Deno.test("loadProfileForCommand: profile load errors propagate", async () => {
  const project = resolve("/project");
  const result = await loadProfileForCommand(
    project,
    mockReadFile({
      [join(project, ".markspec.yaml")]: `profiles:\n  - ./profiles/missing\n`,
    }),
  );
  assertEquals(result.chain, null);
  assertEquals(result.diagnostics[0].code, "PROFILE-LOAD-001");
});

function a040For(typeName: string, parent = "Item") {
  const project = resolve("/project");
  return loadProfileForCommand(
    project,
    mockReadFile({
      [join(project, ".markspec.yaml")]: `profiles:\n  - ./profiles/bad\n`,
      [join(project, "profiles", "bad", "markspec.yaml")]:
        `id: "@acme/bad"\nversion: 1.0.0\nmarkspec-schema: "1"\nprofile:\n  types:\n    ${typeName}:\n      extends: ${parent}\n`,
    }),
  ).then((r) => r.diagnostics.find((d) => d.code === "MSL-A040"));
}

Deno.test("loadProfileForCommand: MSL-A040 message states the reserved core type count", async () => {
  const a040 = await a040For("Requirement");
  assertEquals(CORE_TYPES.size, 16);
  assertEquals(
    a040?.message,
    "profile type 'Requirement' shadows a core type name (spec §4.4); " +
      `the ${CORE_TYPES.size} core type names are reserved`,
  );
});

Deno.test("loadProfileForCommand: every abstract core type name raises MSL-A040", async () => {
  for (const name of CORE_ABSTRACT_TYPES) {
    // `extends` must name a core type, so the parent cannot be a non-core
    // name. The lowercase test below pins that the check reads the name.
    const a040 = await a040For(name);
    assertEquals(a040?.severity, "error", name);
    assertEquals(a040?.message.includes(`'${name}'`), true, name);
  }
});

Deno.test("loadProfileForCommand: a non-core lowercase type name raises no MSL-A040", async () => {
  assertEquals(await a040For("requirement", "Item"), undefined);
});

Deno.test("loadProfileForCommand: a profile attribute named Title raises no MSL-A040", async () => {
  const project = resolve("/project");
  const result = await loadProfileForCommand(
    project,
    mockReadFile({
      [join(project, ".markspec.yaml")]: `profiles:\n  - ./profiles/bad\n`,
      [join(project, "profiles", "bad", "markspec.yaml")]:
        `id: "@acme/bad"\nversion: 1.0.0\nmarkspec-schema: "1"\nprofile:\n  attributes:\n    - name: Title\n      type: text\n`,
    }),
  );
  assertEquals(
    result.diagnostics.find((d) => d.code === "MSL-A040"),
    undefined,
  );
});
