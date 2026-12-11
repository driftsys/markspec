/**
 * @module core/lint/runner_test
 *
 * Unit tests for the lint runner: isProseScope predicate and runLint pipeline.
 */

import { assertEquals } from "@std/assert";
import type {
  EffectiveProfile,
  EffectiveTypeDef,
  Entry,
  EntryOrigin,
  ProvenancedMapEntry,
} from "../model/mod.ts";
import { makeDisplayId } from "../model/mod.ts";
import { isProseScope, runLint } from "./runner.ts";
import { runEarsRules } from "./rules/ears.ts";
import { runIncoseSentenceRules } from "./rules/incose_sentence.ts";
import { runModalSentenceRules } from "./rules/modal_sentence.ts";
import { runPassiveRules } from "./rules/passive.ts";

/**
 * Build a minimal {@linkcode EffectiveProfile} declaring a single type that
 * `extends` a core type. Only `types` (with the `extends` edge) matters for
 * {@linkcode isProseScope}; every other slot is empty. Mirrors the fixture in
 * `core/validator/type_resolution_test.ts`.
 */
function profileWith(name: string, extendsCore: string): EffectiveProfile {
  const origin = "@test/p";
  const typeDef: ProvenancedMapEntry<EffectiveTypeDef> = {
    value: {
      name,
      extends: extendsCore,
      displayIdPattern: { value: `${name.toUpperCase()}_{n:04d}`, origin },
      displayIdPatternEnforcement: { value: "off", origin },
      color: { value: undefined, origin },
      required: { value: [], origin },
      attributes: new Map(),
      traceability: new Map(),
      description: { value: undefined, origin },
      attrDescriptions: new Map(),
      relationDescriptions: new Map(),
      discipline: { value: undefined, origin },
    },
    origin,
  };
  return {
    attributes: new Map(),
    labels: new Map(),
    conventions: new Map(),
    colors: new Map(),
    types: new Map([[name, typeDef]]),
    documents: { types: new Map(), frontMatter: new Map() },
    delivers: [],
    sync: [],
    kinds: new Map(),
    prose: {
      lexicons: {
        "capitalized-allow": { value: [], origin: "" },
        "sentence-abbrev": { value: [], origin: "" },
      },
    },
    disciplineMode: { value: "none", origin: "inferred" },
  };
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function makeEntry(
  { displayId, ...overrides }: Partial<Omit<Entry, "displayId">> & {
    displayId?: string;
  } = {},
): Entry {
  return {
    displayId: makeDisplayId(displayId ?? "REQ-001"),
    title: "Test requirement title",
    body: "The system shall process data correctly.",
    bodyAst: [
      {
        kind: "paragraph",
        content: {
          text: "The system shall process data correctly.",
        },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: 40 },
        },
      },
    ],
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Requirement" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Requirement"]],
    ]),
    id: "01HGW2Q8MNP3RSTVWXYZABCDEF",
    type: "Requirement",
    shape: "Authored",
    location: { file: "test.md", line: 1, column: 1 },
    source: { kind: "markdown" },
    bodyTokens: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// isProseScope
// ---------------------------------------------------------------------------

Deno.test("isProseScope: Requirement-typed authored entry is in-scope", () => {
  const entry = makeEntry({ type: "Requirement" });
  assertEquals(isProseScope(entry), true);
});

Deno.test("isProseScope: Specification-typed entry is in-scope", () => {
  const entry = makeEntry({
    type: "Specification",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Specification" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Specification"]],
    ]),
  });
  assertEquals(isProseScope(entry), true);
});

Deno.test("isProseScope: Reference-shape entry is out-of-scope", () => {
  const entry = makeEntry({
    shape: "Reference",
    id: "urn:example:123",
    rawAttributes: [{ key: "Id", value: "urn:example:123" }],
    typedAttributes: new Map([["Id", ["urn:example:123"]]]),
    type: undefined,
  });
  assertEquals(isProseScope(entry), false);
});

Deno.test("isProseScope: Component-typed entry is out-of-scope", () => {
  const entry = makeEntry({
    displayId: "COMP-001",
    type: "Component",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Component" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Component"]],
    ]),
  });
  assertEquals(isProseScope(entry), false);
});

