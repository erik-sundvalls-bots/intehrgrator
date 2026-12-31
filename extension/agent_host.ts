/**
 * Loopback HTTP Agent API server inside the VS Code extension host.
 *
 * IMPORTANT: Do NOT import `src/desktop/*` or `src/agent/http.ts` here —
 * `extension.mjs` targets `platform: "node"` where `Deno` is undefined.
 * Routes `/api/v1/health` and tool calls directly through `callAgentTool`
 * against the active file project's `WorkbenchService`.
 */
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { ProjectBundle } from "../src/types/mod.ts";
import { agentApiUnauthorized } from "../src/agent/auth.ts";
import {
  AGENT_TOOL_HTTP,
  AGENT_TOOLS,
  callAgentTool,
  findAgentToolForHttp,
} from "../src/agent/tools.ts";
import { APP_VERSION } from "../src/core/persistence/mod.ts";
import { pinnedDocUrl } from "../src/core/ai/pinned_links.ts";
import {
  AgentRevisionConflictError,
  AgentSlotLeasedError,
  HumanEditedSlotError,
  WorkbenchService,
} from "../src/workbench/service.ts";

export interface ActiveProjectBinding {
  id: string;
  bundle: ProjectBundle;
  onMutation: (bundle: ProjectBundle) => void | Promise<void>;
  onConventionSaved?: (line: string) => void | Promise<void>;
}

const NO_PROJECT_ERROR =
  "No intEHRgrator file project is open. Open an intehrgrator.json project first.";

export class ExtensionAgentHost {
  readonly token = randomUUID();
  private readonly service = new WorkbenchService();
  private server: Server | null = null;
  private port: number | null = null;
  private activeProjectId: string | null = null;
  private syncing = false;

  get baseUrl(): string | null {
    return this.port === null ? null : `http://127.0.0.1:${this.port}`;
  }

  get hasActiveProject(): boolean {
    return this.activeProjectId !== null;
  }

