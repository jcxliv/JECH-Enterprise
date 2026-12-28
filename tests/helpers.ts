import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { AgentEngine, AgentEvent, AgentStart } from "../server/agents/engine.ts";
import { Floor, type Caller, type FloorDeps } from "../server/core/floor.ts";
import { Office } from "../server/core/office.ts";
import { runSandboxed } from "../server/core/sandbox.ts";
import { Store } from "../server/core/store.ts";
import type { ApprovalRow, Role } from "../server/core/types.ts";
import { PlatformMcp } from "../server/mcp/server.ts";

export interface FakeTurn {
  role: Role | "chief"; prompt: string; cwd: string; resumed: boolean; options: AgentStart;
  call(tool: string, input: unknown): Promise<{ text: string; error: boolean }>;
  emit(e: AgentEvent): void;
  write(file: string, content: string): void;
}
/** Valerie is told apart by her instructions. */
export type Script = (t: FakeTurn) => Promise<string | void | "hang" | "crash">;

/** Acts like Claude Code, including real calls to the platform over HTTP. */
export function fakeEngine(script: Script): AgentEngine {
  return { name: "fake", start(options) {
    const listeners = new Set<(e: AgentEvent) => void>();
    const emit = (e: AgentEvent) => { for (const l of listeners) l(e); };
    const role: FakeTurn["role"] = options.instructions!.startsWith("You are Valerie") ? "chief" : options.instructions!.includes("the floor manager of") ? "manager" : options.instructions!.includes(", the reviewer on") ? "reviewer" : options.instructions!.includes(", an adviser on") ? "adviser" : "builder";
    let over = false;
    const turn: FakeTurn = {
      role, prompt: options.prompt, cwd: options.cwd, resumed: !!options.resume, options, emit,
      async call(name, args) {
        const res = await fetch(options.platform!.url, { method: "POST", headers: { authorization: `Bearer ${options.platform!.token}` },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
        const body: any = await res.json();
        if (body.error) return { text: String(body.error.message ?? body.error), error: true };
        return { text: body.result.content[0].text, error: !!body.result.isError };
      },
      write(file, content) { mkdirSync(join(options.cwd, file, ".."), { recursive: true }); writeFileSync(join(options.cwd, file), content); },
    };
    setImmediate(async () => {
      emit({ type: "ready", sessionId: "s", model: "fake", auth: "none", mcp: [] });
      const out = await script(turn).catch((err) => { if (!over) console.error("script error", err); return "crash"; });
      if (over || out === "hang") return;
      if (out === "crash") emit({ type: "exit", code: 1, signal: null, stderr: "boom" });
      else emit({ type: "turn_done", ok: true, result: out ?? "", turns: 1 });
    });
    return { sessionId: options.resume ?? randomUUID(), send() {}, async stop() { over = true; }, onEvent(l) { listeners.add(l); return () => listeners.delete(l); } };
  } };
}

export const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

export async function setup(t: TestContext, script: Script, over: Partial<FloorDeps> = {}) {
  const base = join(homedir(), ".jech", "tests");
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, "t-"));
  const repo = join(dir, "repo");
  mkdirSync(join(repo, "test"), { recursive: true });
  writeFileSync(join(repo, "math.js"), "exports.one = () => 1;\n");
  writeFileSync(join(repo, "test", "math.test.js"), "const t = require('node:test'), a = require('node:assert');\nt('one', () => a.equal(require('../math.js').one(), 1));\n");
  sh(repo, "init", "-q", "-b", "main");
  sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A");
  sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "start");
  const store = new Store(join(dir, "db.sqlite"));
  const row = store.addFloor({ name: "Sample", repo, main_branch: "main", test_command: "node --test", setup_command: "", model: "fake" });
  const mcp = new PlatformMcp<Caller>(Floor.tools());
  await mcp.listen();
  const deps: FloorDeps = { store, office: new Office(store), engine: fakeEngine(script), mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed: true, ...over };
  mkdirSync(deps.workRoot);
  const ctx = { dir, repo, store, deps, mcp, floor: await Floor.open(row, deps) };
  t.after(async () => { await ctx.floor.close(); deps.office.close(); await mcp.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  return ctx;
}

export async function until<T>(what: string, get: () => T | undefined | false | null, ms = 20_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = get();
    if (v) return v;
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 15));
  }
}
export const waitFor = (store: Store, floor: Floor, kind: ApprovalRow["kind"]) =>
  until(`a ${kind} request`, () => store.pending(floor.id).find((a) => a.kind === kind));

export const task = (key: string, deps: string[] = []) => ({ key, title: `Add ${key}`, description: `Create ${key}.js`, done_when: `${key} works`, depends_on: deps });
