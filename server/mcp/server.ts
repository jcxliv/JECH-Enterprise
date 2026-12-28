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
  /** `gone` fires when the agent no longer waits for the answer. */
  run(input: any, ctx: Ctx, gone: AbortSignal): Promise<unknown> | unknown;
}

const MAX_BODY = 5_000_000;
/** Agents stop waiting after some minutes of silence, but an owner may take hours to answer. */
const SIGN_OF_LIFE_MS = 20_000;

export class PlatformMcp<Ctx> {
  private readonly agents = new Map<string, Ctx>();
  private http?: Server;
  private readonly tools: Tool<Ctx>[];

  private readonly signOfLifeMs: number;

  constructor(tools: Tool<Ctx>[], signOfLifeMs = SIGN_OF_LIFE_MS) { this.tools = tools; this.signOfLifeMs = signOfLifeMs; }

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
        const gone = new AbortController();
        res.on("close", () => { if (!res.writableFinished) gone.abort(); });
        const answer = async () => ({ jsonrpc: "2.0", id: message.id, ...(await this.handle(message, ctx, gone.signal)) });
        if (message.method !== "tools/call" || !req.headers.accept?.includes("text/event-stream")) return reply(200, await answer());
        const send = (m: unknown) => { if (!res.destroyed) res.write(`event: message\ndata: ${JSON.stringify(m)}\n\n`); };
        const token = message.params?._meta?.progressToken;
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        res.write(": working on it\n\n");
        let beats = 0;
        const beat = setInterval(() => { if (token === undefined) res.write(": still here\n\n"); else send({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: token, progress: ++beats } }); }, this.signOfLifeMs);
        try { send(await answer()); } finally { clearInterval(beat); }
        res.end();
      } catch (err) {
        if (res.headersSent) return void res.end();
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

  private async handle(m: any, ctx: Ctx, gone: AbortSignal): Promise<{ result: unknown } | { error: unknown }> {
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
          const out = await tool.run(m.params.arguments ?? {}, ctx, gone);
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