// ---------------------------------------------------------------------------
// Lexicon rules (via runLint)
// ---------------------------------------------------------------------------

Deno.test("runLint: MSL-Q302 fires for 'some' in body", async () => {
  const text = "The system should use some processing mechanism.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
  });
  const result = await runLint({ entries: [entry] });
  const codes = result.diagnostics.map((d) => d.code);
  assertEquals(codes.includes("MSL-Q302"), true);
});

Deno.test("runLint: MSL-Q303 fires for 'as appropriate' in body", async () => {
  const text = "The system shall operate as appropriate for the situation.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
  });
  const result = await runLint({ entries: [entry] });
  const codes = result.diagnostics.map((d) => d.code);
  assertEquals(codes.includes("MSL-Q303"), true);
});

// ---------------------------------------------------------------------------
// Structural rules (via runLint)
// ---------------------------------------------------------------------------

Deno.test("runLint: MSL-Q400 fires when title is too short (< 3 chars)", async () => {
  const entry = makeEntry({ title: "Hi" });
  const result = await runLint({ entries: [entry] });
  const codes = result.diagnostics.map((d) => d.code);
  assertEquals(codes.includes("MSL-Q400"), true);
});

Deno.test("runLint: MSL-Q401 fires when body has fewer than 5 words", async () => {
  const text = "Too short body.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
  });
  const result = await runLint({ entries: [entry] });
  const codes = result.diagnostics.map((d) => d.code);
  assertEquals(codes.includes("MSL-Q401"), true);
});

// ---------------------------------------------------------------------------
// Suppression hygiene rules (via runLint)
// ---------------------------------------------------------------------------

Deno.test("runLint: MSL-Q900 fires when Markspec-disable present but no Rationale", async () => {
  const entry = makeEntry({
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Requirement" },
      { key: "Markspec-disable", value: "MSL-Q302" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Requirement"]],
      ["Markspec-disable", ["MSL-Q302"]],
    ]),
  });
  const result = await runLint({ entries: [entry] });
  const codes = result.diagnostics.map((d) => d.code);
  assertEquals(codes.includes("MSL-Q900"), true);
});

Deno.test("runLint: MSL-Q901 fires when Markspec-disable lists unknown rule code", async () => {
  const entry = makeEntry({
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Requirement" },
      { key: "Markspec-disable", value: "MSL-ZZZZ" },
      { key: "Rationale", value: "Accepted for this specific entry." },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Requirement"]],
      ["Markspec-disable", ["MSL-ZZZZ"]],
      ["Rationale", ["Accepted for this specific entry."]],
    ]),
  });
  const result = await runLint({ entries: [entry] });
  const codes = result.diagnostics.map((d) => d.code);
  assertEquals(codes.includes("MSL-Q901"), true);
});

// ---------------------------------------------------------------------------
// Suppression: valid disable drops the matched rule
// ---------------------------------------------------------------------------

Deno.test("runLint: valid Markspec-disable suppresses MSL-Q302", async () => {
  const text = "The system should use some processing mechanism.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Requirement" },
      { key: "Markspec-disable", value: "MSL-Q302" },
      { key: "Rationale", value: "Reviewed and accepted." },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Requirement"]],
      ["Markspec-disable", ["MSL-Q302"]],
      ["Rationale", ["Reviewed and accepted."]],
    ]),
  });
  const result = await runLint({ entries: [entry] });
  const codes = result.diagnostics.map((d) => d.code);
  assertEquals(codes.includes("MSL-Q302"), false);
});

// ---------------------------------------------------------------------------
// Diagnostics carry slug + group + scoreContribution
// ---------------------------------------------------------------------------

Deno.test("runLint: diagnostics include slug, group, scoreContribution fields", async () => {
  const text = "The system should use some processing mechanism.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
  });
  const result = await runLint({ entries: [entry] });
  const q302 = result.diagnostics.find((d) => d.code === "MSL-Q302");
  assertEquals(q302 !== undefined, true);
  // deno-lint-ignore no-explicit-any
  const d = q302 as any;
  assertEquals(typeof d.slug, "string");
  assertEquals(typeof d.group, "string");
  assertEquals(typeof d.scoreContribution, "number");
});

