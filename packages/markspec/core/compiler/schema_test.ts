import { assertEquals } from "@std/assert";
import { compile } from "./mod.ts";
import { serializeCompileResult, serializeEntry } from "./schema.ts";
import type { SerializedEntry } from "./schema.ts";
import type { CompileResult } from "./mod.ts";
import type { DisplayId, Entry, Link } from "../model/mod.ts";
import { makeDisplayId } from "../model/mod.ts";
import type { TypeRegistry } from "../typl/mod.ts";

/** An empty TypeRegistry for use in test fixtures. */
const EMPTY_REGISTRY: TypeRegistry = {
  bindings: new Map(),
  typedefs: new Map(),
};

/** Build a minimal Entry for testing. */
function makeEntry(displayId: string): Entry {
  return {
    displayId: makeDisplayId(displayId),
    title: `Title for ${displayId}`,
    body: "",
    rawAttributes: [],
    id: undefined,
    shape: "Authored",
    location: { file: "test.md", line: 1, column: 1 },
    source: { kind: "markdown" },
    typedAttributes: new Map(),
    bodyTokens: [],
  };
}

/** Build a minimal Link for testing. */
function makeLink(from: string, to: string): Link {
  return {
    from: makeDisplayId(from),
    to: makeDisplayId(to),
    kind: "satisfies",
    location: { file: "test.md", line: 1, column: 1 },
  };
}

Deno.test("serializeCompileResult: converts Maps to plain objects", () => {
  const entry = makeEntry("SRS_BRK_0001");
  const entries = new Map([[entry.displayId, entry]]);
  const link = makeLink("SRS_BRK_0001", "SYS_BRK_0042");
  const forward = new Map<DisplayId, Link[]>([[makeDisplayId("SRS_BRK_0001"), [
    link,
  ]]]);
  const reverse = new Map<DisplayId, Link[]>([[makeDisplayId("SYS_BRK_0042"), [
    link,
  ]]]);

  const result: CompileResult = {
    entries,
    links: [link],
    forward,
    reverse,
    documents: new Map(),
    diagnostics: [],
    defaultDiagnostics: [],
    typeRegistry: EMPTY_REGISTRY,
  };

  const serialized = serializeCompileResult(result);

  // Entries should be a plain object, not a Map.
  assertEquals(typeof serialized.entries, "object");
  assertEquals(serialized.entries instanceof Map, false);

  // Forward/reverse should be plain objects.
  assertEquals(serialized.forward instanceof Map, false);
  assertEquals(serialized.reverse instanceof Map, false);
});

Deno.test("serializeCompileResult: entries keyed by displayId", () => {
  const entryA = makeEntry("SRS_BRK_0001");
  const entryB = makeEntry("SRS_BRK_0002");
  const entries = new Map([
    [entryA.displayId, entryA],
    [entryB.displayId, entryB],
  ]);

  const result: CompileResult = {
    entries,
    links: [],
    forward: new Map(),
    reverse: new Map(),
    documents: new Map(),
    diagnostics: [],
    defaultDiagnostics: [],
    typeRegistry: EMPTY_REGISTRY,
  };

  const serialized = serializeCompileResult(result);

  assertEquals(Object.keys(serialized.entries).sort(), [
    "SRS_BRK_0001",
    "SRS_BRK_0002",
  ]);
  assertEquals(
    serialized.entries["SRS_BRK_0001"].displayId,
    "SRS_BRK_0001",
  );
  assertEquals(
    serialized.entries["SRS_BRK_0002"].displayId,
    "SRS_BRK_0002",
  );
});

Deno.test("serializeCompileResult: links preserved as-is", () => {
  const link = makeLink("SRS_BRK_0001", "SYS_BRK_0042");

  const result: CompileResult = {
    entries: new Map(),
    links: [link],
    forward: new Map(),
    reverse: new Map(),
    documents: new Map(),
    diagnostics: [],
    defaultDiagnostics: [],
    typeRegistry: EMPTY_REGISTRY,
  };

  const serialized = serializeCompileResult(result);

  assertEquals(serialized.links.length, 1);
  assertEquals(serialized.links[0], link);
});

