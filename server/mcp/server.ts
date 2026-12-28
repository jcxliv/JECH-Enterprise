import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

// A small MCP endpoint that agents use to talk to the platform. Each agent
// gets its own token, so the platform always knows who is calling.

export interface Tool<Ctx> {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Hide the tool from agents that may not use it. */
  allowed?(ctx: Ctx): boolean;
  run(input: any, ctx: Ctx): Promise<unknown> | unknown;
}

const MAX_BODY = 5_000_000;

export class PlatformMcp<Ctx> {
  private readonly agents = new Map<string, Ctx>();
  private http?: Server;
  private readonly tools: Tool<Ctx>[];

  constructor(tools: Tool<Ctx>[]) { this.tools = tools; }

  register(ctx: Ctx): string {
    const token = randomBytes(24).toString("base64url");
    this.agents.set(token, ctx);
    return token;
  }
  revoke(token: string): void { this.agents.delete(token); }

  get url(): string {
    const port = (this.http?.address() as AddressInfo | null)?.port;
    if (!port) throw new Error("MCP server is not listening");
    return `http://127.0.0.1:${port}/mcp`;
  }

  async listen(port = 0): Promise<void> {
    this.http = createServer(async (req, res) => {
      const reply = (status: number, body?: unknown) => {
        res.writeHead(status, body === undefined ? {} : { "content-type": "application/json" });
        res.end(body === undefined ? undefined : JSON.stringify(body));
      };
      const ctx = this.agents.get((req.headers.authorization ?? "").replace(/^Bearer /, ""));
      if (!ctx) return reply(401, { error: "unknown agent" });
      if (req.method !== "POST") return reply(405);
      try {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > MAX_BODY) return reply(413);
        }
        const message = JSON.parse(body);
        if (message.id === undefined) return reply(202);
        reply(200, { jsonrpc: "2.0", id: message.id, ...(await this.handle(message, ctx)) });
      } catch (err) {
        reply(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: String(err) } });
      }
    });
    this.http.requestTimeout = 0;
    await new Promise<void>((resolve, reject) => {
      this.http!.once("error", reject).listen(port, "127.0.0.1", resolve);
    });
  }

  async close(): Promise<void> {
    this.http?.closeAllConnections();
    await new Promise<void>((resolve) => (this.http ? this.http.close(() => resolve()) : resolve()));
  }

  private async handle(m: any, ctx: Ctx): Promise<{ result: unknown } | { error: unknown }> {
    switch (m.method) {
      case "initialize":
        return { result: {
          protocolVersion: m.params?.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "jech", version: "0.1.0" },
        } };
      case "ping":
        return { result: {} };
      case "tools/list":
        return { result: { tools: this.tools.filter((t) => t.allowed?.(ctx) ?? true).map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } };
      case "tools/call": {
        const tool = this.tools.find((t) => t.name === m.params?.name && (t.allowed?.(ctx) ?? true));
        if (!tool) return { error: { code: -32602, message: `unknown tool ${m.params?.name}` } };
        try {
          const out = await tool.run(m.params.arguments ?? {}, ctx);
          return { result: { content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out) }] } };
        } catch (err) {
          return { result: { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] } };
        }
      }
      default:
        return { error: { code: -32601, message: `unknown method ${m.method}` } };
    }
  }
}