// ---------------------------------------------------------------------------
// Determinism
// ---------------------------------------------------------------------------

Deno.test("runLint: output is deterministic for same input", async () => {
  const text = "The system should use some processing as appropriate.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
  });
  const r1 = await runLint({ entries: [entry] });
  const r2 = await runLint({ entries: [entry] });
  assertEquals(
    r1.diagnostics.map((d) => d.code),
    r2.diagnostics.map((d) => d.code),
  );
});

// ---------------------------------------------------------------------------
// Q902: disable-unused (runner integration)
// ---------------------------------------------------------------------------

Deno.test("runLint: MSL-Q902 fires when Markspec-disable code did not match any diagnostic", async () => {
  // "incose-r7-vague-term" → MSL-Q302 (vague-term). Body has no vague term → Q302 won't fire.
  const text = "The system shall process the request within 200 ms.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Requirement" },
      { key: "Markspec-disable", value: "MSL-Q302" },
      { key: "Rationale", value: "Reviewed and accepted." },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Requirement"]],
      ["Markspec-disable", ["MSL-Q302"]],
      ["Rationale", ["Reviewed and accepted."]],
    ]),
  });
  const result = await runLint({ entries: [entry] });
  const codes = result.diagnostics.map((d) => d.code);
  assertEquals(codes.includes("MSL-Q902"), true);
});

Deno.test("runLint: MSL-Q902 silent when Markspec-disable code did match a suppressed diagnostic", async () => {
  // Body contains "some" → Q302 fires, gets suppressed → no Q902.
  const text = "The system should use some processing mechanism.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Requirement" },
      { key: "Markspec-disable", value: "MSL-Q302" },
      { key: "Rationale", value: "Reviewed and accepted." },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Requirement"]],
      ["Markspec-disable", ["MSL-Q302"]],
      ["Rationale", ["Reviewed and accepted."]],
    ]),
  });
  const result = await runLint({ entries: [entry] });
  const codes = result.diagnostics.map((d) => d.code);
  // Q302 was suppressed and actually matched → Q902 must NOT fire.
  assertEquals(codes.includes("MSL-Q902"), false);
  // Q302 itself must not appear (it was suppressed).
  assertEquals(codes.includes("MSL-Q302"), false);
});

Deno.test("runLint: MSL-Q902 silent when entry has no Markspec-disable", async () => {
  const text = "The system shall process the request within 200 ms.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
  });
  const result = await runLint({ entries: [entry] });
  const codes = result.diagnostics.map((d) => d.code);
  assertEquals(codes.includes("MSL-Q902"), false);
});

Deno.test("runLint: MSL-Q902 emits one diagnostic per unused code", async () => {
  // Disable three codes; body triggers none of them.
  const text = "The system shall process the request within 200 ms.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Requirement" },
      // Q302 (vague-term), Q303 (subjective), Q304 (weak-imperative) — none fire on this body.
      { key: "Markspec-disable", value: "MSL-Q302, MSL-Q303, MSL-Q304" },
      { key: "Rationale", value: "Reviewed and accepted." },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Requirement"]],
      ["Markspec-disable", ["MSL-Q302", "MSL-Q303", "MSL-Q304"]],
      ["Rationale", ["Reviewed and accepted."]],
    ]),
  });
  const result = await runLint({ entries: [entry] });
  const q902s = result.diagnostics.filter((d) => d.code === "MSL-Q902");
  // One Q902 per unused code → 3 total.
  assertEquals(q902s.length, 3);
});

Deno.test("runLint: MSL-Q902 has correct fields (info, score 0, group disable)", async () => {
  const text = "The system shall process the request within 200 ms.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Requirement" },
      { key: "Markspec-disable", value: "MSL-Q302" },
      { key: "Rationale", value: "Reviewed and accepted." },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Requirement"]],
      ["Markspec-disable", ["MSL-Q302"]],
      ["Rationale", ["Reviewed and accepted."]],
    ]),
  });
  const result = await runLint({ entries: [entry] });
  const d = result.diagnostics.find((x) => x.code === "MSL-Q902");
  assertEquals(d !== undefined, true);
  assertEquals(d!.severity, "info");
  assertEquals(d!.scoreContribution, 0);
  assertEquals(d!.group, "disable");
  assertEquals(d!.slug, "disable-unused");
});

