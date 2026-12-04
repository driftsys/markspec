import { assertEquals } from "@std/assert";
import { inferLockedAttributes } from "./locked_attributes.ts";
import type { Mapping } from "./mapping.ts";

const M: Mapping = {
  schema: 1,
  system: "jira",
  direction: "bidirectional",
  identity: { externalIdScheme: "jira" },
  attributes: [
    {
      markspec: "Title",
      external: "summary",
      direction: "bidirectional",
      locked: false,
    },
    {
      markspec: "Labels",
      external: "labels",
      direction: "inbound",
      locked: true,
    },
    {
      markspec: "Derived-from",
      external: "parent",
      direction: "outbound",
      locked: false,
    },
  ],
  conflict: { default: "manual" },
  cache: { ttlMs: 15 * 60 * 1000 },
  sourcePath: "jira.yaml",
  sources: ["jira.yaml"],
};

Deno.test("inferLockedAttributes: inbound + locked:true attrs are locked", () => {
  const locked = inferLockedAttributes(M);
  assertEquals(locked.has("Labels"), true);
});

Deno.test("inferLockedAttributes: outbound attrs are not locked", () => {
  const locked = inferLockedAttributes(M);
  assertEquals(locked.has("Derived-from"), false);
});

Deno.test("inferLockedAttributes: bidirectional without locked:true is not locked", () => {
  const locked = inferLockedAttributes(M);
  assertEquals(locked.has("Title"), false);
});

Deno.test("inferLockedAttributes: inbound system implies all mapped attrs locked", () => {
  // When the merge finalizes a mapping, rows without a direction inherit the
  // effective system direction. This fixture simulates an inbound system after
  // that step while preserving the explicit outbound override.
  const inboundMap: Mapping = {
    ...M,
    direction: "inbound",
    attributes: M.attributes.map((a) =>
      a.direction === "bidirectional" ? { ...a, direction: "inbound" } : a
    ),
  };
  const locked = inferLockedAttributes(inboundMap);
  assertEquals(locked.has("Title"), true);
  assertEquals(locked.has("Labels"), true);
  // Outbound per-attribute override still wins.
  assertEquals(locked.has("Derived-from"), false);
});
