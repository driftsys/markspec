import { assertEquals, assertExists } from "@std/assert";
import { join, resolve } from "@std/path";
import { loadChain, parse } from "../../core/mod.ts";
import { buildScaffold, missingScaffoldAttributes } from "./scaffold.ts";

const ID = "01HGW2Q8MNP3RSTVWXYZABCDEF";
const BLOCK =
  `- [REQ-0001] Requirement title\n\n  Body text.\n\n      Id: ${ID}\n`;
const PROFILE = `id: "@velnora/scaffold"
version: 1.0.0
markspec-schema: "1"
profile:
  types:
    requirement:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
      required: [Owner, Team, Discipline]
      attributes:
        - name: Owner
          type: text
        - name: Team
          type: text
`;

async function loadProfile(manifest = PROFILE) {
  const projectRoot = resolve("/scaffold-project");
  const manifestPath = join(projectRoot, "profile", "markspec.yaml");
  const { chain, diagnostics } = await loadChain(
    { kind: "local", path: "./profile" },
    projectRoot,
    projectRoot,
    (file) => Promise.resolve(file === manifestPath ? manifest : undefined),
  );
  assertEquals(diagnostics, []);
  assertExists(chain);
  return chain.effective;
}

Deno.test("buildScaffold: omits Type when the profile infers the requested type", async () => {
  const profile = await loadProfile();
  assertEquals(
    buildScaffold("REQ-0001", "requirement", ID, profile),
    BLOCK,
  );
});

Deno.test("buildScaffold: keeps explicit Type and validates that type when the pattern is ambiguous", async () => {
  const profile = await loadProfile(
    PROFILE + `    request:
      extends: Requirement
      display-id-pattern: "REQ-{n:04d}"
`,
  );
  const block = buildScaffold("REQ-0001", "requirement", ID, profile);
  assertEquals(block, BLOCK + "      Type: requirement\n");
  assertEquals(missingScaffoldAttributes(ID, parse(block), profile), [
    "Owner",
    "Team",
    "Discipline",
  ]);
});

Deno.test("buildScaffold: writes Type when the display ID infers a different type", async () => {
  const profile = await loadProfile(
    PROFILE + `    request:
      extends: Requirement
      display-id-pattern: "ALT-{n:04d}"
`,
  );
  assertEquals(
    buildScaffold("ALT-0001", "requirement", ID, profile),
    BLOCK.replace("REQ-0001", "ALT-0001") + "      Type: requirement\n",
  );
});

Deno.test("missingScaffoldAttributes: lists all required attributes missing from an inferred entry", async () => {
  const profile = await loadProfile();
  assertEquals(
    missingScaffoldAttributes(ID, parse(BLOCK), profile),
    ["Owner", "Team", "Discipline"],
  );
});

Deno.test("missingScaffoldAttributes: applies profile and Discipline defaults", async () => {
  const profile = await loadProfile(PROFILE.replace(
    "- name: Owner\n          type: text",
    "- name: Owner\n          type: text\n          default: Alex",
  ));
  const missing = missingScaffoldAttributes(ID, parse(BLOCK), profile, {
    project: {
      file: ".markspec.yaml",
      values: new Map([["Discipline", "software"]]),
    },
  });
  assertEquals(missing, ["Team"]);
});