Deno.test("runLint: MSL-Q902 does NOT fire for unknown codes (Q901's territory)", async () => {
  // Unknown code 'MSL-ZZZZ' triggers Q901 (unknown-rule). Q902 must NOT
  // ALSO fire on the same token — that would double-diagnose every
  // malformed disable entry.
  const text = "The system shall process the request within 200 ms.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "Requirement" },
      { key: "Markspec-disable", value: "MSL-ZZZZ" },
      { key: "Rationale", value: "Reviewed and accepted." },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["Requirement"]],
      ["Markspec-disable", ["MSL-ZZZZ"]],
      ["Rationale", ["Reviewed and accepted."]],
    ]),
  });
  const result = await runLint({ entries: [entry] });
  // Q901 fires (unknown rule).
  assertEquals(
    result.diagnostics.some((d) => d.code === "MSL-Q901"),
    true,
  );
  // Q902 does NOT also fire on the same token.
  assertEquals(
    result.diagnostics.some((d) => d.code === "MSL-Q902"),
    false,
  );
});

// ---------------------------------------------------------------------------
// Q500 $Identifier corpus-scan hook (issue #502)
// ---------------------------------------------------------------------------

Deno.test("runLint: corpus-scan hook silences Q500 on cross-entry $Identifier", async () => {
  // Entry A: prose-irrelevant; carries one `entity-ref` body token for
  // `$BrakePedalPressed`. In production the parser would emit this token
  // when encountering `$BrakePedalPressed` somewhere in the body; here
  // we synthesise it directly.
  const a = makeEntry({
    displayId: "REQ-001",
    body: "Some unrelated prose.",
    bodyAst: [
      {
        kind: "paragraph",
        content: { text: "Some unrelated prose." },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: 22 },
        },
      },
    ],
    bodyTokens: [
      {
        kind: "entity-ref",
        text: "$BrakePedalPressed",
        convention: "type",
        location: { file: "test.md", line: 1, column: 1 },
      },
    ],
  });
  // Entry B: prose mentions `BrakePedalPressed` capitalized but without
  // the leading `$`, mid-sentence — Q500 would normally fire on it.
  const text = "When triggered, the BrakePedalPressed signal shall propagate.";
  const b = makeEntry({
    displayId: "REQ-002",
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
    location: { file: "test.md", line: 5, column: 1 },
  });
  const result = await runLint({ entries: [a, b] });
  const q500 = result.diagnostics.filter((d) => d.code === "MSL-Q500");
  // The corpus-scan hook resolves `BrakePedalPressed` via A's entity-ref
  // token, so Q500 must not fire on B's prose occurrence.
  assertEquals(q500.length, 0);
});

Deno.test("runLint: corpus-scan hook leaves Q500 firing on truly unknown phrases", async () => {
  // No entity-ref tokens exist for `UnknownTerm` anywhere in the corpus
  // → Q500 must still fire on it.
  const text = "When triggered, the UnknownTerm signal shall propagate.";
  const entry = makeEntry({
    displayId: "REQ-001",
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
  });
  const result = await runLint({ entries: [entry] });
  const q500 = result.diagnostics.filter((d) => d.code === "MSL-Q500");
  assertEquals(q500.length, 1);
  assertEquals(q500[0].message.includes("UnknownTerm"), true);
});

// ---------------------------------------------------------------------------
// #675 — isProseScope threads the profile so profile-typed entries are scoped
// ---------------------------------------------------------------------------

