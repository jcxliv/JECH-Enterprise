import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AgentEngine, AgentEvent, AgentSession, AgentStart } from "../agents/engine.ts";
import type { PlatformMcp, Tool } from "../mcp/server.ts";
import { Repo, WORK_BRANCH } from "./git.ts";
import { decide } from "./policy.ts";
import * as roles from "./roles.ts";
import { toolFolders, type CommandRunner } from "./sandbox.ts";
import type { Store } from "./store.ts";
import { validatePlan } from "./tasks.ts";
import type { Activity, AgentState, ApprovalRow, FloorRow, GoalRow, MissionRow, Mode, Role, TaskRow, UsageState } from "./types.ts";

export const MAX_ATTEMPTS = 3;
const MAX_QUESTIONS = 3;
const MAX_RESTARTS = 2;
const PAUSE_AT_PERCENT = 90;
/** How long Autopilot waits for a reply to a question asked while the mission is being set up. */
const FIRST_QUESTION_MS = 10 * 60_000;

/** Who is calling a platform tool, and which run it belongs to. */
export interface Caller {
  floor: Floor; role: Role; name: string; folder: string; taskId: number | null; goalId: number;
  /** Set by the tools during a run. */
  outcome: { finished?: string; reported?: string; review?: { approved: boolean; notes: string }; planned?: boolean };
  waiting: number;
}
export interface FloorDeps {
  store: Store; engine: AgentEngine; mcp: PlatformMcp<Caller>; runCommand: CommandRunner;
  /** Private folder for worktrees. */
  workRoot: string;
  /** Whether Claude Code can sandbox shell commands here. */
  sandboxed: boolean;
  stuckAfterMs?: number;
  firstQuestionMs?: number;
}

class Stopped extends Error {}
class UsageLimit extends Error {}

const describe = (tool: string, input: any): { activity: Activity; detail: string } => {
  const file = String(input?.file_path ?? input?.path ?? input?.pattern ?? "").split("/").slice(-2).join("/");
  if (/^(Read|Glob|Grep|LS)$/.test(tool)) return { activity: "reading", detail: file || "the project" };
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) return { activity: "writing", detail: file };
  if (tool === "Bash") return { activity: "running", detail: String(input?.command ?? "").slice(0, 160) };
  if (tool === "mcp__jech__ask_manager") return { activity: "meeting", detail: String(input?.question ?? "").slice(0, 160) };
  if (tool === "mcp__jech__ask_owner") return { activity: "waiting", detail: String(input?.question ?? "").slice(0, 160) };
  return { activity: "thinking", detail: tool.replace(/^mcp__jech__/, "").replaceAll("_", " ") };
};

export class Floor {
  readonly id: number;
  readonly agents: AgentState[];
  usage: UsageState = { status: "unknown" };
  private readonly deps: FloorDeps;
  readonly repo: Repo;
  private readonly sessions = new Set<AgentSession>();
  private readonly answers = new Map<number, (a: { ok: boolean; text: string }) => void>();
  private readonly questions = new Map<string, number>();
  private readonly busy = new Map<string, Promise<void>>();
  private abort = new AbortController();
  private managerLine: Promise<unknown> = Promise.resolve();
  private mergeLine: Promise<unknown> = Promise.resolve();
  private resumeTimer?: NodeJS.Timeout;
  private closing = false;
  private advancing = false;
  private finishRefusals = 0;
  private readonly usageWaiters = new Set<() => void>();

  private constructor(id: number, repo: Repo, deps: FloorDeps) {
    this.id = id; this.repo = repo; this.deps = deps;
    const agent = (name: string, role: Role): AgentState => ({ name, role, activity: "idle", detail: "", taskId: null });
    this.agents = [agent(roles.MANAGER, "manager"), ...roles.BUILDERS.map((b) => agent(b, "builder")), agent(roles.REVIEWER, "reviewer")];
  }

  /** Open a floor and pick up whatever was in progress. */
  static async open(row: FloorRow, deps: FloorDeps): Promise<Floor> {
    const floor = new Floor(row.id, await Repo.open(row.repo, row.main_branch), deps);
    floor.recover();
    return floor;
  }

  private get store() { return this.deps.store; }
  private get row() { return this.store.floor(this.id); }
  private folder(name: string) { return join(this.deps.workRoot, `floor-${this.id}-${name}`); }
  private branch(task: TaskRow) { return `jech/task-${task.id}`; }
  private log(actor: string, type: string, text: string, taskId: number | null = null) { this.store.log(this.id, actor, type, text, taskId); }
  private agent(name: string) { return this.agents.find((a) => a.name === name)!; }
  private show(name: string, activity: Activity, detail = "", taskId?: number | null) {
    Object.assign(this.agent(name), { activity, detail }, taskId === undefined ? {} : { taskId });
    this.store.onChange();
  }

  // ---- What the owner can do ----

  async startGoal(text: string, mode: Mode = "milestone"): Promise<void> {
    if (!text.trim()) throw new Error("describe a goal first");
    if (mode === "autopilot") throw new Error("Autopilot needs a mission with a finish condition");
    this.assertFree();
    const goal = this.store.addGoal(this.id, text.trim(), mode);
    this.log("You", "goal", goal.text);
    await this.freshWork(`goal-${goal.id}`);
    this.background(this.plan(goal.id, roles.planPrompt(goal)));
  }

