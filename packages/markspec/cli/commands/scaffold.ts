import {
  applyDefaultAttributes,
  classifyEntry,
  type DefaultAttributeSources,
  type EffectiveProfile,
  parse,
  validateAttributesForEntry,
} from "../../core/mod.ts";

/** Build an entry block and list the required attributes its defaults leave missing. */
export function buildScaffold(
  displayId: string,
  typeName: string,
  id: string,
  profile: EffectiveProfile,
  { file, defaults = {} }: {
    file?: string;
    defaults?: DefaultAttributeSources;
  } = {},
): { block: string; missingAttributes: string[] } {
  const title = typeName[0].toUpperCase() + typeName.slice(1) + " title";
  let block = `- [${displayId}] ${title}\n\n  Body text.\n\n      Id: ${id}\n`;
  let [entry] = parse(block, { file });
  if (!entry || classifyEntry(entry, profile).type !== typeName) {
    block += `      Type: ${typeName}\n`;
    [entry] = parse(block, { file });
  }
  if (!entry) return { block, missingAttributes: [] };

  const { entries, disciplineDefaults } = applyDefaultAttributes(
    [{ ...entry, type: typeName }],
    profile,
    defaults,
    { projectWide: false },
  );
  const missingAttributes = new Set<string>();
  for (
    const { code, message } of validateAttributesForEntry(
      entries[0],
      profile,
      disciplineDefaults.size > 0,
    )
  ) {
    if (code !== "MSL-A001") continue;
    // MSL-A001 carries the attribute name in its message.
    const match = /: required attribute '(.+)' is missing$/.exec(message);
    if (match) missingAttributes.add(match[1]);
  }
  return { block, missingAttributes: [...missingAttributes] };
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
