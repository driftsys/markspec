/**
 * @module cli/commands/create
 *
 * `markspec create` — scaffold a new entry block for a profile-declared
 * type and print it to stdout.
 */

import { Command } from "@cliffy/command";
import {
  collectProjectEntries,
  type EffectiveProfile,
  extendsTransitively,
  parse,
} from "../../core/mod.ts";
import {
  compileProject,
  denoDiscoveryIO,
  projectCollectOptions,
  readFile,
  resolvePathProject,
} from "../helpers.ts";
import { nextDisplayId, resolveTypePattern } from "./id_helpers.ts";
import {
  buildScaffold,
  missingScaffoldAttributes,
  reportMissingAttributes,
} from "./scaffold.ts";

export const createCmd = new Command()
  .description("Scaffold a new entry block for a profile-declared type")
  .option(
    "--scope <scope:string>",
    "Value for the {scope} placeholder: required when the type's " +
      "display-id-pattern is numbered with {scope}, rejected otherwise",
  )
  .arguments("<type:string> <paths...:string>")
  .action(async (
    options: { scope?: string; quiet?: boolean },
    typeName: string,
    ...paths: string[]
  ) => {
    const { projectRoot, resolver } = await resolvePathProject(
      "create",
      paths,
      options.quiet,
    );
    const { result, chain, defaults, corpusEntries } = await compileProject(
      paths,
      {
        projectRoot,
        resolver,
        printDefaultDiagnostics: false,
      },
    );
    if (!chain) {
      console.error(`error: create requires a profile; none configured`);
      Deno.exit(1);
    }

    // ADR-017 Slice 5: emit a one-line mode hint when the requested
    // type isn't recommended for the active profile's discipline mode.
    // The scaffold still prints to stdout regardless. The hint runs
    // before nextDisplayId so it fires even if the pattern is malformed.
    emitModeHintIfOffMode(typeName, chain.effective);

    const pattern = resolveTypePattern(typeName, chain, "create", paths);
    const displayId = nextDisplayId(
      pattern,
      result.entries.values(),
      options.scope,
    );

    const { ulid } = await import("@std/ulid");
    const id = ulid();

    const block = buildScaffold(displayId, typeName, id, chain.effective);
    // The extra project files provide default targets. Only unreadable
    // input paths fail create, as enforced by compileProject above.
    const projectEntries = await collectProjectEntries(
      projectRoot,
      {
        ...denoDiscoveryIO(),
        readFile: async (file) => await readFile(file) ?? "",
      },
      await projectCollectOptions(projectRoot, resolver),
    );
    const missingAttributes = missingScaffoldAttributes(
      id,
      [...corpusEntries, ...projectEntries, ...parse(block)],
      chain.effective,
      defaults,
    );
    console.log(block);
    reportMissingAttributes("create", displayId, missingAttributes);
  });

/**
 * ADR-017 Slice 5: emit a one-line stderr hint when `typeName` is not
 * the recommended scaffold for the active profile's discipline mode.
 * No-op when the type is recommended or absent from the profile (the
 * absent-type case is handled later by `resolveTypePattern`).
 *
 * The recommendation rule mirrors the LSP scaffold completion (Task 7):
 *   - tiered: type has `discipline:` set
 *   - flat:   type is requirement-shaped AND lacks `discipline:`
 *   - none:   type is requirement-shaped (any)
 */
function emitModeHintIfOffMode(
  typeName: string,
  effective: EffectiveProfile,
): void {
  const mode = effective.disciplineMode.value;
  const td = effective.types.get(typeName);
  if (!td) return;
  const hasDiscipline = td.value.discipline.value !== undefined;
  const isRequirementShaped = extendsTransitively(
    typeName,
    "Requirement",
    effective,
  );
  const isRecommended = (mode === "tiered" && hasDiscipline) ||
    (mode === "flat" && isRequirementShaped && !hasDiscipline) ||
    (mode === "none" && isRequirementShaped);
  if (isRecommended) return;

  // Build the "consider …" clause from every other recommended type
  // declared by the profile. O(N²) overall but profile.types.size is
  // small (<20 in practice) so trivially fast.
  const recommended: string[] = [];
  for (const [otherName, otherTd] of effective.types) {
    const otherHasDisc = otherTd.value.discipline.value !== undefined;
    const otherIsReq = extendsTransitively(
      otherName,
      "Requirement",
      effective,
    );
    const otherIsRec = (mode === "tiered" && otherHasDisc) ||
      (mode === "flat" && otherIsReq && !otherHasDisc) ||
      (mode === "none" && otherIsReq);
    if (otherIsRec) recommended.push(otherName);
  }
  recommended.sort();
  const consider = recommended.length > 0
    ? ` (consider one of: ${recommended.join(", ")})`
    : "";
  console.error(
    `hint: '${typeName}' is not the recommended scaffold for profile mode '${mode}'${consider}`,
  );
}