  /** Work toward something bigger, one milestone at a time. */
  async startMission(m: { text: string; finish: string; mode: Mode; maxHours: number; maxTasks: number }): Promise<void> {
    if (!m.text.trim()) throw new Error("describe the mission first");
    if (!m.finish.trim()) throw new Error("say how you will know the mission is finished; the team stops when that is true");
    if (!["supervised", "milestone", "autopilot"].includes(m.mode)) throw new Error("choose how much the team should ask you");
    if (!(m.maxHours >= 0.5 && m.maxHours <= 48)) throw new Error("the time limit must be between half an hour and 48 hours");
    if (!(Number.isInteger(m.maxTasks) && m.maxTasks >= 1 && m.maxTasks <= 60)) throw new Error("the task limit must be between 1 and 60");
    this.assertFree();
    const mission = this.store.addMission({ floor_id: this.id, text: m.text.trim(), finish: m.finish.trim(), mode: m.mode, max_hours: m.maxHours, max_tasks: m.maxTasks });
    this.finishRefusals = 0;
    this.log("You", "mission", `${mission.text}\nFinished when: ${mission.finish}`);
    await this.freshWork(`mission-${mission.id}`);
    this.schedule();
  }
  private assertFree(): void {
    if (this.store.activeGoal(this.id) || this.store.activeMission(this.id)) throw new Error("finish or stop the current work first");
  }
  private async freshWork(label: string): Promise<void> {
    const kept = await this.repo.resetWork(label);
    if (kept) this.log("Platform", "note", `Earlier work that was never merged is kept on branch ${kept}.`);
  }

  /** Stop the current goal or mission. Finished Autopilot work is still offered for merging. */
  async stopGoal(): Promise<void> {
    const mission = this.store.activeMission(this.id), goal = this.store.activeGoal(this.id);
    if (!mission && !goal) return;
    const offered = mission?.status === "awaiting_merge";
    if (mission) this.store.updateMission(mission.id, { status: "wrapping" });
    if (goal) this.store.updateGoal(goal.id, { status: "stopped" });
    await this.halt();
    for (const a of this.store.pending(this.id)) this.store.closeApproval(a.id, "expired");
    if (goal) {
      const tasks = this.store.tasks(goal.id);
      for (const t of tasks) if (!["done", "cancelled"].includes(t.status)) this.store.moveTask(t.id, "cancelled");
      if (mission?.mode === "autopilot" && tasks.some((t) => t.status === "done")) this.store.updateGoal(goal.id, { status: "banked" });
      await this.clean(goal.id);
    }
    if (!mission) { this.log("You", "goal", `Stopped the goal. Finished work stays on ${WORK_BRANCH}.`); return; }
    if (offered) {
      for (const g of this.store.missionGoals(mission.id)) if (g.status === "banked") this.store.updateGoal(g.id, { status: "stopped" });
      this.store.updateMission(mission.id, { status: "stopped", ended_at: Date.now() });
      this.log("You", "mission", `Closed the mission without merging. The work stays on ${WORK_BRANCH}.`);
    } else await this.endMission(mission.id, "You stopped the mission.", false);
  }

  setPaused(paused: boolean): void {
    this.store.updateFloor(this.id, { paused: paused ? 1 : 0 });
    if (!paused) this.usageBack({ ...this.usage, pausedUntil: undefined });
    this.log("You", "note", paused ? "Paused the floor. Agents finish their current step." : "Resumed the floor.");
    this.schedule();
  }

