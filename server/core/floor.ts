import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentEngine, AgentEvent, AgentSession, AgentStart } from "../agents/engine.ts";
import type { PlatformMcp, Tool } from "../mcp/server.ts";
import { detect } from "../project/folders.ts";
import { isVisible, pagesOf, type Picture, type Shooter } from "../project/pictures.ts";
import { DOINGS, MOST_STEPS, readSteps, stepText, trialText, type Trier } from "../project/trying.ts";
import { Repo } from "./git.ts";
import { sourceProblem } from "./kinds.ts";
import { Stopped, type Office } from "./office.ts";
import { alreadyListed, installFor } from "./packages.ts";
import { decide, writesByScript } from "./policy.ts";
import { QuickDesk, type Scope, type TicketRun } from "./quick.ts";
import * as roles from "./roles.ts";
import { runTurn, URGENCY, UsageLimit, type Running } from "./runner.ts";
import { toolFolders, type CommandRunner } from "./sandbox.ts";
import { checkJob, contractorName } from "./staff.ts";
import type { Store } from "./store.ts";
import { validatePlan } from "./tasks.ts";
import type { PlannedTask } from "./types.ts";
import type { Activity, Advice, AdviceTrigger, AgentState, ApprovalRow, Employee, Finding, FloorRow, GoalRow, LessonRow, MissionRow, Mode, NewWork, QueuedRow, Role, TaskRow, TicketRow, UsageState } from "./types.ts";

const MAX_NOTES = 2500;
/** How often to look for Claude again after losing the connection. With growing pauses this covers a night. */
const OFFLINE_TRIES = 60;
/** How often a builder may look at the page during one task. */
const LOOKS = 4;
/** How often someone may try the page in one go. */
const TRIALS = 6;
/** Lessons in a floor's handbook. Everyone reads all of them before every task, so it stays short. */
const MAX_LESSONS = 15;
const LESSON_LENGTH = 240;
/** Tasks that bring in what others merged into the project. */
const WITH_MAIN = "with-main-";
/** How long Autopilot waits for a reply to a question asked while the mission is being set up. */
const FIRST_QUESTION_MS = 10 * 60_000;

/** Who is calling a platform tool, and which run it belongs to. */
export interface Caller extends Running {
  floor: Floor; role: Role; name: string; folder: string; taskId: number | null;
  /** Null for work outside a goal, such as advice the owner asked for. */
  goalId: number | null;
  /** Set for interns: the ticket they work on. */
  ticketId: number | null;
  /** Whether they must try the page before they may approve, or are there only to visit it, and how often they tried it. */
  page: { must: boolean; visit: boolean; tries: number; reminded: boolean };
  /** Set by the tools during a run. */
  outcome: { finished?: string; reported?: string; unchanged?: boolean; tooBig?: { why: string; goal: string }; lessons?: number; review?: { approved: boolean; notes: string }; planned?: boolean;
    advice?: { summary: string; findings: Finding[] }; help?: Help; brief?: string; learned?: string;
    /** Work a builder found that the goal still needs. */
    remaining?: string; more?: { count: number; staffing: string; contractors: Contract[] } };
}
export interface FloorDeps {
  store: Store; office: Office; engine: AgentEngine; mcp: PlatformMcp<any>; runCommand: CommandRunner;
  /** Private folder for worktrees. */
  workRoot: string;
  /** Whether Claude Code can sandbox shell commands here. */
  sandboxed: boolean;
  /** Takes pictures of pages, uses them like a person, and the folder where the owner's copies are kept. */
  pictures?: { take: Shooter; try?: Trier; ready(): boolean; keep: string };
  stuckAfterMs?: number;
  firstQuestionMs?: number;
  offlineWaitMs?: number;
}
/** A page before and after some work. The files are in the owner's picture folder. */
export interface Seen { page: string; size: Picture["size"]; before: string | null; after: string }
/** The page with content on it, as the reviewer left it. */
export interface Tried { size: Picture["size"]; file: string }

interface Contract { title: string; brief: string; why: string }
/** An extra power the manager has during one turn: handing over a failing task, adding tasks, or suggesting lessons. */
type Extra = "help" | "more" | "lessons" | null;
/** Who does a turn. Interns bring their own signal and agents, see quick.ts. */
interface Who { role: Role; name: string; folder: string; taskId: number | null; goalId: number | null; ticketId?: number; scope?: Scope; page?: "must" | "visit" }
type Help = { to: string } | { contractor: Contract };
type Named = { name: string; title: string; advice: roles.Opinion };
/** Cards from the quick desk, which has nothing to do with the current goal. */
const DESK: ApprovalRow["kind"][] = ["quick", "handover"];

const lessonText = (raw: string): string => {
  const text = raw.replace(/\s+/g, " ").trim();
  if (text.length < 10) throw new Error("write the lesson as one full sentence");
  if (text.length > LESSON_LENGTH) throw new Error(`keep a lesson under ${LESSON_LENGTH} letters`);
  return text;
};
const checkBrief = (text: string) => { if (text.trim().length > 4000) throw new Error("keep the project brief under 4000 letters"); };

const describe = (tool: string, input: any): { activity: Activity; detail: string } => {
  const file = String(input?.file_path ?? input?.path ?? input?.pattern ?? "").split("/").slice(-2).join("/");
  if (/^(Read|Glob|Grep|LS)$/.test(tool)) return { activity: "reading", detail: file || "the project" };
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) return { activity: "writing", detail: file };
  if (tool === "Bash") return { activity: "running", detail: String(input?.command ?? "").slice(0, 160) };
  if (tool === "mcp__jech__ask_manager") return { activity: "meeting", detail: String(input?.question ?? "").slice(0, 160) };
  if (tool === "mcp__jech__ask_owner") return { activity: "waiting", detail: String(input?.question ?? "").slice(0, 160) };
  return { activity: "thinking", detail: tool.replace(/^mcp__jech__/, "").replaceAll("_", " ") };
};

function checkWork(w: NewWork, floor: FloorRow): void {
  // Tasks build on each other for hours before the owner looks, so one reader's opinion is not enough.
  if (w.mode === "autopilot" && floor.checks === "review") throw new Error("Autopilot needs automatic checks, and this floor has none; choose another way of working");
  if (w.mode === "autopilot" && floor.checks === "tests" && !floor.test_command) throw new Error("Autopilot needs tests; run one goal first, so the team can set them up");
  if (w.start_at && (w.start_at < Date.now() - 60_000 || w.start_at > Date.now() + 14 * 86_400_000)) throw new Error("choose a start time in the next two weeks");
  if (w.kind === "goal") {
    if (!w.text.trim()) throw new Error("describe a goal first");
    if (w.mode === "autopilot") throw new Error("Autopilot needs a mission with a finish condition");
    if (!["supervised", "milestone"].includes(w.mode)) throw new Error("choose how much the team should ask you");
    return;
  }
  if (!w.text.trim()) throw new Error("describe the mission first");
  if (!w.finish.trim()) throw new Error("say how you will know the mission is finished; the team stops when that is true");
  if (!["supervised", "milestone", "autopilot"].includes(w.mode)) throw new Error("choose how much the team should ask you");
  if (!(w.max_hours >= 0.5 && w.max_hours <= 48)) throw new Error("the time limit must be between half an hour and 48 hours");
  if (!(Number.isInteger(w.max_tasks) && w.max_tasks >= 1 && w.max_tasks <= 60)) throw new Error("the task limit must be between 1 and 60");
  if (!(Number.isInteger(w.max_contractors) && w.max_contractors >= 0 && w.max_contractors <= 10)) throw new Error("the contractor limit must be between 0 and 10");
}

export class Floor {
  readonly id: number;
  /** Everyone on the floor right now, core team first. */
  agents: AgentState[] = [];
  private readonly deps: FloorDeps;
  readonly repo: Repo;
  private readonly sessions = new Set<AgentSession>();
  private readonly answers = new Map<number, (a: { ok: boolean; text: string }) => void>();
  private readonly questions = new Map<string, number>();
  private readonly busy = new Map<string, Promise<void>>();
  /** Tasks someone has picked up, from before their folder is ready. */
  private readonly inHand = new Set<number>();
  private abort = new AbortController();
  private managerLine: Promise<unknown> = Promise.resolve();
  private mergeLine: Promise<unknown> = Promise.resolve();
  private adviceLine: Promise<unknown> = Promise.resolve();
  private wrapping = false;
  /** Investigators and plan changes that are under way. */
  private readonly side = new Set<Promise<unknown>>();
  private readonly remaining = new Map<number, string>();
  private readonly extended = new Map<number, number>();
  /** Tasks whose builder found that nothing had to change. */
  private readonly unchanged = new Set<number>();
  private growing = 0;
  private starting = false;
  private closing = false;
  readonly quick: QuickDesk;
  private advancing = false;
  private finishRefusals = 0;

  private constructor(id: number, repo: Repo, deps: FloorDeps) {
    this.id = id; this.repo = repo; this.deps = deps;
    this.quick = this.openDesk();
    this.staffChanged();
  }

  /** Match the people on the floor to who is hired. Anyone still here keeps doing what they were doing. */
  staffChanged(): void {
    const crew = this.crew;
    const agent = (name: string, role: Role, e?: Employee): AgentState => ({
      ...(this.agents.find((a) => a.name === name) ?? { name, activity: "idle", detail: "", taskId: null }), role,
      ...(e ? { title: e.title, hired: e.kind } : {}),
    });
    this.agents = [agent(crew.manager, "manager"), ...crew.builders.map((b) => agent(b, "builder")), agent(crew.reviewer, "reviewer"),
      ...this.store.staff(this.id).filter((e) => e.status === "active").map((e) => agent(e.name, e.access === "maker" ? "builder" : "adviser", e)),
      ...this.quick.people().map((p) => ({ ...agent(p.name, p.role), title: p.title, hired: p.hired }))];
    this.store.onChange();
  }
  /** After the owner hires, rests or moves someone, waiting work may need a new person. */
  staffMoved(): void { this.staffChanged(); this.schedule(); }
  isWorking(name: string): boolean { return this.busy.has(name) || (this.agent(name)?.activity ?? "idle") !== "idle"; }

  /** Open a floor and pick up whatever was in progress. */
  static async open(row: FloorRow, deps: FloorDeps): Promise<Floor> {
    const floor = new Floor(row.id, await Repo.open(row.repo, row.main_branch, row.work_branch), deps);
    deps.office.join(row.id, { wake: () => floor.schedule(), say: (type, text) => floor.log("Platform", type, text) });
    floor.recover();
    return floor;
  }

  private get store() { return this.deps.store; }
  private get row() { return this.store.floor(this.id); }
  private get crew() { return this.row.crew; }
  get usage(): UsageState { return this.deps.office.usage; }
  private number(key: string): number { return this.store.setting(key, this.id) as number; }
  private choice(key: string): string { return this.store.setting(key, this.id) as string; }
  private folder(name: string) { return join(this.deps.workRoot, `floor-${this.id}-${name}`); }
  private branch(task: TaskRow) { return `jech/task-${task.id}`; }
  private log(actor: string, type: string, text: string, taskId: number | null = null) { this.store.log(this.id, actor, type, text, taskId); }
  private agent(name: string) { return this.agents.find((a) => a.name === name); }
  private show(name: string, activity: Activity, detail = "", taskId?: number | null) {
    const a = this.agent(name);
    if (a) Object.assign(a, { activity, detail }, taskId === undefined ? {} : { taskId });
    this.store.onChange();
  }

  // ---- What the owner can do ----

  async startGoal(text: string, mode: Mode = "milestone"): Promise<void> {
    checkWork({ kind: "goal", text, finish: "", mode, max_hours: 0, max_tasks: 0, max_contractors: 0 }, this.row);
    this.assertFree();
    const goal = this.store.addGoal(this.id, text.trim(), mode);
    this.log("You", "goal", goal.text);
    await this.freshWork(`goal-${goal.id}`);
    this.background(this.plan(goal.id, roles.planPrompt(goal)));
  }

  /** Work toward something bigger, one milestone at a time. */
  async startMission(m: { text: string; finish: string; mode: Mode; maxHours: number; maxTasks: number; maxContractors?: number }): Promise<void> {
    const contractors = m.maxContractors ?? 0;
    checkWork({ kind: "mission", text: m.text, finish: m.finish, mode: m.mode, max_hours: m.maxHours, max_tasks: m.maxTasks, max_contractors: contractors }, this.row);
    this.assertFree();
    const mission = this.store.addMission({ floor_id: this.id, text: m.text.trim(), finish: m.finish.trim(), mode: m.mode, max_hours: m.maxHours, max_tasks: m.maxTasks, max_contractors: contractors });
    this.finishRefusals = 0;
    this.log("You", "mission", `${mission.text}\nFinished when: ${mission.finish}`);
    await this.freshWork(`mission-${mission.id}`);
    this.schedule();
  }
  /** Start work now, or put it in line if the floor is busy. */
  async request(w: NewWork): Promise<"started" | "queued"> {
    checkWork(w, this.row);
    const later = (w.start_at ?? 0) > Date.now();
    if (later || this.store.activeGoal(this.id) || this.store.activeMission(this.id) || this.nextDue() || this.starting) {
      if (this.store.queue(this.id).length >= 10) throw new Error("ten things are already waiting for this floor; let it finish some first");
      this.store.enqueue(this.id, w);
      this.log("You", "queued", `${w.text}${later ? `\nStarts ${new Date(w.start_at!).toLocaleString([], { weekday: "long", hour: "numeric", minute: "2-digit" })}` : ""}`);
      this.schedule();
      return "queued";
    }
    await this.start(w);
    return "started";
  }
  private start(w: NewWork): Promise<void> {
    return w.kind === "goal" ? this.startGoal(w.text, w.mode)
      : this.startMission({ text: w.text, finish: w.finish, mode: w.mode, maxHours: w.max_hours, maxTasks: w.max_tasks, maxContractors: w.max_contractors });
  }
  /** Take something out of the line before it starts. */
  dropQueued(id: number): void {
    const q = this.store.queue(this.id).find((x) => x.id === id);
    if (!q) throw new Error("that is not waiting any more");
    this.store.dequeue(id);
    this.log("You", "removed", `From the line: ${q.text}`);
  }
  /** The first piece of work that may start now. Work planned for later does not hold up the rest. */
  private nextDue(): QueuedRow | undefined { return this.store.queue(this.id).find((q) => (q.start_at ?? 0) <= Date.now()); }
  private alarm?: NodeJS.Timeout;
  /** Look again when the next planned start is due. Checks often, because clocks stop while a computer sleeps. */
  private setAlarm(): void {
    clearTimeout(this.alarm);
    const at = Math.min(...this.store.queue(this.id).map((q) => q.start_at ?? 0).filter((t) => t > Date.now()));
    if (!Number.isFinite(at) || this.closing) return;
    this.alarm = setTimeout(() => this.schedule(), Math.min(at - Date.now() + 50, 60_000));
    this.alarm.unref();
  }
  /** Take the next piece of work from the line. */
  private async startNext(): Promise<void> {
    const next = this.nextDue();
    if (!next || this.starting) return;
    this.starting = true;
    try { this.store.dequeue(next.id); await this.start(next); }
    catch (err) { this.log("Platform", "problem", `"${next.text.slice(0, 120)}" could not be started: ${err instanceof Error ? err.message : err}`); }
    finally { this.starting = false; }
  }
  private assertFree(): void {
    if (this.store.activeGoal(this.id) || this.store.activeMission(this.id)) throw new Error("finish or stop the current work first");
  }
  private async freshWork(label: string): Promise<void> {
    // Tests that never reached main are gone with the work they came from.
    if (this.row.wants_tests && this.row.test_command) this.store.updateFloor(this.id, { test_command: "" });
    const kept = await this.repo.resetWork(label);
    if (kept) this.log("Platform", "note", `Earlier work that was never merged is kept on branch ${kept}.`);
  }

