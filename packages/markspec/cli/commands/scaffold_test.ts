import { assertEquals, assertExists } from "@std/assert";
import { join, resolve } from "@std/path";
import { loadChain } from "../../core/mod.ts";
import { buildScaffold } from "./scaffold.ts";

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
    buildScaffold("REQ-0001", "requirement", ID, profile).block,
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
  assertEquals(buildScaffold("REQ-0001", "requirement", ID, profile), {
    block: BLOCK + "      Type: requirement\n",
    missingAttributes: ["Owner", "Team", "Discipline"],
  });
});

Deno.test("buildScaffold: lists all required attributes missing from an inferred entry", async () => {
  const profile = await loadProfile();
  assertEquals(
    buildScaffold("REQ-0001", "requirement", ID, profile).missingAttributes,
    ["Owner", "Team", "Discipline"],
  );
});

Deno.test("buildScaffold: applies profile and Discipline defaults without writing trailers", async () => {
  const profile = await loadProfile(PROFILE.replace(
    "- name: Owner\n          type: text",
    "- name: Owner\n          type: text\n          default: Alex",
  ));
  const scaffold = buildScaffold("REQ-0001", "requirement", ID, profile, {
    defaults: {
      project: {
        file: ".markspec.yaml",
        values: new Map([["Discipline", "software"]]),
      },
    },
  });
  assertEquals(scaffold, { block: BLOCK, missingAttributes: ["Team"] });
});