Deno.test("isProseScope: profile-typed entry enters scope only with the profile (#675)", () => {
  // `platform-component` extends Requirement in the profile; its `PLT_` IDs
  // are NOT a core-recognizable prefix, so only the profile's `extends:` chain
  // can classify it. `resolvedCoreType` needs the profile to do that.
  const entry = makeEntry({
    displayId: "PLT_0001",
    type: "platform-component",
    rawAttributes: [
      { key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" },
      { key: "Type", value: "platform-component" },
    ],
    typedAttributes: new Map([
      ["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]],
      ["Type", ["platform-component"]],
    ]),
  });
  // Without the profile the type cannot resolve to a core Specification
  // subtype — the entry is (wrongly, pre-fix) out of scope.
  assertEquals(isProseScope(entry), false);
  // With the profile it walks `extends: Requirement` and enters prose scope.
  assertEquals(
    isProseScope(entry, profileWith("platform-component", "Requirement")),
    true,
  );
});

// ---------------------------------------------------------------------------
// #1039 — isProseScope classifies an entry that only a profile display-ID
// pattern types (`markspec check` passes unclassified entries)
// ---------------------------------------------------------------------------

/** An unclassified `STK_0001` entry: no `Type:` and no `Entry.type`. */
function patternOnlyEntry(body: string): Entry {
  return makeEntry({
    displayId: "STK_0001",
    type: undefined,
    body,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text: body },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: 1 + body.length },
        },
      },
    ],
    rawAttributes: [{ key: "Id", value: "01HGW2Q8MNP3RSTVWXYZABCDEF" }],
    typedAttributes: new Map([["Id", ["01HGW2Q8MNP3RSTVWXYZABCDEF"]]]),
  });
}

Deno.test("isProseScope: a pattern-only entry enters scope with the profile (#1039)", () => {
  // profileWith("stk", ...) declares the display-ID pattern `STK_{n:04d}`.
  const entry = patternOnlyEntry("The system shall log faults.");
  assertEquals(isProseScope(entry, profileWith("stk", "Requirement")), true);
});

Deno.test("isProseScope: a pattern-only entry stays out of scope without a profile (#1039)", () => {
  const entry = patternOnlyEntry("The system shall log faults.");
  assertEquals(isProseScope(entry), false);
});

Deno.test("isProseScope: a pattern-only entry of a non-Specification type stays out of scope (#1039)", () => {
  const entry = patternOnlyEntry("The component logs faults.");
  assertEquals(isProseScope(entry, profileWith("stk", "Component")), false);
});

Deno.test("runLint: an unclassified pattern-only entry gets MSL-Q201 with the profile (#1039)", async () => {
  const entry = patternOnlyEntry("The system should log faults.");
  const result = await runLint({
    entries: [entry],
    profile: profileWith("stk", "Requirement"),
  });
  assertEquals(result.diagnostics.some((d) => d.code === "MSL-Q201"), true);
});

// ---------------------------------------------------------------------------
// #674 f1/f2 — a delivered-corpus entry feeds the resolver indexes but never
// itself produces diagnostics (ADR-030 §D4)
// ---------------------------------------------------------------------------

Deno.test("runLint: corpus entry silences Q500 but emits no diagnostics (#674 f1/f2)", async () => {
  const corpusOrigin: EntryOrigin = {
    kind: "profile",
    profileId: "platform-arch",
    profileVersion: "1.0.0",
  };
  // Corpus entry (origin set): carries a `$Framebus` entity-ref token AND a
  // passive body sentence that WOULD trip MSL-Q300 if it were linted.
  const passive = "The bus shall be exposed by the service.";
  const corpus = makeEntry({
    displayId: "REQ_0900",
    body: passive,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text: passive },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: passive.length },
        },
      },
    ],
    bodyTokens: [
      {
        kind: "entity-ref",
        text: "$Framebus",
        convention: "type",
        location: { file: "corpus.md", line: 1, column: 1 },
      },
    ],
    location: { file: "corpus.md", line: 1, column: 1 },
    origin: corpusOrigin,
  });
  // Project entry: mentions bare "Framebus" mid-sentence — a Q500 candidate.
  const usesText = "The gateway shall publish to the Framebus within 10 ms.";
  const project = makeEntry({
    displayId: "REQ_0500",
    body: usesText,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text: usesText },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: usesText.length },
        },
      },
    ],
    location: { file: "project.md", line: 1, column: 1 },
  });
  const result = await runLint({ entries: [corpus, project] });
  // f1: the corpus `$Framebus` token is indexed (full-set scan), so Q500 does
  // not fire on the project mention.
  assertEquals(
    result.diagnostics.filter((d) => d.code === "MSL-Q500").length,
    0,
  );
  // f2: no diagnostic is located in the corpus file — the corpus is never
  // linted, so its passive sentence never surfaces as MSL-Q300.
  assertEquals(
    result.diagnostics.filter((d) => d.location?.file === "corpus.md").length,
    0,
  );
  assertEquals(result.diagnostics.some((d) => d.code === "MSL-Q300"), false);
  // The score roll-up excludes the corpus entry entirely.
  assertEquals(
    result.score.perEntry.some((e) => e.displayId === "REQ_0900"),
    false,
  );
});

