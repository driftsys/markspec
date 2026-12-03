import { assertEquals, assertExists, assertStringIncludes } from "@std/assert";
import { join, resolve } from "@std/path";
import { mergeMappingLayers } from "../sync/mapping.ts";
import { loadChain } from "./chain.ts";
import { loadProfileSyncMappings } from "./sync_mappings.ts";

const ROOT = resolve("/workspace");
const JIRA_PATH = "sync/jira.yaml";
const CHILD_JIRA = join(ROOT, "child", JIRA_PATH);
const BASE_JIRA = join(ROOT, "base", JIRA_PATH);
const JIRA_LAYER = "schema: 1\nsystem: jira\n";
const JIRA_BASE = JIRA_LAYER +
  "direction: inbound\nidentity: {external-id-scheme: jira}\n";
const BASE_MANIFEST = `id: base
version: 1.0.0
markspec-schema: "1"
profile:
  sync:
    - path: sync/jira.yaml
`;
const CHILD_MANIFEST = `id: child
version: 2.0.0
markspec-schema: "1"
profile:
  sync:
    - path: sync/jira.yaml
`;

async function loadProfile(
  child = CHILD_MANIFEST,
  base = BASE_MANIFEST,
  root = ROOT,
) {
  const manifests = new Map([
    [join(root, "base", "markspec.yaml"), base],
    [join(root, "child", "markspec.yaml"), child],
  ]);
  const { chain, diagnostics } = await loadChain(
    { kind: "local", path: "./child" },
    root,
    root,
    (path) => Promise.resolve(manifests.get(path)),
  );
  assertEquals(diagnostics, []);
  assertExists(chain);
  return chain.effective;
}

Deno.test("loadProfileSyncMappings: missing file during path resolution is PROFILE-SYNC-001 before any read", async () => {
  const profile = await loadProfile();
  const { groups, diagnostics } = await loadProfileSyncMappings(
    profile,
    () => Promise.reject(new Error("Unresolved mapping must not be read")),
    (path) =>
      path === CHILD_JIRA
        ? Promise.reject(new Deno.errors.NotFound("No such file"))
        : Promise.resolve(path),
  );
  assertEquals(groups.flat(), []);
  assertEquals(diagnostics.map((d) => [d.code, d.severity, d.location?.file]), [
    ["PROFILE-SYNC-001", "error", CHILD_JIRA],
  ]);
  assertStringIncludes(diagnostics[0].message, "child@2.0.0");
  assertStringIncludes(diagnostics[0].message, "is missing");
});

Deno.test("loadProfileSyncMappings: permission error resolving a mapping identifies the resolution failure", async () => {
  const profile = await loadProfile();
  const { groups, diagnostics } = await loadProfileSyncMappings(
    profile,
    () => Promise.reject(new Error("Unresolved mapping must not be read")),
    (path) =>
      path === CHILD_JIRA
        ? Promise.reject(new Deno.errors.PermissionDenied("Access denied"))
        : Promise.resolve(path),
  );
  assertEquals(groups.flat(), []);
  assertEquals(diagnostics.map((d) => [d.code, d.severity, d.location?.file]), [
    ["PROFILE-SYNC-001", "error", CHILD_JIRA],
  ]);
  assertStringIncludes(diagnostics[0].message, "could not be resolved");
  assertStringIncludes(diagnostics[0].message, "Access denied");
});

Deno.test("loadProfileSyncMappings: unresolved root is PROFILE-SYNC-005 before any read", async () => {
  const profile = await loadProfile();
  const { groups, diagnostics } = await loadProfileSyncMappings(
    profile,
    () => Promise.reject(new Error("Unresolved mapping must not be read")),
    (path) =>
      path === join(ROOT, "child")
        ? Promise.reject(new Error("Cannot resolve profile root"))
        : Promise.resolve(path),
  );
  assertEquals(groups.flat(), []);
  assertEquals(diagnostics.map((d) => [d.code, d.severity, d.location?.file]), [
    ["PROFILE-SYNC-005", "error", CHILD_JIRA],
  ]);
});

Deno.test("loadProfileSyncMappings: reads a contained mapping and returns its layer", async () => {
  const profile = await loadProfile();
  const reads: string[] = [];
  const { groups, diagnostics } = await loadProfileSyncMappings(
    profile,
    (path) => {
      reads.push(path);
      return Promise.resolve(JIRA_BASE);
    },
    (path) => Promise.resolve(path),
  );
  assertEquals(diagnostics, []);
  assertEquals(reads, [CHILD_JIRA]);
  assertEquals(groups.map((group) => group.map((layer) => layer.sourcePath)), [
    [CHILD_JIRA],
  ]);
});

