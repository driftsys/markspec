import { assertEquals, assertStringIncludes } from "@std/assert";
import { buildCorpusIndex, loadDeliveredCorpus } from "./delivered.ts";
import type { DeliveredDocument } from "../model/mod.ts";

const CORPUS_MD = `- [PLT_0001] Platform core service

  The platform core service shall expose the vehicle state bus.

      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV
`;

const doc = (over: Partial<DeliveredDocument>): DeliveredDocument => ({
  profileId: "platform-arch",
  profileVersion: "1.2.0",
  path: "ref/arch.md",
  absPath: "/cache/platform-arch/ref/arch.md",
  corpus: true,
  description: undefined,
  ...over,
});

Deno.test("loadDeliveredCorpus: parses corpus entries and stamps origin", async () => {
  const { entries, diagnostics } = await loadDeliveredCorpus(
    [doc({})],
    // deno-lint-ignore require-await
    async (
      p,
    ) => (p === "/cache/platform-arch/ref/arch.md" ? CORPUS_MD : undefined),
  );
  assertEquals(diagnostics.filter((d) => d.severity === "error"), []);
  assertEquals(entries.length, 1);
  assertEquals(entries[0].displayId, "PLT_0001");
  assertEquals(entries[0].origin, {
    kind: "profile",
    profileId: "platform-arch",
    profileVersion: "1.2.0",
  });
});

Deno.test("loadDeliveredCorpus: a delivered file symlinked outside baseDir is rejected PROFILE-DELIVERS-005, secret never read (#699)", async () => {
  const base = await Deno.makeTempDir();
  const outside = await Deno.makeTempDir();
  try {
    // A secret file OUTSIDE the profile package, shaped as a valid entry so
    // that if it were ingested it would surface as an entry in the graph.
    const secret = `${outside}/secret.md`;
    await Deno.writeTextFile(
      secret,
      `- [SECRET_0001] Leaked private key\n\n  Body.\n\n      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV\n`,
    );
    // The profile "delivers" ref/arch.md, which is actually a symlink to it.
    await Deno.mkdir(`${base}/ref`);
    const linkPath = `${base}/ref/arch.md`;
    await Deno.symlink(secret, linkPath);

    const { entries, documents, diagnostics } = await loadDeliveredCorpus(
      [doc({ absPath: linkPath, baseDir: base, path: "ref/arch.md" })],
      async (p) => {
        try {
          return await Deno.readTextFile(p);
        } catch {
          return undefined;
        }
      },
      (p) => Deno.realPath(p),
    );

    assertEquals(
      entries.length,
      0,
      "symlinked-out corpus must not be ingested",
    );
    assertEquals(documents, []);
    assertEquals(
      diagnostics.some((d) => d.code === "PROFILE-DELIVERS-005"),
      true,
      `expected PROFILE-DELIVERS-005, got ${JSON.stringify(diagnostics)}`,
    );
  } finally {
    await Deno.remove(base, { recursive: true });
    await Deno.remove(outside, { recursive: true });
  }
});

Deno.test("loadDeliveredCorpus: missing corpus file is PROFILE-DELIVERS-001 error", async () => {
  const { entries, diagnostics } = await loadDeliveredCorpus(
    [doc({})],
    // deno-lint-ignore require-await
    async () => undefined,
  );
  assertEquals(entries, []);
  assertEquals(diagnostics[0].code, "PROFILE-DELIVERS-001");
  assertEquals(diagnostics[0].severity, "error");
  assertStringIncludes(diagnostics[0].message, "platform-arch@1.2.0");
});

Deno.test("loadDeliveredCorpus: missing docs-only file is PROFILE-DELIVERS-002 warning", async () => {
  const { diagnostics } = await loadDeliveredCorpus(
    [doc({ corpus: false, path: "ref/guide.md", absPath: "/x/guide.md" })],
    // deno-lint-ignore require-await
    async () => undefined,
  );
  assertEquals(diagnostics[0].code, "PROFILE-DELIVERS-002");
  assertEquals(diagnostics[0].severity, "warning");
});

Deno.test("loadDeliveredCorpus: docs-only file is never parsed", async () => {
  const { entries, documents } = await loadDeliveredCorpus(
    [doc({ corpus: false })],
    // deno-lint-ignore require-await
    async () => CORPUS_MD,
  );
  assertEquals(entries, []);
  assertEquals(documents, []);
});

/**
 * Fixture whose malformed typl fence makes the parser emit a TYPL-007
 * diagnostic (same fixture family as "typl parse error is bridged to
 * file-relative diagnostic" in `core/parser/markdown_test.ts`). Chosen
 * because it reliably produces a parse-level diagnostic — an invalid
 * `Id:` value alone does not (that is a validator concern).
 */
const CORPUS_MD_WITH_DIAG = [
  "- [PLT_0002] Bad typl",
  "",
  "  Body.",
  "",
  "  ```typl",
  "  $X : blah int[0..]",
  "  ```",
  "",
  "      Id: 01ARZ3NDEKTSV4RRFFQ69G5FAV",
  "",
].join("\n");

Deno.test("loadDeliveredCorpus: corpus parse diagnostics are attributed", async () => {
  const { diagnostics } = await loadDeliveredCorpus(
    [doc({})],
    // deno-lint-ignore require-await
    async () => CORPUS_MD_WITH_DIAG,
  );
  assertEquals(
    diagnostics.length > 0,
    true,
    "fixture must produce at least one diagnostic",
  );
  for (const d of diagnostics) {
    assertStringIncludes(d.message, "delivered by platform-arch@1.2.0:");
  }
});

Deno.test("buildCorpusIndex: keyed by absPath", () => {
  const d = doc({});
  assertEquals(buildCorpusIndex([d]).get(d.absPath), d);
});

Deno.test("loadDeliveredCorpus: returns the text of each corpus file it read (#1156)", async () => {
  const { entries, documents } = await loadDeliveredCorpus(
    [
      doc({ absPath: "/p/glossary.md", path: "glossary.md" }),
      doc({ absPath: "/p/missing.md", path: "missing.md" }),
      doc({ absPath: "/p/terms.md", path: "terms.md" }),
    ],
    // deno-lint-ignore require-await
    async (p) => p === "/p/missing.md" ? undefined : `# ${p}\n`,
  );
  assertEquals(entries, []);
  assertEquals(documents, [
    { file: "/p/glossary.md", content: "# /p/glossary.md\n" },
    { file: "/p/terms.md", content: "# /p/terms.md\n" },
  ]);
});
