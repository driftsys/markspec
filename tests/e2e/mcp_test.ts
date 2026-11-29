/**
 * @module tests/e2e/mcp_test
 *
 * End-to-end tests for `markspec mcp`. Spawns the CLI as a subprocess and
 * exchanges real MCP JSON-RPC messages over stdio.
 *
 * Boundary: this file imports nothing from packages/markspec/ — it interacts
 * exclusively through Deno.Command.
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl } from "@std/path";

const CLI_ENTRY = fromFileUrl(
  new URL("../../packages/markspec/main.ts", import.meta.url),
);

const PROJECT_YAML = `name: e2e\nversion: 0.0.1\n`;

const FIXTURE_DOC = `# Stakeholder requirements

- [STK_E2E_0001] Stop on collision

  Body.

      Id: 01HGW2Q8MNP3RSTVWXYZABCDEF
`;

interface RpcResponse {
  jsonrpc: "2.0";
  id?: number;
  result?: unknown;
  error?: { code: number; message: string };
  method?: string;
  params?: unknown;
}

/** Manage a running `markspec mcp` subprocess. */
class McpProcess {
  private proc: Deno.ChildProcess;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private buffer = "";
  private pending = new Map<number, (msg: RpcResponse) => void>();
  private notifications: RpcResponse[] = [];
  private nextId = 1;

  constructor(cwd: string) {
    const cmd = new Deno.Command("deno", {
      args: [
        "run",
        "--allow-read",
        "--allow-write",
        "--allow-env",
        "--allow-net",
        "--allow-ffi",
        CLI_ENTRY,
        "mcp",
      ],
      cwd,
      stdin: "piped",
      stdout: "piped",
      stderr: "piped",
    });
    this.proc = cmd.spawn();
    this.writer = this.proc.stdin.getWriter();
    // Drain stderr so it doesn't leak when the process exits.
    void this.proc.stderr.pipeTo(
      new WritableStream({ write() {} }),
    ).catch(() => {});
    this.readLoop();
  }

  private async readLoop(): Promise<void> {
    const reader = this.proc.stdout.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      this.buffer += decoder.decode(value);
      for (;;) {
        const newlineIdx = this.buffer.indexOf("\n");
        if (newlineIdx < 0) break;
        const line = this.buffer.slice(0, newlineIdx).trim();
        this.buffer = this.buffer.slice(newlineIdx + 1);
        if (!line) continue;
        let msg: RpcResponse;
        try {
          msg = JSON.parse(line) as RpcResponse;
        } catch {
          continue;
        }
        if (typeof msg.id === "number" && this.pending.has(msg.id)) {
          this.pending.get(msg.id)!(msg);
          this.pending.delete(msg.id);
        } else if (msg.method) {
          this.notifications.push(msg);
        }
      }
    }
  }

  async request(method: string, params: unknown): Promise<RpcResponse> {
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    const promise = new Promise<RpcResponse>((resolve) => {
      this.pending.set(id, resolve);
    });
    await this.writer.write(new TextEncoder().encode(payload + "\n"));
    return await promise;
  }

  async notify(method: string, params: unknown): Promise<void> {
    const payload = JSON.stringify({ jsonrpc: "2.0", method, params });
    await this.writer.write(new TextEncoder().encode(payload + "\n"));
  }

  drainNotifications(): RpcResponse[] {
    const out = this.notifications.slice();
    this.notifications.length = 0;
    return out;
  }

  async close(): Promise<void> {
    try {
      await this.writer.close();
    } catch { /* already closed */ }
    try {
      this.proc.kill("SIGTERM");
    } catch { /* already exited */ }
    await this.proc.status;
  }
}

/** Create a fixture project in a temp dir and start the server. */
async function setup(): Promise<
  { proc: McpProcess; cwd: string; initResponse: RpcResponse }
> {
  const dir = await Deno.makeTempDir();
  await Deno.writeTextFile(`${dir}/project.yaml`, PROJECT_YAML);
  await Deno.writeTextFile(`${dir}/req.md`, FIXTURE_DOC);
  const proc = new McpProcess(dir);
  const initResponse = await proc.request("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "test", version: "0.0.1" },
  });
  await proc.notify("notifications/initialized", {});
  return { proc, cwd: dir, initResponse };
}