  async answer(id: number, ok: boolean, text: string): Promise<void> {
    const a = this.store.approval(id);
    if (a.floor_id !== this.id) throw new Error("no such approval");
    if (a.status !== "pending") throw new Error("this request was already answered");
    if (a.kind === "merge" && ok) return this.finishGoal(a);
    this.store.closeApproval(id, ok ? "approved" : "refused", text);
    this.log("You", ok ? "approved" : "refused", `${a.kind}${text ? `: ${text}` : ""}`, a.task_id);
    const waiting = this.answers.get(id);
    if (waiting) { waiting({ ok, text }); return; }

    if (a.kind === "plan") {
      if (ok) {
        this.approvePlan(a.goal_id!);
      } else if (text.trim()) {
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
    } else if (a.kind === "merge") {
      if (text.trim()) await this.addFollowUp(a.goal_id!, text); else await this.stopGoal();
    }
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
    const sha = await this.repo.undoMerge(goal.merge_sha, `Undo: ${title}`, this.folder("undo"), async (dir) => {
      if (this.row.setup_command) await this.command(this.row.setup_command, dir, true);
      const r = await this.command(this.row.test_command, dir);
      if (!r.ok) throw new Error(`Tests fail without this change, so nothing was undone:\n${r.output.slice(-1500)}`);
    });
    for (const g of together) this.store.updateGoal(g.id, { undone: 1 });
    this.log("You", "undone", `${title}. ${this.row.main_branch} is now at ${sha.slice(0, 8)}.`);
  }

  async close(): Promise<void> { this.closing = true; clearTimeout(this.resumeTimer); await this.halt(); }

  // ---- Tools agents can call ----

  static tools(): Tool<Caller>[] {
    const text = (description: string) => ({ type: "string", description });
    const object = (properties: Record<string, unknown>, optional: string[] = []) => ({ type: "object", properties, required: Object.keys(properties).filter((k) => !optional.includes(k)) });
    return [
      { name: "approve", description: "Used by the platform to decide permission requests.",
        inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" } }, required: ["tool_name"] },
        run: (i, c) => c.floor.permission(c, i.tool_name, i.input ?? {}) },
      { name: "propose_plan", description: "Send the owner a plan to approve.", allowed: (c) => c.role === "manager",
        inputSchema: object({ summary: text("One or two sentences on the approach"), tasks: { type: "array", items: object({
          key: text("Short unique name, e.g. login-form"), title: text("A few words"), description: text("What to do, with files and decisions"),
          done_when: text("Checkable finish condition"), depends_on: { type: "array", items: { type: "string" }, description: "Keys of tasks that must finish first" } }) },
          milestone: text("In a mission: a short name for this milestone") }, ["milestone"]),
        run: (i, c) => c.floor.proposePlan(c, i) },
      { name: "finish_mission", description: "Say the mission's finish condition is fully met. The platform will check.", allowed: (c) => c.role === "manager" && c.floor.store.goal(c.goalId).mission_id !== null,
        inputSchema: object({ evidence: text("How each part of the finish condition is met, with files and tests") }),
        run: (i, c) => { if (c.floor.store.goal(c.goalId).status !== "planning") throw new Error("the current milestone is not over yet"); c.outcome.finished = String(i.evidence ?? "").trim() || "No evidence given."; return "Received. The platform will check it. End your turn."; } },
      { name: "ask_owner", description: "Ask the owner a question and wait for the answer.", allowed: (c) => c.role !== "reviewer",
        inputSchema: object({ question: text("One clear question") }), run: (i, c) => c.floor.askOwner(c, String(i.question ?? "")) },
      { name: "ask_manager", description: "Ask the floor manager a question about your task.", allowed: (c) => c.role === "builder",
        inputSchema: object({ question: text("One clear question") }), run: (i, c) => c.floor.askManager(c, String(i.question ?? "")) },
      { name: "report_done", description: "Say your task is complete so it can be tested and reviewed.", allowed: (c) => c.role === "builder",
        inputSchema: object({ summary: text("What changed and what the next builder should know") }),
        run: (i, c) => { c.outcome.reported = String(i.summary ?? "").trim() || "No summary given."; return "Received. The platform will now test it. End your turn."; } },
      { name: "review", description: "Give your decision on the change.", allowed: (c) => c.role === "reviewer",
        inputSchema: object({ approved: { type: "boolean" }, notes: text("What must change, or why it is good") }),
        run: (i, c) => { c.outcome.review = { approved: i.approved === true, notes: String(i.notes ?? "") }; return "Received. End your turn."; } },
    ];
  }

  private async permission(c: Caller, tool: string, input: any): Promise<unknown> {
    const decision = decide(c.role, c.folder, tool, input);
    if (decision === "allow") return { behavior: "allow", updatedInput: input };
    if (decision !== "ask") return { behavior: "deny", message: decision.deny };
    if (this.store.goal(c.goalId).mode === "autopilot") {
      this.log("Platform", "refused", `${c.name} wanted to use ${tool}: ${String(input?.command ?? JSON.stringify(input)).slice(0, 500)}`, c.taskId);
      return { behavior: "deny", message: "The owner is away, so this is refused. Do it another way inside your folder, or leave it out and say so in your summary." };
    }
    const a = await this.ask(c, "command", { tool, input });
    return a.ok ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: a.text || "The owner refused this. Find another way." };
  }

  private proposePlan(c: Caller, input: any): string {
    const goal = this.store.goal(c.goalId);
    if (goal.status !== "planning") throw new Error("no plan is needed right now");
    const tasks = validatePlan(input.tasks);
    const summary = String(input.summary ?? "");
    const mission = goal.mission_id === null ? null : this.store.mission(goal.mission_id);
    if (mission) {
      const left = this.tasksLeft(mission);
      if (tasks.length > left) throw new Error(`only ${left} task${left === 1 ? " is" : "s are"} left in this mission; plan a smaller milestone`);
      this.store.updateGoal(goal.id, { text: String(input.milestone ?? "").trim().slice(0, 120) || summary.slice(0, 120) || goal.text });
    }
    this.store.replacePlan(goal.id, tasks);
    this.store.updateGoal(goal.id, { status: "awaiting_plan", summary });
    c.outcome.planned = true;
    if (goal.mode === "autopilot") {
      this.log(c.name, "plan", `Next milestone: ${this.store.goal(goal.id).text}. ${tasks.length} task${tasks.length === 1 ? "" : "s"}: ${summary}`);
      this.approvePlan(goal.id);
      return "The plan is accepted and the builders are starting. End your turn.";
    }
    this.store.addApproval({ floor_id: this.id, goal_id: goal.id, kind: "plan", actor: c.name, payload: { summary, count: tasks.length } });
    this.log(c.name, "plan", `Proposed ${tasks.length} task${tasks.length === 1 ? "" : "s"}: ${summary}`);
    return "The owner has your plan. End your turn.";
  }

  private countQuestion(c: Caller, to: string): void {
    const key = `${to}:${c.goalId}:${c.taskId ?? "plan"}`;
    const n = (this.questions.get(key) ?? 0) + 1;
    if (n > MAX_QUESTIONS) throw new Error(`You have used all ${MAX_QUESTIONS} questions to the ${to}. Use your best judgment.`);
    this.questions.set(key, n);
  }
  private async askOwner(c: Caller, question: string): Promise<string> {
    const goal = this.store.goal(c.goalId);
    if (goal.mode === "autopilot") {
      if (c.role === "builder") return this.askManager(c, question);
      if (this.store.missionGoals(goal.mission_id!).length > 1 || goal.status !== "planning") return "The owner is away. Choose the simplest option that fits the mission and say what you chose in your summary.";
    }
    this.countQuestion(c, "owner");
    const a = await this.ask(c, "question", { question }, goal.mode === "autopilot" ? this.deps.firstQuestionMs ?? FIRST_QUESTION_MS : undefined);
    return a.text || (a.ok ? "Yes." : "The owner has no answer. Use your best judgment.");
  }
  private async askManager(c: Caller, question: string): Promise<string> {
    this.countQuestion(c, "manager");
    const goal = this.store.goal(c.goalId);
    this.log(c.name, "asked", `${roles.MANAGER}: ${question}`, c.taskId);
    c.waiting++;
    try {
      const run = await this.asManager(goal.id, roles.managerQuestion(c.name, this.store.task(c.taskId!), question), "meeting");
      this.log(roles.MANAGER, "answered", run.result, c.taskId);
      return run.result || "No answer. Use your best judgment.";
    } finally { c.waiting--; }
  }