Deno.test("serializeCompileResult: round-trip via JSON.parse", () => {
  const entry = makeEntry("SRS_BRK_0001");
  const link = makeLink("SRS_BRK_0001", "SYS_BRK_0042");

  const result: CompileResult = {
    entries: new Map([[entry.displayId, entry]]),
    links: [link],
    forward: new Map<DisplayId, Link[]>([[makeDisplayId("SRS_BRK_0001"), [
      link,
    ]]]),
    reverse: new Map<DisplayId, Link[]>([[makeDisplayId("SYS_BRK_0042"), [
      link,
    ]]]),
    documents: new Map(),
    diagnostics: [
      {
        code: "MSL-W001",
        severity: "warning",
        message: "test warning",
        location: undefined,
      },
    ],
    defaultDiagnostics: [],
    typeRegistry: EMPTY_REGISTRY,
  };

  const serialized = serializeCompileResult(result);
  const json = JSON.stringify(serialized);
  const parsed = JSON.parse(json);

  // Verify structural expectations after round-trip.
  assertEquals(typeof parsed.entries, "object");
  assertEquals(parsed.entries["SRS_BRK_0001"].displayId, "SRS_BRK_0001");
  assertEquals(parsed.entries["SRS_BRK_0001"].title, "Title for SRS_BRK_0001");

  assertEquals(Array.isArray(parsed.links), true);
  assertEquals(parsed.links.length, 1);
  assertEquals(parsed.links[0].from, "SRS_BRK_0001");
  assertEquals(parsed.links[0].to, "SYS_BRK_0042");
  assertEquals(parsed.links[0].kind, "satisfies");

  assertEquals(typeof parsed.forward, "object");
  assertEquals(parsed.forward["SRS_BRK_0001"].length, 1);

  assertEquals(typeof parsed.reverse, "object");
  assertEquals(parsed.reverse["SYS_BRK_0042"].length, 1);

  assertEquals(Array.isArray(parsed.diagnostics), true);
  assertEquals(parsed.diagnostics.length, 1);
  assertEquals(parsed.diagnostics[0].code, "MSL-W001");
});

Deno.test("serializeCompileResult: strips sync.* from entry properties", () => {
  const entry: Entry = {
    ...makeEntry("STK_0001"),
    properties: {
      sync: { lastSyncedAt: "2026-01-01", remoteState: "clean" },
      file: { path: "docs/req.md", line: 5 },
    },
  };
  const result: CompileResult = {
    entries: new Map([[entry.displayId, entry]]),
    links: [],
    forward: new Map(),
    reverse: new Map(),
    documents: new Map(),
    diagnostics: [],
    defaultDiagnostics: [],
    typeRegistry: EMPTY_REGISTRY,
  };

  const serialized = serializeCompileResult(result);
  const serializedEntry: SerializedEntry = serialized.entries["STK_0001"];

  // sync.* must be absent
  assertEquals(serializedEntry.properties?.sync, undefined);
  // other properties must be preserved
  assertEquals(serializedEntry.properties?.file?.path, "docs/req.md");
});

Deno.test("serializeCompileResult: drops properties entirely when sync is the only key", () => {
  const entry: Entry = {
    ...makeEntry("STK_0002"),
    properties: {
      sync: { lastSyncedAt: "2026-01-01" },
    },
  };
  const result: CompileResult = {
    entries: new Map([[entry.displayId, entry]]),
    links: [],
    forward: new Map(),
    reverse: new Map(),
    documents: new Map(),
    diagnostics: [],
    defaultDiagnostics: [],
    typeRegistry: EMPTY_REGISTRY,
  };

  const serialized = serializeCompileResult(result);
  const serializedEntry: SerializedEntry = serialized.entries["STK_0002"];

  assertEquals(serializedEntry.properties, undefined);
});