// ---------------------------------------------------------------------------
// #1175 — the profile's capitalized-allow lexicon reaches MSL-Q500
// ---------------------------------------------------------------------------

/** A Requirement entry whose body names `Android` and `Monday`. */
function capitalizedEntry(): Entry {
  const text = "On Monday, the head unit shall start the Android image.";
  return makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
  });
}

/** {@linkcode profileWith} with `capitalized-allow` set to `words`. */
function profileAllowing(words: readonly string[]): EffectiveProfile {
  const base = profileWith("req", "Requirement");
  return {
    ...base,
    prose: {
      lexicons: {
        ...base.prose.lexicons,
        "capitalized-allow": { value: words, origin: "@test/p" },
      },
    },
  };
}

function q500Phrases(
  diagnostics: readonly { code: string; message: string }[],
) {
  return diagnostics.filter((d) => d.code === "MSL-Q500").map((d) =>
    /'([^']+)'/.exec(d.message)?.[1]
  );
}

Deno.test("runLint: with an empty profile list, Q500 fires on Android only (#1175)", async () => {
  const result = await runLint({
    entries: [capitalizedEntry()],
    profile: profileAllowing([]),
  });
  // Monday is in the core baseline; Android is not.
  assertEquals(q500Phrases(result.diagnostics), ["Android"]);
});

Deno.test("runLint: the profile capitalized-allow list silences Q500 (#1175)", async () => {
  const result = await runLint({
    entries: [capitalizedEntry()],
    profile: profileAllowing(["Android"]),
  });
  // The profile list adds to the core baseline: neither word is reported.
  assertEquals(q500Phrases(result.diagnostics), []);
});

Deno.test("runLint: without a profile, Q500 uses the core baseline (#1175)", async () => {
  const result = await runLint({ entries: [capitalizedEntry()] });
  assertEquals(q500Phrases(result.diagnostics), ["Android"]);
});

Deno.test("runLint: an explicit capitalizedAllow replaces baseline and profile lists (#1175)", async () => {
  const result = await runLint({
    entries: [capitalizedEntry()],
    profile: profileAllowing(["Android"]),
    capitalizedAllow: new Set(),
  });
  assertEquals(q500Phrases(result.diagnostics), ["Monday", "Android"]);
});

Deno.test("runLint: a phrase with an unlisted capitalized word is still reported (#1175)", async () => {
  const text = "The Android Gateway shall start within 2 s.";
  const entry = makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
  });
  const result = await runLint({
    entries: [entry],
    profile: profileAllowing(["Android"]),
  });
  assertEquals(q500Phrases(result.diagnostics), ["Android Gateway"]);
});

// ---------------------------------------------------------------------------
// #1176 — the profile's sentence-abbrev lexicon reaches the sentence rules
// ---------------------------------------------------------------------------

/** A Requirement entry whose body is the single paragraph `text`. */
function paragraphEntry(text: string): Entry {
  return makeEntry({
    body: text,
    bodyAst: [
      {
        kind: "paragraph",
        content: { text },
        range: {
          start: { line: 1, column: 1 },
          end: { line: 1, column: text.length },
        },
      },
    ],
  });
}

/** {@linkcode profileWith} with `sentence-abbrev` set to `abbrevs`. */
function profileAbbreviating(abbrevs: readonly string[]): EffectiveProfile {
  const base = profileWith("req", "Requirement");
  return {
    ...base,
    prose: {
      lexicons: {
        ...base.prose.lexicons,
        "sentence-abbrev": { value: abbrevs, origin: "@test/p" },
      },
    },
  };
}