  /** Put something in front of the owner and wait. */
  private async ask(c: Caller, kind: "command" | "question", payload: unknown, waitMs?: number): Promise<{ ok: boolean; text: string }> {
    const id = this.store.addApproval({ floor_id: this.id, goal_id: c.goalId, task_id: c.taskId, kind, actor: c.name, payload });
    const before = { ...this.agent(c.name) };
    this.show(c.name, "waiting", "Needs you");
    c.waiting++;
    try { return await this.reply(id, waitMs); }
    finally { c.waiting--; this.show(c.name, before.activity, before.detail); }
  }
  private reply(id: number, waitMs?: number): Promise<{ ok: boolean; text: string }> {
    return new Promise((resolve, reject) => {
      const signal = this.abort.signal;
      const end = () => { clearTimeout(timer); signal.removeEventListener("abort", stop); this.answers.delete(id); };
      const stop = () => { end(); reject(new Stopped()); };
      const timer = waitMs === undefined ? undefined : setTimeout(() => {
        end();
        this.store.closeApproval(id, "expired");
        resolve({ ok: false, text: "The owner did not reply in time. Choose the simplest option and say what you chose in your summary." });
      }, waitMs);
      signal.addEventListener("abort", stop, { once: true });
      this.answers.set(id, (a) => { end(); resolve(a); });
    });
  }

  // ---- Running agents ----

  /** Run one turn of an agent. Restarts it if it goes silent. */
  private async turn(who: { role: Role; name: string; folder: string; taskId: number | null; goalId: number },
    options: Pick<AgentStart, "prompt" | "instructions" | "resume">, onSession: (id: string) => void, activity: Activity = "thinking",
  ): Promise<{ result: string; ok: boolean; outcome: Caller["outcome"] }> {
    let { prompt, resume } = options;
    const { signal } = this.abort;
    for (let restarts = 0; ; restarts++) {
      if (signal.aborted) throw new Stopped();
      const caller: Caller = { ...who, floor: this, outcome: {}, waiting: 0 };
      const token = this.deps.mcp.register(caller);
      const row = this.row;
      const builder = who.role === "builder";
      this.show(who.name, activity, "", who.taskId);
      const session = this.deps.engine.start({
        cwd: who.folder, prompt, resume, model: row.model, instructions: options.instructions,
        permissionMode: builder ? "acceptEdits" : "manual",
        allowedTools: Floor.tools().filter((t) => t.name !== "approve" && t.allowed!(caller)).map((t) => `mcp__jech__${t.name}`),
        // An allowlist, so new Claude Code features never reach agents by surprise.
        tools: ["Read", "Glob", "Grep", ...(builder ? ["Edit", "Write", "NotebookEdit", "Bash"] : [])],
        platform: { url: this.deps.mcp.url, token },
        settings: this.claudeSettings(),
      });
      this.sessions.add(session);
      onSession(session.sessionId);
      const end = await this.watch(session, caller, activity);
      this.sessions.delete(session);
      await session.stop();
      this.deps.mcp.revoke(token);
      if (signal.aborted) throw new Stopped();
      if (end.kind === "limit") throw new UsageLimit();
      if (end.kind === "done") return { result: end.result, ok: end.ok, outcome: caller.outcome };
      // Whatever it reported before it died still counts.
      if (Object.keys(caller.outcome).length) return { result: "", ok: true, outcome: caller.outcome };
      this.log(who.name, "problem", end.kind === "stuck" ? "Went silent, so the platform restarted it." : `Stopped unexpectedly. ${end.detail}`, who.taskId);
      if (restarts >= MAX_RESTARTS) return { result: end.detail || "The agent kept stopping.", ok: false, outcome: {} };
      if (end.started) { resume = session.sessionId; prompt = roles.resumePrompt; }
    }
  }

  private watch(session: AgentSession, c: Caller, base: Activity): Promise<
    { kind: "done"; ok: boolean; result: string } | { kind: "limit" } | { kind: "stuck" | "exit"; detail: string; started: boolean }> {
    return new Promise((resolve) => {
      let started = false, limited = false, last = Date.now();
      const calls = new Map<string, string>();
      const quiet = this.deps.stuckAfterMs ?? 15 * 60_000;
      const timer = setInterval(() => {
        if (c.waiting) last = Date.now();
        else if (Date.now() - last > quiet) end({ kind: "stuck", detail: "", started });
      }, Math.min(quiet / 2, 10_000));
      const abort = () => end({ kind: "exit", detail: "", started });
      const end = (v: any) => { clearInterval(timer); off(); this.abort.signal.removeEventListener("abort", abort); resolve(v); };
      this.abort.signal.addEventListener("abort", abort, { once: true });
      const off = session.onEvent((e: AgentEvent) => {
        last = Date.now();
        if (e.type === "ready") started = true;
        else if (e.type === "text") this.log(c.name, "said", e.text, c.taskId);
        else if (e.type === "tool") {
          const d = describe(e.name, e.input);
          this.show(c.name, c.role === "reviewer" && d.activity !== "waiting" ? "reviewing" : base === "meeting" ? "meeting" : d.activity, d.detail);
          this.log(c.name, d.activity, d.detail, c.taskId);
          if (!e.name.startsWith("mcp__")) calls.set(e.id, d.detail);
        } else if (e.type === "tool_result") {
          if (!e.ok && calls.has(e.id)) this.log(c.name, "did not work", calls.get(e.id)!, c.taskId);
          if (!c.waiting) this.show(c.name, c.role === "reviewer" ? "reviewing" : base); }
        else if (e.type === "usage_limit") limited = this.noteUsage(e) || limited;
        else if (e.type === "turn_done") end(limited && !e.ok ? { kind: "limit" } : { kind: "done", ok: e.ok, result: e.result });
        else if (e.type === "exit") end(limited ? { kind: "limit" } : { kind: "exit", detail: e.stderr.trim().slice(-500), started });
      });
    });
  }

