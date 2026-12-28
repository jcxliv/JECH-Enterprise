import { timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { extname, join, normalize } from "node:path";
import { Floor, type FloorDeps } from "./core/floor.ts";
import { Company } from "./core/company.ts";
import { Repo } from "./core/git.ts";
import type { FloorRow, MissionRow, Mode } from "./core/types.ts";
import { progress } from "./game/progress.ts";
import { ProjectRoom } from "./project/room.ts";

const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };

/** The local web app: one floor, its state, and what the owner can do. */
export class App {
  private floor?: Floor;
  private problem = "";
  private readonly project: ProjectRoom;
  private readonly company: Company;
  private readonly streams = new Set<ServerResponse>();
  private timer?: NodeJS.Timeout;
  private http?: Server;
  private readonly deps: FloorDeps;
  private readonly key: string;
  private readonly webRoot: string;

  constructor(deps: FloorDeps, key: string, webRoot: string) {
    this.deps = deps; this.key = key; this.webRoot = webRoot;
    this.project = new ProjectRoom(deps.store);
    this.company = new Company(deps.store);
    deps.store.onChange = () => { this.timer ??= setTimeout(() => { this.timer = undefined; this.push(); }, 120); };
  }

  async start(port: number): Promise<number> {
    const row = this.deps.store.activeFloor();
    if (row) await this.open(row).catch((err) => { this.problem = `Could not open ${row.name}: ${err.message}`; });
    this.http = createServer((req, res) => {
      this.route(req, res).catch((err) => this.json(res, 400, { error: err instanceof Error ? err.message : String(err) }));
    });
    await new Promise<void>((resolve, reject) => this.http!.once("error", reject).listen(port, "127.0.0.1", resolve));
    return (this.http.address() as { port: number }).port;
  }
  async close(): Promise<void> {
    clearTimeout(this.timer);
    await this.project.close();
    await this.floor?.close();
    this.http?.closeAllConnections();
    this.http?.close();
  }

  private async open(row: FloorRow) { this.floor = await Floor.open(row, this.deps); this.problem = ""; }

  private state() {
    const { store } = this.deps;
    const row = store.activeFloor();
    if (!row) return { floor: null, sandboxed: this.deps.sandboxed, problem: this.problem, past: store.pastFloors().map((f) => {
      const p = progress(store, f.id);
      return { id: f.id, name: f.name, repo: f.repo, level: p.floor.level, merged: p.merged.goals };
    }) };
    const goal = store.lastGoal(row.id) ?? null, mission = store.activeMission(row.id) ?? null;
    return {
      floor: row, sandboxed: this.deps.sandboxed, problem: this.problem, goal, mission: mission && this.missionView(mission), lastMission: store.lastMission(row.id) ?? null, progress: progress(store, row.id),
      finishedTasks: store.finishedTasks(row.id), staff: this.company.view(row, this.floor), advice: store.advice(row.id, 30), drafting: this.floor?.drafting ?? false, usedNames: store.employees().map((e) => e.name),
      floors: store.floors().map((f) => ({ id: f.id, name: f.name })),
      tasks: goal ? store.tasks(goal.id) : [], approvals: store.pending(row.id),
      agents: this.floor?.agents ?? [], usage: this.floor?.usage ?? { status: "unknown" }, events: store.events(row.id),
    };
  }
  private missionView(m: MissionRow) {
    const milestones = this.deps.store.missionGoals(m.id).map((g) => {
      const tasks = this.deps.store.tasks(g.id), count = (s: string) => tasks.filter((t) => t.status === s).length;
      return { id: g.id, text: g.text, status: g.status, done: count("done"), skipped: count("cancelled"), total: tasks.length };
    });
    return { ...m, milestones };
  }
  private push() {
    if (!this.streams.size) return;
    const data = `data: ${JSON.stringify(this.state())}\n\n`;
    for (const s of this.streams) s.write(data);
  }