  /** Stop the current goal or mission. Finished Autopilot work is still offered for merging. */
  async stopGoal(): Promise<void> {
    const mission = this.store.activeMission(this.id), goal = this.store.activeGoal(this.id);
    if (!mission && !goal) return;
    const offered = mission?.status === "awaiting_merge";
    if (mission) this.store.updateMission(mission.id, { status: "wrapping" });
    if (goal) { this.store.updateGoal(goal.id, { status: "stopped" }); this.store.dropProposed(goal.id); }
    await this.halt();
    for (const a of this.store.pending(this.id)) if (!DESK.includes(a.kind)) this.store.closeApproval(a.id, "expired");
    if (goal) {
      const tasks = this.store.tasks(goal.id);
      for (const t of tasks) if (!["done", "cancelled"].includes(t.status)) this.store.moveTask(t.id, "cancelled");
      if (mission?.mode === "autopilot" && tasks.some((t) => t.status === "done")) this.store.updateGoal(goal.id, { status: "banked" });
      await this.clean(goal.id);
      this.releaseContractors(goal.id);
    }
    if (!mission) { this.log("You", "goal", `Stopped the goal. Finished work stays on ${this.repo.work}.`); return; }
    if (offered) {
      for (const g of this.store.missionGoals(mission.id)) if (g.status === "banked") this.store.updateGoal(g.id, { status: "stopped" });
      this.store.updateMission(mission.id, { status: "stopped", ended_at: Date.now() });
      this.log("You", "mission", `Closed the mission without merging. The work stays on ${this.repo.work}.`);
    } else await this.endMission(mission.id, "You stopped the mission.", false, false);
  }

  setPaused(paused: boolean): void {
    this.store.updateFloor(this.id, { paused: paused ? 1 : 0 });
    if (!paused && this.deps.office.paused) this.deps.office.resume();
    this.log("You", "note", paused ? "Paused the floor. Agents finish their current step." : "Resumed the floor.");
    this.schedule();
  }

  /** Returns something to tell the owner, if agreeing led to more work first. */
  async answer(id: number, ok: boolean, text: string): Promise<string | void> {
    const a = this.store.approval(id);
    if (a.floor_id !== this.id) throw new Error("no such approval");
    if (a.status !== "pending") throw new Error("this request was already answered");
    if (a.kind === "merge" && ok) return this.finishGoal(a);
    if (DESK.includes(a.kind)) return this.quick.answer(a, ok, text);
    // Before the card closes, so a refused text is not lost.
    if (a.kind === "brief" && ok) checkBrief(text);
    this.store.closeApproval(id, ok ? "approved" : "refused", text);
    this.log("You", ok ? "approved" : "refused", `${a.kind}${text ? `: ${text}` : ""}`, a.task_id);
    const waiting = this.answers.get(id);
    if (waiting) { waiting({ ok, text }); return; }

    if (a.kind === "plan") {
      if (ok) {
        this.approvePlan(a.goal_id!);
      } else if (text.trim()) {
        this.store.dropProposed(a.goal_id!);
        this.store.updateGoal(a.goal_id!, { status: "planning" });
        this.background(this.plan(a.goal_id!, roles.replanPrompt(text)));
      } else await this.stopGoal();
    } else if (a.kind === "blocked") {
      if (a.payload.planning) {
        if (ok) { this.background(this.plan(a.goal_id!, text || this.planningPrompt(this.store.goal(a.goal_id!)))); } else await this.stopGoal();
      } else if (ok) {
        const task = this.store.task(a.task_id!);
        const feedback = [text && `The owner says: ${text}`, task.feedback].filter(Boolean).join("\n\n");
        this.store.moveTask(task.id, "ready", { attempts: 0, feedback, summary: null });
        this.schedule();
      } else { this.cancelWithDependents(a.task_id!); this.schedule(); }
    } else if (a.kind === "brief") {
      if (ok) this.setBrief(text.trim() || a.payload.text);
    } else if (a.kind === "merge") {
      if (text.trim()) await this.addFollowUp(a.goal_id!, text); else await this.stopGoal();
    }
  }

  setBrief(text: string): void {
    checkBrief(text);
    this.store.updateFloor(this.id, { brief: text.trim() });
    this.log("You", "brief", text.trim() ? "Updated the project brief." : "Removed the project brief.");
  }
  /** Have the manager write a first version of the brief for the owner to correct. */
  draftBrief(idea = ""): void {
    this.assertCanWork();
    if (this.store.pending(this.id).some((a) => a.kind === "brief") || this.drafting) throw new Error("a draft is already on its way");
    this.drafting = true;
    const work = this.managerLine.then(async () => {
      const folder = this.folder("brief");
      await this.repo.addWorktree(folder, null, this.repo.main);
      try {
        const run = await this.turn({ role: "manager", name: this.crew.manager, folder, taskId: null, goalId: null },
          { prompt: roles.draftBriefPrompt(idea), instructions: roles.managerInstructions(this.row, this.team(null), this.number("plan.maxTasks")) }, () => {}, "reading", URGENCY.planning);
        if (!run.outcome.brief) throw new Error("The manager did not write a brief. You can write it yourself or try again.");
        this.store.addApproval({ floor_id: this.id, kind: "brief", actor: this.crew.manager, payload: { text: run.outcome.brief } });
      } finally { this.show(this.crew.manager, "idle", "", null); await this.tidy(this.repo.removeWorktree(folder)); }
    }).finally(() => { this.drafting = false; });
    this.managerLine = work.catch(() => {});
    this.background(work.catch((err) => { throw err instanceof UsageLimit ? new Error("Your Claude plan is at its limit, so the brief was not written. Try again after it resets.") : err; }));
  }
  /** Whether the manager is writing a brief right now. */
  drafting = false;

  /** Ask an adviser something directly. The answer shows up with the other advice. */
  askAdviser(employeeId: number, question: string): void {
    this.assertCanWork();
    const e = this.advisers().find((x) => x.id === employeeId);
    if (!e) throw new Error("only an adviser who works on this floor can answer");
    if (question.length > 2000) throw new Error("keep the question under 2000 letters");
    if (this.asking.has(e.id)) throw new Error(`${e.name} is still working on your last question`);
    this.asking.add(e.id);
    const folder = this.folder(`ask-${e.id}`);
    this.background((async () => {
      await this.repo.removeWorktree(folder);
      await this.repo.addWorktree(folder, null, this.repo.main);
      try { await this.consult(e, "owner", roles.ownerQuestion(question.trim()), { folder, goalId: null, taskId: null }, question.trim()); }
      catch (err) { if (err instanceof UsageLimit) throw new Error(`Your Claude plan is at its limit, so ${e.name} could not answer. Ask again after it resets.`); throw err; }
      finally { await this.tidy(this.repo.removeWorktree(folder)); }
    })().finally(() => this.asking.delete(e.id)));
  }
  private readonly asking = new Set<number>();
  private assertCanWork(): void {
    if (this.row.paused) throw new Error("resume the floor first");
    if (this.deps.office.paused) throw new Error("your Claude plan is at its limit; try again after it resets");
  }

  async taskDiff(taskId: number): Promise<string> {
    const task = this.store.task(taskId);
    return ["ready", "proposed", "done", "cancelled"].includes(task.status) ? "" : this.repo.taskDiff(this.branch(task)).catch(() => "");
  }
  goalDiff() { return this.repo.goalDiff(); }
  /** The folder a task is being built in. It only exists while the task is in progress. */
  taskFolder(taskId: number): string { return this.folder(`task-${taskId}`); }

  /** Take a merged goal back out of main, and everything that was merged with it. */
  async undoGoal(goalId: number): Promise<void> {
    const goal = this.store.goal(goalId);
    if (goal.floor_id !== this.id || goal.status !== "complete" || !goal.merge_sha) throw new Error("only merged work can be undone");
    if (goal.undone) throw new Error("this was already undone");
    this.assertFree();
    const together = this.store.goals(this.id).filter((g) => g.merge_sha === goal.merge_sha);
    const title = together.map((g) => g.text.split("\n")[0]!.slice(0, 60)).join(", ");
    const sha = await this.takeBack(goal.merge_sha, title);
    for (const g of together) this.store.updateGoal(g.id, { undone: 1 });
    this.log("You", "undone", `${title}. ${this.row.main_branch} is now at ${sha.slice(0, 8)}.`);
  }

  /** Take one merge back out of main, if everything still works without it. */
  private takeBack(merged: string, title: string): Promise<string> {
    return this.alone(() => this.repo.undoMerge(merged, `Undo: ${title}`, this.folder("undo"), async (dir) => {
      if (this.row.setup_command) await this.command(this.row.setup_command, dir, true);
      const problem = await this.check(dir);
      if (problem) throw new Error(`The checks fail without this change, so nothing was undone:\n${problem.slice(-1500)}`);
    }));
  }

  /** Departments share one project, so only one floor at a time changes its main branch. */
  private alone<T>(work: () => Promise<T>): Promise<T> { return this.deps.office.alone(`repo:${this.repo.gitDir}`, work); }

  async close(): Promise<void> { this.closing = true; clearTimeout(this.alarm); this.deps.office.leave(this.id); await Promise.all([this.quick.stop(), this.halt()]); }

  // ---- Tools agents can call ----

  static tools(): Tool<Caller>[] {
    const text = (description: string) => ({ type: "string", description });
    const object = (properties: Record<string, unknown>, optional: string[] = []) => ({ type: "object", properties, required: Object.keys(properties).filter((k) => !optional.includes(k)) });
    const contractorShape = object({ title: text("What they are, e.g. Database expert"), brief: text("What a good result looks like and which mistakes to watch for, in 2 to 5 sentences"), why: text("Why this needs its own person") });
    const contractorsShape = { type: "array", description: "Temporary people for this plan, when the work calls for them", items: contractorShape };
    const taskShape = object({
      key: text("Short unique name, e.g. login-form"), title: text("A few words"), description: text("What to do, with files and decisions"), done_when: text("Checkable finish condition"),
      depends_on: { type: "array", items: { type: "string" }, description: "Keys of tasks that must finish first" },
      assign_to: text("A specialist's name, or a contractor's title from this plan. Leave out for the usual builders"),
      check_with: { type: "array", items: { type: "string" }, description: "Advisers who should look at this change before the review" } }, ["assign_to", "check_with"]);
    return [
      { name: "approve", description: "Used by the platform to decide permission requests.",
        inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" } }, required: ["tool_name"] },
        run: (i, c, gone) => c.floor ? c.floor.permission(c, i.tool_name, i.input ?? {}, gone) : { behavior: "deny", message: "That is not available here." } },
      { name: "propose_plan", description: "Send the owner a plan to approve.", allowed: (c) => c.role === "manager" && c.goalId !== null,
        inputSchema: object({ summary: text("One or two sentences on the approach"),
          staffing: text("One or two plain sentences to the owner on who does the work and why, including why you did or did not bring someone in"), tasks: { type: "array", items: taskShape },
          milestone: text("In a mission: a short name for this milestone"), contractors: contractorsShape }, ["milestone", "contractors"]),
        run: (i, c) => c.floor.proposePlan(c, i) },
      { name: "finish_mission", description: "Say the mission's finish condition is fully met. The platform will check.", allowed: (c) => c.role === "manager" && c.goalId !== null && c.floor.store.goal(c.goalId).mission_id !== null,
        inputSchema: object({ evidence: text("How each part of the finish condition is met, with files and tests") }),
        run: (i, c) => { if (c.floor.store.goal(c.goalId!).status !== "planning") throw new Error("the current milestone is not over yet"); c.outcome.finished = String(i.evidence ?? "").trim() || "No evidence given."; return "Received. The platform will check it. End your turn."; } },
      { name: "ask_owner", description: "Ask the owner a question and wait for the answer.", allowed: (c) => (c.role === "manager" || c.role === "builder") && c.goalId !== null && c.floor.number("ask.owner") > 0,
        inputSchema: object({ question: text("One clear question") }), run: (i, c, gone) => c.floor.askOwner(c, String(i.question ?? ""), gone) },
      { name: "ask_manager", description: "Ask the floor manager a question about your task.", allowed: (c) => c.role === "builder" && c.taskId !== null && c.floor.number("ask.manager") > 0,
        inputSchema: object({ question: text("One clear question") }), run: (i, c) => c.floor.askManager(c, String(i.question ?? "")) },
      { name: "install_packages", description: "Get packages from the internet for your task. The platform downloads them into your folder. Use it only when the task really needs one.", allowed: (c) => c.role === "builder" && c.taskId !== null && c.floor.hasShell,
        inputSchema: object({ packages: { type: "array", items: { type: "string" }, description: "Names, with a version if it matters, e.g. jsdom@26" }, dev: { type: "boolean", description: "True if only tests or tools need it" }, why: text("One sentence to the owner on why the task needs it") }, ["dev"]),
        run: (i, c, gone) => c.floor.installPackages(c, i, gone) },
      { name: "see_page", description: "Take pictures of the page as it looks now, on a desktop and a phone. You get files to open with Read.", allowed: (c) => c.role === "builder" && c.floor.canSee,
        inputSchema: object({ page: text("Which page, e.g. about.html. Leave out for the front page") }, ["page"]), run: (i, c) => c.floor.seePage(c, String(i.page ?? "").trim()) },
      { name: "try_page", description: `Use the page like a person, on a phone or a desktop. Every call starts on a fresh, empty page, so give all steps in one go, at most ${MOST_STEPS}. It stops at the first step that cannot be done. You get what happened, what is on each screen in words, and pictures to open with Read.`,
        allowed: (c) => c.floor.canTry && (c.role === "builder" || c.role === "reviewer" || c.role === "adviser" && c.ticketId === null),
        inputSchema: object({ size: { type: "string", enum: ["phone", "desktop"] }, page: text("Which page, e.g. about.html. Leave out for the front page"),
          steps: { type: "array", items: object({ do: { type: "string", enum: [...DOINGS] }, on: text("The name people see on the button, box or text, e.g. Add note. Needed for type, click, choose and drag"),
            text: text("type: what to type, replacing what is there. choose: the option. key: such as Enter, Ctrl+Z or ArrowLeft. scroll: up, top or bottom instead of down"), enter: { type: "boolean", description: "type: press Enter afterwards" },
            nth: { type: "number", description: "Which one, if several have this name. 1 is the first" }, to: text("drag: where to"), times: { type: "number", description: "key: how often" }, ms: { type: "number", description: "wait: how long, at most 5000" },
            answer: text("What to answer if the page asks something, such as no. Otherwise it is yes") }, ["on", "text", "enter", "nth", "to", "times", "ms", "answer"]) } }, ["page", "steps"]),
        run: (i, c) => c.floor.tryIt(c, i) },
      { name: "report_done", description: "Say your task is complete so it can be tested and reviewed.", allowed: (c) => c.role === "builder",
        inputSchema: object({ summary: text("What changed and what the next builder should know"), learned: text("One lasting fact about this project worth remembering, if there is one"),
          remaining: text("Work outside your task that the goal still needs, if you found any"),
          nothing_to_change: { type: "boolean", description: "True if you looked and nothing had to change. Say in the summary what you checked" } }, ["learned", "remaining", "nothing_to_change"]),
        run: (i, c) => { c.outcome.unchanged = i.nothing_to_change === true; if (c.taskId !== null) { if (c.outcome.unchanged) c.floor.unchanged.add(c.taskId); else c.floor.unchanged.delete(c.taskId); } c.outcome.learned = String(i.learned ?? "").trim(); c.outcome.remaining = String(i.remaining ?? "").trim(); c.outcome.reported = String(i.summary ?? "").trim() || "No summary given."; return "Received. The platform will now test it. End your turn."; } },
      { name: "too_big", description: "Say that this is more than a quick fix, so the team should do it.", allowed: (c) => c.role === "builder" && c.ticketId !== null,
        inputSchema: object({ why: text("One or two plain sentences to the owner on why it is bigger than it looked"), goal: text("The request as a goal for the team, with what the owner asked for and what you found out") }),
        run: (i, c) => { const why = String(i.why ?? "").trim().slice(0, 1500); if (!why) throw new Error("say why"); c.outcome.tooBig = { why, goal: String(i.goal ?? "").trim() }; return "Received. End your turn."; } },
      { name: "suggest_lessons", description: "Suggest what this floor should remember. The owner decides.", allowed: (c) => c.role === "manager" && c.floor.extra === "lessons",
        inputSchema: object({ lessons: { type: "array", description: "At most three, or none", items: object({ text: text(`The lesson in one plain sentence that tells a colleague what to do, at most ${LESSON_LENGTH} letters`), why: text("What went wrong without it, in one plain sentence to the owner") }) },
          outdated: { type: "array", description: "Lessons in the handbook that are wrong now", items: object({ id: { type: "number" }, why: text("What changed") }) },
          job: { ...object({ name: text("The specialist"), text: text("The whole new job description"), why: text("What it would have prevented") }), description: "Only if a specialist's own job description caused the trouble" } }, ["outdated", "job"]),
        run: (i, c) => c.floor.suggestLessons(c, i) },
      { name: "ask_adviser", description: "Ask an adviser for an opinion on the project or your plan, and wait for it.", allowed: (c) => c.role === "manager" && c.goalId !== null && c.floor.number("ask.advisers") > 0 && c.floor.advisers().length > 0,
        inputSchema: object({ name: text("The adviser's name"), question: text("What you want to know") }), run: (i, c) => c.floor.managerAsksAdviser(c, String(i.name ?? ""), String(i.question ?? "")) },
      { name: "get_help", description: "Give a task that keeps failing to someone else.", allowed: (c) => c.role === "manager" && c.goalId !== null && c.floor.extra === "help",
        inputSchema: object({ to: text("Name of a specialist on this floor"), contractor: contractorShape }, ["to", "contractor"]),
        run: (i, c) => c.floor.chooseHelp(c, i) },
      { name: "add_tasks", description: "Add tasks to the plan that is being worked on, because something the goal needs turned up.", allowed: (c) => c.role === "manager" && c.goalId !== null && c.floor.extra === "more",
        inputSchema: object({ staffing: text("One or two plain sentences to the owner on why this is needed and who does it"), tasks: { type: "array", items: taskShape }, contractors: contractorsShape }, ["contractors"]),
        run: (i, c) => c.floor.addTasks(c, i) },
      { name: "investigate", description: "Send someone to look into one question in the project and report back. They read, and cannot change anything.", allowed: (c) => (c.role === "manager" || c.role === "builder") && c.goalId !== null && c.floor.scoutsLeft(c.goalId) > 0,
        inputSchema: object({ title: text("What they are, e.g. Bug investigator"), question: text("One clear question, with what you already know and what you need the answer for") }),
        run: (i, c) => c.floor.investigate(c, String(i.title ?? ""), String(i.question ?? "")) },
      { name: "propose_brief", description: "Send the owner your draft of the project brief.", allowed: (c) => c.role === "manager" && c.goalId === null && c.floor.extra !== "lessons",
        inputSchema: object({ text: text("The brief") }), run: (i, c) => { c.outcome.brief = String(i.text ?? "").trim().slice(0, 4000); if (!c.outcome.brief) throw new Error("the brief is empty"); return "Received. End your turn."; } },
      { name: "give_advice", description: "Give your opinion. Call it once.", allowed: (c) => c.role === "adviser" && c.ticketId === null || c.page.visit,
        inputSchema: object({ summary: text("Your overall view, in one to three sentences"), findings: { type: "array", items: object({ level: { type: "string", enum: ["high", "medium", "low"] }, what: text("What is wrong, why it matters and the fix"), where: text("File, and line if useful") }) },
          learned: text("One lasting fact about this project worth remembering, if there is one") }, ["learned"]),
        run: (i, c) => {
          const summary = String(i.summary ?? "").trim();
          if (!summary) throw new Error("give a short summary of your view");
          const findings = (Array.isArray(i.findings) ? i.findings : []).slice(0, 5).map((f: any): Finding => ({ level: ["high", "medium"].includes(f?.level) ? f.level : "low", what: String(f?.what ?? "").trim().slice(0, 1200), where: String(f?.where ?? "").trim().slice(0, 200) })).filter((f: Finding) => f.what);
          c.outcome.advice = { summary: summary.slice(0, 1500), findings };
          c.outcome.learned = String(i.learned ?? "").trim();
          return "Received. End your turn.";
        } },
      { name: "review", description: "Give your decision on the change.", allowed: (c) => c.role === "reviewer" && !c.page.visit,
        inputSchema: object({ approved: { type: "boolean" }, notes: text("What must change, or why it is good") }),
        run: (i, c) => {
          if (i.approved === true && c.page.must && !c.page.tries && !c.page.reminded) { c.page.reminded = true; throw new Error("You have not tried the page yet, only read about it. Call try_page first, with the kind of things its users would enter, and then decide. If trying it cannot tell you anything about this change, call review again and say why in your notes."); }
          c.outcome.review = { approved: i.approved === true, notes: String(i.notes ?? "") }; return "Received. End your turn.";
        } },
    ];
  }

