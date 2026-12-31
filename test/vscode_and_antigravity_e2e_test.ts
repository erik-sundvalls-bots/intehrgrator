import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { copy, walk } from "@std/fs";
import { dirname, fromFileUrl, join } from "@std/path";
import { ExtensionAgentHost } from "../extension/agent_host.ts";
import { loadFileProject } from "../src/workbench/file_project.ts";

const root = join(dirname(fromFileUrl(import.meta.url)), "..");
const exampleProjectDir = join(root, "examples", "file-project");
const fileProjectScript = join(root, "scripts", "file-project.ts");
const mcpStdioScript = join(root, "src", "agent", "mcp_stdio.ts");

interface RpcClient {
  send(msg: Record<string, unknown>): Promise<void>;
  readLine(): Promise<Record<string, unknown>>;
  request(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  close(): Promise<void>;
}

function startStdioRpc(cmd: string, args: string[], cwd: string, env?: Record<string, string>): RpcClient {
  const child = new Deno.Command(cmd, {
    args,
    cwd,
    env,
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();

  const writer = child.stdin.getWriter();
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  let nextId = 1;

  const readLine = async (): Promise<Record<string, unknown>> => {
    while (true) {
      const nl = buffer.indexOf("\n");
      if (nl >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        return JSON.parse(line) as Record<string, unknown>;
      }
      const { value, done } = await reader.read();
      if (done) {
        const errBytes = await new Response(child.stderr).text();
        throw new Error(`MCP stdio exited early before reply. stderr:\n${errBytes}`);
      }
      buffer += decoder.decode(value, { stream: true });
    }
  };

  const send = async (msg: Record<string, unknown>) => {
    await writer.write(encoder.encode(`${JSON.stringify(msg)}\n`));
  };

  const request = async (method: string, params?: Record<string, unknown>) => {
    const id = nextId++;
    await send({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });
    while (true) {
      const reply = await readLine();
      if (reply.id === id) return reply;
    }
  };

  const close = async () => {
    try {
      await writer.close();
    } catch {
      // already closed
    }
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
    await child.status;
    await child.stderr.cancel().catch(() => {});
  };

  return { send, readLine, request, close };
}

function parseToolJson(reply: Record<string, unknown>): Record<string, unknown> {
  const result = reply.result as { content?: Array<{ text?: string }>; isError?: boolean };
  assert(!result?.isError, `Expected tool success, got error: ${JSON.stringify(reply)}`);
  const text = result?.content?.[0]?.text ?? "{}";
  return JSON.parse(text) as Record<string, unknown>;
}

Deno.test({
  name: "E2E: Antigravity & VS Code portable --setup-ai stdio MCP works from /tmp",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const tmpDir = await Deno.makeTempDir({ prefix: "intehrgrator-e2e-" });
    try {
      const projectDir = join(tmpDir, "project");
      await copy(exampleProjectDir, projectDir);
      const manifestPath = join(projectDir, "intehrgrator.json");

      const setup = await new Deno.Command(Deno.execPath(), {
        args: ["run", "-A", fileProjectScript, manifestPath, "--setup-ai"],
        cwd: root,
      }).output();
      assert(setup.success, new TextDecoder().decode(setup.stderr));

      const agyCfg = JSON.parse(
        await Deno.readTextFile(join(projectDir, ".agents", "mcp_config.json")),
      ) as { mcpServers: { intehrgrator: { command: string; args: string[] } } };
      const vscodeCfg = JSON.parse(
        await Deno.readTextFile(join(projectDir, ".vscode", "mcp.json")),
      ) as { servers: { intehrgrator: { type: string; command: string; args: string[] } } };

      assertEquals(vscodeCfg.servers.intehrgrator.type, "stdio");
      assertEquals(agyCfg.mcpServers.intehrgrator.command, "deno");
      assertEquals(agyCfg.mcpServers.intehrgrator.args, vscodeCfg.servers.intehrgrator.args);
      assert(
        agyCfg.mcpServers.intehrgrator.args.includes("--config"),
        "Expected portable --config flag instead of repo-local deno task",
      );

      // Spawn the EXACT command Antigravity reads from cwd=/tmp (outside repo!)
      const rpc = startStdioRpc(
        Deno.execPath(),
        agyCfg.mcpServers.intehrgrator.args,
        "/tmp",
      );
      try {
        const init = await rpc.request("initialize", {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "antigravity-e2e", version: "1.0.0" },
        });
        assertEquals((init.result as { serverInfo: { name: string } }).serverInfo.name, "intehrgrator");
        await rpc.send({ jsonrpc: "2.0", method: "notifications/initialized" });

        const listTools = await rpc.request("tools/list");
        const tools = (listTools.result as { tools: Array<{ name: string }> }).tools;
        assert(tools.some((t) => t.name === "ask_question"));
        assert(tools.some((t) => t.name === "answer_question"));
        assert(tools.some((t) => t.name === "get_snapshot"));

        const snap = parseToolJson(await rpc.request("tools/call", { name: "get_snapshot", arguments: {} }));
        assert(typeof snap.revision === "string" || typeof snap.revision === "number");

        const slots = parseToolJson(await rpc.request("tools/call", { name: "list_slots", arguments: {} }));
        assert(Array.isArray(slots.slots) || Array.isArray(slots.rows) || Object.keys(slots).length > 0);

        const asked = parseToolJson(await rpc.request("tools/call", {
          name: "ask_question",
          arguments: {
            question: "Should middle name be omitted when blank?",
            proposedDefault: "Omit when blank",
          },
        }));
        const qId = String((asked.question as { id: string }).id);
        assert(qId.length > 0);

        const listed = parseToolJson(await rpc.request("tools/call", { name: "list_questions", arguments: {} }));
        const questionsArr = listed.questions as Array<{ id: string }>;
        assert(questionsArr.some((q) => q.id === qId));

        parseToolJson(await rpc.request("tools/call", {
          name: "answer_question",
          arguments: {
            id: qId,
            answer: "Yes, always omit blank middle names.",
            persistAsConvention: true,
          },
        }));

        const tested = parseToolJson(await rpc.request("tools/call", {
          name: "run_test",
          arguments: {},
        }));
        assert(typeof tested.valid === "boolean" && "testResult" in tested, `Unexpected run_test reply: ${JSON.stringify(tested)}`);
      } finally {
        await rpc.close();
      }

      const questionsJson = await Deno.readTextFile(join(projectDir, "mapping", "questions.json"));
      assertStringIncludes(questionsJson, "Yes, always omit blank middle names.");
      const bgMd = await Deno.readTextFile(join(projectDir, "mapping", "BACKGROUND.md"));
      assertStringIncludes(bgMd, "Yes, always omit blank middle names.");
    } finally {
      await Deno.remove(tmpDir, { recursive: true });
    }
  },
});

Deno.test({
  name: "E2E: VS Code ExtensionAgentHost serves Streamable HTTP /mcp and proxies mcp_stdio.ts",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const manifest = await Deno.readTextFile(join(exampleProjectDir, "intehrgrator.json"));
    const project = await loadFileProject(manifest, {
      readText: (p) => Deno.readTextFile(join(exampleProjectDir, p)),
      listExamples: async (dir) => {
        const out: string[] = [];
        const base = join(exampleProjectDir, dir);
        for await (const entry of walk(base, { includeDirs: false })) {
          if (/\.(json|xml)$/i.test(entry.name)) {
            out.push(entry.path.slice(base.length + 1).replaceAll("\\", "/"));
          }
        }
        return out.sort();
      },
    });

    const host = new ExtensionAgentHost();
    const baseUrl = await host.start();
    let mutations = 0;
    const conventions: string[] = [];
    host.bindProject({
      id: "e2e-project",
      bundle: project.bundle,
      onMutation: () => {
        mutations += 1;
      },
      onConventionSaved: (line) => {
        conventions.push(line);
      },
    });

    const authHeaders = {
      "content-type": "application/json",
      authorization: `Bearer ${host.token}`,
    };
    const postMcp = async (body: Record<string, unknown>, headers: Record<string, string> = authHeaders) => {
      const res = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      return res;
    };

    try {
      // Unauthenticated POST /mcp must return 401
      const unauth = await postMcp({ jsonrpc: "2.0", id: 1, method: "ping" }, { "content-type": "application/json" });
      assertEquals(unauth.status, 401);
      await unauth.body?.cancel();

      // Authenticated GET /mcp must return 405 with Allow: POST, DELETE
      const getRes = await fetch(`${baseUrl}/mcp`, {
        method: "GET",
        headers: { authorization: `Bearer ${host.token}` },
      });
      assertEquals(getRes.status, 405);
      assertStringIncludes(getRes.headers.get("allow") ?? "", "POST");
      await getRes.body?.cancel();

      // Full JSON-RPC flow over POST /mcp
      const initRes = await postMcp({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { clientInfo: { name: "vscode-copilot" } },
      });
      assertEquals(initRes.status, 200);
      const initJson = await initRes.json() as { result: { serverInfo: { name: string } } };
      assertEquals(initJson.result.serverInfo.name, "intehrgrator");

      const notifRes = await postMcp({ jsonrpc: "2.0", method: "notifications/initialized" });
      assertEquals(notifRes.status, 202);
      await notifRes.body?.cancel();

      const pingRes = await postMcp({ jsonrpc: "2.0", id: 2, method: "ping" });
      assertEquals(pingRes.status, 200);
      assertEquals((await pingRes.json()).result, {});

      const toolsRes = await postMcp({ jsonrpc: "2.0", id: 3, method: "tools/list" });
      assertEquals(toolsRes.status, 200);
      const toolsJson = await toolsRes.json() as { result: { tools: Array<{ name: string }> } };
      assert(toolsJson.result.tools.some((t) => t.name === "get_snapshot"));

      const snapRes = await postMcp({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "get_snapshot", arguments: {} },
      });
      assertEquals(snapRes.status, 200);
      parseToolJson(await snapRes.json() as Record<string, unknown>);

      const askRes = await postMcp({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "ask_question",
          arguments: { question: "Use ISO country code?", proposedDefault: "SE" },
        },
      });
      const asked = parseToolJson(await askRes.json() as Record<string, unknown>);
      const qId = String((asked.question as { id: string }).id);

      const ansRes = await postMcp({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "answer_question",
          arguments: { id: qId, answer: "Always use ISO 3166-1 alpha-2.", persistAsConvention: true },
        },
      });
      parseToolJson(await ansRes.json() as Record<string, unknown>);
      assert(mutations >= 2, `Expected >=2 onMutation callbacks, got ${mutations}`);
      assert(conventions.some((c) => c.includes("ISO 3166-1 alpha-2")));