/** `true` when `runLint` reports `code` for `text` under a profile whose
 * sentence-abbrev list is `abbrevs`. */
async function reports(
  text: string,
  abbrevs: readonly string[],
  code: string,
): Promise<boolean> {
  const result = await runLint({
    entries: [paragraphEntry(text)],
    profile: profileAbbreviating(abbrevs),
  });
  return result.diagnostics.some((d) => d.code === code);
}

// `Std.` is not in the core baseline: without the profile list it ends a
// sentence, with it the two sentences are read as one.
const SENTENCE_CASES = [
  {
    rule: "modal (Q200)",
    text:
      "The ECU shall log the fault per Std. The ECU shall report the fault.",
    code: "MSL-Q200",
    split: false,
    joined: true,
  },
  {
    rule: "passive (Q300)",
    text: "The fault is logged per Std. The ECU shall report the fault.",
    code: "MSL-Q300",
    split: false,
    joined: true,
  },
  {
    rule: "EARS (Q104)",
    text: "When the key turns per Std. The ECU shall start the engine.",
    code: "MSL-Q104",
    split: true,
    joined: false,
  },
  {
    rule: "INCOSE (Q402)",
    text:
      "The ECU shall log the fault per Std. The ECU shall report the fault.",
    code: "MSL-Q402",
    split: true,
    joined: false,
  },
];

for (const c of SENTENCE_CASES) {
  Deno.test(`runLint: ${c.rule} splits at an abbreviation the profile does not list (#1176)`, async () => {
    assertEquals(await reports(c.text, [], c.code), c.split);
  });

  Deno.test(`runLint: ${c.rule} does not split at a profile sentence-abbrev (#1176)`, async () => {
    assertEquals(await reports(c.text, ["Std."], c.code), c.joined);
  });
}

Deno.test("runLint: a profile sentence-abbrev list adds to the core baseline (#1176)", async () => {
  // `e.g.` is in the core baseline; the profile lists only `Std.`.
  const text =
    "The ECU shall log the fault e.g. The ECU shall report the fault.";
  assertEquals(await reports(text, ["Std."], "MSL-Q200"), true);
});

Deno.test("runLint: without a profile, the core sentence-abbrev baseline applies (#1176)", async () => {
  const text =
    "The ECU shall log the fault e.g. The ECU shall report the fault.";
  const result = await runLint({ entries: [paragraphEntry(text)] });
  assertEquals(result.diagnostics.some((d) => d.code === "MSL-Q200"), true);
});

Deno.test("runLint: a profile sentence-abbrev matches case-sensitively (#1176)", async () => {
  const text =
    "The ECU shall log the fault per std. The ECU shall report the fault.";
  assertEquals(await reports(text, ["Std."], "MSL-Q200"), false);
});

// Called directly, each sentence rule uses the core baseline: `e.g.` does
// not end a sentence (#1176).
const BASELINE_CASES = [
  {
    rule: "modal",
    run: (e: Entry) => runModalSentenceRules(e),
    text: "The ECU shall log the fault e.g. The ECU shall report the fault.",
    code: "MSL-Q200",
    joined: true,
  },
  {
    rule: "passive",
    run: (e: Entry) => runPassiveRules(e),
    text: "The fault is logged e.g. The ECU shall report the fault.",
    code: "MSL-Q300",
    joined: true,
  },
  {
    rule: "EARS",
    run: (e: Entry) => runEarsRules(e),
    text: "When the key turns e.g. The ECU shall start the engine.",
    code: "MSL-Q104",
    joined: false,
  },
  {
    rule: "INCOSE",
    run: (e: Entry) => runIncoseSentenceRules(e),
    text: "The ECU shall log the fault e.g. The ECU shall report the fault.",
    code: "MSL-Q402",
    joined: false,
  },
];

for (const c of BASELINE_CASES) {
  Deno.test(`${c.rule} rules: the default sentence-abbrev lexicon is the core baseline (#1176)`, () => {
    const found = c.run(paragraphEntry(c.text)).some((d) => d.code === c.code);
    assertEquals(found, c.joined);
  });
}