Deno.test("mcp: initialize advertises resources and tools capabilities", async () => {
  const { proc, cwd, initResponse } = await setup();
  try {
    // deno-lint-ignore no-explicit-any
    const caps = (initResponse.result as any).capabilities;
    assertEquals(typeof caps.resources, "object");
    assertEquals(typeof caps.tools, "object");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp: initialize returns top-level instructions guiding agent use", async () => {
  const { proc, cwd, initResponse } = await setup();
  try {
    // deno-lint-ignore no-explicit-any
    const instructions = (initResponse.result as any).instructions as
      | string
      | undefined;
    assertEquals(typeof instructions, "string");
    assertStringIncludes(instructions!, "entry_search");
    assertStringIncludes(instructions!, "markspec://entry/");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp: every tool advertises read-only annotations", async () => {
  const { proc, cwd } = await setup();
  try {
    const resp = await proc.request("tools/list", {});
    // deno-lint-ignore no-explicit-any
    const tools = (resp.result as any).tools as Array<{
      name: string;
      annotations?: {
        readOnlyHint?: boolean;
        destructiveHint?: boolean;
        idempotentHint?: boolean;
        openWorldHint?: boolean;
      };
    }>;
    for (const tool of tools) {
      assertEquals(
        tool.annotations?.readOnlyHint,
        true,
        `${tool.name} should declare readOnlyHint: true`,
      );
      assertEquals(
        tool.annotations?.destructiveHint,
        false,
        `${tool.name} should declare destructiveHint: false`,
      );
      assertEquals(
        tool.annotations?.openWorldHint,
        false,
        `${tool.name} should declare openWorldHint: false`,
      );
    }
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp: tools/list returns all nine tools", async () => {
  const { proc, cwd } = await setup();
  try {
    const resp = await proc.request("tools/list", {});
    // deno-lint-ignore no-explicit-any
    const tools = (resp.result as any).tools as Array<{ name: string }>;
    const names = tools.map((t) => t.name).sort();
    assertEquals(names, [
      "entry_context",
      "entry_list",
      "entry_neighborhood",
      "entry_search",
      "entry_show",
      "markspec_refresh",
      "profile_describe",
      "project_list",
      "validate",
    ]);
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp: resources/list returns profile, entries, and per-entry URIs", async () => {
  const { proc, cwd } = await setup();
  try {
    const resp = await proc.request("resources/list", {});
    // deno-lint-ignore no-explicit-any
    const resources = (resp.result as any).resources as Array<
      { uri: string }
    >;
    const uris = resources.map((r) => r.uri).sort();
    assertEquals(uris.includes("markspec://profile"), true);
    assertEquals(uris.includes("markspec://entries"), true);
    assertEquals(
      uris.includes("markspec://entry/STK_E2E_0001"),
      true,
    );
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp: resources/read on entry returns Markdown body", async () => {
  const { proc, cwd } = await setup();
  try {
    const resp = await proc.request("resources/read", {
      uri: "markspec://entry/STK_E2E_0001",
    });
    // deno-lint-ignore no-explicit-any
    const contents = (resp.result as any).contents as Array<
      { text: string; mimeType: string }
    >;
    assertEquals(contents[0].mimeType, "text/markdown");
    assertStringIncludes(
      contents[0].text,
      "# STK_E2E_0001 — Stop on collision",
    );
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp: tools/call entry_search returns ranked matches", async () => {
  const { proc, cwd } = await setup();
  try {
    const resp = await proc.request("tools/call", {
      name: "entry_search",
      arguments: { query: "collision" },
    });
    // deno-lint-ignore no-explicit-any
    const content = (resp.result as any).content as Array<{ text: string }>;
    assertStringIncludes(content[0].text, "STK_E2E_0001");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp: tools/call entry_search matches body text", async () => {
  const { proc, cwd } = await setup();
  try {
    const resp = await proc.request("tools/call", {
      name: "entry_search",
      arguments: { query: "body" },
    });
    // deno-lint-ignore no-explicit-any
    const content = (resp.result as any).content as Array<{ text: string }>;
    assertStringIncludes(content[0].text, "STK_E2E_0001");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp: tools/call validate returns clean report", async () => {
  const { proc, cwd } = await setup();
  try {
    const resp = await proc.request("tools/call", {
      name: "validate",
      arguments: {},
    });
    // deno-lint-ignore no-explicit-any
    const content = (resp.result as any).content as Array<{ text: string }>;
    assertStringIncludes(content[0].text, "All 1 entries pass validation");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp: file edit + markspec_refresh fires resources/updated", async () => {
  const { proc, cwd } = await setup();
  try {
    // Edit the fixture file: add a second entry.
    await Deno.writeTextFile(
      `${cwd}/req.md`,
      FIXTURE_DOC +
        `\n- [STK_E2E_0002] Second\n\n  Body.\n\n      Id: 01HGW2Q8MNP3RSTVWXYZABCDEG\n`,
    );

    // Retry the refresh up to 5 times with short delays. On slow CI
    // runners the subprocess's view of the file system can lag behind
    // the test's `writeTextFile` by tens of milliseconds; a single
    // refresh call can race and report the pre-edit entry count.
    let lastText = "";
    for (let attempt = 0; attempt < 5; attempt++) {
      const resp = await proc.request("tools/call", {
        name: "markspec_refresh",
        arguments: {},
      });
      // deno-lint-ignore no-explicit-any
      const content = (resp.result as any).content as Array<{ text: string }>;
      lastText = content[0].text;
      if (lastText.includes("2 entries")) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assertStringIncludes(lastText, "2 entries");

    // Subscription handlers fire on the next microtask after the tool call
    // response; give the runtime up to ~500ms to flush them before draining.
    const deadline = performance.now() + 500;
    let methods: (string | undefined)[] = [];
    while (performance.now() < deadline) {
      methods = proc.drainNotifications().map((n) => n.method);
      if (methods.includes("notifications/resources/list_changed")) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assertEquals(
      methods.includes("notifications/resources/list_changed"),
      true,
    );
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp: touching a file without changing content does not break results", async () => {
  const { proc, cwd } = await setup();
  try {
    // Warm up the cache.
    const r1 = await proc.request("tools/call", {
      name: "entry_search",
      arguments: { query: "collision" },
    });
    // deno-lint-ignore no-explicit-any
    const c1 = (r1.result as any).content as Array<{ text: string }>;
    assertStringIncludes(c1[0].text, "STK_E2E_0001");

    // Touch the file: write same content back → mtime bumped, hash unchanged.
    const content = await Deno.readTextFile(`${cwd}/req.md`);
    await Deno.writeTextFile(`${cwd}/req.md`, content);

    // SHA256 gate: next search should still return the same entry.
    const r2 = await proc.request("tools/call", {
      name: "entry_search",
      arguments: { query: "collision" },
    });
    // deno-lint-ignore no-explicit-any
    const c2 = (r2.result as any).content as Array<{ text: string }>;
    assertStringIncludes(c2[0].text, "STK_E2E_0001");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

/** Create a non-MarkSpec workspace (no project.yaml, no .markspec.yaml). */
async function setupGated(): Promise<
  { proc: McpProcess; cwd: string; initResponse: RpcResponse }
> {
  const dir = await Deno.makeTempDir();
  // Deliberately do NOT create project.yaml or .markspec.yaml.
  const proc = new McpProcess(dir);
  const initResponse = await proc.request("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "test", version: "0.0.1" },
  });
  await proc.notify("notifications/initialized", {});
  return { proc, cwd: dir, initResponse };
}

Deno.test("mcp soft-gate: tools/call returns canonical message in non-MarkSpec workspace", async () => {
  const { proc, cwd } = await setupGated();
  try {
    const resp = await proc.request("tools/call", {
      name: "entry_search",
      arguments: { query: "anything" },
    });
    // deno-lint-ignore no-explicit-any
    const result = resp.result as any;
    // Per ADR-023 §6.2: returned as normal content, NOT isError: true.
    assertEquals(result.isError, undefined);
    assertEquals(result.content[0].type, "text");
    assertStringIncludes(result.content[0].text, "No MarkSpec project found");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp soft-gate: resources/read returns text/plain soft-gate content in non-MarkSpec workspace", async () => {
  const { proc, cwd } = await setupGated();
  try {
    const resp = await proc.request("resources/read", {
      uri: "markspec://entries",
    });
    // deno-lint-ignore no-explicit-any
    const contents = (resp.result as any).contents as Array<
      { text: string; mimeType: string }
    >;
    assertEquals(contents[0].mimeType, "text/plain");
    assertStringIncludes(contents[0].text, "No MarkSpec project found");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp soft-gate: resources/list returns empty in non-MarkSpec workspace", async () => {
  const { proc, cwd } = await setupGated();
  try {
    const resp = await proc.request("resources/list", {});
    // deno-lint-ignore no-explicit-any
    const resources = (resp.result as any).resources as Array<{ uri: string }>;
    assertEquals(resources, []);
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp soft-gate: initialize still succeeds in non-MarkSpec workspace (D2 soft, not D1 hard)", async () => {
  const { proc, cwd, initResponse } = await setupGated();
  try {
    // Server must still start, advertise capabilities, and return instructions
    // per ADR-023 decision to choose D2 (soft) over D1 (hard refuse-to-start).
    // deno-lint-ignore no-explicit-any
    const caps = (initResponse.result as any).capabilities;
    assertEquals(typeof caps.tools, "object");
    // deno-lint-ignore no-explicit-any
    const instructions = (initResponse.result as any).instructions as string;
    assertStringIncludes(instructions, "TRIGGER when");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

// ---------------------------------------------------------------------------
// Several projects below the start folder
// ---------------------------------------------------------------------------

const MARKSPEC_YAML = `profiles: []\n`;

/** Write one project folder `name` holding `STK_0001` titled `title`. */
async function writeProject(
  parent: string,
  name: string,
  title: string,
  ulid: string,
): Promise<void> {
  await Deno.mkdir(`${parent}/${name}`, { recursive: true });
  await Deno.writeTextFile(`${parent}/${name}/project.yaml`, PROJECT_YAML);
  await Deno.writeTextFile(`${parent}/${name}/.markspec.yaml`, MARKSPEC_YAML);
  await Deno.writeTextFile(
    `${parent}/${name}/req.md`,
    `# Requirements\n\n- [STK_0001] ${title}\n\n  Body.\n\n      Id: ${ulid}\n`,
  );
}

/** Start the server with `cwd` as its working folder. */
async function startIn(cwd: string): Promise<McpProcess> {
  const proc = new McpProcess(cwd);
  await proc.request("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "test", version: "0.0.1" },
  });
  await proc.notify("notifications/initialized", {});
  return proc;
}

/** Create projects `a` ("Alpha") and `b` ("Beta") below a temp folder and
 * start the server in that parent folder. */
async function setupMulti(): Promise<{ proc: McpProcess; cwd: string }> {
  const dir = await Deno.makeTempDir();
  await writeProject(dir, "a", "Alpha", "01HGW2Q8MNP3RSTVWXYZABCDEF");
  await writeProject(dir, "b", "Beta", "01HGW2Q8MNP3RSTVWXYZABCDEG");
  return { proc: await startIn(dir), cwd: dir };
}

/** Call a tool and return the text of its first content item. */
async function callTool(
  proc: McpProcess,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const resp = await proc.request("tools/call", { name, arguments: args });
  // deno-lint-ignore no-explicit-any
  return ((resp.result as any).content as Array<{ text: string }>)[0].text;
}

Deno.test("mcp multi: project_list shows a and b", async () => {
  const { proc, cwd } = await setupMulti();
  try {
    const text = await callTool(proc, "project_list", {});
    const labels = text.trim().split("\n").map((line) => line.split(" — ")[0]);
    assertEquals(labels, ["- a", "- b"]);
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp multi: entry_show STK_0001 returns both projects", async () => {
  const { proc, cwd } = await setupMulti();
  try {
    const text = await callTool(proc, "entry_show", { id: "STK_0001" });
    assertStringIncludes(text, "## Project: a");
    assertStringIncludes(text, "## Project: b");
    assertStringIncludes(text, "Alpha");
    assertStringIncludes(text, "Beta");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test('mcp multi: project "a" narrows to Alpha', async () => {
  const { proc, cwd } = await setupMulti();
  try {
    const text = await callTool(proc, "entry_show", {
      id: "STK_0001",
      project: "a",
    });
    assertStringIncludes(text, "Alpha");
    assertEquals(text.includes("Beta"), false);
    assertEquals(text.includes("## Project:"), false);
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp multi: validate reports per project with no MSL-R014", async () => {
  const { proc, cwd } = await setupMulti();
  try {
    const text = await callTool(proc, "validate", {});
    assertStringIncludes(text, "## Project: a");
    assertStringIncludes(text, "## Project: b");
    assertEquals(text.includes("MSL-R014"), false);
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp multi: starting inside a/ gives single-project output", async () => {
  const dir = await Deno.makeTempDir();
  await writeProject(dir, "a", "Alpha", "01HGW2Q8MNP3RSTVWXYZABCDEF");
  await writeProject(dir, "b", "Beta", "01HGW2Q8MNP3RSTVWXYZABCDEG");
  const proc = await startIn(`${dir}/a`);
  try {
    const text = await callTool(proc, "entry_show", { id: "STK_0001" });
    assertStringIncludes(text, "Alpha");
    assertEquals(text.includes("## Project:"), false);
    assertEquals(text.includes("Beta"), false);
  } finally {
    await proc.close();
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("markspec_refresh: rediscovers projects", async () => {
  const { proc, cwd } = await setupMulti();
  try {
    const labelsOf = (text: string) =>
      text.trim().split("\n").map((line) => line.split(" — ")[0]);
    assertEquals(labelsOf(await callTool(proc, "project_list", {})), [
      "- a",
      "- b",
    ]);
    await writeProject(cwd, "c", "Gamma", "01HGW2Q8MNP3RSTVWXYZABCDEH");
    await callTool(proc, "markspec_refresh", {});
    assertEquals(labelsOf(await callTool(proc, "project_list", {})), [
      "- a",
      "- b",
      "- c",
    ]);
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test("mcp multi: resources list STK_0001 once and read it from both projects", async () => {
  const { proc, cwd } = await setupMulti();
  try {
    const list = await proc.request("resources/list", {});
    // deno-lint-ignore no-explicit-any
    const uris = ((list.result as any).resources as Array<{ uri: string }>)
      .map((r) => r.uri);
    assertEquals(
      uris.filter((uri) => uri === "markspec://entry/STK_0001").length,
      1,
    );
    const read = await proc.request("resources/read", {
      uri: "markspec://entry/STK_0001",
    });
    // deno-lint-ignore no-explicit-any
    const text = ((read.result as any).contents as Array<{ text: string }>)[0]
      .text;
    assertStringIncludes(text, "## Project: a");
    assertStringIncludes(text, "## Project: b");
  } finally {
    await proc.close();
    await Deno.remove(cwd, { recursive: true });
  }
});

Deno.test('mcp: an empty discovery boundary compiles no entry (exclude: ["**"])', async () => {
  const dir = await Deno.makeTempDir();
  await Deno.writeTextFile(`${dir}/project.yaml`, PROJECT_YAML);
  await Deno.writeTextFile(
    `${dir}/.markspec.yaml`,
    'profiles: []\nexclude: ["**"]\n',
  );
  await Deno.mkdir(`${dir}/docs`);
  await Deno.writeTextFile(`${dir}/docs/req.md`, FIXTURE_DOC);
  const proc = new McpProcess(dir);
  try {
    await proc.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test", version: "0.0.1" },
    });
    await proc.notify("notifications/initialized", {});
    const resp = await proc.request("resources/list", {});
    // deno-lint-ignore no-explicit-any
    const uris = ((resp.result as any).resources as Array<{ uri: string }>)
      .map((r) => r.uri);
    assertEquals(uris.includes("markspec://entry/STK_E2E_0001"), false);
  } finally {
    await proc.close();
    await Deno.remove(dir, { recursive: true });
  }
});
