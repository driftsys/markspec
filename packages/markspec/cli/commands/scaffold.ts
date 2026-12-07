import {
  applyDefaultAttributes,
  classifyEntry,
  type DefaultAttributeSources,
  type EffectiveProfile,
  type Entry,
  parse,
  profileTypedKeys,
  runPipeline,
  trimProfileTypedValues,
} from "../../core/mod.ts";

/** Build an entry block with an explicit Type only when inference needs it. */
export function buildScaffold(
  displayId: string,
  typeName: string,
  id: string,
  profile: EffectiveProfile,
  file?: string,
): string {
  const title = typeName[0].toUpperCase() + typeName.slice(1) + " title";
  let block = `- [${displayId}] ${title}\n\n  Body text.\n\n      Id: ${id}\n`;
  const [entry] = parse(block, { file });
  if (!entry || classifyEntry(entry, profile).type !== typeName) {
    block += `      Type: ${typeName}\n`;
  }
  return block;
}

/** Return the draft's required-attribute findings from project-wide validation. */
export function missingScaffoldAttributes(
  id: string,
  projectEntries: readonly Entry[],
  profile: EffectiveProfile,
  defaults: DefaultAttributeSources = {},
): string[] {
  const draft = projectEntries.find((entry) => entry.id === id);
  if (!draft) return [];
  const { entries, disciplineDefaults } = applyDefaultAttributes(
    trimProfileTypedValues(projectEntries, profileTypedKeys(profile)),
    profile,
    defaults,
  );
  const missingAttributes = new Set<string>();
  const { diagnostics } = runPipeline(entries, profile, {}, {
    disciplineDefaults,
  });
  for (const { code, message, location } of diagnostics) {
    if (code !== "MSL-A001" || location !== draft.location) continue;
    // MSL-A001 carries the attribute name in its message.
    const match = /: required attribute '(.+)' is missing$/.exec(message);
    if (match) missingAttributes.add(match[1]);
  }
  return [...missingAttributes];
}

/** Report outstanding required attributes after printing or writing the scaffold. */
export function reportMissingAttributes(
  command: "insert" | "create",
  displayId: string,
  missingAttributes: readonly string[],
): void {
  if (missingAttributes.length > 0) {
    console.error(
      `${command}: ${displayId} needs required attributes: ${
        missingAttributes.join(", ")
      }`,
    );
  }
}