  private claudeSettings(): Record<string, unknown> {
    return {
      permissions: { blockReadsOutsideWorkingDirectories: true },
      ...(this.deps.sandboxed ? { sandbox: {
        enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false,
        filesystem: { denyWrite: [this.repo.gitDir], denyRead: ["/mnt/c/Users"], allowRead: toolFolders() },
      } } : {}),
    };
  }

  /** Track plan usage. Returns true if the plan refused the request. */
  private noteUsage(e: Extract<AgentEvent, { type: "usage_limit" }>): boolean {
    const percent = e.usedPercent === undefined ? undefined : Math.round(e.usedPercent <= 1 ? e.usedPercent * 100 : e.usedPercent);
    this.usage = { ...this.usage, status: e.status, window: e.window, usedPercent: percent, resetsAt: e.resetsAt };
    const refused = e.status === "rejected";
    if ((refused || (percent ?? 0) >= PAUSE_AT_PERCENT) && !this.usage.pausedUntil) {
      const until = e.resetsAt ? e.resetsAt * 1000 + 60_000 : Date.now() + 30 * 60_000;
      this.usage.pausedUntil = until;
      this.log("Platform", "usage", `Your Claude plan is ${refused ? "at its limit" : `${percent}% used`}. New work waits until ${new Date(until).toLocaleTimeString()}.`);
      clearTimeout(this.resumeTimer);
      this.resumeTimer = setTimeout(() => {
        this.usageBack({ status: "unknown" });
        this.log("Platform", "usage", "The usage window reset. Resuming.");
        this.schedule();
      }, Math.min(Math.max(until - Date.now(), 0), 2 ** 31 - 1));
      this.resumeTimer.unref();
    }
    this.store.onChange();
    return refused;
  }

  private usageBack(usage: UsageState): void {
    this.usage = usage;
    for (const go of [...this.usageWaiters]) go();
  }
  private waitForUsage(): Promise<void> {
    return new Promise((resolve, reject) => {
      const signal = this.abort.signal;
      const end = () => { this.usageWaiters.delete(go); signal.removeEventListener("abort", stop); };
      const go = () => { end(); resolve(); };
      const stop = () => { end(); reject(new Stopped()); };
      this.usageWaiters.add(go);
      signal.addEventListener("abort", stop, { once: true });
    });
  }

  // ---- Planning ----

  private planningPrompt(goal: GoalRow): string {
    if (goal.mission_id === null) return roles.planPrompt(goal);
    const mission = this.store.mission(goal.mission_id);
    const earlier = this.store.missionGoals(mission.id).filter((g) => g.id < goal.id).map((g) => ({ goal: g, tasks: this.store.tasks(g.id) }));
    return roles.missionPrompt(mission, earlier, this.tasksLeft(mission));
  }
  private approvePlan(goalId: number): void {
    this.store.updateGoal(goalId, { status: "running" });
    for (const t of this.store.tasks(goalId)) if (t.status === "proposed") this.store.moveTask(t.id, "ready");
    this.schedule();
  }

