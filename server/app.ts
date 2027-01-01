import { timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";
import { nightCheck, type Awake } from "./core/awake.ts";
import { Chief, projectsFolder } from "./core/chief.ts";
import { Company } from "./core/company.ts";
import { digest } from "./core/digest.ts";
import { Floor, type FloorDeps } from "./core/floor.ts";
import { Repo } from "./core/git.ts";
import { kindOf, type Checks } from "./core/kinds.ts";
import { reports } from "./core/reports.ts";
import { presets } from "./core/staff.ts";
import type { FloorCard, FloorRow, MissionRow, Mode, NewWork, Offer, OpenPlan } from "./core/types.ts";
import { progress } from "./game/progress.ts";
import { createProject, detect, listFolders, lookAt, shown, startGit } from "./project/folders.ts";
import { getNewer, look, publish } from "./project/publish.ts";
import { ProjectRoom } from "./project/room.ts";

const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const MODELS = ["haiku", "sonnet", "opus"];
/** More floors than this is hard to follow, and each open one takes some memory. */
const MAX_OPEN = 8;
type Body = Record<string, unknown>;
/** How finished work is checked: a command, tests the team still has to set up, or the reviewer alone. */
type Check = "command" | "setup" | "none";
interface NewFloor extends OpenPlan {
  check: Check; test: string; setup: string; start: string; model: string;
  /** The owner agreed to let the app start a history in a folder that has none. */
  initGit: boolean;
}
/** Things around the floors that tests leave out. */
export interface Extras { awake?: Awake; installBrowser?: (say: (text: string) => void) => Promise<void> }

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

  private readonly extras: Extras;
  private browser = { installing: "", problem: "" };

  constructor(deps: FloorDeps, key: string, webRoot: string, extras: Extras = {}) {
    this.deps = deps; this.extras = extras; this.key = key; this.webRoot = webRoot;
    this.company = new Company(deps.store);
    this.chief = new Chief(deps);
    deps.store.onChange = () => { this.timer ??= setTimeout(() => { this.timer = undefined; this.push(); }, 120); };
  }

  async start(port: number): Promise<number> {
    const { store } = this.deps;
    // Floors from before there were kinds get a fitting one, once. Kinds with other checks are left to the owner.
    if (store.meta("kinds.guessed") === null) {
      for (const f of store.floors()) if (f.kind === "software") try { const { kind } = detect(f.repo); if (kind && kindOf(kind).checks === "tests") store.updateFloor(f.id, { kind }); } catch { /* The folder is gone. */ }
      store.meta("kinds.guessed", "1");
    }
    if (store.meta("digest.seen") === null) store.meta("digest.seen", String(Date.now()));
    for (const row of this.deps.store.openFloors()) await this.open(row).catch((err) => { this.problems.set(row.id, `Could not open ${row.name}: ${err.message}`); });
    this.http = createServer((req, res) => {
      this.route(req, res).catch((err) => this.json(res, 400, { error: err instanceof Error ? err.message : String(err) }));
    });
    await new Promise<void>((resolve, reject) => this.http!.once("error", reject).listen(port, "127.0.0.1", resolve));
    return (this.http.address() as { port: number }).port;
  }
  async close(): Promise<void> {
    clearTimeout(this.timer);
    this.extras.awake?.stop();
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
      browser: { ready: this.deps.pictures?.ready() ?? false, ...this.browser }, projectsFolder: shown(projectsFolder(store)),
      sandboxed: this.deps.sandboxed, building: store.openFloors().map((f) => this.card(f)), usage: office.usage, office: { limit: office.limit, busy: office.busy, inLine: office.inLine },
      usedNames: store.employees().map((e) => e.name), settings: { company: store.changedSettings(0), floor: row ? store.changedSettings(row.id) : {} },
    };
    if (!row) return {
      ...shared, floor: null, staff: this.company.view(null, this.floors.values()), desk: store.desk(), chiefBusy: this.chief.busy, digest: digest(store, Number(store.meta("digest.seen") ?? 0)),
      // Everything that waits for the owner, wherever it is.
      needs: store.openFloors().flatMap((f) => store.pending(f.id).map((a) => ({ ...a, floorName: f.name }))),
      past: store.pastFloors().map((f) => { const p = progress(store, f.id); return { id: f.id, name: f.name, repo: f.repo, shown: shown(f.repo), kind: f.kind, level: p.floor.level, merged: p.merged.goals }; }),
    };
    const floor = this.floors.get(id), goal = store.lastGoal(id) ?? null, mission = store.activeMission(id) ?? null;
    return {
      ...shared, floor: { ...row, shown: shown(row.repo) }, siblings: store.projectFloors(row.repo).filter((f) => f.id !== id && !f.archived).map((f) => ({ id: f.id, name: f.name, kind: f.kind })), problem: this.problems.get(id) ?? "", goal, mission: mission && this.missionView(mission), lastMission: store.lastMission(id) ?? null, progress: progress(store, id),
      finishedTasks: store.finishedTasks(id), staff: this.company.view(row, this.floors.values()), advice: store.advice(id, 30), drafting: floor?.drafting ?? false,
      floors: store.floors().map((f) => ({ id: f.id, name: f.name })), queue: store.queue(id), tickets: store.tickets(id, 40), lessons: store.lessons(id),
      tasks: goal ? store.tasks(goal.id) : [], approvals: store.pending(id), agents: floor?.agents ?? [], events: store.events(id),
    };
  }
  private card(f: FloorRow): FloorCard {
    const { store } = this.deps, floor = this.floors.get(f.id), problem = this.problems.get(f.id) ?? "";
    const goal = store.activeGoal(f.id), mission = store.activeMission(f.id), tasks = goal ? store.tasks(goal.id) : [], needs = store.pending(f.id).length, day = new Date().setHours(0, 0, 0, 0);
    const tickets = store.tickets(f.id, 60), quick = { open: tickets.filter((t) => ["waiting", "working", "checking"].includes(t.status)).length, today: tickets.filter((t) => t.kind === "fix" && t.merge_sha && !t.undone && (t.ended_at ?? 0) >= day).length };
    const state: FloorCard["state"] = problem ? "problem" : f.paused ? "paused" : needs && !floor?.agents.some((a) => a.activity !== "idle" && a.activity !== "waiting") ? "waiting" : goal?.status === "planning" ? "planning" : goal || mission || quick.open ? "working" : "free";
    return {
      id: f.id, name: f.name, repo: f.repo, shown: shown(f.repo), kind: f.kind, checks: f.checks, tested: !!f.test_command, level: progress(store, f.id).floor.level, crew: f.crew, paused: !!f.paused, problem, state, doing: (mission ?? goal)?.text ?? "", milestone: mission?.status === "running" ? store.missionGoals(mission.id).length : 0,
      tasks: { done: tasks.filter((t) => t.status === "done").length, total: tasks.filter((t) => t.status !== "cancelled").length },
      people: (floor?.agents ?? []).map(({ name, role, activity, detail }) => ({ name, role, activity, detail })), needs, queue: store.queue(f.id).length, quick, startsAt: Math.min(...store.queue(f.id).map((q) => q.start_at ?? 0).filter((t) => t > Date.now())) || null,
    };
  }
  private missionView(m: MissionRow) {
    const milestones = this.deps.store.missionGoals(m.id).map((g) => {
      const tasks = this.deps.store.tasks(g.id), count = (s: string) => tasks.filter((t) => t.status === s).length;
      return { id: g.id, text: g.text, status: g.status, done: count("done"), skipped: count("cancelled"), total: tasks.length };
    });
    return { ...m, milestones };
  }
  /** Whether someone is at work, or will be later tonight. */
  private get atWork(): boolean {
    const { store } = this.deps, soon = Date.now() + 14 * 3_600_000;
    return store.setting("computer.awake") === true && store.openFloors().some((f) => !f.paused && (["planning", "running"].includes(store.activeGoal(f.id)?.status ?? "") || ["running", "wrapping"].includes(store.activeMission(f.id)?.status ?? "") || store.tickets(f.id, 60).some((t) => ["waiting", "working", "checking"].includes(t.status)) || store.queue(f.id).some((q) => q.start_at && q.start_at < soon)));
  }
  private push() {
    this.extras.awake?.keep(this.atWork);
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

  private file(res: ServerResponse, path: string, picturesIn?: string): void {
    if (path.startsWith("/floor-")) {
      const picture = join(picturesIn ?? "", path);
      if (!picturesIn || !existsSync(picture)) return this.json(res, 404, { error: "that picture is gone" });
      res.writeHead(200, { "content-type": "image/png", "cache-control": "private, max-age=86400" });
      return void createReadStream(picture).pipe(res);
    }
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
      if (path === "folders") return this.json(res, 200, listFolders(query.get("path") ?? "", projectsFolder(this.deps.store)));
      if (path === "folders/look") {
        const found = await lookAt(query.get("path") ?? "");
        return this.json(res, 200, { ...found, floors: this.deps.store.projectFloors(found.path).map((f) => ({ id: f.id, name: f.name, open: !f.archived, kind: f.kind })) });
      }
      if (path === "night") return this.json(res, 200, { ...nightCheck(), awake: this.deps.store.setting("computer.awake") === true });
      const floor = this.floorOf(query), task = /^tasks\/(\d+)\/diff$/.exec(path), ticket = /^tickets\/(\d+)\/diff$/.exec(path);
      if (ticket) return this.json(res, 200, { diff: await floor.quick.diff(Number(ticket[1])) });
      if (path === "reports") return this.json(res, 200, reports(this.deps.store, floor.id));
      if (task) return this.json(res, 200, { diff: await floor.taskDiff(Number(task[1])) });
      if (path === "goal/diff") return this.json(res, 200, { diff: (await floor.goalDiff()).diff });
      if (path === "publish") return this.json(res, 200, await look(floor.repo));
      if (/^pictures\/\d+-(before|after|tried)-[\w.-]+\.png$/.test(path)) return this.file(res, `/floor-${floor.id}/${path.slice(9)}`, this.deps.pictures?.keep);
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
    if (path === "floors") {
      const floor = await this.addFloor(this.newFloor(body)), goal = text("firstGoal");
      const note = await this.settle(floor, text("idea"), this.presetHires(body.hires), goal ? this.newWork("goal", { text: goal, mode: body.asks }) : null);
      return { floor, note };
    }
    if (/^floors\/\d+\/open$/.test(path)) return { floor: await this.reopen(id) };
    if (path === "floors/order") { this.order(body.ids); return { ok: true }; }
    if (path === "settings") {
      this.deps.store.changeSetting(Number(body.floor ?? 0), text("key"), body.value ?? null);
      // Room for one more person may have opened up.
      this.deps.office.next();
      return { ok: true };
    }
    if (path === "digest/seen") { this.deps.store.meta("digest.seen", String(Date.now())); return { ok: true }; }
    if (path === "browser/install") { this.installBrowser(); return { ok: true }; }
    if (path === "desk") { this.chief.ask(text("text")); return { ok: true }; }
    if (path === "desk/clear") { this.chief.clear(); return { ok: true }; }
    if (/^desk\/\d+\/offers\/\d+$/.test(path)) return this.answerOffer(id, Number(path.split("/")[3]), body);
    // An approval knows its own floor, so it can be answered from the lobby too.
    if (/^approvals\/\d+$/.test(path)) {
      const floorId = this.deps.store.approval(id).floor_id, floor = this.floors.get(floorId);
      if (!floor) throw new Error("that floor is not open");
      return { ok: true, note: await floor.answer(id, body.ok === true, text("text")) ?? "" };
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
    else if (path === "publish") {
      const create = body.create as Body | undefined, about = (k: string) => String(create?.[k] ?? "");
      const done = await publish(floor.repo, { sha: text("sha"), seen: text("seen"), accepted: body.accepted === true, ...(create ? { create: { name: about("name"), visibility: about("visibility"), about: about("about") } } : {}) });
      this.deps.store.log(floor.id, "You", "published", `${done.sent} change${done.sent === 1 ? "" : "s"}${done.web ? ` to ${done.web}` : ""}.`);
      return done;
    } else if (path === "publish/newer") {
      const got = await getNewer(floor.repo);
      this.deps.store.log(floor.id, "You", "updated", `Got ${got} newer change${got === 1 ? "" : "s"} from GitHub.`);
      return { got };
    } else if (path === "goal/stop") await floor.stopGoal();
    else if (/^queue\/\d+\/remove$/.test(path)) floor.dropQueued(Number(path.split("/")[1]));
    else if (/^goals\/\d+\/undo$/.test(path)) await floor.undoGoal(Number(path.split("/")[1]));
    else if (path === "tickets") return { ticket: floor.quick.add(body.kind, text("text")).id };
    else if (/^tickets\/\d+\/(cancel|hold|undo)$/.test(path)) {
      const [, id, what] = path.split("/");
      if (what === "cancel") await floor.quick.cancel(Number(id)); else if (what === "hold") floor.quick.setHold(Number(id), body.hold === true); else await floor.quick.undo(Number(id));
    } else if (path === "lessons") floor.addLesson(text("text"));
    else if (/^lessons\/\d+$/.test(path)) floor.decideLesson(Number(path.split("/")[1]), body.keep === true, text("text"));
    else if (path === "staff" || path.startsWith("staff/")) this.staff(path.split("/").slice(1), body, floor);
    else if (path.startsWith("project/")) return await this.rooms.get(floor.id)!.post(path.slice(8), body, floor) as object;
    else return undefined;
    return ok;
  }
  private newWork(kind: "goal" | "mission", body: Body): NewWork {
    const text = (name: string) => String(body[name] ?? "").trim();
    return { kind, text: text("text"), finish: text("finish"), mode: (text("mode") || "milestone") as Mode, max_hours: Number(body.maxHours ?? 0), max_tasks: Number(body.maxTasks ?? 0), max_contractors: Number(body.maxContractors ?? 0), start_at: Number(body.startAt) || null };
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
  private newFloor(body: Body): NewFloor {
    const text = (name: string) => String(body[name] ?? "").trim(), mode = text("mode") || "existing", check = text("check") || (text("testCommand") ? "command" : "setup");
    if (!["new", "existing", "department"].includes(mode)) throw new Error("choose a new folder, one you have, or a department");
    if (!["command", "setup", "none"].includes(check)) throw new Error("choose how work gets checked");
    return { mode: mode as OpenPlan["mode"], name: text("name"), kind: text("kind") || "software", note: text("note"), idea: text("idea"), parent: text("parent"), path: text("path") || text("repo"), of: Number(body.of ?? 0),
      check: check as Check, test: text("testCommand"), setup: text("setupCommand"), start: text("startCommand"), model: text("model") || "sonnet", initGit: body.initGit === true };
  }
  /** One at a time, so a double click cannot open two floors. */
  private addFloor(f: NewFloor): Promise<number> { return this.deps.office.alone("new floor", () => this.openNew(f)); }
  private async openNew(f: NewFloor): Promise<number> {
    const { store } = this.deps, kind = kindOf(f.kind), department = f.mode === "department";
    if (!MODELS.includes(f.model)) throw new Error("choose a model");
    if (f.name.length > 40) throw new Error("keep the name under 40 letters");
    if (f.idea.length > 4000) throw new Error("keep the idea under 4000 letters");
    if (f.note.length > 500) throw new Error("keep the description under 500 letters");
    if ((kind.group === "department") !== department) throw new Error("choose what this floor is for");
    this.assertRoom();
    const about = { kind: kind.id, kind_note: f.note, model: f.model };

    if (department) {
      const base = store.openFloors().find((x) => x.id === f.of);
      if (!base) throw new Error("choose the project it should join");
      // A department that was closed comes back with its history.
      const before = store.projectFloors(base.repo).find((x) => x.archived && x.kind === kind.id);
      if (before) return this.reopen(before.id, f.name ? { name: this.freeName(f.name, before.id) } : {});
      const row = store.addFloor({ ...about, name: this.freeName(f.name || `${base.name} ${kind.name.toLowerCase()}`.slice(0, 40)), repo: base.repo, main_branch: base.main_branch, test_command: base.test_command, setup_command: base.setup_command, start_command: base.start_command, checks: base.checks, wants_tests: base.wants_tests });
      store.updateFloor(row.id, { brief: base.brief });
      return this.openOrForget(row);
    }

    let path: string;
    if (f.mode === "new") path = await createProject({ parent: f.parent || projectsFolder(store), name: f.name, kind: kind.id, idea: f.idea.slice(0, 1500) });
    else {
      if (!f.path) throw new Error("choose the project's folder");
      const found = await lookAt(f.path);
      if (!found.exists) throw new Error(`${found.shown} does not exist`);
      if (found.broad) throw new Error("choose a folder for one project, not a whole home folder or drive");
      if (found.git !== "ready") {
        if (!f.initGit) throw new Error("this folder has no history yet; agree to set that up first");
        await startGit(found.path);
      }
      path = found.path;
    }
    const repo = await Repo.open(path), found = detect(repo.path), known = store.projectFloors(repo.path), open = known.find((x) => !x.archived);
    if (open) throw new Error(`${open.name} is already open for this project; open a department to add another team`);
    const checks: Checks = kind.checks === "sources" ? "sources" : f.mode === "new" ? kind.checks : f.check === "none" ? "review" : "tests";
    const test = checks !== "tests" ? "" : f.mode === "new" ? found.testCommand : f.check === "command" ? f.test : "";
    if (checks === "tests" && f.mode === "existing" && f.check === "command" && !test) throw new Error("enter the test command, or let the team set it up");
    const commands = { test_command: test, setup_command: f.setup || (f.mode === "new" ? found.setupCommand : ""), start_command: f.start, checks, wants_tests: checks === "tests" && !test ? 1 : 0 };
    // A project's first floor is for life, so its history and XP come back with it.
    const before = known.filter((x) => x.archived).sort((a, b) => Number(kindOf(b.kind).group === "project") - Number(kindOf(a.kind).group === "project") || b.id - a.id)[0];
    if (before) return this.reopen(before.id, { ...about, ...commands, ...(f.name ? { name: this.freeName(f.name, before.id) } : {}) });
    return this.openOrForget(store.addFloor({ ...about, ...commands, name: this.freeName(f.name || repo.path.split("/").pop()!), repo: repo.path, main_branch: repo.main }));
  }
  private async openOrForget(row: FloorRow): Promise<number> {
    try { await this.open(row); return row.id; }
    catch (err) { this.deps.store.updateFloor(row.id, { archived: 1 }); throw err; }
  }
  /** Give a new floor its people, a first brief and its first goal. Returns what could not be done, if anything. */
  private async settle(id: number, idea: string, hires: Body[], work: NewWork | null): Promise<string> {
    const { store } = this.deps, floor = this.floors.get(id)!, row = store.floor(id), notes: string[] = [];
    for (const h of hires) try { this.company.hire(row, h); } catch (err) { notes.push(err instanceof Error ? err.message : String(err)); }
    if (hires.length) floor.staffMoved();
    if (idea && !row.brief) {
      // A research floor needs no plan of what it is; the question says it.
      if (row.checks === "sources") floor.setBrief(idea.slice(0, 4000));
      else try { floor.draftBrief(idea); } catch (err) { notes.push(`The brief was not drafted: ${err instanceof Error ? err.message : err}`); }
    }
    if (work?.text) await floor.request(work);
    return notes.join(" ");
  }
  private presetHires(list: unknown): Body[] {
    return (Array.isArray(list) ? list : []).slice(0, 4).filter((h: any) => presets.some((p) => p.id === h?.preset)).map((h: any) => ({ preset: h.preset, name: h.name }));
  }
  private installBrowser(): void {
    if (!this.extras.installBrowser || this.browser.installing) return;
    const say = (installing: string, problem = "") => { this.browser = { installing, problem }; this.deps.store.onChange(); };
    say("Starting…");
    this.extras.installBrowser((text) => say(text)).then(() => say(""), (err) => say("", err instanceof Error ? err.message : String(err)));
  }
  /** Floors are chosen by name, so two cannot share one. */
  private freeName(name: string, except = 0): string {
    const used = this.deps.store.floors().filter((f) => f.id !== except).map((f) => f.name.toLowerCase());
    for (let n = 1; ; n++) { const x = n === 1 ? name : `${name} ${n}`; if (!used.includes(x.toLowerCase())) return x; }
  }
  private async reopen(id: number, changes: Partial<Pick<FloorRow, "name" | "test_command" | "setup_command" | "start_command" | "model" | "kind" | "kind_note" | "checks" | "wants_tests">> = {}): Promise<number> {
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
    if (!row) throw new Error("that floor is not open");
    const names = { testCommand: "test_command", setupCommand: "setup_command", startCommand: "start_command", model: "model", name: "name" } as const;
    const change: Parameters<typeof store.updateFloor>[1] = {};
    for (const [from, to] of Object.entries(names) as [keyof typeof names, (typeof names)[keyof typeof names]][]) if (typeof body[from] === "string") change[to] = body[from].trim();
    if (typeof body.kind === "string") {
      const kind = kindOf(body.kind);
      if (kind.group !== kindOf(row.kind).group) throw new Error("choose what this floor is for");
      // What the team may do depends on this, so it cannot change under their hands.
      if (store.activeGoal(id) || store.activeMission(id)) throw new Error("finish or stop the current work before changing what this floor is for");
      change.kind = kind.id;
      if ((kind.checks === "sources") !== (row.checks === "sources")) change.checks = kind.checks;
    }
    if (typeof body.note === "string") change.kind_note = body.note.trim().slice(0, 500);
    const checks = change.checks ?? row.checks;
    if (checks !== "sources" && typeof body.check === "string") {
      if (body.check === "command" && !(change.test_command ?? row.test_command)) throw new Error("enter the test command, or let the team set it up");
      if (body.check !== "command" && store.activeMission(id)?.mode === "autopilot") throw new Error("a mission on Autopilot needs its tests; stop it first");
      Object.assign(change, body.check === "none" ? { checks: "review", test_command: "", wants_tests: 0 } : body.check === "setup" ? { checks: "tests", test_command: "", wants_tests: 1 } : { checks: "tests", wants_tests: 0 });
    } else if (change.test_command === "" && row.test_command) throw new Error("choose how work gets checked");
    if (checks === "sources") Object.assign(change, { test_command: "", wants_tests: 0 });
    if (change.model !== undefined && !MODELS.includes(change.model)) throw new Error("choose a model");
    if (change.name !== undefined && change.name !== row.name) {
      if (!change.name || change.name.length > 40) throw new Error("a floor name needs 1 to 40 letters");
      if (this.freeName(change.name, id) !== change.name) throw new Error("another floor has that name");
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
    const save = (change: Partial<Offer>) => { Object.assign(offer, change); store.updateOffers(deskId, row.offers); };
    if (body.ok !== true) { save({ status: "declined" }); return { ok: true }; }
    const given = (name: string) => typeof body[name] === "string" ? (body[name] as string).trim() : undefined;
    if (offer.action === "reopen") { await this.reopen(offer.floorId); save({ status: "accepted", result: "opened" }); return { started: "opened", floor: offer.floorId }; }
    if (offer.action === "close") { await this.leaveFloor(offer.floorId); save({ status: "accepted", result: "closed" }); return { started: "closed" }; }
    const fresh = offer.action === "open" ? offer.open! : null;
    if (fresh && !offer.floorId) {
      const plan: OpenPlan = { ...fresh, name: given("name") || fresh.name, kind: given("kind") || fresh.kind, note: given("note") ?? fresh.note, parent: given("parent") || fresh.parent, path: given("path") || fresh.path };
      const floorId = await this.addFloor({ ...this.newFloor({ ...body, mode: plan.mode }), ...plan });
      // From here on the floor exists, so trying again after an error carries on with it.
      save({ floorId, floor: store.floor(floorId).name, open: plan });
    }
    const floor = this.floors.get(offer.floorId);
    if (!floor) throw new Error(`${offer.floor} is not open any more`);
    if (offer.action === "fix") {
      const words = given("text") || offer.text!;
      floor.quick.add("fix", words, "chief");
      save({ status: "accepted", result: "started", text: words });
      return { started: "started", floor: offer.floorId };
    }
    const planned = offer.work ?? (given("text") ? this.newWork("goal", { mode: store.setting("goals.mode") as string }) : null);
    const work: NewWork | null = planned && { ...planned, text: given("text") ?? planned.text, finish: given("finish") ?? planned.finish, mode: (given("mode") ?? planned.mode) as Mode, start_at: Number(body.startAt) || planned.start_at || null };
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
    if (fresh) {
      const note = await this.settle(offer.floorId, fresh.idea, [], work?.text ? work : null);
      save({ status: "accepted", result: "opened", work });
      return { started: "opened", floor: offer.floorId, note };
    }
    const started = await floor.request(work!);
    save({ status: "accepted", result: started, work });
    return { started, floor: offer.floorId };
  }
}
