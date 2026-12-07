import type { DocumentAttributes } from "../model/mod.ts";

/** Validate the YAML mapping shared by project and document render settings. */
export function parseRenderSettings(
  raw: unknown,
): { value: NonNullable<DocumentAttributes["render"]> } | { error: string } {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "'render' must be a mapping" };
  }
  const prototype = Object.getPrototypeOf(raw);
  if (prototype !== Object.prototype && prototype !== null) {
    return { error: "'render' must be a mapping" };
  }
  const settings = raw as Record<string, unknown>;
  const unknown = Object.keys(settings).find((key) =>
    key !== "hide-attributes"
  );
  if (unknown !== undefined) {
    return { error: `unknown 'render' key '${unknown}'` };
  }
  if (!Object.hasOwn(settings, "hide-attributes")) return { value: {} };

  const hidden = settings["hide-attributes"];
  if (
    !Array.isArray(hidden) ||
    !hidden.every((key) =>
      typeof key === "string" && /^[A-Z][A-Za-z0-9-]*$/.test(key)
    )
  ) {
    return {
      error:
        "'render.hide-attributes' must be a list of attribute keys matching [A-Z][A-Za-z0-9-]*",
    };
  }
  return { value: { "hide-attributes": hidden } };
}