  async start(): Promise<string> {
    if (this.server && this.port !== null) return this.baseUrl!;
    const server = createServer((req, res) => {
      void this.handleNodeRequest(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
    const addr = server.address() as AddressInfo | null;
    this.server = server;
    this.port = addr?.port ?? null;
    return this.baseUrl!;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.port = null;
    this.unbindAll();
    if (!server) return;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  bindProject(binding: ActiveProjectBinding): void {
    this.activeProjectId = binding.id;
    this.syncProjectBundle(binding.id, binding.bundle);
    this.service.onMutation = (bundle) => {
      if (this.syncing || this.activeProjectId !== binding.id) return;
      void binding.onMutation(bundle);
    };
    this.service.onConventionSaved = (line) => {
      if (this.activeProjectId !== binding.id) return;
      void binding.onConventionSaved?.(line);
    };
  }

  syncProjectBundle(id: string, bundle: ProjectBundle): void {
    if (this.activeProjectId !== id) return;
    this.syncing = true;
    try {
      this.service.loadProjectBundle(bundle);
    } finally {
      this.syncing = false;
    }
  }

  unbindProject(id: string): void {
    if (this.activeProjectId !== id) return;
    this.unbindAll();
  }

  private unbindAll(): void {
    this.activeProjectId = null;
    this.service.onMutation = undefined;
    this.service.onConventionSaved = undefined;
  }

  private async handleNodeRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const sendJson = (body: unknown, status = 200) => {
      res.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify(body));
    };

    try {
      const origin = this.baseUrl ?? "http://127.0.0.1";
      const url = new URL(req.url ?? "/", origin);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === "string") headers.set(key, value);
        else if (Array.isArray(value)) headers.set(key, value.join(", "));
      }
      const method = (req.method ?? "GET").toUpperCase();
      const rawBody = method === "GET" || method === "HEAD" ? "" : await readBody(req);
      const webReq = new Request(url.toString(), {
        method,
        headers,
        ...(rawBody ? { body: rawBody } : {}),
      });

      const denied = agentApiUnauthorized(webReq, this.token);
      if (denied) {
        sendJson(await denied.json(), denied.status);
        return;
      }

      if (url.pathname === "/mcp" || url.pathname === "/api/v1/mcp") {
        await this.handleMcpHttp(method, rawBody, webReq, res, sendJson);
        return;
      }

      if (!url.pathname.startsWith("/api/v1/")) {
        sendJson({ error: "Not found" }, 404);
        return;
      }
      const path = url.pathname.slice("/api/v1".length) || "/";

      if (method === "GET" && path === "/health") {
        sendJson({
          ok: true,
          agent: "intehrgrator",
          version: 2,
          projectOpen: this.hasActiveProject,
        });
        return;
      }

      if (!this.hasActiveProject) {
        sendJson({ error: NO_PROJECT_ERROR }, 409);
        return;
      }

      const tool = findAgentToolForHttp(method, path);
      if (!tool) {
        sendJson({ error: "Not found" }, 404);
        return;
      }

      const revisionHeader = webReq.headers.get("If-Match") ?? undefined;
      const route = AGENT_TOOL_HTTP[tool];
      let args: Record<string, unknown> = {};
      if (route?.body === "text") {
        args = { text: rawBody, ...(revisionHeader ? { revision: revisionHeader } : {}) };
      } else if (route?.body === "none") {
        for (const [key, value] of url.searchParams) args[key] = value;
      } else {
        const parsed = rawBody ? JSON.parse(rawBody) : {};
        args = parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? parsed as Record<string, unknown>
          : {};
        if (revisionHeader && args.revision == null) args.revision = revisionHeader;
      }

      const actor = this.service.setActorFromHeaders(webReq.headers);
      const result = await callAgentTool(this.service, tool, args, { actor });
      sendJson(result, 200);
    } catch (err) {
      if (err instanceof AgentRevisionConflictError) {
        sendJson({
          error: err.message,
          revision: err.currentRevision,
          expectedRevision: err.expectedRevision,
        }, 409);
        return;
      }
      if (err instanceof HumanEditedSlotError) {
        sendJson({ error: err.message, humanWins: true, slotIds: err.slotIds }, 409);
        return;
      }
      if (err instanceof AgentSlotLeasedError) {
        sendJson({
          error: err.message,
          holder: err.holder,
          ...(err.slotIds.length ? { slotIds: err.slotIds } : {}),
        }, 409);
        return;
      }
      sendJson({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  }

  private async handleMcpHttp(
    method: string,
    rawBody: string,
    webReq: Request,
    res: ServerResponse,
    sendJson: (body: unknown, status?: number) => void,
  ): Promise<void> {
    if (method === "GET") {
      res.writeHead(405, {
        "content-type": "application/json; charset=utf-8",
        "allow": "POST, DELETE",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify({
        error: "Use POST for MCP Streamable HTTP JSON-RPC requests",
      }));
      return;
    }
    if (method === "DELETE") {
      res.writeHead(204, { "cache-control": "no-store" });
      res.end();
      return;
    }
    if (method !== "POST") {
      res.writeHead(405, {
        "content-type": "application/json; charset=utf-8",
        "allow": "POST, DELETE",
      });
      res.end(JSON.stringify({ error: "Method not allowed" }));
      return;
    }

    let parsed: unknown;
    try {
      parsed = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      sendJson({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
      return;
    }

    const actor = this.service.setActorFromHeaders(webReq.headers);
    const dispatchOne = async (
      req: Record<string, unknown>,
    ): Promise<Record<string, unknown> | null> => {
      const id = req.id === undefined ? undefined : req.id as string | number | null;
      const rpcMethod = typeof req.method === "string" ? req.method : "";
      const params = (req.params && typeof req.params === "object" && !Array.isArray(req.params))
        ? req.params as Record<string, unknown>
        : {};
      if (rpcMethod === "notifications/initialized" || (id === undefined && rpcMethod.startsWith("notifications/"))) {
        return null;
      }
      if (rpcMethod === "initialize") {
        const clientName = (params.clientInfo as { name?: unknown } | undefined)?.name;
        if (typeof clientName === "string" && clientName.trim()) {
          this.service.setActorFromHeaders(new Headers([["x-agent-name", clientName.trim()]]));
        }
        return {
          jsonrpc: "2.0",
          id: id ?? null,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "intehrgrator", version: APP_VERSION },
            instructions: [
              "intEHRgrator maps a source (JSON / XML, with schema and examples) onto a target (openEHR template, JSON Schema, XSD) on one shared canvas.",
              "Check get_snapshot first for aiGuessworkLevel, openQuestions, and reviewSummary. Read mapping/BACKGROUND.md before asking new questions.",
              `Full guide: ${pinnedDocUrl("docs/AGENT_WORKFLOW.md")}`,
            ].join("\n"),
          },
        };
      }
      if (rpcMethod === "ping") {
        return { jsonrpc: "2.0", id: id ?? null, result: {} };
      }
      if (rpcMethod === "tools/list") {
        return { jsonrpc: "2.0", id: id ?? null, result: { tools: AGENT_TOOLS } };
      }
      if (rpcMethod === "tools/call") {
        if (!this.hasActiveProject) {
          return {
            jsonrpc: "2.0",
            id: id ?? null,
            result: {
              content: [{ type: "text", text: NO_PROJECT_ERROR }],
              isError: true,
            },
          };
        }
        const toolName = String(params.name ?? "");
        const toolArgs = (params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments))
          ? params.arguments as Record<string, unknown>
          : {};
        try {
          const result = await callAgentTool(this.service, toolName, toolArgs, { actor });
          return {
            jsonrpc: "2.0",
            id: id ?? null,
            result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] },
          };
        } catch (err) {
          return {
            jsonrpc: "2.0",
            id: id ?? null,
            result: {
              content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
              isError: true,
            },
          };
        }
      }
      return {
        jsonrpc: "2.0",
        id: id ?? null,
        error: { code: -32601, message: `Method not found: ${rpcMethod}` },
      };
    };

    if (Array.isArray(parsed)) {
      const replies: Record<string, unknown>[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const reply = await dispatchOne(item as Record<string, unknown>);
        if (reply) replies.push(reply);
      }
      if (replies.length === 0) {
        res.writeHead(202, { "cache-control": "no-store" });
        res.end();
        return;
      }
      sendJson(replies, 200);
      return;
    }

    if (!parsed || typeof parsed !== "object") {
      sendJson({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } }, 400);
      return;
    }

    const reply = await dispatchOne(parsed as Record<string, unknown>);
    if (!reply) {
      res.writeHead(202, { "cache-control": "no-store" });
      res.end();
      return;
    }
    sendJson(reply, 200);
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
