import { timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { extname, join, normalize } from "node:path";
import { Chief } from "./core/chief.ts";
import { Company } from "./core/company.ts";
import { Floor, type FloorDeps } from "./core/floor.ts";
import { Repo } from "./core/git.ts";
import type { FloorCard, FloorRow, MissionRow, Mode, NewWork } from "./core/types.ts";
import { progress } from "./game/progress.ts";
import { ProjectRoom } from "./project/room.ts";

const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const MODELS = ["haiku", "sonnet", "opus"];
/** More floors than this is hard to follow, and each open one takes some memory. */
const MAX_OPEN = 8;
type Body = Record<string, unknown>;

/** The local web app: the building, its floors, and what the owner can do. */
export class App {
  private readonly floors = new Map<number, Floor>();
  private readonly rooms = new Map<number, ProjectRoom>();
  private readonly problems = new Map<number, string>();
  /** Open pages, and the floor each one looks at. 0 is the lobby. */
  private readonly streams = new Map<ServerResponse, number>();
  private readonly company: Company;
  private readonly chief: Chief;
  private timer?: NodeJS.Timeout;
  private http?: Server;
  private readonly deps: FloorDeps;
  private readonly key: string;
  private readonly webRoot: string;

  constructor(deps: FloorDeps, key: string, webRoot: string) {
    this.deps = deps; this.key = key; this.webRoot = webRoot;
    this.company = new Company(deps.store);
    this.chief = new Chief(deps);
    deps.store.onChange = () => { this.timer ??= setTimeout(() => { this.timer = undefined; this.push(); }, 120); };
  }

  async start(port: number): Promise<number> {
    for (const row of this.deps.store.openFloors()) await this.open(row).catch((err) => { this.problems.set(row.id, `Could not open ${row.name}: ${err.message}`); });
    this.http = createServer((req, res) => {
      this.route(req, res).catch((err) => this.json(res, 400, { error: err instanceof Error ? err.message : String(err) }));
    });
    await new Promise<void>((resolve, reject) => this.http!.once("error", reject).listen(port, "127.0.0.1", resolve));
    return (this.http.address() as { port: number }).port;
  }
  async close(): Promise<void> {
    clearTimeout(this.timer);
    this.deps.office.close();
    await this.chief.close();
    await Promise.all([...this.rooms.values()].map((r) => r.close()));
    await Promise.all([...this.floors.values()].map((f) => f.close()));
    this.http?.closeAllConnections();
    this.http?.close();
  }

  private async open(row: FloorRow) {
    this.floors.set(row.id, await Floor.open(row, this.deps));
    this.rooms.set(row.id, new ProjectRoom(this.deps.store));
    this.problems.delete(row.id);
  }

  // ---- What pages see ----

  private state(id: number) {
    const { store, office } = this.deps, row = store.openFloors().find((f) => f.id === id);
    const shared = {
      sandboxed: this.deps.sandboxed, building: store.openFloors().map((f) => this.card(f)), usage: office.usage, office: { limit: office.limit, busy: office.busy, inLine: office.inLine },
      usedNames: store.employees().map((e) => e.name), settings: { company: store.changedSettings(0), floor: row ? store.changedSettings(row.id) : {} },
    };
    if (!row) return {
      ...shared, floor: null, staff: this.company.view(null, this.floors.values()), desk: store.desk(), chiefBusy: this.chief.busy,
      // Everything that waits for the owner, wherever it is.
      needs: store.openFloors().flatMap((f) => store.pending(f.id).map((a) => ({ ...a, floorName: f.name }))),
      past: store.pastFloors().map((f) => { const p = progress(store, f.id); return { id: f.id, name: f.name, repo: f.repo, level: p.floor.level, merged: p.merged.goals }; }),
    };
    const floor = this.floors.get(id), goal = store.lastGoal(id) ?? null, mission = store.activeMission(id) ?? null;
    return {
      ...shared, floor: row, problem: this.problems.get(id) ?? "", goal, mission: mission && this.missionView(mission), lastMission: store.lastMission(id) ?? null, progress: progress(store, id),
      finishedTasks: store.finishedTasks(id), staff: this.company.view(row, this.floors.values()), advice: store.advice(id, 30), drafting: floor?.drafting ?? false,
      floors: store.floors().map((f) => ({ id: f.id, name: f.name })), queue: store.queue(id),
      tasks: goal ? store.tasks(goal.id) : [], approvals: store.pending(id), agents: floor?.agents ?? [], events: store.events(id),
    };
  }
  private card(f: FloorRow): FloorCard {
    const { store } = this.deps, floor = this.floors.get(f.id), problem = this.problems.get(f.id) ?? "";
    const goal = store.activeGoal(f.id), mission = store.activeMission(f.id), tasks = goal ? store.tasks(goal.id) : [], needs = store.pending(f.id).length;
    const state: FloorCard["state"] = problem ? "problem" : f.paused ? "paused" : needs && !floor?.agents.some((a) => a.activity !== "idle" && a.activity !== "waiting") ? "waiting" : goal?.status === "planning" ? "planning" : goal || mission ? "working" : "free";
    return {
      id: f.id, name: f.name, repo: f.repo, level: progress(store, f.id).floor.level, crew: f.crew, paused: !!f.paused, problem, state, doing: (mission ?? goal)?.text ?? "",
      tasks: { done: tasks.filter((t) => t.status === "done").length, total: tasks.filter((t) => t.status !== "cancelled").length },
      people: (floor?.agents ?? []).map(({ name, role, activity, detail }) => ({ name, role, activity, detail })), needs, queue: store.queue(f.id).length,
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
    const seen = new Map<number, string>();
    for (const [res, id] of this.streams) {
      if (!seen.has(id)) seen.set(id, `data: ${JSON.stringify(this.state(id))}\n\n`);
      res.write(seen.get(id)!);
    }
  }

  // ---- Requests ----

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

  /** The floor a request is about. Pages send it as ?floor=. */
  private floorOf(query: URLSearchParams): Floor {
    const id = Number(query.get("floor")), floor = this.floors.get(id);
    if (!floor) throw new Error(this.problems.get(id) || "that floor is not open");
    return floor;
  }

  private async api(req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams): Promise<void> {
    if (req.method === "GET") {
      if (path === "stream") {
        const id = Number(query.get("floor") ?? 0);
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        res.write(`data: ${JSON.stringify(this.state(id))}\n\n`);
        this.streams.set(res, id);
        req.on("close", () => this.streams.delete(res));
        return;
      }
      const floor = this.floorOf(query), task = /^tasks\/(\d+)\/diff$/.exec(path);
      if (task) return this.json(res, 200, { diff: await floor.taskDiff(Number(task[1])) });
      if (path === "goal/diff") return this.json(res, 200, { diff: (await floor.goalDiff()).diff });
      if (path.startsWith("project/")) return this.json(res, 200, await this.rooms.get(floor.id)!.get(path.slice(8), query, floor));
      return this.json(res, 404, { error: "not found" });
    }
    // Requiring JSON means a plain form on another site cannot send this.
    if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) return this.json(res, 405, { error: "not allowed" });
    let raw = "";
    for await (const chunk of req) { raw += chunk; if (raw.length > 200_000) throw new Error("that is too long"); }
    const body = JSON.parse(raw || "{}") as Body;
    const answer = await this.building(path, body) ?? await this.onFloor(path, body, query);
    if (answer === undefined) return this.json(res, 404, { error: "not found" });
    this.push();
    this.json(res, 200, answer);
  }

  /** Requests about the company as a whole. */
  private async building(path: string, body: Body): Promise<object | undefined> {
    const text = (name: string) => String(body[name] ?? "").trim(), id = Number(path.split("/")[1]);
    if (path === "floors") return { floor: await this.addFloor({ repo: text("repo"), name: text("name"), test: text("testCommand"), setup: text("setupCommand"), model: text("model") }) };
    if (/^floors\/\d+\/open$/.test(path)) return { floor: await this.reopen(id) };
    if (path === "floors/order") { this.order(body.ids); return { ok: true }; }
    if (path === "settings") {
      this.deps.store.changeSetting(Number(body.floor ?? 0), text("key"), body.value ?? null);
      // Room for one more person may have opened up.
      this.deps.office.next();
      return { ok: true };
    }
    if (path === "desk") { this.chief.ask(text("text")); return { ok: true }; }
    if (path === "desk/clear") { this.chief.clear(); return { ok: true }; }
    if (/^desk\/\d+\/offers\/\d+$/.test(path)) return this.answerOffer(id, Number(path.split("/")[3]), body);
    // An approval knows its own floor, so it can be answered from the lobby too.
    if (/^approvals\/\d+$/.test(path)) {
      const floorId = this.deps.store.approval(id).floor_id, floor = this.floors.get(floorId);
      if (!floor) throw new Error("that floor is not open");
      await floor.answer(id, body.ok === true, text("text"));
      return { ok: true };
    }
    return undefined;
  }

  /** Requests about one floor. */
  private async onFloor(path: string, body: Body, query: URLSearchParams): Promise<object | undefined> {
    const text = (name: string) => String(body[name] ?? "").trim(), ok = { ok: true };
    // Leaving must work even for a floor that could not be opened.
    if (path === "floor/leave") { await this.leaveFloor(Number(query.get("floor"))); return ok; }
    if (path === "floor/settings") { this.changeProject(Number(query.get("floor")), body); return ok; }
    const floor = this.floorOf(query);
    if (path === "floor/pause") floor.setPaused(body.paused === true);
    else if (path === "floor/brief") floor.setBrief(text("text"));
    else if (path === "floor/brief/draft") floor.draftBrief();
    else if (path === "goal" || path === "mission") return { started: await floor.request(this.newWork(path, body)) };
    else if (path === "goal/stop") await floor.stopGoal();
    else if (/^queue\/\d+\/remove$/.test(path)) floor.dropQueued(Number(path.split("/")[1]));
    else if (/^goals\/\d+\/undo$/.test(path)) await floor.undoGoal(Number(path.split("/")[1]));
    else if (path === "staff" || path.startsWith("staff/")) this.staff(path.split("/").slice(1), body, floor);
    else if (path.startsWith("project/")) return await this.rooms.get(floor.id)!.post(path.slice(8), body, floor) as object;
    else return undefined;
    return ok;
  }
  private newWork(kind: "goal" | "mission", body: Body): NewWork {
    const text = (name: string) => String(body[name] ?? "").trim();
    return { kind, text: text("text"), finish: text("finish"), mode: (text("mode") || "milestone") as Mode, max_hours: Number(body.maxHours ?? 0), max_tasks: Number(body.maxTasks ?? 0), max_contractors: Number(body.maxContractors ?? 0) };
  }

  // ---- Floors ----

  private assertRoom(): void {
    if (this.deps.store.openFloors().length >= MAX_OPEN) throw new Error(`${MAX_OPEN} floors are open already; close one first`);
  }
  private order(ids: unknown): void {
    const open = this.deps.store.openFloors().map((f) => f.id);
    if (!Array.isArray(ids) || ids.length !== open.length || !open.every((id) => ids.includes(id))) throw new Error("the floors changed; try again");
    this.deps.store.orderFloors(ids);
  }
  private async addFloor(f: { repo: string; name: string; test: string; setup: string; model: string }): Promise<number> {
    if (!f.repo) throw new Error("enter the folder of a git repository");
    if (!f.test) throw new Error("enter the command that runs your tests; it is how work gets checked");
    if (!MODELS.includes(f.model)) throw new Error("choose a model");
    const { store } = this.deps, repo = await Repo.open(f.repo.replace(/^~(?=\/|$)/, homedir()));
    // A project keeps one floor for life, so its history and XP come back with it.
    const known = store.floorFor(repo.path);
    if (known && !known.archived) throw new Error(`${known.name} is already open`);
    if (known) return this.reopen(known.id, { ...(f.name ? { name: f.name } : {}), test_command: f.test, setup_command: f.setup, model: f.model });
    this.assertRoom();
    const row = store.addFloor({ name: this.freeName(f.name || repo.path.split("/").pop()!), repo: repo.path, main_branch: repo.main, test_command: f.test, setup_command: f.setup, model: f.model });
    await this.open(row);
    return row.id;
  }
  /** Floors are chosen by name, so two cannot share one. */
  private freeName(name: string): string {
    const used = this.deps.store.floors().map((f) => f.name.toLowerCase());
    for (let n = 1; ; n++) { const x = n === 1 ? name : `${name} ${n}`; if (!used.includes(x.toLowerCase())) return x; }
  }
  private async reopen(id: number, changes: Partial<Pick<FloorRow, "name" | "test_command" | "setup_command" | "model">> = {}): Promise<number> {
    const { store } = this.deps, row = store.floor(id);
    if (!row.archived) throw new Error(`${row.name} is already open`);
    this.assertRoom();
    let main = row.main_branch;
    try { await Repo.open(row.repo, main); }
    // The branch may have been renamed since. The project's current one takes its place.
    catch { main = (await Repo.open(row.repo)).main; }
    store.updateFloor(id, { ...changes, main_branch: main, archived: 0 });
    try { await this.open(store.floor(id)); }
    catch (err) { store.updateFloor(id, { archived: 1 }); throw err; }
    return id;
  }
  private async leaveFloor(id: number): Promise<void> {
    const { store } = this.deps, row = store.floor(id);
    if (row.archived) return;
    if (store.activeGoal(id) || store.activeMission(id)) throw new Error("finish or stop the current work first");
    if (store.queue(id).length) throw new Error("work is still waiting in line for this floor; remove it first");
    await this.rooms.get(id)?.close();
    await this.floors.get(id)?.close();
    this.rooms.delete(id); this.floors.delete(id); this.problems.delete(id);
    store.updateFloor(id, { archived: 1 });
  }
  private changeProject(id: number, body: Body): void {
    const { store } = this.deps, row = store.floor(id);
    const names = { testCommand: "test_command", setupCommand: "setup_command", startCommand: "start_command", model: "model", name: "name" } as const;
    const change: Partial<Record<(typeof names)[keyof typeof names], string>> = {};
    for (const [from, to] of Object.entries(names) as [keyof typeof names, (typeof names)[keyof typeof names]][]) if (typeof body[from] === "string") change[to] = body[from].trim();
    if (change.test_command === "") throw new Error("a test command is needed; it is how work gets checked");
    if (change.model !== undefined && !MODELS.includes(change.model)) throw new Error("choose a model");
    if (change.name !== undefined && change.name !== row.name) {
      if (!change.name || change.name.length > 40) throw new Error("a floor name needs 1 to 40 letters");
      if (change.name.toLowerCase() !== row.name.toLowerCase() && this.freeName(change.name) !== change.name) throw new Error("another floor has that name");
    }
    store.updateFloor(id, change);
  }

  // ---- People and suggestions ----

  private staff([id, action]: string[], body: Body, floor: Floor): void {
    const { store } = this.deps, row = store.floor(floor.id);
    if (id === undefined) { this.company.hire(row, body); floor.staffMoved(); return; }
    const e = store.employee(Number(id));
    const still = () => { if ([...this.floors.values()].some((f) => f.isWorking(e.name))) throw new Error(`${e.name} is working right now; try again when they are done`); };
    if (action === undefined) this.company.edit(e, body);
    else if (action === "rest") { still(); this.company.rest(e, body.resting === true); }
    else if (action === "leave") { still(); this.company.letGo(e, row); }
    else if (action === "keep") this.company.keep(e, row);
    else if (action === "floor") { still(); this.company.assign(e, Number(body.floorId), body.on === true); }
    else if (action === "notes") this.company.setNotes(e, row.id, String(body.text ?? ""));
    else if (action === "ask") floor.askAdviser(e.id, String(body.question ?? ""));
    else throw new Error("unknown request");
    for (const f of this.floors.values()) f.staffMoved();
  }

  /** The owner agrees to one of Valerie's suggestions, perhaps after changing it, or declines it. */
  private async answerOffer(deskId: number, offerId: number, body: Body): Promise<object> {
    const { store } = this.deps, row = store.desk(500).find((d) => d.id === deskId), offer = row?.offers.find((o) => o.id === offerId);
    if (!row || !offer) throw new Error("that suggestion is gone");
    if (offer.status !== "open") throw new Error("you already answered this suggestion");
    const save = (change: Partial<typeof offer>) => { Object.assign(offer, change); store.updateOffers(deskId, row.offers); };
    if (body.ok !== true) { save({ status: "declined" }); return { ok: true }; }
    const floor = this.floors.get(offer.floorId);
    if (!floor) throw new Error(`${offer.floor} is not open any more`);
    const work: NewWork = { ...offer.work, ...(typeof body.text === "string" ? { text: body.text.trim() } : {}), ...(typeof body.finish === "string" ? { finish: body.finish.trim() } : {}), ...(typeof body.mode === "string" ? { mode: body.mode as Mode } : {}) };
    // Hire first, so the people are there when the work is planned. Whoever is hired
    // comes off the card at once, so trying again after an error cannot hire twice.
    const hires = (Array.isArray(body.hires) ? body.hires : []) as { index: number; name: string }[], wanted = [...offer.hires];
    for (const h of hires) {
      const job = wanted[h.index];
      if (!job || !offer.hires.includes(job)) continue;
      this.company.hire(store.floor(offer.floorId), { ...job, preset: job.preset ?? undefined, name: h.name });
      save({ hires: offer.hires.filter((x) => x !== job) });
    }
    floor.staffMoved();
    const started = await floor.request(work);
    save({ status: "accepted", result: started, work });
    return { started, floor: offer.floorId };
  }
}
