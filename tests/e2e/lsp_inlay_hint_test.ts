// tests/e2e/lsp_inlay_hint_test.ts

/**
 * @module tests/e2e/lsp_inlay_hint_test
 *
 * E2E test for `textDocument/inlayHint` — drives the LSP via JSON-RPC
 * and verifies hint emission for the two kinds defined by spec §5.2.
 */

import {
  assert,
  assertEquals,
  assertExists,
  assertStringIncludes,
} from "@std/assert";
import { join, toFileUrl } from "@std/path";
import { LspTestClient } from "./lsp_helpers.ts";

interface InlayHint {
  position: { line: number; character: number };
  label: string;
  kind?: number;
  paddingLeft?: boolean;
  paddingRight?: boolean;
}

Deno.test("lsp inlayHint: dependents hint appears for referenced entry", async () => {
  const md = `- [STK_AEB_0001] Target requirement

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF

- [SAD_AEB_0001] Child architecture item

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
      Satisfies: STK_AEB_0001
`;
  const client = await LspTestClient.create({
    "project.yaml": "name: test-project\n",
    "reqs.md": md,
  });
  try {
    await client.initialize();

    const fileUri = toFileUrl(join(client.workDir, "reqs.md")).href;
    await client.notify("textDocument/didOpen", {
      textDocument: {
        uri: fileUri,
        languageId: "markdown",
        version: 1,
        text: md,
      },
    });
    await new Promise((r) => setTimeout(r, 500));

    const hints = await client.request("textDocument/inlayHint", {
      textDocument: { uri: fileUri },
      range: {
        start: { line: 0, character: 0 },
        end: { line: 100, character: 0 },
      },
    }) as InlayHint[];

    assertExists(hints);
    const depHint = hints.find((h) =>
      h.label.startsWith("(") && h.label.includes("dependent")
    );
    assert(
      depHint !== undefined,
      `Expected a dependents hint, got: ${
        JSON.stringify(hints.map((h) => h.label))
      }`,
    );
    assertEquals(depHint?.label, "(1 dependent)");
  } finally {
    await client.shutdown();
  }
});

Deno.test("lsp inlayHint: returns empty array for non-MarkSpec file", async () => {
  const client = await LspTestClient.create({
    "project.yaml": "name: test-project\n",
    "config.json": '{"k":1}\n',
  });
  try {
    await client.initialize();

    const fileUri = toFileUrl(join(client.workDir, "config.json")).href;
    await client.notify("textDocument/didOpen", {
      textDocument: {
        uri: fileUri,
        languageId: "json",
        version: 1,
        text: '{"k":1}\n',
      },
    });

    const hints = await client.request("textDocument/inlayHint", {
      textDocument: { uri: fileUri },
      range: {
        start: { line: 0, character: 0 },
        end: { line: 100, character: 0 },
      },
    }) as InlayHint[];

    assertEquals(hints, []);
  } finally {
    await client.shutdown();
  }
});

Deno.test("lsp inlayHint: a cross-file Satisfies edge triggers workspace/inlayHint/refresh", async () => {
  // Regression test for #752: same staleness class as the codeLens
  // refresh test — opening a second file that adds a Satisfies edge
  // to an already-open target must invalidate that target's cached
  // "(N dependents)" inlay hint. The server can only do that by
  // sending `workspace/inlayHint/refresh` (LSP 3.16+).
  const targetMd = `- [STK_AEB_0001] Target requirement

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const client = await LspTestClient.create({
    "project.yaml": "name: test-project\n",
    "target.md": targetMd,
  });
  try {
    await client.initialize();

    const targetUri = toFileUrl(join(client.workDir, "target.md")).href;
    await client.notify("textDocument/didOpen", {
      textDocument: {
        uri: targetUri,
        languageId: "markdown",
        version: 1,
        text: targetMd,
      },
    });
    await new Promise((r) => setTimeout(r, 500));

    const childMd = `- [SAD_AEB_0001] Child architecture item

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG
      Satisfies: STK_AEB_0001
`;
    const childUri = toFileUrl(join(client.workDir, "child.md")).href;
    await client.notify("textDocument/didOpen", {
      textDocument: {
        uri: childUri,
        languageId: "markdown",
        version: 1,
        text: childMd,
      },
    });

    await client.waitForNotification("workspace/inlayHint/refresh", 5000);
  } finally {
    await client.shutdown();
  }
});

Deno.test("lsp inlayHint: isolated entry yields no hints", async () => {
  // Single entry, no Satisfies refs, default-profile opted out → no
  // type inference, no dependents.
  const md = `- [STK_AEB_0001] Isolated requirement

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const client = await LspTestClient.create({
    "project.yaml": "name: test-project\n",
    ".markspec.yaml": "default-profile: false\nprofiles: []\n",
    "reqs.md": md,
  });
  try {
    await client.initialize();

    const fileUri = toFileUrl(join(client.workDir, "reqs.md")).href;
    await client.notify("textDocument/didOpen", {
      textDocument: {
        uri: fileUri,
        languageId: "markdown",
        version: 1,
        text: md,
      },
    });
    await new Promise((r) => setTimeout(r, 500));

    const hints = await client.request("textDocument/inlayHint", {
      textDocument: { uri: fileUri },
      range: {
        start: { line: 0, character: 0 },
        end: { line: 100, character: 0 },
      },
    }) as InlayHint[];

    assertEquals(hints, []);
  } finally {
    await client.shutdown();
  }
});