  private json(res: ServerResponse, status: number, body: unknown) {
    if (res.headersSent) return void res.end();
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
  }
  private matches(value: string | null | undefined): boolean {
    const a = Buffer.from(value ?? ""), b = Buffer.from(this.key);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private async route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader("content-security-policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; frame-src http://127.0.0.1:*; frame-ancestors 'none'");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    // Only this computer's own address, so another website cannot reach the app through DNS tricks.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "")) return this.json(res, 403, { error: "unknown host" });
    const url = new URL(req.url ?? "/", "http://localhost");
    if (this.matches(url.searchParams.get("key"))) {
      res.writeHead(302, { location: "/", "set-cookie": `jech_key=${this.key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` }).end();
      return;
    }
    const cookie = /(?:^|;\s*)jech_key=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
    if (!this.matches(cookie)) {
      res.writeHead(401, { "content-type": "text/plain" }).end("Open JECH Enterprise with the full link shown in your terminal.");
      return;
    }
    if (url.pathname.startsWith("/api/")) return this.api(req, res, url.pathname.slice(5), url.searchParams);
    this.file(res, url.pathname);
  }

  private file(res: ServerResponse, path: string): void {
    let file = join(this.webRoot, normalize(decodeURIComponent(path)));
    if (!file.startsWith(this.webRoot) || !existsSync(file) || statSync(file).isDirectory()) file = join(this.webRoot, "index.html");
    if (!existsSync(file)) return this.json(res, 404, { error: "The web app is not built. Run: npm run build" });
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  }