  private async permission(c: Caller, tool: string, input: any, gone: AbortSignal): Promise<unknown> {
    const decision = decide(c.role, c.folder, tool, input, this.row.checks === "sources");
    if (decision === "allow") return { behavior: "allow", updatedInput: input };
    if (decision !== "ask") return { behavior: "deny", message: decision.deny };
    if (!this.hasShell) return { behavior: "deny", message: "That is not available on this floor." };
    if (c.goalId === null) return { behavior: "deny", message: "That is not available here. Find a simpler way inside your folder." };
    // A long script that edits files is no reason to interrupt the owner. There are tools for that.
    if (tool === "Bash" && writesByScript(String(input?.command ?? ""))) return { behavior: "deny", message: "Nothing was run. Change files with the Edit and Write tools. To try something out, write a small script file and run that." };
    if (this.store.goal(c.goalId).mode === "autopilot") {
      this.log("Platform", "refused", `${c.name} wanted to use ${tool}: ${String(input?.command ?? JSON.stringify(input)).slice(0, 500)}`, c.taskId);
      return { behavior: "deny", message: "The owner is away, so this is refused. Do it another way inside your folder, or leave it out and say so in your summary." };
    }
    if (this.choice("commands.outside") === "refuse") {
      this.log("Platform", "refused", `${c.name} wanted to use ${tool}: ${String(input?.command ?? JSON.stringify(input)).slice(0, 500)}`, c.taskId);
      return { behavior: "deny", message: "The owner does not allow this here. Do it another way inside your folder." };
    }
    const a = await this.ask(c, "command", { tool, input }, gone);
    return a.ok ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: a.text || "The owner refused this. Find another way." };
  }

  private async installPackages(c: Caller, input: any, gone: AbortSignal): Promise<string> {
    const install = installFor(c.folder, input.packages, input.dev === true), why = String(input.why ?? "").trim().slice(0, 500);
    if (alreadyListed(c.folder, install.names)) return "These are installed already.";
    const policy = this.choice("packages.policy"), away = this.store.goal(c.goalId!).mode === "autopilot";
    if (policy === "refuse" || (policy === "ask" && away)) {
      this.log("Platform", "refused", `${c.name} wanted to add ${install.names.join(", ")}: ${why}`, c.taskId);
      return "Not allowed here. Do the task without new packages, or leave that part out and say so in your summary.";
    }
    if (policy === "ask") {
      const a = await this.ask(c, "command", { tool: "Bash", input: { command: install.command }, packages: install.names, why }, gone);
      if (!a.ok) return `The owner said no.${a.text ? ` ${a.text}` : ""} Do the task without it.`;
    }
    const r = await c.away(() => this.command(install.command, c.folder, true));
    if (!r.ok) return `The download failed:\n${r.output.slice(-2000)}`;
    this.log(c.name, "added packages", `${install.names.join(", ")}. ${why}`, c.taskId);
    // Every other folder needs them too, and a project without packages had no setup until now.
    if (!this.row.setup_command) {
      this.store.updateFloor(this.id, { setup_command: install.setup });
      this.log("Platform", "note", `New work folders now start with "${install.setup}", so everyone has the project's packages. You can change this in the settings.`);
    }
    return "Installed. They are listed in package.json, which is part of your change.";
  }

  private proposePlan(c: Caller, input: any): string {
    const goal = this.store.goal(c.goalId!);
    if (goal.status !== "planning") throw new Error("no plan is needed right now");
    const tasks = validatePlan(input.tasks, this.number("plan.maxTasks"));
    const summary = String(input.summary ?? ""), staffing = String(input.staffing ?? "").trim().slice(0, 600);
    const mission = goal.mission_id === null ? null : this.store.mission(goal.mission_id);
    if (mission) {
      const left = this.tasksLeft(mission);
      if (tasks.length > left) throw new Error(`only ${left} task${left === 1 ? " is" : "s are"} left in this mission; plan a smaller milestone`);
      this.store.updateGoal(goal.id, { text: String(input.milestone ?? "").trim().slice(0, 120) || summary.slice(0, 120) || goal.text });
    }
    const contractors = this.staffPlan(goal, tasks, input.contractors);
    this.store.replacePlan(goal.id, tasks);
    this.store.updateGoal(goal.id, { status: "awaiting_plan", summary });
    c.outcome.planned = true;
    if (goal.mode === "autopilot") {
      this.log(c.name, "plan", `Next milestone: ${this.store.goal(goal.id).text}. ${tasks.length} task${tasks.length === 1 ? "" : "s"}: ${summary}${staffing ? ` ${staffing}` : ""}`);
      this.approvePlan(goal.id);
      return "The plan is accepted and the builders are starting. End your turn.";
    }
    this.store.addApproval({ floor_id: this.id, goal_id: goal.id, kind: "plan", actor: c.name, payload: { summary, staffing, count: tasks.length, contractors: contractors.map(({ name, title, brief, why }) => ({ name, title, brief, why })) } });
    this.log(c.name, "plan", `Proposed ${tasks.length} task${tasks.length === 1 ? "" : "s"}: ${summary}`);
    return "The owner has your plan. End your turn.";
  }

  /** Check who a plan gives work to, and set names aside for its contractors. Nobody starts before the plan is approved. */
  private staffPlan(goal: GoalRow, tasks: PlannedTask[], raw: unknown): Employee[] {
    const wanted = (Array.isArray(raw) ? raw : []).map((c: any): Contract => ({ ...checkJob(c), why: String(c?.why ?? "").trim().slice(0, 600) }));
    const team = this.team(goal);
    if (wanted.length > team.contractors) throw new Error(team.contractors ? `only ${team.contractors} contractor${team.contractors === 1 ? "" : "s"} can be added; plan with the people here` : "the owner has not allowed contractors for this mission; plan with the people here");
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    if (new Set(wanted.map((c) => c.title.toLowerCase())).size !== wanted.length) throw new Error("give each contractor a different title");
    for (const t of tasks) {
      if (t.assign_to !== undefined) {
        if (this.crew.builders.some((b) => same(b, t.assign_to!))) delete t.assign_to;
        else {
          const maker = team.makers.find((e) => same(e.name, t.assign_to!) || same(e.title, t.assign_to!));
          if (maker) t.assign_to = maker.name;
          else if (!wanted.some((c) => same(c.title, t.assign_to!))) throw new Error(`task "${t.key}": nobody called "${t.assign_to}" can take tasks here`);
        }
      }
      t.check_with = (t.check_with ?? []).slice(0, this.number("advisers.perTask")).map((n) => {
        const adviser = team.advisers.find((e) => same(e.name, n) || same(e.title, n));
        if (!adviser) throw new Error(`task "${t.key}": there is no adviser called "${n}"`);
        return adviser.name;
      });
    }
    for (const c of wanted) if (!tasks.some((t) => t.assign_to && same(t.assign_to, c.title))) throw new Error(`no task is assigned to the contractor "${c.title}"`);
    this.store.dropProposed(goal.id);
    return wanted.map((c) => {
      const e = this.addContractor(goal.id, c, "proposed");
      for (const t of tasks) if (t.assign_to && same(t.assign_to, c.title)) t.assign_to = e.name;
      return e;
    });
  }
  private addContractor(goalId: number, c: Contract, status: "proposed" | "active"): Employee {
    const name = contractorName(this.store.employees().map((e) => e.name));
    return this.store.addEmployee({ name, title: c.title, brief: c.brief, why: c.why, access: "maker", runs: "asked", kind: "contract", status, goal_id: goalId }, this.id);
  }

  /** Hired makers and advisers on this floor who are not resting. */
  private makers(): Employee[] { return this.store.staff(this.id).filter((e) => e.status === "active" && e.access === "maker"); }
  private advisers(): Employee[] { return this.store.staff(this.id).filter((e) => e.status === "active" && e.access === "adviser" && e.kind === "full"); }
  private team(goal: GoalRow | null): roles.Team {
    return { makers: this.makers().filter((e) => e.kind === "full" || e.goal_id === goal?.id), advisers: this.advisers(),
      contractors: goal ? this.contractorsLeft(goal) : 0, scouts: goal ? this.scoutsLeft(goal.id) : 0, atOnce: this.deps.office.limit };
  }
  /** How many more contractors this goal may bring in. On Autopilot only what the owner allowed in advance. */
  private contractorsLeft(goal: GoalRow): number {
    if (this.choice("contractors.policy") === "off") return 0;
    const hired = (g: GoalRow) => this.store.contractors(g.id).filter((e) => e.status !== "proposed" && e.access === "maker").length;
    const here = this.number("contractors.perGoal") - hired(goal);
    if (goal.mode !== "autopilot") return Math.max(0, here);
    const m = this.store.mission(goal.mission_id!);
    return Math.max(0, Math.min(here, m.max_contractors - this.store.missionGoals(m.id).reduce((n, g) => n + hired(g), 0)));
  }
  /** Contractors go home when they have nothing left to do on their goal. */
  private releaseContractors(goalId: number): void {
    const open = this.store.tasks(goalId).filter((t) => !["done", "cancelled"].includes(t.status));
    let changed = false;
    for (const e of this.store.contractors(goalId)) {
      if (e.kind !== "contract" || e.access !== "maker" || e.status !== "active" || this.busy.has(e.name) || open.some((t) => t.assignee === e.name)) continue;
      this.store.updateEmployee(e.id, { status: "left", left_at: Date.now() });
      this.log(e.name, "left", `${e.title}. Their contract is over.`);
      changed = true;
    }
    if (changed) this.staffChanged();
  }

  // ---- Investigators ----

  private scoutsLeft(goalId: number): number {
    return Math.max(0, this.number("scouts.perGoal") - this.store.contractors(goalId).filter((e) => e.access === "adviser").length);
  }
  /** Send someone to answer one question, so the person asking keeps their focus. */
  private async investigate(c: Caller, rawTitle: string, question: string): Promise<string> {
    if (this.scoutsLeft(c.goalId!) < 1) throw new Error("no more investigators can be sent for this goal; look into it yourself");
    if (question.trim().length < 15) throw new Error("ask one clear question, with what you already know");
    const title = rawTitle.replace(/\s+/g, " ").trim().slice(0, 60) || "Investigator";
    const name = contractorName(this.store.employees().map((e) => e.name));
    const e = this.store.addEmployee({ name, title, brief: `Finds things out by reading the project. Came to answer: ${question.trim().slice(0, 1500)}`, why: question.trim().slice(0, 600), access: "adviser", runs: "asked", kind: "contract", status: "active", goal_id: c.goalId }, this.id);
    this.log(name, "joined", `${title}, to look into something for ${c.name}: ${question.trim().slice(0, 600)}`, c.taskId);
    this.staffChanged();
    try {
      const a = await c.away(() => this.consult(e, "scout", question.trim(), { folder: c.folder, goalId: c.goalId, taskId: c.taskId }, question.trim(), c.name));
      return a ? roles.adviceText(a) : "They could not find an answer. Look into it yourself.";
    } catch (err) {
      if (err instanceof Stopped) throw err;
      return "They could not finish. Look into it yourself.";
    } finally {
      if (this.store.employee(e.id).kind === "contract") this.store.updateEmployee(e.id, { status: "left", left_at: Date.now() });
      this.log(name, "left", `${title}. Their question is answered.`, c.taskId);
      this.staffChanged();
    }
  }

  // ---- Advice ----

  /** Run one adviser. Advice informs people and never decides anything. */
  private consult(e: Employee, trigger: AdviceTrigger, prompt: string, at: { folder: string; goalId: number | null; taskId: number | null }, question = "", asker = ""): Promise<Advice | null> {
    const mission = at.goalId === null ? null : this.store.goal(at.goalId).mission_id;
    const id = this.store.addAdvice({ floor_id: this.id, goal_id: at.goalId, mission_id: mission, task_id: at.taskId, employee_id: e.id, trigger, question });
    // Advisers go one at a time. Investigators work alongside, because a colleague is waiting.
    const work = (trigger === "scout" ? Promise.resolve() : this.adviceLine).then(async () => {
      const who = { role: "adviser" as const, name: e.name, ...at };
      const instructions = trigger === "scout" ? roles.scoutInstructions(this.row, e, asker) : roles.adviserInstructions(this.row, e, this.store.notes(e.id, this.id));
      const urgency = trigger === "scout" || trigger === "manager" ? URGENCY.answering : URGENCY.advising;
      try {
        let session: string | undefined;
        const run = await this.deps.office.alone(e.name, async () => {
          const first = await this.turn(who, { prompt, instructions }, (s) => { session = s; }, "reviewing", urgency);
          return first.outcome.advice ? first : this.turn(who, { prompt: "Call give_advice now with your opinion.", instructions, resume: session }, () => {}, "reviewing", urgency);
        });
        const advice = run.outcome.advice;
        this.store.closeAdvice(id, advice ? { status: "done", ...advice } : { status: "failed", summary: "No opinion was given.", findings: [] });
        this.remember(e, run.outcome.learned);
        this.log(e.name, trigger === "scout" ? "found" : "advised", advice ? roles.adviceText(this.store.advice(this.id, 50).find((a) => a.id === id)!) : "Gave no opinion.", at.taskId);
        return advice ? this.store.advice(this.id, 50).find((a) => a.id === id)! : null;
      } catch (err) {
        this.store.closeAdvice(id, { status: "failed", summary: err instanceof Stopped ? "Stopped before finishing." : err instanceof UsageLimit ? "Your Claude plan was at its limit." : "Something went wrong.", findings: [] });
        throw err;
      } finally { this.show(e.name, "idle", "", null); }
    });
    if (trigger === "scout") this.track(work); else this.adviceLine = work.catch(() => {});
    return work;
  }
  private remember(e: Employee, fact: string | undefined): void {
    if (!fact || e.kind !== "full" || !this.store.setting("notes.keep", this.id)) return;
    const line = `- ${fact.replace(/\s+/g, " ").slice(0, 300)}`, old = this.store.notes(e.id, this.id);
    if (old.includes(line)) return;
    const lines = [...old.split("\n").filter(Boolean), line];
    while (lines.join("\n").length > MAX_NOTES) lines.shift();
    this.store.setNotes(e.id, this.id, lines.join("\n"));
  }
  private named(list: Advice[]): (Named & { advice: Advice })[] {
    return list.filter((a) => a.status === "done").map((advice) => { const e = this.store.employee(advice.employee_id); return { name: e.name, title: e.title, advice }; });
  }
  /** What an approval card shows: the latest word from each adviser. */
  private adviceFor(match: (a: Advice) => boolean, tasks: TaskRow[]): { who: string; title: string; summary: string; findings: Finding[]; later: number }[] {
    const latest = new Map<number, Advice>();
    for (const a of this.store.advice(this.id)) if (match(a) && a.status === "done" && a.task_id === null && !["start", "scout"].includes(a.trigger) && !latest.has(a.employee_id)) latest.set(a.employee_id, a);
    return this.named([...latest.values()]).map(({ name, title, advice }) => ({ who: name, title, summary: advice.summary, findings: advice.findings,
      // Work finished since may have settled some of it.
      later: tasks.filter((t) => t.status === "done" && (t.done_at ?? 0) > advice.created_at).length }));
  }
  /** Ask every adviser who works at this moment, once. Trouble with advice never holds up the work. */
  private async adviceAt(trigger: "start" | "milestone" | "finish", goalId: number, folder: string, prompt: string): Promise<Named[]> {
    const mission = this.store.goal(goalId).mission_id, runs = trigger === "start" ? "milestone" : trigger;
    const given = (e: Employee) => this.store.advice(this.id).find((a) => a.employee_id === e.id && a.trigger === trigger && a.status !== "running" && (trigger === "milestone" ? a.goal_id === goalId : a.mission_id === mission));
    const out: Advice[] = [];
    for (const e of this.advisers().filter((x) => x.runs === runs && !given(x))) for (;;) {
      try { const a = await this.consult(e, trigger, prompt, { folder, goalId, taskId: null }); if (a) out.push(a); break; }
      catch (err) {
        if (err instanceof UsageLimit) { await this.deps.office.untilUsageReturns(this.abort.signal); continue; }
        if (err instanceof Stopped) throw err;
        this.log("Platform", "problem", `${e.name} could not give advice: ${err instanceof Error ? err.message : err}`);
        break;
      }
    }
    return this.named(out);
  }
  private async managerAsksAdviser(c: Caller, name: string, question: string): Promise<string> {
    const e = this.advisers().find((x) => [x.name, x.title].some((n) => n.toLowerCase() === name.trim().toLowerCase()));
    if (!e) throw new Error(`there is no adviser called "${name}"`);
    if (!question.trim()) throw new Error("say what you want to know");
    this.countQuestion(c, "advisers");
    this.log(c.name, "asked", `${e.name}: ${question}`);
    try {
      const a = await c.away(() => this.consult(e, "manager", question, { folder: c.folder, goalId: c.goalId, taskId: null }, question));
      return a ? roles.adviceText(a) : "No opinion was given. Use your best judgment.";
    } catch (err) {
      if (err instanceof Stopped) throw err;
      return "Not available right now. Use your best judgment.";
    }
  }

  // ---- Help for a task that keeps failing ----

  private extra: Extra = null;
  private chooseHelp(c: Caller, input: any): string {
    const goal = this.store.goal(c.goalId!), team = this.team(goal);
    if (typeof input.to === "string" && input.to.trim()) {
      const e = team.makers.find((x) => [x.name, x.title].some((n) => n.toLowerCase() === input.to.trim().toLowerCase()));
      if (!e) throw new Error(`nobody called "${input.to}" can take tasks here`);
      c.outcome.help = { to: e.name };
    } else if (input.contractor) {
      if (team.contractors < 1) throw new Error("no more contractors can be brought in");
      c.outcome.help = { contractor: { ...checkJob(input.contractor), why: String(input.contractor.why ?? "").trim().slice(0, 600) } };
    } else throw new Error("name a specialist or describe a contractor");
    return "Received. End your turn.";
  }
  /** Before the last try, see if someone better suited should take over. Returns who, or null to carry on. */
  private async findHelp(id: number, name: string, problem: string, left: number): Promise<string | null> {
    const task = this.store.task(id), goal = this.store.goal(task.goal_id), team = this.team(goal);
    team.makers = team.makers.filter((e) => e.name !== name);
    if (!team.makers.length && !team.contractors) return null;
    this.log("Platform", "note", `${name} has had trouble with "${task.title}", so ${this.crew.manager} is deciding who should finish it.`, id);
    this.show(name, "idle", "Waiting for a decision");
    const run = await this.asManager(goal.id, roles.helpPrompt(task, name, problem, team, left), "meeting", "help");
    const help = run.outcome.help;
    if (!help) return null;
    if ("to" in help) return help.to === name ? null : help.to;
    if (this.contractorsLeft(goal) < 1) return null;
    if (goal.mode !== "autopilot" && this.choice("contractors.policy") === "ask") {
      const approval = this.store.addApproval({ floor_id: this.id, goal_id: goal.id, task_id: id, kind: "hire", actor: this.crew.manager, payload: help.contractor });
      const a = await this.reply(approval);
      if (!a.ok) return null;
    }
    const e = this.addContractor(goal.id, help.contractor, "active");
    this.log(e.name, "joined", `${e.title}, on a contract. ${e.why}`, id);
    this.staffChanged();
    return e.name;
  }

  // ---- Plans that grow ----

  private addTasks(c: Caller, input: any): string {
    const goal = this.store.goal(c.goalId!);
    if (c.outcome.more) throw new Error("you already added tasks; end your turn");
    const open = this.store.tasks(goal.id).filter((t) => t.status !== "cancelled").map((t) => t.key);
    const tasks = validatePlan(input.tasks, this.roomForTasks(goal), open);
    const contractors = this.staffPlan(goal, tasks, input.contractors);
    this.store.addTasks(goal.id, tasks);
    c.outcome.more = { count: tasks.length, staffing: String(input.staffing ?? "").trim().slice(0, 600), contractors: contractors.map(({ name, title, brief, why }) => ({ name, title, brief, why })) };
    return "Received. End your turn.";
  }
  private roomForTasks(goal: GoalRow): number {
    if (goal.mission_id !== null) return Math.min(this.number("plan.maxTasks"), this.tasksLeft(this.store.mission(goal.mission_id)));
    return this.number("plan.maxTasks");
  }
  /** A builder found that the goal needs more than was planned. The manager decides, and then the owner. */
  private async grow(id: number, name: string, found: string): Promise<void> {
    const task = this.store.task(id), goal = this.store.goal(task.goal_id), used = this.extended.get(goal.id) ?? 0;
    this.log(name, "found more", found, id);
    if (goal.status !== "running" || used >= this.number("plan.extensions") || this.roomForTasks(goal) < 1) return;
    this.extended.set(goal.id, used + 1);
    let outcome: Caller["outcome"];
    for (;;) {
      try { ({ outcome } = await this.asManager(goal.id, roles.morePrompt(task, name, found, this.roomForTasks(goal)), "thinking", "more")); break; }
      catch (err) { if (!(err instanceof UsageLimit)) throw err; await this.deps.office.untilUsageReturns(this.abort.signal); }
    }
    if (!outcome.more || this.store.goal(goal.id).status !== "running") return;
    if (goal.mode !== "autopilot") {
      const approval = this.store.addApproval({ floor_id: this.id, goal_id: goal.id, task_id: id, kind: "more", actor: this.crew.manager, payload: { by: name, found, ...outcome.more } });
      const a = await this.reply(approval);
      if (!a.ok) { this.store.dropProposedTasks(goal.id); this.store.dropProposed(goal.id); return; }
    } else this.log(this.crew.manager, "plan", `Added ${outcome.more.count} task${outcome.more.count === 1 ? "" : "s"}. ${outcome.more.staffing}`);
    this.acceptProposed(goal.id);
  }

  private countQuestion(c: Caller, to: "manager" | "owner" | "advisers"): void {
    const key = `${to}:${c.goalId}:${c.taskId ?? "plan"}`;
    const n = (this.questions.get(key) ?? 0) + 1;
    const most = this.number(`ask.${to}`);
    if (n > most) throw new Error(`You have used all ${most} questions to the ${to}. Use your best judgment.`);
    this.questions.set(key, n);
  }
  private async askOwner(c: Caller, question: string, gone: AbortSignal): Promise<string> {
    const goal = this.store.goal(c.goalId!);
    if (goal.mode === "autopilot") {
      if (c.role === "builder") return this.askManager(c, question);
      if (this.store.missionGoals(goal.mission_id!).length > 1 || goal.status !== "planning") return "The owner is away. Choose the simplest option that fits the mission and say what you chose in your summary.";
    }
    this.countQuestion(c, "owner");
    const a = await this.ask(c, "question", { question }, gone, goal.mode === "autopilot" ? this.deps.firstQuestionMs ?? FIRST_QUESTION_MS : undefined);
    return a.text || (a.ok ? "Yes." : "The owner has no answer. Use your best judgment.");
  }
  private async askManager(c: Caller, question: string): Promise<string> {
    this.countQuestion(c, "manager");
    const goal = this.store.goal(c.goalId!);
    this.log(c.name, "asked", `${this.crew.manager}: ${question}`, c.taskId);
    const run = await c.away(() => this.asManager(goal.id, roles.managerQuestion(c.name, this.store.task(c.taskId!), question), "meeting"));
    this.log(this.crew.manager, "answered", run.result, c.taskId);
    return run.result || "No answer. Use your best judgment.";
  }

  /** Put something in front of the owner and wait. */
  private async ask(c: Caller, kind: "command" | "question", payload: unknown, gone: AbortSignal, waitMs?: number): Promise<{ ok: boolean; text: string }> {
    const id = this.store.addApproval({ floor_id: this.id, goal_id: c.goalId, task_id: c.taskId, kind, actor: c.name, payload });
    const before = { activity: "thinking" as Activity, detail: "", ...this.agent(c.name) };
    this.show(c.name, "waiting", "Needs you");
    try { return await c.away(() => this.reply(id, waitMs, gone)); }
    finally { this.show(c.name, before.activity, before.detail); }
  }
  private reply(id: number, waitMs?: number, gone?: AbortSignal): Promise<{ ok: boolean; text: string }> {
    return new Promise((resolve, reject) => {
      const signal = this.abort.signal;
      const end = () => { clearTimeout(timer); signal.removeEventListener("abort", stop); gone?.removeEventListener("abort", nobody); this.answers.delete(id); };
      const stop = () => { end(); reject(new Stopped()); };
      // Whoever asked has moved on, so the owner should not be asked any more.
      const nobody = () => { end(); if (!signal.aborted && !this.closing) this.store.closeApproval(id, "expired"); resolve({ ok: false, text: "" }); };
      const timer = waitMs === undefined ? undefined : setTimeout(() => {
        end();
        this.store.closeApproval(id, "expired");
        resolve({ ok: false, text: "The owner did not reply in time. Choose the simplest option and say what you chose in your summary." });
      }, waitMs);
      signal.addEventListener("abort", stop, { once: true });
      if (gone?.aborted) return nobody();
      gone?.addEventListener("abort", nobody, { once: true });
      this.answers.set(id, (a) => { end(); resolve(a); });
    });
  }

  // ---- Running agents ----

  private async turn(who: Who,
    options: { prompt: string; instructions: string; resume?: string }, onSession: (id: string) => void, activity: Activity, urgency: number,
  ): Promise<{ result: string; ok: boolean; outcome: Caller["outcome"] }> {
    const row = this.row, web = row.checks === "sources" && (who.role === "builder" || who.role === "reviewer"), employee = this.store.staff(this.id).find((e) => e.name === who.name), builder = who.role === "builder";
    const post = who.ticketId !== undefined && who.role !== "reviewer" ? "intern" : employee?.kind === "contract" ? (builder ? "contractor" : "scout") : who.role;
    const model = this.choice(`model.${post}`), effort = this.choice(`effort.${post}`), judging = who.role === "reviewer" || who.role === "adviser" && who.ticketId === undefined;
    const calls = new Map<string, string>();
    const { result, ok, caller } = await runTurn<Caller>({
      engine: this.deps.engine, mcp: this.deps.mcp, office: this.deps.office, signal: who.scope?.signal ?? this.abort.signal, sessions: who.scope?.sessions ?? this.sessions,
      order: row.position, urgency, prompt: options.prompt, resume: options.resume, restartPrompt: roles.resumePrompt,
      quietMs: this.deps.stuckAfterMs ?? this.number("agents.quietMinutes") * 60_000, restarts: this.number("agents.restarts"),
      start: {
        cwd: who.folder, model: model === "same" ? row.model : model, ...(effort === "default" ? {} : { effort }), ...(this.number("agents.maxSteps") ? { maxTurns: this.number("agents.maxSteps") } : {}),
        instructions: options.instructions + (who.role === "adviser" && who.ticketId === undefined ? "" : roles.handbook(this.kept().map((l) => l.text))) + roles.house(this.choice("say.everyone"), this.choice(`say.${who.role}`)),
        permissionMode: builder ? "acceptEdits" : "manual",
        // An allowlist, so new Claude Code features never reach agents by surprise.
        tools: ["Read", "Glob", "Grep", ...(builder ? ["Edit", "Write", ...(this.hasShell ? ["NotebookEdit", "Bash"] : [])] : []), ...(web ? ["WebFetch", ...(builder ? ["WebSearch"] : [])] : [])],
        settings: this.claudeSettings(),
      },
      caller: (base) => ({ ...base, role: who.role, name: who.name, folder: who.folder, taskId: who.taskId, goalId: who.goalId, ticketId: who.ticketId ?? null, floor: this, page: { must: who.page === "must", visit: who.page === "visit", tries: 0, reminded: false }, outcome: {} }),
      reported: (c) => Object.keys(c.outcome).length > 0,
      allowedTools: (c) => Floor.tools().filter((t) => t.name !== "approve" && t.allowed!(c)).map((t) => `mcp__jech__${t.name}`),
      onSession,
      onWait: () => this.show(who.name, "idle", "Waiting for a turn", who.taskId),
      onStart: () => this.show(who.name, activity, "", who.taskId),
      onTrouble: (text) => this.log(who.name, "problem", text, who.taskId),
      offlineTries: OFFLINE_TRIES, offlineWaitMs: this.deps.offlineWaitMs ?? 20_000,
      onOffline: (tries, wait) => {
        this.show(who.name, "idle", "Claude cannot be reached. Trying again soon", who.taskId);
        if (tries === 1 || tries % 5 === 0) this.log("Platform", "offline", `Claude cannot be reached, so ${who.name} waits and tries again in ${wait < 90_000 ? `${Math.round(wait / 1000)} seconds` : `${Math.round(wait / 60_000)} minutes`}.`, who.taskId);
      },
      onEvent: (e: AgentEvent, c) => {
        if (e.type === "text") this.log(c.name, "said", e.text, c.taskId);
        else if (e.type === "tool") {
          const d = describe(e.name, e.input);
          this.show(c.name, judging && d.activity !== "waiting" ? "reviewing" : activity === "meeting" ? "meeting" : d.activity, d.detail);
          this.log(c.name, d.activity, d.detail, c.taskId);
          if (!e.name.startsWith("mcp__")) calls.set(e.id, d.detail);
        } else if (e.type === "tool_result") {
          if (!e.ok && calls.has(e.id)) this.log(c.name, "did not work", calls.get(e.id)!, c.taskId);
          if (!c.waiting) this.show(c.name, judging ? "reviewing" : activity);
        }
      },
    });
    return { result, ok, outcome: caller.outcome };
  }

  private claudeSettings(): Record<string, unknown> {
    return {
      permissions: { blockReadsOutsideWorkingDirectories: true },
      ...(this.deps.sandboxed ? { sandbox: {
        enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false,
        filesystem: { denyWrite: [this.repo.gitDir], denyRead: ["/mnt/c/Users"], allowRead: [...toolFolders(), ...(this.repo.gitDir.startsWith("/mnt/") ? [this.repo.gitDir] : [])] },
      } } : {}),
    };
  }

  // ---- Planning ----

  private planningPrompt(goal: GoalRow): string {
    if (goal.mission_id === null) return roles.planPrompt(goal);
    const mission = this.store.mission(goal.mission_id);
    const earlier = this.store.missionGoals(mission.id).filter((g) => g.id < goal.id).map((g) => ({ goal: g, tasks: this.store.tasks(g.id) }));
    // Advice given since the last milestone was planned.
    const since = earlier.at(-1)?.goal.id ?? 0;
    const advice = this.store.advice(this.id).filter((a) => a.mission_id === mission.id && (a.trigger === "start" ? !since : a.trigger === "milestone" && a.goal_id === since));
    return roles.withAdvice(roles.missionPrompt(mission, earlier, this.tasksLeft(mission)), this.named(advice));
  }
  /** Plan a goal. A new mission first gets a look from advisers who follow the project's direction. */
  private async startPlanning(goal: GoalRow): Promise<void> {
    if (goal.mission_id !== null && this.store.missionGoals(goal.mission_id)[0]?.id === goal.id && this.advisers().some((e) => e.runs === "milestone")) {
      const folder = this.folder(`goal-${goal.id}-manager`);
      try {
        await this.repo.addWorktree(folder, null, this.repo.work);
        await this.adviceAt("start", goal.id, folder, roles.startAdvicePrompt(this.store.mission(goal.mission_id)));
      } catch (err) {
        if (err instanceof Stopped) return;
        this.log("Platform", "problem", `Planning without advice: ${err instanceof Error ? err.message : err}`);
      }
    }
    return this.plan(goal.id, this.planningPrompt(goal));
  }
  private approvePlan(goalId: number): void {
    this.store.updateGoal(goalId, { status: "running" });
    this.acceptProposed(goalId);
  }
  /** Proposed tasks and contractors become real. */
  private acceptProposed(goalId: number): void {
    for (const e of this.store.contractors(goalId)) if (e.status === "proposed") {
      this.store.updateEmployee(e.id, { status: "active" });
      this.log(e.name, "joined", `${e.title}, on a contract. ${e.why}`);
    }
    this.staffChanged();
    for (const t of this.store.tasks(goalId)) if (t.status === "proposed") this.store.moveTask(t.id, "ready");
    this.schedule();
  }

  private async asManager(goalId: number, prompt: string, activity: Activity, extra: Extra = null) {
    const work = this.managerLine.then(async () => {
      const folder = this.folder(`goal-${goalId}-manager`);
      await this.repo.addWorktree(folder, null, this.repo.work);
      this.extra = extra;
      try {
        return await this.turn({ role: "manager", name: this.crew.manager, folder, taskId: null, goalId },
          { prompt, instructions: roles.managerInstructions(this.row, this.team(this.store.goal(goalId)), this.number("plan.maxTasks")), resume: this.store.goal(goalId).manager_session ?? undefined },
          (id) => this.store.updateGoal(goalId, { manager_session: id }), activity, activity === "meeting" || extra ? URGENCY.answering : URGENCY.planning);
      } finally { this.extra = null; this.show(this.crew.manager, "idle", "", null); }
    });
    this.managerLine = work.catch(() => {});
    return work;
  }

  private async plan(goalId: number, prompt: string): Promise<void> {
    try {
      let run = await this.asManager(goalId, prompt, "thinking");
      if (!run.outcome.planned && !run.outcome.finished && run.ok) run = await this.asManager(goalId, "Call propose_plan now with your plan.", "thinking");
      if (run.outcome.finished && !run.outcome.planned) return await this.checkMission(goalId, run.outcome.finished);
      if (!run.outcome.planned) this.planBlocked(goalId, run.result || "The manager did not produce a plan.");
    } catch (err) {
      if (err instanceof Stopped) return;
      if (err instanceof UsageLimit) {
        try { await this.deps.office.untilUsageReturns(this.abort.signal); } catch { return; }
        return this.plan(goalId, prompt);
      }
      this.planBlocked(goalId, err instanceof Error ? err.message : String(err));
    }
  }
  private planBlocked(goalId: number, reason: string) {
    this.log("Platform", "problem", reason);
    if (this.store.goal(goalId).mode === "autopilot") {
      this.store.updateGoal(goalId, { status: "stopped" });
      this.schedule();
      return;
    }
    this.store.addApproval({ floor_id: this.id, goal_id: goalId, kind: "blocked", actor: this.crew.manager, payload: { reason, planning: true } });
  }

  // ---- Doing tasks ----

  /** Give every free builder a ready task. */
  private schedule(): void {
    const { office } = this.deps;
    if (this.closing || this.abort.signal.aborted || this.row.paused || office.paused) return;
    this.quick.next();
    const goal = this.store.activeGoal(this.id), mission = this.store.activeMission(this.id);
    if (!goal && mission?.status === "running") return this.background(this.nextMilestone(mission));
    if (!goal && !mission && this.nextDue()) return this.background(this.startNext());
    this.setAlarm();
    if (goal?.status !== "running") return;
    if (mission && this.timeUp(mission)) {
      for (const t of this.store.tasks(goal.id)) if (t.status === "ready") { this.store.moveTask(t.id, "cancelled"); this.log("Platform", "skipped", `${t.title}: the mission's time limit was reached.`, t.id); }
    }
    this.releaseContractors(goal.id);
    const tasks = this.store.tasks(goal.id);
    const done = new Set(tasks.filter((t) => t.status === "done").map((t) => t.key));
    const ready = tasks.filter((t) => t.status === "ready" && !this.inHand.has(t.id) && t.deps.every((d) => done.has(d)));
    const makers = this.team(goal).makers.map((e) => e.name);
    const { builders } = this.crew;
    while (this.busy.size < office.limit && office.hasRoom) {
      const free = (n: string) => !this.busy.has(n) && !office.isElsewhere(n, this.id);
      // A task given to a specialist waits for them. If they rest or leave, the usual builders take it.
      const personFor = (t: TaskRow) => t.assignee && makers.includes(t.assignee) ? (free(t.assignee) ? t.assignee : undefined)
        : t.worker && builders.includes(t.worker) && free(t.worker) ? t.worker : builders.find(free);
      const next = ready.map((task) => ({ task, name: personFor(task) })).find((x) => x.name);
      if (!next) break;
      const { task } = next, name = next.name!;
      ready.splice(ready.indexOf(task), 1);
      this.inHand.add(task.id);
      const claim = office.claim(), leave = makers.includes(name) ? office.occupy(name, this.id) : () => {};
      const job = this.runTask(task.id, name, claim).finally(() => {
        claim(); leave();
        this.inHand.delete(task.id);
        this.busy.delete(name);
        this.show(name, "idle", "", null);
        this.schedule();
      });
      this.busy.set(name, job);
      this.background(job);
    }
    if (!this.busy.size && !this.wrapping && !this.growing && tasks.length && tasks.every((t) => t.status === "done" || t.status === "cancelled")) {
      this.wrapping = true;
      this.background(this.wrapUp(goal.id).finally(() => { this.wrapping = false; }));
    }
  }

  private async runTask(id: number, name: string, claim: () => void): Promise<void> {
    const get = () => this.store.task(id);
    const folder = this.folder(`task-${id}`);
    try {
      const goal = this.store.goal(get().goal_id);
      const earlier = this.store.tasks(goal.id).filter((t) => get().deps.includes(t.key));
      await this.prepare(folder, get());
      // Work that was already reported before a restart goes straight to testing.
      if (get().summary) this.store.moveTask(id, "testing", { worker: name });
      else this.store.moveTask(id, "building", { worker: name });
      this.log(name, "started", get().title, id);

      let prompt = get().session_id ? (get().feedback ? roles.fixPrompt(get().feedback!) : roles.resumePrompt) : roles.buildPrompt(goal, get(), earlier);
      // From here on they wait in line like everyone else.
      claim();
      for (;;) {
        const problem = await this.attempt(id, name, folder, prompt);
        if (!problem) break;
        const attempts = get().attempts + 1, tries = this.number("tasks.tries");
        this.log("Platform", "sent back", problem, id);
        if (attempts >= tries) {
          this.giveUp(id, name, problem, attempts);
          return;
        }
        const helper = attempts === this.number("tasks.helpAfter") ? await this.findHelp(id, name, problem, tries - attempts) : null;
        if (helper) {
          this.log(this.crew.manager, "handed over", `${get().title}: from ${name} to ${helper}.`, id);
          this.store.moveTask(id, "ready", { attempts, feedback: `${name} tried this without success. The last problem was:\n${problem}`, summary: null, session_id: null, worker: null, assignee: helper });
          return;
        }
        if (get().status !== "building") this.store.moveTask(id, "building");
        this.store.updateTask(id, { attempts, feedback: problem, summary: null });
        prompt = roles.fixPrompt(problem);
      }
      this.store.moveTask(id, "done", { feedback: null });
      this.log(name, "finished", get().title, id);
      const more = this.remaining.get(id);
      this.remaining.delete(id);
      if (more) {
        this.growing++;
        this.background(this.track(this.grow(id, name, more).finally(() => { this.growing--; this.schedule(); })));
      }
      await this.repo.removeWorktree(folder, this.branch(get()));
    } catch (err) {
      if (err instanceof Stopped) return;
      const status = get().status;
      if (err instanceof UsageLimit) { if (status !== "ready") this.store.moveTask(id, "ready"); return; }
      const reason = err instanceof Error ? err.message : String(err);
      this.log("Platform", "problem", reason, id);
      if (status === "ready") this.store.moveTask(id, "building");
      this.giveUp(id, name, reason);
    }
  }
  /** A task the team could not finish: ask the owner, or on Autopilot skip it and carry on. */
  private giveUp(id: number, name: string, reason: string, attempts?: number): void {
    this.store.moveTask(id, "blocked", { feedback: reason, ...(attempts ? { attempts } : {}) });
    const goal = this.store.goal(this.store.task(id).goal_id);
    if (goal.mode === "autopilot") {
      this.log("Platform", "skipped", `${this.store.task(id).title}: ${reason.slice(0, 600)}`, id);
      this.cancelWithDependents(id);
      return;
    }
    this.store.addApproval({ floor_id: this.id, goal_id: goal.id, task_id: id, kind: "blocked", actor: name, payload: { reason, ...(attempts ? { attempts } : {}) } });
  }

  private async prepare(folder: string, task: TaskRow): Promise<void> {
    const fresh = !existsSync(folder);
    await this.repo.addWorktree(folder, this.branch(task), this.repo.work);
    const clash = fresh && task.key.startsWith(WITH_MAIN) ? (await this.repo.updateFrom(folder, this.repo.main)).conflicts.length > 0 : false;
    if (fresh && this.row.setup_command) {
      const setup = await this.command(this.row.setup_command, folder, true);
      if (!setup.ok && !clash) throw new Error(`The setup command failed:\n${setup.output.slice(-3000)}`);
    }
  }
  private async command(command: string, cwd: string, network = false, signal = this.abort.signal) {
    // The signal is this run's own: stopping replaces the floor's with a fresh one.
    const r = await this.deps.runCommand(command, { cwd, gitDir: this.repo.gitDir, network, signal });
    if (signal.aborted) throw new Stopped();
    return r;
  }

  /** One pass: build, test, review, combine. Returns what is wrong, or null when merged. */
  private async attempt(id: number, name: string, folder: string, prompt: string): Promise<string | null> {
    const get = () => this.store.task(id);
    if (get().status === "building") {
      let run = await this.build(id, name, folder, prompt);
      if (!run.outcome.reported && run.ok) run = await this.build(id, name, folder, roles.nudgePrompt);
      if (!run.outcome.reported) return `The builder did not report the task as done. ${run.result}`.trim();
      if (run.outcome.remaining) this.remaining.set(id, run.outcome.remaining); else this.remaining.delete(id);
      this.store.moveTask(id, "testing", { summary: run.outcome.reported });
    }
    const commit = await this.repo.commitAll(folder, `${get().title}\n\n${get().summary}`);
    if (commit.unresolved.length) return `These files still have merge conflict markers: ${commit.unresolved.join(", ")}`;
    const diff = await this.repo.taskDiff(this.branch(get()));
    const same = !diff.trim();
    if (same && !this.unchanged.has(id)) return "Nothing was changed. If you looked and nothing has to change, call report_done again with nothing_to_change set to true, and say in the summary what you checked.";

    const failure = same ? null : await this.test(id, name, folder);
    if (failure) return failure;

    this.store.moveTask(id, "reviewing");
    const changes = await this.repo.testChanges(this.branch(get()));
    // The reviewer sees every change to a test; the owner is only warned when something was taken away.
    this.store.updateTask(id, { test_changes: changes.filter((c) => c.change !== "added to").map((c) => `${c.file} (${c.change})`).join(", ") });
    const pictures = await this.lookAtTask(id, name, folder);
    const review = await this.review(id, folder, diff, changes, await this.taskAdvice(id, folder, diff, pictures), pictures);
    if (!review.approved) return `${this.crew.reviewer} asks for changes:\n${review.notes}`;
    if (this.store.goal(get().goal_id).mode === "supervised") {
      const approval = this.store.addApproval({ floor_id: this.id, goal_id: get().goal_id, task_id: id, kind: "task", actor: name, payload: { summary: get().summary, testChanges: get().test_changes } });
      this.show(name, "waiting", "Needs you");
      const a = await this.reply(approval);
      if (!a.ok) return `The owner sent this back:\n${a.text || "Not accepted. Look for a better approach."}`;
    }

    this.store.moveTask(id, "merging");
    if (same) return null;
    const merge = this.mergeLine.then(() => this.combine(id, name, folder));
    this.mergeLine = merge.catch(() => {});
    return merge;
  }

  private async build(id: number, name: string, folder: string, prompt: string) {
    const task = this.store.task(id), employee = this.makers().find((e) => e.name === name);
    const hired = employee && { employee, notes: this.store.notes(employee.id, this.id) };
    const run = await this.turn({ role: "builder", name, folder, taskId: id, goalId: task.goal_id },
      { prompt, instructions: roles.builderInstructions(this.row, name, hired, this.scoutsLeft(task.goal_id), this.canSee), resume: task.session_id ?? undefined },
      (session_id) => this.store.updateTask(id, { session_id }), "thinking", URGENCY.building);
    if (employee) this.remember(employee, run.outcome.learned);
    return run;
  }
  /** Advisers named in the plan look at a change once, the first time its tests pass. */
  private async taskAdvice(id: number, folder: string, diff: string, pictures: string): Promise<Named[]> {
    const task = this.store.task(id), out: Advice[] = [];
    for (const e of this.advisers().filter((x) => task.check_with.includes(x.name))) {
      const before = this.store.advice(this.id).find((a) => a.task_id === id && a.employee_id === e.id && a.status === "done");
      try { const a = before ?? await this.consult(e, "task", roles.taskAdvicePrompt(task, diff) + pictures, { folder, goalId: task.goal_id, taskId: id }); if (a) out.push(a); }
      catch (err) { if (err instanceof Stopped || err instanceof UsageLimit) throw err; }
    }
    return this.named(out);
  }

  private async test(id: number, name: string, folder: string): Promise<string | null> {
    this.show(name, "running", this.row.test_command || "Checking", id);
    const problem = await this.check(folder, id);
    this.show(name, "idle", "Waiting for review");
    return problem;
  }
  /** What this floor checks by itself, without anyone's opinion. Returns what is wrong, or null. */
  private async check(folder: string, taskId: number | null = null, signal = this.abort.signal): Promise<string | null> {
    if (this.row.checks === "sources") {
      const dir = join(folder, "reports"), all = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".md")) : [];
      const changed = taskId === null ? all : (await this.repo.changedFiles(this.repo.work, this.branch(this.store.task(taskId)))).filter((f) => /^reports\/[^/]+\.md$/.test(f)).map((f) => f.slice(8));
      const problem = !changed.length ? "There is no report in the reports folder. Write one Markdown file there."
        : changed.map((n) => sourceProblem(`reports/${n}`, readFileSync(join(dir, n), "utf8"))).find(Boolean) ?? null;
      this.log("Platform", problem ? "sources missing" : "sources listed", problem ?? "Every claim has a numbered source.", taskId);
      return problem;
    }
    const command = this.testCommand(folder);
    if (!command) return null;
    const r = await this.command(command, folder, false, signal);
    this.log("Platform", r.ok ? "tests passed" : "tests failed", r.output.slice(-1500), taskId);
    return r.ok ? null : `The official tests failed (${command}):\n${r.output.slice(-6000)}`;
  }
  /** While a project still has to get its tests, look for them in the new work. */
  private testCommand(folder: string): string { return this.row.checks !== "tests" ? "" : this.row.test_command || (this.row.wants_tests ? detect(folder).testCommand : ""); }
  private get checked(): string {
    return this.row.checks === "sources" ? "The platform checked that every claim names a source. Whether the source really says so is for you to find out."
      : this.row.checks === "tests" && this.row.test_command ? "The official tests passed."
      : this.row.checks === "tests" && this.row.wants_tests ? "This project had no tests until now. If this task was to set them up, make sure they really test something."
      : "There are no automatic tests here, so your review is the only check. Read every changed line.";
  }
  /** Writing and research floors never need a command line. */
  private get hasShell(): boolean { return this.row.checks !== "sources" && this.row.kind !== "writing"; }

  // ---- Seeing the page ----

  private get canSee(): boolean { return this.hasShell && !!this.store.setting("pictures.take", this.id) && !!this.deps.pictures?.ready(); }
  private get canTry(): boolean { return this.canSee && !!this.deps.pictures?.try; }
  private async shoot(folder: string, pages: string[], signal = this.abort.signal): Promise<{ pictures: Picture[]; problem: string; errors?: string[] }> {
    const start = this.row.start_command;
    if (!start && !pages.length) return { pictures: [], problem: "" };
    const shot = await this.deps.pictures!.take(folder, { gitDir: this.repo.gitDir, startCommand: start, pages, signal, run: this.deps.runCommand });
    if (signal.aborted) throw new Stopped();
    return shot;
  }
  /** Save pictures inside a work folder, where agents can open them. They are never part of the change. */
  private putPictures(folder: string, sub: string, pictures: Picture[]): string[] {
    return this.putFiles(folder, sub, pictures.flatMap((p) => (p.parts ?? [p.png]).map((png, i) => ({ name: `${p.size}-${p.page.replace(/[^\w.-]+/g, "-")}${p.parts ? `-part-${i + 1}` : ""}`, png }))));
  }
  private putFiles(folder: string, sub: string, files: { name: string; png: Buffer }[]): string[] {
    const top = join(folder, ".jech"), dir = join(top, sub);
    // Whatever was planted there goes away, so this cannot be led to write somewhere else.
    if (!lstatSync(top, { throwIfNoEntry: false })?.isDirectory()) rmSync(top, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    return files.map(({ name, png }) => { const file = join(dir, `${name}.png`); writeFileSync(file, png, { flag: "wx" }); return file; });
  }
  private lookAtTask(id: number, name: string, folder: string): Promise<string> { return this.lookAt(folder, this.repo.work, this.branch(this.store.task(id)), name, id); }
  /** Pictures of what a branch changed, for whoever reviews it. */
  private async lookAt(folder: string, from: string, branch: string, name: string, id: number | null, signal = this.abort.signal): Promise<string> {
    if (!this.canSee) return "";
    const changed = await this.repo.changedFiles(from, branch);
    if (!isVisible(changed)) return "";
    this.show(name, "idle", "Taking pictures of the page");
    try {
      const { pictures, problem, errors } = await this.shoot(folder, pagesOf(folder, changed), signal);
      if (problem) this.log("Platform", "no pictures", problem, id);
      if (pictures.length) this.log("Platform", "pictures", `Took ${pictures.length} picture${pictures.length === 1 ? "" : "s"} of the page for the review.${errors?.length ? ` The page reported ${errors.length === 1 ? "an error" : "errors"}: ${errors.join("; ")}` : ""}`, id);
      return roles.pictureText(this.putPictures(folder, "review", pictures), errors);
    } catch (err) {
      if (err instanceof Stopped) throw err;
      this.log("Platform", "no pictures", err instanceof Error ? err.message : String(err), id);
      return "";
    }
  }
  private async seePage(c: Caller, page: string): Promise<string> {
    const key = `look:${c.taskId ?? `ticket-${c.ticketId}`}`, n = (this.questions.get(key) ?? 0) + 1;
    if (n > LOOKS) throw new Error(`you have looked ${LOOKS} times already; finish the task`);
    if (page && (!/^[\w./ -]+\.html?$/i.test(page) || page.split("/").includes("..") || !existsSync(join(c.folder, page)))) throw new Error(`there is no page called "${page}"`);
    this.questions.set(key, n);
    const front = pagesOf(c.folder);
    const { pictures, problem, errors } = await c.away(() => this.shoot(c.folder, page ? [page] : front.slice(0, 1)));
    if (!pictures.length) return problem ? `No picture could be taken:\n${problem}` : "This project has no page to look at yet.";
    return roles.pictureText(this.putPictures(c.folder, "look", pictures), errors).trim();
  }
  /** Someone uses the page like a person would. Nothing it saves stays. */
  private async tryIt(c: Caller, input: any): Promise<string> {
    if (c.page.tries >= TRIALS) throw new Error(`you have tried the page ${TRIALS} times already; decide with what you know`);
    const steps = readSteps(input.steps ?? []), size = input.size === "desktop" ? "desktop" : "phone", page = String(input.page ?? "").trim().replace(/^\/+/, ""), start = this.row.start_command;
    if (page && (!/^[\w./ -]+$/.test(page) || page.split("/").includes("..") || !start && !existsSync(join(c.folder, page)))) throw new Error(`there is no page called "${page}"`);
    const n = ++c.page.tries, signal = this.abort.signal;
    this.show(c.name, c.role === "builder" ? "running" : "reviewing", `Trying the page on a ${size}`);
    const trial = await c.away(() => this.deps.pictures!.try!(c.folder, { gitDir: this.repo.gitDir, startCommand: start, page, size, steps, signal, run: this.deps.runCommand }));
    if (signal.aborted) throw new Stopped();
    const whole = trial.parts.length ? trial.parts.map((png, i) => ({ name: `whole-part-${i + 1}`, png })) : trial.whole ? [{ name: "whole", png: trial.whole }] : trial.pictures.filter((p) => p.name === "end");
    const files = this.putFiles(c.folder, `try-${n}`, [...trial.pictures.filter((p) => p.name !== "end"), ...whole]);
    const failed = trial.steps.findIndex((s) => !s.ok), errors = trial.errors.length;
    this.log(c.name, "tried the page", trial.problem ? `It did not open. ${trial.problem.slice(0, 500)}` : `On a ${size}: ${steps.slice(0, trial.steps.length).map(stepText).join(", ").slice(0, 900) || "a first look"}.${failed >= 0 ? ` Step ${failed + 1} could not be done: ${trial.steps[failed]!.note.slice(0, 200)}.` : ""}${errors ? ` The page reported ${errors === 1 ? "an error" : "errors"}: ${trial.errors.join("; ").slice(0, 400)}` : ""}`, c.taskId);
    // The owner sees the page with something on it, not only empty.
    if (c.role === "reviewer" && c.goalId !== null && trial.whole && steps.length > 2 && failed < 0) {
      const keep = join(this.deps.pictures!.keep, `floor-${this.id}`);
      mkdirSync(keep, { recursive: true });
      writeFileSync(join(keep, `${c.goalId}-tried-${size}-page.png`), trial.whole);
    }
    return trialText(steps, trial, files);
  }
  /** The newest pictures of the page in use, since a goal began. */
  private triedSince(goalId: number): Tried[] {
    const keep = this.deps.pictures && join(this.deps.pictures.keep, `floor-${this.id}`);
    if (!keep || !existsSync(keep)) return [];
    const all = readdirSync(keep).filter((n) => /^\d+-tried-/.test(n) && parseInt(n, 10) >= goalId).sort((a, b) => parseInt(b, 10) - parseInt(a, 10));
    return (["phone", "desktop"] as const).flatMap((size) => { const file = all.find((n) => n.includes(`-tried-${size}-`)); return file ? [{ size, file }] : []; });
  }

  /** Pictures for the owner's merge card: the page on main, and with the finished work. */
  private async beforeAndAfter(goalId: number): Promise<Seen[]> {
    if (!this.canSee) return [];
    const after = this.folder(`goal-${goalId}-after`), before = this.folder(`goal-${goalId}-before`), keep = join(this.deps.pictures!.keep, `floor-${this.id}`);
    try {
      const changed = await this.repo.changedFiles(this.repo.main, this.repo.work);
      if (!isVisible(changed)) return [];
      const take = async (folder: string, from: string) => {
        await this.repo.removeWorktree(folder);
        await this.repo.addWorktree(folder, null, from);
        if (this.row.setup_command) await this.command(this.row.setup_command, folder, true);
        return (await this.shoot(folder, pagesOf(folder, changed))).pictures;
      };
      const now = await take(after, this.repo.work);
      if (!now.length) return [];
      const old = await take(before, this.repo.main).catch((err) => { if (err instanceof Stopped) throw err; return [] as Picture[]; });
      mkdirSync(keep, { recursive: true });
      // Older goals have been decided long ago.
      const goals = [...new Set(readdirSync(keep).map((n) => parseInt(n, 10)))].sort((a, b) => b - a).slice(20);
      for (const n of readdirSync(keep)) if (goals.includes(parseInt(n, 10))) rmSync(join(keep, n), { force: true });
      const save = (p: Picture, when: string) => { const name = `${goalId}-${when}-${p.size}-${p.page.replace(/[^\w.-]+/g, "-")}.png`; writeFileSync(join(keep, name), p.png); return name; };
      return now.map((p) => { const b = old.find((o) => o.page === p.page && o.size === p.size); return { page: p.page, size: p.size, before: b ? save(b, "before") : null, after: save(p, "after") }; });
    } catch (err) {
      if (err instanceof Stopped) throw err;
      this.log("Platform", "no pictures", err instanceof Error ? err.message : String(err));
      return [];
    } finally { for (const f of [after, before]) await this.tidy(this.repo.removeWorktree(f)); }
  }

  private reviewLine: Promise<unknown> = Promise.resolve();
  private review(id: number, folder: string, diff: string, changes: Awaited<ReturnType<Repo["testChanges"]>>, advice: Named[], pictures: string): Promise<{ approved: boolean; notes: string }> {
    const work = this.reviewLine.then(async () => {
      const task = this.store.task(id);
      return this.judge({ role: "reviewer", name: this.crew.reviewer, folder, taskId: id, goalId: task.goal_id, ...(pictures && this.canTry ? { page: "must" } : {}) }, roles.reviewPrompt(task, diff, changes, advice, this.checked, pictures));
    });
    this.reviewLine = work.catch(() => {});
    return work;
  }
  /** Ask the reviewer for a decision. No decision counts as no. */
  private async judge(who: Who, prompt: string): Promise<{ approved: boolean; notes: string }> {
    const instructions = roles.reviewerInstructions(this.row, this.choice("review.style"), this.canTry);
    try {
      let session: string | undefined;
      let run = await this.turn(who, { prompt, instructions }, (s) => { session = s; }, "reviewing", URGENCY.reviewing);
      if (!run.outcome.review) run = await this.turn(who, { prompt: "Call review now with your decision.", instructions, resume: session }, () => {}, "reviewing", URGENCY.reviewing);
      const review = run.outcome.review ?? { approved: false, notes: "The reviewer gave no decision." };
      this.log(this.crew.reviewer, review.approved ? "approved" : "wants changes", review.notes, who.taskId);
      return review;
    } finally { this.show(this.crew.reviewer, "idle", "", null); }
  }

  /** Add reviewed work to the shared branch, testing the combination first. */
  private async combine(id: number, name: string, folder: string): Promise<string | null> {
    const update = await this.repo.updateFrom(folder, this.repo.work);
    if (update.conflicts.length) return `Other finished work changed the same files. Resolve the conflict markers in: ${update.conflicts.join(", ")}. Keep both sides' intent.`;
    if (update.changed) {
      this.store.moveTask(id, "testing");
      const failure = await this.test(id, name, folder);
      if (failure) return `After combining with other finished work: ${failure}`;
      this.store.moveTask(id, "reviewing");
      this.store.moveTask(id, "merging");
    }
    await this.repo.advanceWork(folder);
    const found = !this.row.test_command && this.testCommand(folder);
    if (found) {
      this.store.updateFloor(this.id, { test_command: found });
      this.log("Platform", "note", `This project now has tests. From here on, "${found}" checks every change.`);
    }
    return null;
  }

  // ---- Finishing ----

  private async wrapUp(goalId: number): Promise<void> {
    const goal = this.store.goal(goalId);
    if (goal.status !== "running") return;
    const tasks = this.store.tasks(goalId), done = tasks.some((t) => t.status === "done");
    const mission = goal.mission_id === null ? null : this.store.mission(goal.mission_id);
    if (done && this.advisers().some((e) => e.runs === "milestone")) {
      const folder = this.folder(`goal-${goalId}-advice`);
      await this.repo.addWorktree(folder, null, this.repo.work);
      try {
        const changed = this.canSee ? await this.repo.changedFiles(this.repo.main, this.repo.work) : [];
        if (isVisible(changed) && this.row.setup_command) await this.command(this.row.setup_command, folder, true);
        const shot = isVisible(changed) ? await this.shoot(folder, pagesOf(folder, changed)) : null;
        await this.adviceAt("milestone", goalId, folder, roles.milestoneAdvicePrompt(goal, tasks, mission) + (shot ? roles.pictureText(this.putPictures(folder, "review", shot.pictures), shot.errors) : ""));
      }
      finally { await this.tidy(this.repo.removeWorktree(folder)); }
      if (this.store.goal(goalId).status !== "running") return;
    }
    this.releaseContractors(goalId);
    if (mission && (mission.mode === "autopilot" || !done)) {
      this.store.updateGoal(goalId, { status: done ? "banked" : "stopped" });
      this.log(this.crew.manager, done ? "milestone" : "problem", done ? `Finished: ${goal.text}` : `Nothing was finished in: ${goal.text}`);
      if (done) this.finishRefusals = 0;
      await this.clean(goalId);
      if (mission.status === "wrapping") return this.endMission(mission.id, mission.report, true);
      return this.schedule();
    }
    if (!done) return this.stopGoal();
    const { stat } = await this.repo.goalDiff();
    if (!stat.trim()) {
      this.store.updateGoal(goalId, { status: "complete", merge_sha: "" });
      this.log(this.crew.manager, "complete", `Nothing had to change, so there is nothing to merge. ${tasks.filter((t) => t.status === "done").map((t) => t.summary).join(" ")}`);
      await this.clean(goalId);
      return this.schedule();
    }
    const pictures = await this.beforeAndAfter(goalId);
    if (this.store.goal(goalId).status !== "running") return;
    this.store.updateGoal(goalId, { status: "awaiting_merge" });
    this.store.addApproval({ floor_id: this.id, goal_id: goalId, kind: "merge", actor: this.crew.manager, payload: {
      stat, pictures, tried: this.triedSince(goalId), checked: this.row.test_command ? "tests" : this.row.checks === "tests" ? "review" : this.row.checks, advice: this.adviceFor((a) => a.goal_id === goalId, tasks), skipped: tasks.filter((t) => t.status === "cancelled").map((t) => t.title),
      testChanges: [...new Set(tasks.map((t) => t.test_changes).filter(Boolean).flatMap((c) => c.split(", ")))].join(", "),
    } });
    this.log(this.crew.manager, "ready", "The goal is finished and waiting for your approval.");
  }

  private finishGoal(a: ApprovalRow): Promise<string | void> { return this.alone(() => this.mergeGoal(a)); }
  private async mergeGoal(a: ApprovalRow): Promise<string | void> {
    if (this.store.approval(a.id).status !== "pending") throw new Error("this request was already answered");
    const goal = this.store.goal(a.goal_id!);
    const mission = goal.mission_id === null ? null : this.store.mission(goal.mission_id);
    const whole = mission?.status === "awaiting_merge" ? mission : null;
    const goals = whole ? this.store.missionGoals(whole.id).filter((g) => g.status === "banked") : [goal];
    const clash = await this.repo.mainMoved() ? await this.catchUpWithMain(goal.id) : null;
    if (clash) {
      // Another department or the owner changed the same things. Making both work is a task like any other.
      this.store.closeApproval(a.id, "expired");
      this.log("Platform", "note", `${this.repo.main} changed meanwhile, and the two do not fit together yet. The team is combining them.`);
      await this.addFollowUp(goal.id, { key: `${WITH_MAIN}${this.store.tasks(goal.id).length + 1}`, title: "Combine with the latest version", description: clash, done_when: "The newest version of the project and this goal's work are both there, both do what they did before, and all checks pass." });
      return "The project changed in the same places since this work began. Nothing was merged yet: the team is combining both now, and you will get a new card once it is checked.";
    }
    const sha = await this.repo.mergeToMain(`${(whole ?? goal).text.split("\n")[0]!.slice(0, 72)}\n${whole ? `\n${goals.map((g) => `- ${g.text}`).join("\n")}\n` : ""}\nBuilt by JECH Enterprise, approved by the owner.`, this.folder("main"));
    this.store.closeApproval(a.id, "approved");
    for (const g of goals) this.store.updateGoal(g.id, { status: "complete", merge_sha: sha, merged_at: Date.now() });
    if (this.row.wants_tests && this.row.test_command) this.store.updateFloor(this.id, { wants_tests: 0 });
    this.lookBack((whole ?? goal).text);
    if (whole) this.store.updateMission(whole.id, { status: "complete", ended_at: Date.now() });
    this.log("You", "merged", `Approved the ${whole ? "mission" : "goal"}. ${this.row.main_branch} is now at ${sha.slice(0, 8)}.`);
    await this.clean(goal.id);
    this.tidyProject();
    this.schedule();
  }
  /** Claude Code leaves an empty folder in the project itself. Remove it, but nothing that has something in it. */
  private tidyProject(): void {
    if (this.sessions.size || this.store.projectFloors(this.row.repo).filter((f) => !f.archived).length > 1) return;
    const own = join(this.repo.path, ".claude");
    if (existsSync(join(own, ".cc-writes"))) for (const dir of [join(own, ".cc-writes"), own]) try { rmdirSync(dir); } catch { return; }
  }

  /** Main changed while agents worked, so test the combination before merging. Returns what the team must sort out, or null. */
  private async catchUpWithMain(goalId: number): Promise<string | null> {
    const folder = this.folder(`goal-${goalId}-catchup`);
    await this.repo.addWorktree(folder, null, this.repo.work);
    try {
      const update = await this.repo.updateFrom(folder, this.repo.main);
      const both = "Others changed the project while this goal was being worked on. Their newest version is already merged into your folder.";
      if (update.conflicts.length) return `${both} These files have conflict markers, because both sides changed the same lines: ${update.conflicts.join(", ")}. Resolve every marker so that both sides' intent is kept, then run the tests.`;
      if (this.row.setup_command) await this.command(this.row.setup_command, folder, true);
      const problem = await this.check(folder);
      if (problem) return `${both} The files fit together, but the checks fail:\n\n${problem.slice(-3000)}\n\nFind out why and make both sides work.`;
      await this.repo.advanceWork(folder);
      return null;
    } finally { await this.repo.removeWorktree(folder); }
  }

  private async addFollowUp(goalId: number, asked: string | Pick<PlannedTask, "key" | "title" | "description" | "done_when">): Promise<void> {
    const task = typeof asked === "string" ? { key: `follow-up-${this.store.tasks(goalId).length + 1}`, title: "Changes you asked for", description: asked, done_when: "The owner's request is met and the checks pass." } : asked;
    this.store.replacePlan(goalId, [{ ...task, depends_on: [] }]);
    for (const t of this.store.tasks(goalId)) if (t.status === "proposed") this.store.moveTask(t.id, "ready");
    this.store.updateGoal(goalId, { status: "running" });
    const mission = this.store.activeMission(this.id);
    if (mission?.status === "awaiting_merge") this.store.updateMission(mission.id, { status: "wrapping" });
    this.schedule();
  }

  // ---- The quick desk ----

  private openDesk(): QuickDesk {
    const floor = this, { store, office } = this.deps;
    const who = (w: { name: string; folder: string; ticket: TicketRow }, role: Role, scope: Scope): Who => ({ role, name: w.name, folder: w.folder, taskId: null, goalId: null, ticketId: w.ticket.id, scope });
    return new QuickDesk({
      id: this.id, repo: this.repo, store, office,
      row: () => floor.row, folder: (name) => floor.folder(name), log: (actor, type, text) => floor.log(actor, type, text),
      changed: () => floor.staffChanged(), wake: () => floor.schedule(), canSee: () => floor.canSee, teamBusy: () => ["planning", "running"].includes(store.activeGoal(floor.id)?.status ?? ""), alone: (work) => floor.alone(work), takeBack: (sha, title) => floor.takeBack(sha, title), request: (work) => floor.request(work),
      async turn(w, options, onSession, scope): Promise<TicketRun> {
        const fix = w.ticket.kind === "fix";
        const { result, ok, outcome } = await floor.turn(who(w, fix ? "builder" : "adviser", scope), options, onSession, fix ? "thinking" : "reading", fix ? URGENCY.building : URGENCY.answering);
        return { result, ok, reported: outcome.reported, unchanged: outcome.unchanged, tooBig: outcome.tooBig };
      },
      async setUp(folder, { signal }) {
        if (!floor.row.setup_command) return null;
        const r = await floor.command(floor.row.setup_command, folder, true, signal);
        return r.ok ? null : `The setup command failed:\n${r.output.slice(-3000)}`;
      },
      check: (folder, { signal }) => floor.check(folder, null, signal),
      async review(w, scope) {
        const { main } = floor.repo, diff = await floor.repo.taskDiff(w.branch, main), changes = await floor.repo.testChanges(w.branch, main);
        const pictures = await floor.lookAt(w.folder, main, w.branch, w.name, null, scope.signal);
        // The team's own reviews go on as usual, so only wait for the one that is going on now.
        await floor.reviewLine;
        if (scope.signal.aborted) throw new Stopped();
        const t = w.ticket;
        return floor.judge({ ...who({ ...w, name: floor.crew.reviewer }, "reviewer", scope), ...(pictures && floor.canTry ? { page: "must" } : {}) }, roles.reviewPrompt({ title: "A quick fix", description: t.text, done_when: "What the owner asked for is done, and nothing else changed.", summary: t.result, attempts: t.attempts, feedback: t.feedback }, diff, changes, [], floor.checked, pictures));
      },
    });
  }

  // ---- What the floor learns ----

  private kept(): LessonRow[] { return this.store.lessons(this.id).filter((l) => l.kind === "lesson" && l.status === "kept"); }
  /** The owner writes something down for the floor themselves. */
  addLesson(text: string): void {
    this.assertRoomInHandbook();
    this.store.addLesson({ floor_id: this.id, kind: "lesson", text: lessonText(text), why: "", by: "You", status: "kept" });
  }
  private assertRoomInHandbook(): void { if (this.kept().length >= MAX_LESSONS) throw new Error(`the handbook holds ${MAX_LESSONS} lessons, because everyone reads it before every task; take one out first`); }
  /** Keep or drop a suggestion, or take a lesson out of the handbook. Nothing counts before the owner keeps it. */
  decideLesson(id: number, keep: boolean, text = ""): void {
    const all = this.store.lessons(this.id), l = all.find((x) => x.id === id);
    if (!l) throw new Error("that lesson is gone");
    const now = { decided_at: Date.now() };
    if (!keep) {
      if (l.status === "dropped") throw new Error("that was dropped already");
      this.store.updateLesson(id, { status: "dropped", ...now });
      return;
    }
    if (l.status === "kept") { if (l.kind === "lesson") this.store.updateLesson(id, { text: lessonText(text || l.text) }); return; }
    if (l.kind === "lesson") {
      this.assertRoomInHandbook();
      this.store.updateLesson(id, { status: "kept", text: lessonText(text || l.text), ...now });
    } else if (l.kind === "remove") {
      if (all.some((x) => x.id === l.ref && x.status === "kept")) this.store.updateLesson(l.ref!, { status: "dropped", ...now });
      this.store.updateLesson(id, { status: "kept", ...now });
    } else {
      const e = this.store.employee(l.ref!);
      if (e.status === "left") throw new Error(`${e.name} does not work here any more`);
      const { brief } = checkJob({ title: e.title, brief: text || l.text });
      this.store.updateEmployee(e.id, { brief });
      this.store.updateLesson(id, { status: "kept", text: brief, before: e.brief, ...now });
      this.log("You", "job", `Changed ${e.name}'s job description.`);
    }
  }
  private suggestLessons(c: Caller, input: any): string {
    if (c.outcome.lessons !== undefined) throw new Error("you already suggested lessons; end your turn");
    const all = this.store.lessons(this.id), same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase(), why = (x: any) => String(x?.why ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
    let n = 0;
    const add = (l: Pick<LessonRow, "kind" | "text" | "why"> & { ref?: number }) => { this.store.addLesson({ floor_id: this.id, by: c.name, ...l }); n++; };
    const lessons = (Array.isArray(input.lessons) ? input.lessons : []).slice(0, 3).map((l: any) => ({ why: why(l), text: String(l?.text ?? "").replace(/\s+/g, " ").trim() }));
    // Cutting one short could change what it says, so ask for a shorter one before anything is kept.
    const long = lessons.find((l: { text: string }) => l.text.length > LESSON_LENGTH);
    if (long) throw new Error(`a lesson may have ${LESSON_LENGTH} letters and this one has ${long.text.length}; say it shorter, without file-by-file steps: "${long.text.slice(0, 60)}…"`);
    for (const { text, why: reason } of lessons) {
      // What the owner dropped once does not come back.
      if (text.length >= 10 && !all.some((x) => same(x.text, text))) add({ kind: "lesson", text, why: reason });
    }
    for (const o of (Array.isArray(input.outdated) ? input.outdated : []).slice(0, 3)) {
      const old = this.kept().find((x) => x.id === Number(o?.id));
      if (old && !all.some((x) => x.kind === "remove" && x.ref === old.id && x.status === "suggested")) add({ kind: "remove", text: old.text, why: why(o), ref: old.id });
    }
    const e = input.job && this.store.staff(this.id).find((x) => x.kind === "full" && same(x.name, String(input.job.name ?? "").trim()));
    if (e) { const { brief } = checkJob({ title: e.title, brief: input.job.text }); if (brief !== e.brief) add({ kind: "job", text: brief, why: why(input.job), ref: e.id }); }
    c.outcome.lessons = n;
    return "Received. End your turn.";
  }
  /** What went wrong since the last look back: work sent back, tasks skipped and the owner's corrections. */
  private trouble(): { list: string[]; last: number } {
    const seen = Number(this.store.meta(`lessons.seen.${this.id}`) ?? 0), events = this.store.eventsAfter(this.id, seen);
    const list = events.filter((e) => e.type === "sent back" || e.type === "skipped" || e.actor === "You" && e.type === "refused" && /: \S/.test(e.text))
      .map((e) => `- ${e.actor === "You" ? "The owner said no to" : e.type === "skipped" ? "Skipped" : "Sent back"}${e.task_id !== null ? ` ("${this.taskTitle(e.task_id)}")` : ""}: ${e.text.replace(/\s+/g, " ").slice(0, 700)}`);
    return { list: list.slice(-12), last: events.at(-1)?.id ?? seen };
  }
  private taskTitle(id: number): string { try { return this.store.task(id).title; } catch { return "a task"; } }
  /** After a goal or mission, the manager looks at what went wrong. When nothing did, this costs nothing. */
  private lookBack(what: string): void {
    const { list, last } = this.trouble();
    if (!this.store.setting("lessons.suggest", this.id)) return;
    if (!list.length) { this.store.meta(`lessons.seen.${this.id}`, String(last)); return; }
    const folder = this.folder("lessons"), name = this.crew.manager;
    const work = this.managerLine.then(async () => {
      await this.repo.removeWorktree(folder);
      await this.repo.addWorktree(folder, null, this.repo.work);
      this.extra = "lessons";
      try {
        const specialists = this.store.staff(this.id).filter((e) => e.kind === "full" && e.status === "active");
        const run = await this.turn({ role: "manager", name, folder, taskId: null, goalId: null },
          { prompt: roles.lessonsPrompt(what.slice(0, 1500), list, this.kept(), specialists), instructions: roles.managerInstructions(this.row, this.team(null), this.number("plan.maxTasks")) }, () => {}, "thinking", URGENCY.planning);
        this.store.meta(`lessons.seen.${this.id}`, String(last));
        const n = run.outcome.lessons ?? 0;
        this.log(name, "looked back", n ? `Suggested ${n} thing${n === 1 ? "" : "s"} to remember. You decide in Reports.` : "Nothing worth remembering this time.");
      } finally { this.extra = null; this.show(name, "idle", "", null); await this.tidy(this.repo.removeWorktree(folder)); }
    });
    this.managerLine = work.catch(() => {});
    // Without this the floor still works, so a plan at its limit is not worth a message. The next goal looks back further.
    this.background(work.catch((err) => { if (!(err instanceof UsageLimit)) throw err; }));
  }

  // ---- Missions ----

  private tasksUsed(m: MissionRow): number {
    return this.store.missionGoals(m.id).reduce((n, g) => n + this.store.tasks(g.id).filter((t) => t.status !== "proposed").length, 0);
  }
  private tasksLeft(m: MissionRow): number { return Math.max(0, m.max_tasks - this.tasksUsed(m)); }
  private timeUp(m: MissionRow): boolean { return Date.now() - m.created_at - m.waited_ms - this.deps.office.waitedSince(m.created_at) >= m.max_hours * 3_600_000; }

  /** Why a mission must stop now, if it must. */
  private limitReached(m: MissionRow): string | null {
    if (this.timeUp(m)) return `It reached your time limit of ${m.max_hours} hour${m.max_hours === 1 ? "" : "s"}.`;
    if (this.tasksLeft(m) === 0) return m.max_tasks === 1 ? "It used the one task you allowed." : `It used all ${m.max_tasks} tasks you allowed.`;
    const last = this.store.missionGoals(m.id).slice(-2);
    if (last.length === 2 && last.every((g) => !this.store.tasks(g.id).some((t) => t.status === "done"))) return "Two milestones in a row made no progress.";
    return null;
  }

  private async nextMilestone(mission: MissionRow): Promise<void> {
    if (this.advancing) return;
    this.advancing = true;
    try {
      const reason = this.limitReached(mission);
      if (reason) return await this.endAtLimit(mission, reason);
      // Merged milestones start again from main, which the owner may have changed too.
      if (mission.mode !== "autopilot") await this.freshWork(`mission-${mission.id}`);
      else await this.takeInMain(mission);
      if (this.abort.signal.aborted) return;
      const n = this.store.missionGoals(mission.id).length + 1;
      const goal = this.store.addGoal(this.id, `Milestone ${n}`, mission.mode, mission.id);
      this.background(this.startPlanning(goal));
    } finally { this.advancing = false; }
  }

  /** Quick fixes and other floors may have changed main while the mission runs. Between milestones is a good moment to take that in. */
  private async takeInMain(mission: MissionRow): Promise<void> {
    const last = this.store.missionGoals(mission.id).at(-1);
    if (!last || !(await this.repo.mainMoved())) return;
    try {
      const clash = await this.alone(() => this.catchUpWithMain(last.id));
      this.log("Platform", "note", clash ? `${this.repo.main} changed meanwhile and does not fit the mission's work yet. The team combines them when you merge.` : `${this.repo.main} changed meanwhile, so the team continues from its newest version.`);
    } catch (err) { if (err instanceof Stopped) throw err; this.log("Platform", "note", `Could not take in the newest ${this.repo.main}: ${err instanceof Error ? err.message : err}`); }
  }

  /** Out of room for more work. It may still be finished, so check before reporting. */
  private async endAtLimit(mission: MissionRow, reason: string): Promise<void> {
    const last = this.store.missionGoals(mission.id).findLast((g) => g.status === "banked" || g.status === "complete");
    if (!last) return this.endMission(mission.id, reason, false);
    const folder = this.folder(`goal-${last.id}-check`);
    try {
      await this.repo.addWorktree(folder, null, this.repo.work);
      await this.firstVisit(mission, last.id, folder);
      await this.adviceAt("finish", last.id, folder, roles.finishAdvicePrompt(mission));
      const missing = await this.finishProblem(mission, last.id, folder, "Nobody has said so. The mission has no more room for work, so check from scratch.");
      return await this.endMission(mission.id, missing ? `${reason} The finish condition is not fully met: ${missing.slice(0, 1200)}` : `The finish condition is met, and ${this.crew.reviewer} checked it. ${reason}`, !missing);
    } catch (err) {
      if (err instanceof Stopped) return;
      return await this.endMission(mission.id, `${reason} The finish condition could not be checked.`, false);
    } finally { await this.tidy(this.repo.removeWorktree(folder)); }
  }

  /** The manager says the mission is finished. Tests and the reviewer decide, not the manager. */
  private async checkMission(goalId: number, evidence: string): Promise<void> {
    const mission = this.store.mission(this.store.goal(goalId).mission_id!);
    const folder = this.folder(`goal-${goalId}-manager`);
    this.log(this.crew.manager, "says finished", evidence);
    const advice = [...await this.firstVisit(mission, goalId, folder), ...await this.adviceAt("finish", goalId, folder, roles.finishAdvicePrompt(mission))].filter((a) => a.advice.findings.some((f) => f.level !== "low"));
    if (advice.length && this.tasksLeft(mission) > 0) return this.plan(goalId, roles.beforeFinishPrompt(advice));
    const missing = await this.finishProblem(mission, goalId, folder, evidence);
    if (!missing) {
      await this.clean(goalId);
      this.store.removeGoal(goalId);
      return this.endMission(mission.id, `The finish condition is met, and ${this.crew.reviewer} checked it.`, true);
    }
    if (++this.finishRefusals >= 3) {
      await this.clean(goalId);
      this.store.removeGoal(goalId);
      return this.endMission(mission.id, `The team thinks it is finished, but the check keeps failing. ${missing.slice(0, 800)}`, false);
    }
    return this.plan(goalId, roles.notFinishedPrompt(missing));
  }

  /**
   * Once before a mission ends, the reviewer uses the whole page as someone
   * new. Every task can be right while the page as a whole is no joy to use.
   */
  private async firstVisit(mission: MissionRow, goalId: number, folder: string): Promise<Named[]> {
    const key = `visit.${mission.id}`, name = this.crew.reviewer;
    if (!this.canTry || this.store.meta(key) || !this.row.start_command && !pagesOf(folder).length) return [];
    // Without Autopilot, earlier milestones are in main already.
    if (mission.mode === "autopilot" && !isVisible(await this.repo.changedFiles(this.repo.main, this.repo.work))) return [];
    for (;;) try {
      if (this.row.setup_command) await this.command(this.row.setup_command, folder, true);
      const who: Who = { role: "reviewer", name, folder, taskId: null, goalId, page: "visit" }, instructions = roles.visitorInstructions(this.row);
      let session: string | undefined;
      let run = await this.turn(who, { prompt: roles.visitPrompt(mission), instructions }, (s) => { session = s; }, "reviewing", URGENCY.reviewing);
      if (!run.outcome.advice) run = await this.turn(who, { prompt: "Call give_advice now with what you found.", instructions, resume: session }, () => {}, "reviewing", URGENCY.reviewing);
      const view = run.outcome.advice;
      if (!view) return [];
      this.store.meta(key, JSON.stringify({ ...view, at: Date.now() }));
      this.log(name, "advised", `As a first visitor: ${roles.adviceText(view)}`);
      return [{ name, title: "after using the page as a first visitor", advice: view }];
    } catch (err) {
      if (err instanceof UsageLimit) { await this.deps.office.untilUsageReturns(this.abort.signal); continue; }
      if (err instanceof Stopped) throw err;
      this.log("Platform", "problem", `${name} could not visit the page: ${err instanceof Error ? err.message : err}`);
      return [];
    } finally { this.show(name, "idle", "", null); }
  }
  /** The same for the owner's card. Work finished since may have settled it. */
  private visitFor(missionId: number, tasks: TaskRow[]) {
    const kept = this.store.meta(`visit.${missionId}`);
    if (!kept) return [];
    const { summary, findings, at } = JSON.parse(kept) as roles.Opinion & { at: number };
    return [{ who: this.crew.reviewer, title: "as a first visitor", summary, findings, later: tasks.filter((t) => t.status === "done" && (t.done_at ?? 0) > at).length }];
  }

  /** What stands between a mission and its finish condition, or null. */
  private async finishProblem(mission: MissionRow, goalId: number, folder: string, evidence: string): Promise<string | null> {
    if (this.row.setup_command) {
      const setup = await this.command(this.row.setup_command, folder, true);
      if (!setup.ok) return `The setup command fails:\n${setup.output.slice(-2000)}`;
    }
    const problem = await this.check(folder);
    if (problem) return problem.slice(0, 5000);
    const review = await this.judge({ role: "reviewer", name: this.crew.reviewer, folder, taskId: null, goalId }, roles.missionCheckPrompt(mission, evidence, this.checked));
    return review.approved ? null : `${this.crew.reviewer} checked the finish condition:\n${review.notes}`;
  }

  /** Close a mission. Autopilot work is put in front of the owner as one merge. */
  private async endMission(id: number, report: string, finished: boolean, look = true): Promise<void> {
    const mission = this.store.mission(id), goals = this.store.missionGoals(id);
    if (!["running", "wrapping"].includes(mission.status)) return;
    const banked = goals.filter((g) => g.status === "banked");
    const tasks = goals.flatMap((g) => this.store.tasks(g.id));
    this.log(this.crew.manager, "mission report", report);
    const stat = banked.length ? (await this.repo.goalDiff()).stat : "";
    if (!stat.trim()) {
      this.store.updateMission(id, { status: finished ? "complete" : "stopped", report, ended_at: Date.now() });
      return;
    }
    const pictures = look ? await this.beforeAndAfter(banked.at(-1)!.id) : [];
    if (!["running", "wrapping"].includes(this.store.mission(id).status)) return;
    this.store.updateMission(id, { status: "awaiting_merge", report });
    this.lookBack(mission.text);
    this.store.addApproval({ floor_id: this.id, goal_id: banked.at(-1)!.id, kind: "merge", actor: this.crew.manager, payload: {
      mission: true, report, finished, advice: [...this.visitFor(id, tasks), ...this.adviceFor((a) => a.mission_id === id, tasks)], milestones: banked.map((g) => g.text), stat, pictures, tried: this.triedSince(goals[0]!.id), checked: this.row.checks,
      skipped: tasks.filter((t) => t.status === "cancelled").map((t) => t.title),
      refused: this.store.countEvents(this.id, "refused", mission.created_at),
      testChanges: [...new Set(tasks.map((t) => t.test_changes).filter(Boolean).flatMap((c) => c.split(", ")))].join(", "),
    } });
  }

  private cancelWithDependents(taskId: number): void {
    const task = this.store.task(taskId);
    if (task.status === "cancelled") return;
    this.store.moveTask(taskId, "cancelled");
    for (const t of this.store.tasks(task.goal_id)) if (t.deps.includes(task.key) && t.status !== "done") this.cancelWithDependents(t.id);
  }

  /** Tidy a goal's folders and branches. A leftover folder must never stop the work itself. */
  private async clean(goalId: number): Promise<void> {
    await this.tidy(this.repo.removeWorktree(this.folder(`goal-${goalId}-manager`)));
    for (const t of this.store.tasks(goalId)) await this.tidy(this.repo.removeWorktree(this.folder(`task-${t.id}`), this.branch(t)));
  }
  private tidy(work: Promise<void>): Promise<void> { return work.catch((err) => this.log("Platform", "note", `Could not tidy up: ${err.message}`)); }

  // ---- Starting and stopping ----

  private async halt(): Promise<void> {
    this.abort.abort();
    this.answers.clear();
    await Promise.allSettled([...this.sessions].map((s) => s.stop(1000)));
    await Promise.allSettled([...this.busy.values(), this.managerLine, this.reviewLine, this.mergeLine, this.adviceLine, ...this.side]);
    this.abort = new AbortController();
    for (const a of this.agents) Object.assign(a, { activity: "idle", detail: "", taskId: null });
  }

  private recover(): void {
    this.quick.recover();
    for (const a of this.store.advice(this.id, 50)) if (a.status === "running") this.store.closeAdvice(a.id, { status: "failed", summary: "Stopped before finishing.", findings: [] });
    // Investigators do not survive a restart. Whoever sent them can send another.
    for (const e of this.store.staff(this.id)) if (e.kind === "contract" && e.access === "adviser") this.store.updateEmployee(e.id, { status: "left", left_at: Date.now() });
    this.staffChanged();
    const goal = this.store.activeGoal(this.id);
    if (!goal) return this.schedule();
    const pending = this.store.pending(this.id);
    // The agents behind these are gone. They will ask again if they still need to.
    for (const a of pending) if (["command", "question", "task", "hire", "more"].includes(a.kind)) this.store.closeApproval(a.id, "expired");
    if (goal.status === "running") { this.store.dropProposedTasks(goal.id); this.store.dropProposed(goal.id); }
    let resumed = 0;
    for (const t of this.store.tasks(goal.id)) if (["building", "testing", "reviewing", "merging"].includes(t.status)) { this.store.moveTask(t.id, "ready"); resumed++; }
    if (resumed) this.log("Platform", "note", `Restarted. Picking up ${resumed} task${resumed === 1 ? "" : "s"} where they stopped.`);
    if (goal.status === "planning" && !pending.some((a) => a.kind === "blocked")) {
      this.background(goal.manager_session ? this.plan(goal.id, "The platform restarted. Finish planning, then call propose_plan.") : this.startPlanning(goal));
    }
    this.schedule();
  }

  /** Remember work beside the tasks, so stopping can wait for it. */
  private track<T>(work: Promise<T>): Promise<T> {
    const quiet = work.catch(() => {}).finally(() => this.side.delete(quiet));
    this.side.add(quiet);
    return work;
  }
  private background(p: Promise<unknown>): void {
    p.catch((err) => { if (!(err instanceof Stopped) && !this.closing) this.log("Platform", "problem", err instanceof Error ? err.message : String(err)); });
  }
}