Deno.test("serializeCompileResult: typeRegistry Maps are converted to plain objects", () => {
  const result: CompileResult = {
    entries: new Map(),
    links: [],
    forward: new Map(),
    reverse: new Map(),
    documents: new Map(),
    diagnostics: [],
    defaultDiagnostics: [],
    typeRegistry: {
      bindings: new Map([
        ["$Speed", [{
          entryDisplayId: "REQ-001",
          entryFile: "req.md",
          binding: {
            statementKind: "binding",
            name: "$Speed",
            kind: "signal",
            shape: undefined,
            position: { line: 1, column: 1 },
          },
        }]],
      ]),
      typedefs: new Map(),
    },
  };

  const serialized = serializeCompileResult(result);

  // typeRegistry must be a plain object (not a Map)
  assertEquals(serialized.typeRegistry instanceof Map, false);
  assertEquals(typeof serialized.typeRegistry.bindings, "object");
  assertEquals(serialized.typeRegistry.bindings instanceof Map, false);

  // Content must round-trip via JSON
  const json = JSON.stringify(serialized);
  const parsed = JSON.parse(json);
  assertEquals(Array.isArray(parsed.typeRegistry.bindings["$Speed"]), true);
  assertEquals(
    parsed.typeRegistry.bindings["$Speed"][0].binding.kind,
    "signal",
  );
  assertEquals(typeof parsed.typeRegistry.typedefs, "object");
});

// ---------------------------------------------------------------------------
// Origin (ADR-030): corpus provenance survives serialization
// ---------------------------------------------------------------------------

Deno.test("serializeEntry: origin present verbatim when set", () => {
  const entry: Entry = {
    ...makeEntry("PLT_0001"),
    origin: {
      kind: "profile",
      profileId: "platform-arch",
      profileVersion: "1.2.0",
    },
  };

  const serialized = serializeEntry(entry);

  assertEquals(serialized.origin, {
    kind: "profile",
    profileId: "platform-arch",
    profileVersion: "1.2.0",
  });
});

Deno.test("serializeEntry: origin field absent when unset", () => {
  const entry = makeEntry("STK_0001");

  const serialized = serializeEntry(entry);

  assertEquals("origin" in serialized, false);
  // Field-free (not null/undefined-serialized) after JSON round-trip too.
  const json = JSON.stringify(serialized);
  assertEquals(json.includes("origin"), false);
});

Deno.test("serializeCompileResult propagates derivedDiscipline to JSON entries", async () => {
  const files: Record<string, string> = {
    "/r.md": `
- [SWC_0001] SW component

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
      Type: SoftwareComponent
`,
  };
  const result = await compile(["/r.md"], {
    readFile: (p: string) => Promise.resolve(files[p] ?? ""),
  });
  const serialized = serializeCompileResult(result);
  const entry = serialized.entries["SWC_0001"];
  if (!entry) throw new Error("SWC_0001 missing from serialized output");
  if (entry.derivedDiscipline !== "software") {
    throw new Error(
      `expected derivedDiscipline=software, got ${entry.derivedDiscipline}`,
    );
  }
});

Deno.test("serializeEntry: drops attributeLines", () => {
  const entry: Entry = { ...makeEntry("REQ_1"), attributeLines: [5, 6] };
  const json = JSON.parse(JSON.stringify(serializeEntry(entry)));
  assertEquals("attributeLines" in json, false);
});

Deno.test("compile: compiled JSON has no attributeLines", async () => {
  const md = "- [REQ_1] T\n\n  Body.\n\n      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF\n";
  const result = await compile(["/a.md"], {
    readFile: () => Promise.resolve(md),
  });
  const json = JSON.stringify(serializeCompileResult(result));
  assertEquals(json.includes("attributeLines"), false);
});
