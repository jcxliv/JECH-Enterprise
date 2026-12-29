import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { AgentEngine, AgentEvent, AgentStart } from "../server/agents/engine.ts";
import { App } from "../server/app.ts";
import { Chief } from "../server/core/chief.ts";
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

/** Takes away what rounds 4 and 5 added to the database, to test upgrades from before it. */
export const beforeKinds = ["kind", "kind_note", "checks", "work_branch", "wants_tests"].map((c) => `ALTER TABLE floors DROP COLUMN ${c};`).join(" ") + " ALTER TABLE missions DROP COLUMN waited_ms; DROP TABLE tickets; DROP TABLE lessons;";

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

/** The whole app over HTTP. New projects go into the test's own folder. */
export async function startApp(t: TestContext, script: Script, over: Partial<FloorDeps> = {}) {
  const base = join(homedir(), ".jech", "tests");
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, "a-")), projects = join(dir, "projects");
  mkdirSync(projects); mkdirSync(join(dir, "work"));
  const store = new Store(join(dir, "db.sqlite")), mcp = new PlatformMcp<any>([...Floor.tools(), ...Chief.tools()]);
  await mcp.listen();
  store.changeSetting(0, "projects.folder", projects);
  const deps: FloorDeps = { store, office: new Office(store), engine: fakeEngine(script), mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed: true, ...over };
  const app = new App(deps, "k", dir), url = `http://localhost:${await app.start(0)}/api/`, headers = { cookie: "jech_key=k", "content-type": "application/json" };
  t.after(async () => { await app.close(); await mcp.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const call = async (path: string, floor: number, init: RequestInit = {}) => { const r = await fetch(`${url}${path}${path.includes("?") ? "&" : "?"}floor=${floor}`, { headers, ...init }); return { status: r.status, ...(await r.json() as any) }; };
  const post = (path: string, body: unknown = {}, floor = 1) => call(path, floor, { method: "POST", body: JSON.stringify(body) });
  const state = async (floor = 0) => { const r = await fetch(`${url}stream?floor=${floor}`, { headers }), rd = r.body!.getReader(); let text = ""; while (!text.includes("\n\n")) text += new TextDecoder().decode((await rd.read()).value, { stream: true }); await rd.cancel(); return JSON.parse(text.split("\n\n")[0]!.slice(6)); };
  const when = async (what: string, get: (s: any) => any, floor = 0) => { for (let i = 0; i < 800; i++) { const v = get(await state(floor)); if (v) return v; await new Promise((r) => setTimeout(r, 25)); } throw new Error(`timed out: ${what}`); };
  const approve = async (kind: string, floor: number, text = "") => post(`approvals/${(await when(kind, (s) => s.approvals.find((a: any) => a.kind === kind), floor)).id}`, { ok: true, text });
  /** Ask Valerie something and get her answer's row. */
  const ask = async (text: string) => { const n = (await state()).desk.length; await post("desk", { text }); return when("her answer", (s) => !s.chiefBusy && s.desk.length === n + 2 && s.desk.at(-1)); };
  return { dir, projects, store, deps, app, url, headers, post, get: (path: string, floor = 1) => call(path, floor), state, when, approve, ask };
}
/** A small project in a git repository. */
export function project(dir: string, files: Record<string, string> = { "ok.test.js": "require('node:test')('ok', () => {});\n" }): string {
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(dir, name, ".."), { recursive: true }); writeFileSync(join(dir, name), text); }
  sh(dir, "init", "-q", "-b", "main"); sh(dir, "add", "-A"); sh(dir, "-c", "user.name=t", "-c", "user.email=t@t.test", "commit", "-qm", "start");
  return dir;
}
/** People who do the simplest thing that works. */
export const simple = (over: Partial<Record<FakeTurn["role"], Script>> = {}, tasks: unknown[] = [task("a")]): Script => async (t) => {
  if (over[t.role]) return over[t.role]!(t);
  if (t.role === "builder") { const key = /Your task: Add (\S+)/.exec(t.prompt)?.[1] ?? "fix"; t.write(`${key}.js`, "module.exports = 1;\n"); await t.call("report_done", { summary: `Added ${key}` }); return; }
  if (t.role === "reviewer") { await t.call("review", { approved: true, notes: "ok" }); return; }
  if (t.role === "adviser") { await t.call("give_advice", { summary: "Fine", findings: [] }); return; }
  if (t.role === "chief") return "Hello.";
  if (t.prompt.includes("propose_brief")) { await t.call("propose_brief", { text: "What it is for." }); return; }
  if (/times without success|says the goal still needs/.test(t.prompt)) return "No.";
  await t.call("propose_plan", { summary: "s", tasks });
};