Deno.test("loadProfileSyncMappings: symlink escape is PROFILE-SYNC-005 before any read", async () => {
  const root = await Deno.makeTempDir();
  try {
    const path = join(root, "child", JIRA_PATH);
    // The sibling shares a string prefix with the package directory.
    const outside = join(root, "child-other", "jira.yaml");
    await Deno.mkdir(join(root, "child", "sync"), { recursive: true });
    await Deno.mkdir(join(root, "child-other"));
    await Deno.writeTextFile(outside, JIRA_BASE);
    await Deno.symlink(outside, path);
    const profile = await loadProfile(CHILD_MANIFEST, BASE_MANIFEST, root);
    const { groups, diagnostics } = await loadProfileSyncMappings(
      profile,
      () => Promise.reject(new Error("Escaping mapping must not be read")),
      Deno.realPath,
    );
    assertEquals(groups.flat(), []);
    assertEquals(
      diagnostics.map((d) => [d.code, d.severity, d.location?.file]),
      [
        ["PROFILE-SYNC-005", "error", path],
      ],
    );
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("loadProfileSyncMappings: layer parse errors keep their code and mapping location", async () => {
  const profile = await loadProfile();
  const { groups, diagnostics } = await loadProfileSyncMappings(
    profile,
    () => Promise.resolve(JIRA_LAYER + "cache: {ttl: invalid}\n"),
  );
  assertEquals(groups.flat(), []);
  assertEquals(diagnostics.map((d) => [d.code, d.severity, d.location?.file]), [
    ["MSL-S005", "error", CHILD_JIRA],
  ]);
});

Deno.test("loadProfileSyncMappings: S006 checks all rows and retains the layer in its tier", async () => {
  const profile = await loadProfile(
    CHILD_MANIFEST.replace("profile:", 'extends: "../base"\nprofile:') +
      `  attributes:
    - name: Review-note
      type: text
  types:
    requirement:
      extends: Requirement
      attributes:
        - name: Review-state
          type: text
      traceability:
        Related-review:
          target: [requirement]
`,
  );
  const { groups, diagnostics } = await loadProfileSyncMappings(
    profile,
    (path) =>
      Promise.resolve(
        path === BASE_JIRA
          ? JIRA_BASE + `attributes:
  - {markspec: Labels, external: labels}
  - {markspec: Title, external: summary}
  - {markspec: License, external: kind}
  - {markspec: Satisfies, external: parent}
  - {markspec: Review-note, external: note}
  - {markspec: Review-state, external: status}
  - {markspec: Related-review, external: review}
  - {markspec: Source, drop: true}
  - {markspec: Legacy, drop: true}
  - {markspec: Undeclared, external: custom}
  - {markspec: Undeclared, external: custom-other}
`
          : JIRA_LAYER,
      ),
  );
  assertEquals(diagnostics.map((d) => [d.code, d.severity, d.location?.file]), [
    ["MSL-S006", "error", BASE_JIRA],
    ["MSL-S006", "error", BASE_JIRA],
    ["MSL-S006", "error", BASE_JIRA],
  ]);
  assertStringIncludes(diagnostics[0].message, "'Legacy'");
  assertStringIncludes(diagnostics[1].message, "'Undeclared'");
  assertStringIncludes(diagnostics[1].message, "'custom'");
  assertStringIncludes(diagnostics[2].message, "'Undeclared'");
  assertStringIncludes(diagnostics[2].message, "'custom-other'");
  assertEquals(groups.map((group) => group.map((layer) => layer.sourcePath)), [
    [BASE_JIRA],
    [CHILD_JIRA],
  ]);
});

Deno.test("loadProfileSyncMappings: preserves manifest order within parent-first tier groups", async () => {
  const profile = await loadProfile(
    CHILD_MANIFEST.replace("profile:", 'extends: "../base"\nprofile:'),
    BASE_MANIFEST + `    - path: sync/also-jira.yaml\n`,
  );
  const duplicate = join(ROOT, "base", "sync/also-jira.yaml");
  const { groups, diagnostics } = await loadProfileSyncMappings(
    profile,
    (path) => Promise.resolve(path === CHILD_JIRA ? JIRA_LAYER : JIRA_BASE),
  );
  assertEquals(diagnostics, []);
  assertEquals(groups.map((group) => group.map((layer) => layer.sourcePath)), [
    [BASE_JIRA, duplicate],
    [CHILD_JIRA],
  ]);
  const merged = mergeMappingLayers(groups);
  assertEquals(merged.diagnostics.map((d) => [d.code, d.location?.file]), [
    ["MSL-S001", duplicate],
  ]);
});