      // DELETE /mcp returns 204
      const delRes = await fetch(`${baseUrl}/mcp`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${host.token}` },
      });
      assertEquals(delRes.status, 204);
      await delRes.body?.cancel();

      // Verify src/agent/mcp_stdio.ts proxies cleanly to ExtensionAgentHost via env vars
      const proxy = startStdioRpc(
        Deno.execPath(),
        ["run", "-A", "--config", join(root, "deno.json"), mcpStdioScript],
        "/tmp",
        { INTEHR_AGENT_URL: baseUrl, INTEHR_AGENT_TOKEN: host.token },
      );
      try {
        await proxy.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "proxy-test" } });
        const snapProxy = parseToolJson(await proxy.request("tools/call", { name: "get_snapshot", arguments: {} }));
        assert(typeof snapProxy.revision === "string" || typeof snapProxy.revision === "number");
      } finally {
        await proxy.close();
      }
    } finally {
      await host.stop();
    }
  },
});

Deno.test("Antigravity plugin and VS Code package.json MCP contributions are valid", async () => {
  const pluginManifest = JSON.parse(
    await Deno.readTextFile(join(root, "plugins", "intehrgrator", "plugin.json")),
  ) as { name: string; version: string };
  assertEquals(pluginManifest.name, "intehrgrator");

  const pluginMcp = JSON.parse(
    await Deno.readTextFile(join(root, "plugins", "intehrgrator", "mcp_config.json")),
  ) as { mcpServers: { intehrgrator: { command: string } } };
  assertEquals(pluginMcp.mcpServers.intehrgrator.command, "deno");

  const rules = await Deno.readTextFile(join(root, "plugins", "intehrgrator", "rules", "AGENTS.md"));
  assertStringIncludes(rules, "aiGuessworkLevel");
  const skill = await Deno.readTextFile(
    join(root, "plugins", "intehrgrator", "skills", "intehrgrator-mapping", "SKILL.md"),
  );
  assertStringIncludes(skill, "name: intehrgrator-mapping");

  const pkg = JSON.parse(await Deno.readTextFile(join(root, "package.json"))) as {
    activationEvents: string[];
    contributes: { mcpServerDefinitionProviders?: Array<{ id: string; label: string }> };
  };
  assert(pkg.activationEvents.includes("onMcpServerDefinitionProvider:intehrgrator.agent"));
  assert(
    pkg.contributes.mcpServerDefinitionProviders?.some((p) => p.id === "intehrgrator.agent"),
  );
});