  private async asManager(goalId: number, prompt: string, activity: Activity) {
    const work = this.managerLine.then(async () => {
      const folder = this.folder(`goal-${goalId}-manager`);
      await this.repo.addWorktree(folder, null, WORK_BRANCH);
      try {
        return await this.turn({ role: "manager", name: roles.MANAGER, folder, taskId: null, goalId },
          { prompt, instructions: roles.managerInstructions(this.row), resume: this.store.goal(goalId).manager_session ?? undefined },
          (id) => this.store.updateGoal(goalId, { manager_session: id }), activity);
      } finally { this.show(roles.MANAGER, "idle", "", null); }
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
        try { await this.waitForUsage(); } catch { return; }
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
    this.store.addApproval({ floor_id: this.id, goal_id: goalId, kind: "blocked", actor: roles.MANAGER, payload: { reason, planning: true } });
  }

  // ---- Doing tasks ----

  /** Give every free builder a ready task. */
  private schedule(): void {
    if (this.closing || this.abort.signal.aborted || this.row.paused || (this.usage.pausedUntil ?? 0) > Date.now()) return;
    const goal = this.store.activeGoal(this.id), mission = this.store.activeMission(this.id);
    if (!goal && mission?.status === "running") return this.background(this.nextMilestone(mission));
    if (goal?.status !== "running") return;
    if (mission && this.timeUp(mission)) {
      for (const t of this.store.tasks(goal.id)) if (t.status === "ready") { this.store.moveTask(t.id, "cancelled"); this.log("Platform", "skipped", `${t.title}: the mission's time limit was reached.`, t.id); }
    }
    const tasks = this.store.tasks(goal.id);
    const done = new Set(tasks.filter((t) => t.status === "done").map((t) => t.key));
    const ready = tasks.filter((t) => t.status === "ready" && t.deps.every((d) => done.has(d)));
    for (const name of roles.BUILDERS) {
      if (this.busy.has(name)) continue;
      const i = Math.max(ready.findIndex((t) => t.worker === name), 0);
      const [task] = ready.splice(i, 1);
      if (!task) break;
      const job = this.runTask(task.id, name).finally(() => {
        this.busy.delete(name);
        this.show(name, "idle", "", null);
        this.schedule();
      });
      this.busy.set(name, job);
      this.background(job);
    }
    if (!this.busy.size && tasks.length && tasks.every((t) => t.status === "done" || t.status === "cancelled")) this.background(this.wrapUp(goal.id));
  }

  private async runTask(id: number, name: string): Promise<void> {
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
      for (;;) {
        const problem = await this.attempt(id, name, folder, prompt);
        if (!problem) break;
        const attempts = get().attempts + 1;
        this.log("Platform", "sent back", problem, id);
        if (attempts >= MAX_ATTEMPTS) {
          this.giveUp(id, name, problem, attempts);
          return;
        }
        if (get().status !== "building") this.store.moveTask(id, "building");
        this.store.updateTask(id, { attempts, feedback: problem, summary: null });
        prompt = roles.fixPrompt(problem);
      }
      this.store.moveTask(id, "done", { feedback: null });
      this.log(name, "finished", get().title, id);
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
    await this.repo.addWorktree(folder, this.branch(task), WORK_BRANCH);
    if (fresh && this.row.setup_command) {
      const setup = await this.command(this.row.setup_command, folder, true);
      if (!setup.ok) throw new Error(`The setup command failed:\n${setup.output.slice(-3000)}`);
    }
  }
  private async command(command: string, cwd: string, network = false) {
    // Keep this run's own signal: stopping replaces it with a fresh one.
    const { signal } = this.abort;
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
      this.store.moveTask(id, "testing", { summary: run.outcome.reported });
    }
    const commit = await this.repo.commitAll(folder, `${get().title}\n\n${get().summary}`);
    if (commit.unresolved.length) return `These files still have merge conflict markers: ${commit.unresolved.join(", ")}`;
    const diff = await this.repo.taskDiff(this.branch(get()));
    if (!diff.trim()) return "Nothing was changed. If the task truly needs no change, use ask_owner to say so.";

    const failure = await this.test(id, name, folder);
    if (failure) return failure;

    this.store.moveTask(id, "reviewing");
    const changes = await this.repo.testChanges(this.branch(get()));
    // The reviewer sees every change to a test; the owner is only warned when something was taken away.
    this.store.updateTask(id, { test_changes: changes.filter((c) => c.change !== "added to").map((c) => `${c.file} (${c.change})`).join(", ") });
    const review = await this.review(id, folder, diff, changes);
    if (!review.approved) return `${roles.REVIEWER} asks for changes:\n${review.notes}`;
    if (this.store.goal(get().goal_id).mode === "supervised") {
      const approval = this.store.addApproval({ floor_id: this.id, goal_id: get().goal_id, task_id: id, kind: "task", actor: name, payload: { summary: get().summary, testChanges: get().test_changes } });
      this.show(name, "waiting", "Needs you");
      const a = await this.reply(approval);
      if (!a.ok) return `The owner sent this back:\n${a.text || "Not accepted. Look for a better approach."}`;
    }

    this.store.moveTask(id, "merging");
    const merge = this.mergeLine.then(() => this.combine(id, name, folder));
    this.mergeLine = merge.catch(() => {});
    return merge;
  }

  private build(id: number, name: string, folder: string, prompt: string) {
    const task = this.store.task(id);
    return this.turn({ role: "builder", name, folder, taskId: id, goalId: task.goal_id },
      { prompt, instructions: roles.builderInstructions(this.row, name), resume: task.session_id ?? undefined },
      (session_id) => this.store.updateTask(id, { session_id }));
  }

  private async test(id: number, name: string, folder: string): Promise<string | null> {
    this.show(name, "running", this.row.test_command, id);
    const r = await this.command(this.row.test_command, folder);
    this.log("Platform", r.ok ? "tests passed" : "tests failed", r.output.slice(-1500), id);
    this.show(name, "idle", "Waiting for review");
    return r.ok ? null : `The official tests failed (${this.row.test_command}):\n${r.output.slice(-6000)}`;
  }

  private reviewLine: Promise<unknown> = Promise.resolve();
  private review(id: number, folder: string, diff: string, changes: Awaited<ReturnType<Repo["testChanges"]>>): Promise<{ approved: boolean; notes: string }> {
    const work = this.reviewLine.then(async () => {
      const task = this.store.task(id);
      return this.judge({ role: "reviewer", name: roles.REVIEWER, folder, taskId: id, goalId: task.goal_id }, roles.reviewPrompt(task, diff, changes));
    });
    this.reviewLine = work.catch(() => {});
    return work;
  }
  /** Ask the reviewer for a decision. No decision counts as no. */
  private async judge(who: { role: "reviewer"; name: string; folder: string; taskId: number | null; goalId: number }, prompt: string): Promise<{ approved: boolean; notes: string }> {
    const instructions = roles.reviewerInstructions(this.row);
    try {
      let session: string | undefined;
      let run = await this.turn(who, { prompt, instructions }, (s) => { session = s; }, "reviewing");
      if (!run.outcome.review) run = await this.turn(who, { prompt: "Call review now with your decision.", instructions, resume: session }, () => {}, "reviewing");
      const review = run.outcome.review ?? { approved: false, notes: "The reviewer gave no decision." };
      this.log(roles.REVIEWER, review.approved ? "approved" : "wants changes", review.notes, who.taskId);
      return review;
    } finally { this.show(roles.REVIEWER, "idle", "", null); }
  }

  /** Add reviewed work to the shared branch, testing the combination first. */
  private async combine(id: number, name: string, folder: string): Promise<string | null> {
    const update = await this.repo.updateFrom(folder, WORK_BRANCH);
    if (update.conflicts.length) return `Other finished work changed the same files. Resolve the conflict markers in: ${update.conflicts.join(", ")}. Keep both sides' intent.`;
    if (update.changed) {
      this.store.moveTask(id, "testing");
      const failure = await this.test(id, name, folder);
      if (failure) return `After combining with other finished work: ${failure}`;
      this.store.moveTask(id, "reviewing");
      this.store.moveTask(id, "merging");
    }
    await this.repo.advanceWork(folder);
    return null;
  }

  // ---- Finishing ----

  private async wrapUp(goalId: number): Promise<void> {
    const goal = this.store.goal(goalId);
    if (goal.status !== "running") return;
    const tasks = this.store.tasks(goalId), done = tasks.some((t) => t.status === "done");
    const mission = goal.mission_id === null ? null : this.store.mission(goal.mission_id);
    if (mission && (mission.mode === "autopilot" || !done)) {
      this.store.updateGoal(goalId, { status: done ? "banked" : "stopped" });
      this.log(roles.MANAGER, done ? "milestone" : "problem", done ? `Finished: ${goal.text}` : `Nothing was finished in: ${goal.text}`);
      if (done) this.finishRefusals = 0;
      await this.clean(goalId);
      if (mission.status === "wrapping") return this.endMission(mission.id, mission.report, true);
      return this.schedule();
    }
    if (!done) return this.stopGoal();
    this.store.updateGoal(goalId, { status: "awaiting_merge" });
    const { stat } = await this.repo.goalDiff();
    this.store.addApproval({ floor_id: this.id, goal_id: goalId, kind: "merge", actor: roles.MANAGER, payload: {
      stat, skipped: tasks.filter((t) => t.status === "cancelled").map((t) => t.title),
      testChanges: [...new Set(tasks.map((t) => t.test_changes).filter(Boolean).flatMap((c) => c.split(", ")))].join(", "),
    } });
    this.log(roles.MANAGER, "ready", "The goal is finished and waiting for your approval.");
  }

  private async finishGoal(a: ApprovalRow): Promise<void> {
    const goal = this.store.goal(a.goal_id!);
    const mission = goal.mission_id === null ? null : this.store.mission(goal.mission_id);
    const whole = mission?.status === "awaiting_merge" ? mission : null;
    const goals = whole ? this.store.missionGoals(whole.id).filter((g) => g.status === "banked") : [goal];
    if (await this.repo.mainMoved()) await this.catchUpWithMain(goal.id);
    const sha = await this.repo.mergeToMain(`${(whole ?? goal).text.split("\n")[0]!.slice(0, 72)}\n${whole ? `\n${goals.map((g) => `- ${g.text}`).join("\n")}\n` : ""}\nBuilt by JECH Enterprise, approved by the owner.`, this.folder("main"));
    this.store.closeApproval(a.id, "approved");
    for (const g of goals) this.store.updateGoal(g.id, { status: "complete", merge_sha: sha, merged_at: Date.now() });
    if (whole) this.store.updateMission(whole.id, { status: "complete", ended_at: Date.now() });
    this.log("You", "merged", `Approved the ${whole ? "mission" : "goal"}. ${this.row.main_branch} is now at ${sha.slice(0, 8)}.`);
    await this.clean(goal.id);
    this.schedule();
  }

  /** Main changed while agents worked, so test the combination before merging. */
  private async catchUpWithMain(goalId: number): Promise<void> {
    const folder = this.folder(`goal-${goalId}-catchup`);
    await this.repo.addWorktree(folder, null, WORK_BRANCH);
    try {
      const update = await this.repo.updateFrom(folder, this.repo.main);
      if (update.conflicts.length) throw new Error(`${this.repo.main} changed the same files: ${update.conflicts.join(", ")}. Ask for changes and tell the team how to combine them.`);
      if (this.row.setup_command) await this.command(this.row.setup_command, folder, true);
      const r = await this.command(this.row.test_command, folder);
      if (!r.ok) throw new Error(`Tests fail after combining with the latest ${this.repo.main}:\n${r.output.slice(-1500)}`);
      await this.repo.advanceWork(folder);
    } finally { await this.repo.removeWorktree(folder); }
  }

  private async addFollowUp(goalId: number, text: string): Promise<void> {
    const n = this.store.tasks(goalId).length + 1;
    this.store.replacePlan(goalId, [{ key: `follow-up-${n}`, title: "Changes you asked for", description: text, done_when: "The owner's request is met and the tests pass.", depends_on: [] }]);
    for (const t of this.store.tasks(goalId)) if (t.status === "proposed") this.store.moveTask(t.id, "ready");
    this.store.updateGoal(goalId, { status: "running" });
    const mission = this.store.activeMission(this.id);
    if (mission?.status === "awaiting_merge") this.store.updateMission(mission.id, { status: "wrapping" });
    this.schedule();
  }

  // ---- Missions ----

  private tasksUsed(m: MissionRow): number {
    return this.store.missionGoals(m.id).reduce((n, g) => n + this.store.tasks(g.id).filter((t) => t.status !== "proposed").length, 0);
  }
  private tasksLeft(m: MissionRow): number { return Math.max(0, m.max_tasks - this.tasksUsed(m)); }
  private timeUp(m: MissionRow): boolean { return Date.now() - m.created_at >= m.max_hours * 3_600_000; }

  /** Why a mission must stop now, if it must. */
  private limitReached(m: MissionRow): string | null {
    if (this.timeUp(m)) return `It reached your time limit of ${m.max_hours} hour${m.max_hours === 1 ? "" : "s"}.`;
    if (this.tasksLeft(m) === 0) return `It used all ${m.max_tasks} tasks you allowed.`;
    const last = this.store.missionGoals(m.id).slice(-2);
    if (last.length === 2 && last.every((g) => !this.store.tasks(g.id).some((t) => t.status === "done"))) return "Two milestones in a row made no progress.";
    return null;
  }

  private async nextMilestone(mission: MissionRow): Promise<void> {
    if (this.advancing) return;
    this.advancing = true;
    try {
      const reason = this.limitReached(mission);
      if (reason) return await this.endMission(mission.id, reason, false);
      // Merged milestones start again from main, which the owner may have changed too.
      if (mission.mode !== "autopilot") await this.freshWork(`mission-${mission.id}`);
      if (this.abort.signal.aborted) return;
      const n = this.store.missionGoals(mission.id).length + 1;
      const goal = this.store.addGoal(this.id, `Milestone ${n}`, mission.mode, mission.id);
      this.background(this.plan(goal.id, this.planningPrompt(goal)));
    } finally { this.advancing = false; }
  }

  /** The manager says the mission is finished. Tests and the reviewer decide, not the manager. */
  private async checkMission(goalId: number, evidence: string): Promise<void> {
    const mission = this.store.mission(this.store.goal(goalId).mission_id!);
    const folder = this.folder(`goal-${goalId}-manager`);
    this.log(roles.MANAGER, "says finished", evidence);
    let missing: string | null = null;
    if (this.row.setup_command) {
      const setup = await this.command(this.row.setup_command, folder, true);
      if (!setup.ok) missing = `The setup command fails:\n${setup.output.slice(-2000)}`;
    }
    if (!missing) {
      const tests = await this.command(this.row.test_command, folder);
      this.log("Platform", tests.ok ? "tests passed" : "tests failed", tests.output.slice(-1500));
      if (!tests.ok) missing = `The official tests fail:\n${tests.output.slice(-4000)}`;
    }
    if (!missing) {
      const review = await this.judge({ role: "reviewer", name: roles.REVIEWER, folder, taskId: null, goalId }, roles.missionCheckPrompt(mission, evidence));
      if (!review.approved) missing = `${roles.REVIEWER} checked the finish condition:\n${review.notes}`;
    }
    if (!missing) {
      await this.clean(goalId);
      this.store.removeGoal(goalId);
      return this.endMission(mission.id, "The finish condition is met, and Quinn checked it.", true);
    }
    if (++this.finishRefusals >= 3) {
      await this.clean(goalId);
      this.store.removeGoal(goalId);
      return this.endMission(mission.id, `The team thinks it is finished, but the check keeps failing. ${missing.slice(0, 800)}`, false);
    }
    return this.plan(goalId, roles.notFinishedPrompt(missing));
  }

  /** Close a mission. Autopilot work is put in front of the owner as one merge. */
  private async endMission(id: number, report: string, finished: boolean): Promise<void> {
    const mission = this.store.mission(id), goals = this.store.missionGoals(id);
    if (!["running", "wrapping"].includes(mission.status)) return;
    const banked = goals.filter((g) => g.status === "banked");
    const tasks = goals.flatMap((g) => this.store.tasks(g.id));
    this.log(roles.MANAGER, "mission report", report);
    if (!banked.length) {
      this.store.updateMission(id, { status: finished ? "complete" : "stopped", report, ended_at: Date.now() });
      return;
    }
    const { stat } = await this.repo.goalDiff();
    this.store.updateMission(id, { status: "awaiting_merge", report });
    this.store.addApproval({ floor_id: this.id, goal_id: banked.at(-1)!.id, kind: "merge", actor: roles.MANAGER, payload: {
      mission: true, report, finished, milestones: banked.map((g) => g.text), stat,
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
    const tidy = (work: Promise<void>) => work.catch((err) => this.log("Platform", "note", `Could not tidy up: ${err.message}`));
    await tidy(this.repo.removeWorktree(this.folder(`goal-${goalId}-manager`)));
    for (const t of this.store.tasks(goalId)) await tidy(this.repo.removeWorktree(this.folder(`task-${t.id}`), this.branch(t)));
  }

  // ---- Starting and stopping ----

  private async halt(): Promise<void> {
    this.abort.abort();
    this.answers.clear();
    await Promise.allSettled([...this.sessions].map((s) => s.stop(1000)));
    await Promise.allSettled([...this.busy.values(), this.managerLine, this.reviewLine, this.mergeLine]);
    this.abort = new AbortController();
    for (const a of this.agents) Object.assign(a, { activity: "idle", detail: "", taskId: null });
  }

  private recover(): void {
    const goal = this.store.activeGoal(this.id);
    if (!goal) return this.schedule();
    const pending = this.store.pending(this.id);
    // The agents behind these are gone. They will ask again if they still need to.
    for (const a of pending) if (["command", "question", "task"].includes(a.kind)) this.store.closeApproval(a.id, "expired");
    let resumed = 0;
    for (const t of this.store.tasks(goal.id)) if (["building", "testing", "reviewing", "merging"].includes(t.status)) { this.store.moveTask(t.id, "ready"); resumed++; }
    if (resumed) this.log("Platform", "note", `Restarted. Picking up ${resumed} task${resumed === 1 ? "" : "s"} where they stopped.`);
    if (goal.status === "planning" && !pending.some((a) => a.kind === "blocked")) {
      this.background(this.plan(goal.id, goal.manager_session ? "The platform restarted. Finish planning, then call propose_plan." : this.planningPrompt(goal)));
    }
    this.schedule();
  }

  private background(p: Promise<unknown>): void {
    p.catch((err) => { if (!(err instanceof Stopped) && !this.closing) this.log("Platform", "problem", err instanceof Error ? err.message : String(err)); });
  }
}