  private async api(req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams): Promise<void> {
    const floor = () => { if (!this.floor) throw new Error(this.problem || "open a floor first"); return this.floor; };
    if (req.method === "GET") {
      if (path === "stream") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        res.write(`data: ${JSON.stringify(this.state())}\n\n`);
        this.streams.add(res);
        req.on("close", () => this.streams.delete(res));
        return;
      }
      const task = /^tasks\/(\d+)\/diff$/.exec(path);
      if (task) return this.json(res, 200, { diff: await floor().taskDiff(Number(task[1])) });
      if (path === "goal/diff") return this.json(res, 200, { diff: (await floor().goalDiff()).diff });
      if (path.startsWith("project/")) return this.json(res, 200, await this.project.get(path.slice(8), query, floor()));
      return this.json(res, 404, { error: "not found" });
    }
    // Requiring JSON means a plain form on another site cannot send this.
    if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) return this.json(res, 405, { error: "not allowed" });
    let raw = "";
    for await (const chunk of req) { raw += chunk; if (raw.length > 200_000) throw new Error("that is too long"); }
    const body = JSON.parse(raw || "{}");
    const text = (name: string) => String(body[name] ?? "").trim();

    if (path === "floors") await this.addFloor({ repo: text("repo"), name: text("name"), test: text("testCommand"), setup: text("setupCommand"), model: text("model") });
    else if (/^floors\/\d+\/open$/.test(path)) await this.reopen(Number(path.split("/")[1]));
    else if (path === "floor/leave") await this.leaveFloor();
    else if (path === "floor/settings") this.changeSettings(body);
    else if (/^goals\/\d+\/undo$/.test(path)) await floor().undoGoal(Number(path.split("/")[1]));
    else if (path === "floor/brief") floor().setBrief(text("text"));
    else if (path === "floor/brief/draft") floor().draftBrief();
    else if (path === "staff" || path.startsWith("staff/")) this.staff(path.split("/").slice(1), body, floor());
    else if (path.startsWith("project/")) {
      const answer = await this.project.post(path.slice(8), body, floor());
      this.push();
      return this.json(res, 200, answer);
    }
    else if (path === "floor/pause") floor().setPaused(body.paused === true);
    else if (path === "goal") await floor().startGoal(text("text"), body.mode === "supervised" ? "supervised" : "milestone");
    else if (path === "mission") await floor().startMission({ text: text("text"), finish: text("finish"), mode: text("mode") as Mode, maxHours: Number(body.maxHours), maxTasks: Number(body.maxTasks), maxContractors: Number(body.maxContractors ?? 0) });
    else if (path === "goal/stop") await floor().stopGoal();
    else if (/^approvals\/\d+$/.test(path)) await floor().answer(Number(path.split("/")[1]), body.ok === true, text("text"));
    else return this.json(res, 404, { error: "not found" });
    this.push();
    this.json(res, 200, { ok: true });
  }

  private async addFloor(f: { repo: string; name: string; test: string; setup: string; model: string }): Promise<void> {
    this.assertNoFloor();
    if (!f.repo) throw new Error("enter the folder of a git repository");
    if (!f.test) throw new Error("enter the command that runs your tests; it is how work gets checked");
    if (!["haiku", "sonnet", "opus"].includes(f.model)) throw new Error("choose a model");
    const repo = await Repo.open(f.repo.replace(/^~(?=\/|$)/, homedir()));
    // A project keeps one floor for life, so its history and XP come back with it.
    const known = this.deps.store.floorFor(repo.path);
    if (known) return this.reopen(known.id, { ...(f.name ? { name: f.name } : {}), test_command: f.test, setup_command: f.setup, model: f.model });
    const row = this.deps.store.addFloor({ name: f.name || repo.path.split("/").pop()!, repo: repo.path, main_branch: repo.main, test_command: f.test, setup_command: f.setup, model: f.model });
    await this.open(row);
  }
  private staff([id, action]: string[], body: Record<string, unknown>, floor: Floor): void {
    const row = this.deps.store.floor(floor.id);
    if (id === undefined) { this.company.hire(row, body); floor.staffMoved(); return; }
    const e = this.deps.store.employee(Number(id));
    const still = () => { if (floor.isWorking(e.name)) throw new Error(`${e.name} is working right now; try again when they are done`); };
    if (action === undefined) this.company.edit(e, body);
    else if (action === "rest") { still(); this.company.rest(e, body.resting === true); }
    else if (action === "leave") { still(); this.company.letGo(e, row); }
    else if (action === "keep") this.company.keep(e, row);
    else if (action === "floor") { still(); this.company.assign(e, Number(body.floorId), body.on === true); }
    else if (action === "notes") this.company.setNotes(e, row.id, String(body.text ?? ""));
    else if (action === "ask") floor.askAdviser(e.id, String(body.question ?? ""));
    else throw new Error("unknown request");
    floor.staffMoved();
  }
  private changeSettings(body: Record<string, unknown>): void {
    const row = this.deps.store.activeFloor();
    if (!row) throw new Error("open a floor first");
    const names = { testCommand: "test_command", setupCommand: "setup_command", startCommand: "start_command", model: "model" } as const;
    const change: Partial<Record<(typeof names)[keyof typeof names], string>> = {};
    for (const [from, to] of Object.entries(names) as [keyof typeof names, (typeof names)[keyof typeof names]][]) if (typeof body[from] === "string") change[to] = body[from].trim();
    if (change.test_command === "") throw new Error("a test command is needed; it is how work gets checked");
    if (change.model !== undefined && !["haiku", "sonnet", "opus"].includes(change.model)) throw new Error("choose a model");
    this.deps.store.updateFloor(row.id, change);
  }
  private assertNoFloor(): void {
    if (this.deps.store.activeFloor()) throw new Error("this version has one floor open at a time; leave the current one first");
  }
  private async reopen(id: number, changes: Partial<Pick<FloorRow, "name" | "test_command" | "setup_command" | "model">> = {}): Promise<void> {
    this.assertNoFloor();
    const { store } = this.deps, row = store.floor(id);
    let main = row.main_branch;
    try { await Repo.open(row.repo, main); }
    // The branch may have been renamed since. The project's current one takes its place.
    catch { main = (await Repo.open(row.repo)).main; }
    store.updateFloor(id, { ...changes, main_branch: main, archived: 0 });
    try { await this.open(store.floor(id)); }
    catch (err) { store.updateFloor(id, { archived: 1 }); throw err; }
  }
  private async leaveFloor(): Promise<void> {
    const row = this.deps.store.activeFloor();
    if (!row) return;
    if (this.deps.store.activeGoal(row.id) || this.deps.store.activeMission(row.id)) throw new Error("finish or stop the current work first");
    await this.project.close();
    await this.floor?.close();
    this.floor = undefined;
    this.problem = "";
    this.deps.store.updateFloor(row.id, { archived: 1 });
  }
}