Deno.test("lsp defaults: hints and hover show inherited values and refresh on config change", async () => {
  const md = `---
labels: [document]
---

- [STK_AEB_0001] Requirement

  The controller shall record each command.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;
  const config = (discipline: string) =>
    `default-profile: false
profiles: [./profile]
default-attributes:
  Discipline: ${discipline}
`;
  const client = await LspTestClient.create({
    "project.yaml": "name: test-project\n",
    ".markspec.yaml": config("software") + "  Unknown: ignored\n",
    "profile/markspec.yaml": `id: "@test/defaults"
version: 1.0.0
markspec-schema: "1"
profile:
  attributes:
    - name: Status
      type: text
      default: draft
`,
    "reqs.md": md,
  });
  try {
    await client.initialize();
    await client.waitForNotification("markspec/indexed", 15000);
    const uri = toFileUrl(join(client.workDir, "reqs.md")).href;
    const configPath = join(client.workDir, ".markspec.yaml");
    const configUri = toFileUrl(configPath).href;
    assertEquals(client.latestDiagnosticsFor(configUri)?.map((d) => d.code), [
      "MSL-A061",
    ]);
    const initialPublishes = client.publishCountFor(uri);
    await client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "markdown", version: 1, text: md },
    });
    await client.waitUntil(
      () =>
        client.publishCountFor(uri) > initialPublishes &&
        client.latestPublishIsCrossFile(uri),
      "cross-file validation of the opened buffer",
    );
    const hints = async () =>
      await client.request("textDocument/inlayHint", {
        textDocument: { uri },
        range: {
          start: { line: 0, character: 0 },
          end: { line: 7, character: 0 },
        },
      }) as InlayHint[];
    const hover = async () =>
      await client.request("textDocument/hover", {
        textDocument: { uri },
        position: { line: 4, character: 5 },
      }) as { contents: { value: string } };

    const labels = [
      "Discipline: software (from .markspec.yaml)",
      "Labels: document (from front matter)",
      "Status: draft (from profile @test/defaults)",
    ];
    const initialHints = await hints();
    const initialHover = (await hover()).contents.value;
    for (const label of labels) {
      const hint = initialHints.find((h) => h.label === label);
      assertExists(hint, JSON.stringify(initialHints));
      assertEquals(hint.position, {
        line: 4,
        character: md.split("\n")[4].length,
      });
      assertStringIncludes(initialHover, label);
    }

    const initialRefreshes =
      client.receivedParams("workspace/inlayHint/refresh").length;
    await Deno.writeTextFile(configPath, config("hardware"));
    await client.notify("workspace/didChangeWatchedFiles", {
      changes: [{ uri: configUri, type: 2 }],
    });
    await client.waitUntil(
      () =>
        client.latestDiagnosticsFor(configUri)?.length === 0 &&
        client.receivedParams("workspace/inlayHint/refresh").length >
          initialRefreshes,
      "config diagnostic cleared and inlay hints refreshed",
    );
    const updated = (await hints()).map((hint) => hint.label);
    assert(
      updated.includes("Discipline: hardware (from .markspec.yaml)"),
      JSON.stringify(updated),
    );
    assert(!updated.includes(labels[0]));
    assertStringIncludes(
      (await hover()).contents.value,
      "Discipline: hardware (from .markspec.yaml)",
    );
  } finally {
    await client.shutdown();
  }
});
