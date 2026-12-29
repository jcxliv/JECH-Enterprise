import type { AgentSession } from "../agents/engine.ts";
import type { Repo } from "./git.ts";
import { CHIEF } from "./names.ts";
import { Stopped, type Office } from "./office.ts";
import * as roles from "./roles.ts";
import { UsageLimit } from "./runner.ts";
import type { Store } from "./store.ts";
import type { AgentState, ApprovalRow, FloorRow, NewWork, TicketRow } from "./types.ts";

/** Tickets someone still has to do something for. */
const OPEN: TicketRow["status"][] = ["waiting", "working", "checking"];
const MAX_OPEN = 10;
/** After this many tries it was not a quick fix. */
const TRIES = 2;
/** Lines added and removed. Tests count too, so a small fix with good tests still fits. */
const MAX_LINES = 400;

// Interns come for one ticket and leave no notes, so unlike everyone else's their names come around again.
const names = ["Pip", "Dot", "Moss", "Juno", "Biscuit", "Fig", "Clover", "Nib", "Pixel", "Bean", "Tansy", "Comet", "Pebble", "Twig", "Waffle", "Sprig", "Maple", "Button", "Koi", "Pickle", "Echo", "Noodle", "Rook", "Sunny"];

/** The signal and the agents of one ticket, so cancelling it leaves the floor's other work alone. */
export interface Scope { signal: AbortSignal; sessions: Set<AgentSession> }
/** What an intern found out by the end of a turn. */
export interface TicketRun { ok: boolean; result: string; reported?: string; unchanged?: boolean; tooBig?: { why: string; goal: string } }

/** What the desk needs from the floor it stands on. */
export interface Host {
  readonly id: number; readonly repo: Repo; readonly store: Store; readonly office: Office;
  row(): FloorRow;
  folder(name: string): string;
  log(actor: string, type: string, text: string): void;
  /** Interns came or went. */
  changed(): void;
  /** Look for the next thing to do. */
  wake(): void;
  turn(who: { name: string; folder: string; ticket: TicketRow }, options: { prompt: string; instructions: string; resume?: string }, onSession: (id: string) => void, scope: Scope): Promise<TicketRun>;
  setUp(folder: string, scope: Scope): Promise<string | null>;
  check(folder: string, scope: Scope): Promise<string | null>;
  /** The reviewer's decision, with pictures if a page changed. */
  review(who: { name: string; folder: string; branch: string; ticket: TicketRow }, scope: Scope): Promise<{ approved: boolean; notes: string }>;
  canSee(): boolean;
  /** Whether the team has a goal it is working on. */
  teamBusy(): boolean;
  alone<T>(work: () => Promise<T>): Promise<T>;
  takeBack(sha: string, title: string): Promise<string>;
  request(work: NewWork): Promise<"started" | "queued">;
}

export function checkTicket(store: Store, floorId: number, kind: unknown, text: string): asserts kind is TicketRow["kind"] {
  if (kind !== "fix" && kind !== "question") throw new Error("choose a question or a quick fix");
  if (text.trim().length < 3) throw new Error(kind === "fix" ? "say what should change" : "ask something first");
  if (text.length > 2000) throw new Error(kind === "fix" ? "that is a lot for a quick fix; give it to the team as a goal" : "keep the question under 2000 letters");
  if (store.tickets(floorId).filter((t) => OPEN.includes(t.status)).length >= MAX_OPEN) throw new Error("ten tickets are open at this desk; let a few finish first");
}
export const titleOf = (t: Pick<TicketRow, "text">): string => { const line = t.text.trim().split("\n")[0]!; return line.length > 72 ? `${line.slice(0, 70).trimEnd()}…` : line; };

/**
 * The desk by the door, for small changes and questions. An intern takes one
 * ticket, starts with a clear head and leaves. A fix is tested and reviewed
 * like everything else, and goes into main by its own way, next to whatever
 * the team is building.
 */
export class QuickDesk {
  private readonly host: Host;
  /** Who has which ticket right now. */
  private readonly now = new Map<number, { name: string; kind: TicketRow["kind"]; abort: AbortController; over: Promise<void> }>();
  private closing = false;
  /** Cards being answered, so a second click cannot merge twice. */
  private readonly answering = new Set<number>();

  constructor(host: Host) { this.host = host; }

  private get store() { return this.host.store; }
  private ticket(id: number): TicketRow {
    const t = this.store.ticket(id);
    if (t.floor_id !== this.host.id) throw new Error("no such ticket on this floor");
    return t;
  }
  private branch(id: number) { return `jech/quick-${id}`; }
  private folder(id: number) { return this.host.folder(`ticket-${id}`); }

  // ---- What the owner can do ----

  add(kind: unknown, text: string, via: TicketRow["via"] = "desk"): TicketRow {
    checkTicket(this.store, this.host.id, kind, text);
    const t = this.store.addTicket(this.host.id, kind, text.trim(), via);
    this.host.log("You", kind === "fix" ? "quick fix" : "question", t.text);
    this.host.wake();
    return t;
  }
  /** Stop a ticket. Whatever was done for it is thrown away. */
  async cancel(id: number): Promise<void> {
    const t = this.ticket(id);
    if (!["waiting", "working", "checking", "ready", "too_big"].includes(t.status)) throw new Error("this ticket is over already");
    this.store.updateTicket(id, { status: "dropped", ended_at: Date.now() });
    const mine = this.now.get(id);
    mine?.abort.abort();
    await mine?.over;
    // It may have been merged in the same moment.
    if (this.ticket(id).status === "done") throw new Error("it was merged just before you cancelled; you can undo it");
    for (const a of this.cards(id)) this.store.closeApproval(a.id, "refused");
    await this.tidy(id);
    this.host.log("You", "cancelled", titleOf(t));
    this.host.wake();
  }
  /** Keep one fix back, so the owner merges it. Or let it go by itself after all. */
  setHold(id: number, hold: boolean): void {
    const t = this.ticket(id);
    if (t.kind !== "fix" || !OPEN.includes(t.status)) throw new Error("this can only be chosen while a fix is being worked on");
    this.store.updateTicket(id, { hold: hold ? 1 : 0 });
  }
  async undo(id: number): Promise<void> {
    const t = this.ticket(id);
    if (t.status !== "done" || !t.merge_sha) throw new Error("only merged fixes can be undone");
    if (t.undone) throw new Error("this was already undone");
    const sha = await this.host.takeBack(t.merge_sha, titleOf(t));
    this.store.updateTicket(id, { undone: 1 });
    this.host.log("You", "undone", `${titleOf(t)}. ${this.host.row().main_branch} is now at ${sha.slice(0, 8)}.`);
  }
  async diff(id: number): Promise<string> {
    const t = this.ticket(id);
    if (t.merge_sha) return this.host.repo.mergeDiff(t.merge_sha);
    return t.kind === "fix" ? this.host.repo.taskDiff(this.branch(id), this.host.repo.main).catch(() => "") : "";
  }
  /** The owner answers a card from this desk. */
  async answer(a: ApprovalRow, ok: boolean, text: string): Promise<string | void> {
    const t = this.ticket(a.payload.ticket);
    if (a.kind === "handover") {
      if (ok) {
        const mode = this.store.setting("goals.mode", this.host.id) as NewWork["mode"];
        const started = await this.host.request({ kind: "goal", text: text.trim() || a.payload.goal, finish: "", mode, max_hours: 0, max_tasks: 0, max_contractors: 0 });
        this.store.closeApproval(a.id, "approved", text);
        this.store.updateTicket(t.id, { status: "handed", ended_at: Date.now() });
        return started === "queued" ? "The team is busy, so this waits in line as a goal." : undefined;
      }
      this.store.closeApproval(a.id, "refused", text);
      this.store.updateTicket(t.id, { status: "dropped", ended_at: Date.now() });
      return;
    }
    if (ok) {
      if (this.answering.has(a.id)) throw new Error("this is being merged already");
      this.answering.add(a.id);
      const problem = await this.land(t.id, this.host.repo.main).catch((err) => { throw err instanceof Stopped ? new Error("this ticket was cancelled") : err; }).finally(() => this.answering.delete(a.id));
      this.store.closeApproval(a.id, problem ? "expired" : "approved");
      if (!problem) return this.finished(t.id);
      this.again(t.id, problem);
      return "The project changed in the same place meanwhile, so nothing was merged yet. An intern is fitting the two together.";
    }
    this.store.closeApproval(a.id, "refused", text);
    if (text.trim()) { this.host.log("You", "refused", `quick fix: ${text.trim()}`); this.again(t.id, `The owner says:\n${text.trim()}`); return; }
    this.store.updateTicket(t.id, { status: "dropped", ended_at: Date.now() });
    await this.tidy(t.id);
    this.host.log("You", "cancelled", titleOf(t));
  }
  private again(id: number, feedback: string): void {
    this.store.updateTicket(id, { status: "waiting", feedback, attempts: 0, hold: 1 });
    this.host.wake();
  }
  private cards(id: number): ApprovalRow[] { return this.store.pending(this.host.id).filter((a) => (a.kind === "quick" || a.kind === "handover") && a.payload.ticket === id); }

  // ---- Doing tickets ----

  /** Interns who are here, for the floor's list of people. */
  people(): Pick<AgentState, "name" | "role" | "title" | "hired">[] {
    return [...this.now.values()].map(({ name, kind }) => ({ name, role: kind === "fix" ? "builder" as const : "adviser" as const, title: "Intern", hired: "intern" as const }));
  }
  get open(): number { return this.store.tickets(this.host.id).filter((t) => OPEN.includes(t.status)).length; }

  /**
   * Give the next question and the next fix to someone, one of each at a time.
   * While the team is at work it keeps at least one place, however many tickets
   * there are.
   */
  next(): void {
    if (this.closing || this.host.row().paused || this.host.office.paused) return;
    const waiting = this.store.tickets(this.host.id).filter((t) => t.status === "waiting" && !this.now.has(t.id));
    const most = this.host.teamBusy() ? Math.max(1, this.host.office.limit - 1) : 2;
    // Whoever waited longest goes first.
    for (const kind of new Set(waiting.map((t) => t.kind))) {
      const t = waiting.find((x) => x.kind === kind);
      if (t && this.now.size < most && ![...this.now.values()].some((x) => x.kind === kind)) this.start(t);
    }
  }
  private start(t: TicketRow): void {
    const abort = new AbortController(), scope: Scope = { signal: abort.signal, sessions: new Set() };
    const here = new Set([...this.now.values()].map((x) => x.name)), taken = new Set(this.store.employees().map((e) => e.name));
    const free = names.filter((n) => !here.has(n) && !taken.has(n)), name = t.worker && free.includes(t.worker) ? t.worker : free[t.id % free.length]!;
    this.store.updateTicket(t.id, { status: "working", worker: name });
    const over = this.run(t.id, name, scope).catch(async (err) => {
      await Promise.allSettled([...scope.sessions].map((s) => s.stop(1000)));
      if (this.ticket(t.id).status === "dropped") return;
      if (err instanceof Stopped || err instanceof UsageLimit) return this.store.updateTicket(t.id, { status: "waiting" });
      const reason = err instanceof Error ? err.message : String(err);
      this.host.log("Platform", "problem", reason);
      if (t.kind === "question") this.close(t.id, name, `This could not be answered. ${reason}`);
      else this.handOver(t.id, name, `Something went wrong: ${reason.slice(0, 600)}`);
    }).finally(() => { this.now.delete(t.id); this.host.changed(); if (!this.closing) this.host.wake(); });
    this.now.set(t.id, { name, kind: t.kind, abort, over });
    this.host.changed();
  }

  private run(id: number, name: string, scope: Scope): Promise<void> { return this.ticket(id).kind === "question" ? this.answerQuestion(id, name, scope) : this.fix(id, name, scope); }

  private async answerQuestion(id: number, name: string, scope: Scope): Promise<void> {
    const folder = this.folder(id), { repo } = this.host;
    await repo.removeWorktree(folder);
    await repo.addWorktree(folder, null, repo.main);
    try {
      const t = this.ticket(id);
      const run = await this.host.turn({ name, folder, ticket: t }, { prompt: roles.questionPrompt(t.text), instructions: roles.deskInstructions(this.host.row(), name) }, () => {}, scope);
      if (scope.signal.aborted) throw new Stopped();
      this.close(id, name, run.ok && run.result.trim() ? run.result.trim().slice(0, 6000) : "I could not find an answer. Try asking it another way.");
    } finally { await repo.removeWorktree(folder).catch(() => {}); }
  }
  private close(id: number, name: string, result: string): void {
    const t = this.ticket(id);
    this.store.updateTicket(id, { status: "done", result, ended_at: Date.now() });
    this.host.log(name, "answered", result);
    this.tellChief(t, `${name}, an intern on ${this.host.row().name}, looked into "${titleOf(t)}":\n\n${result}`);
  }
  /** What the owner asked Valerie for comes back to where they asked. */
  private tellChief(t: TicketRow, text: string): void { if (t.via === "chief") this.store.say(CHIEF, text); }

  private async fix(id: number, name: string, scope: Scope): Promise<void> {
    const { host, store } = this, { repo } = host, folder = this.folder(id), get = () => this.ticket(id), most = store.setting("quick.files", host.id) as number;
    const stopped = () => { if (scope.signal.aborted || get().status === "dropped") throw new Stopped(); };
    await repo.addWorktree(folder, this.branch(id), repo.main);
    if (get().feedback) await repo.updateFrom(folder, repo.main);
    const trouble = await host.setUp(folder, scope);
    if (trouble) throw new Error(trouble);
    const instructions = roles.internInstructions(host.row(), name, most, host.canSee());
    let prompt = get().feedback ? `${roles.quickPrompt(get().text)}\n\n${roles.fixPrompt(get().feedback!)}` : get().session_id ? roles.resumePrompt : roles.quickPrompt(get().text);

    const attempt = async (): Promise<string | null | "over"> => {
      store.updateTicket(id, { status: "working" });
      const turn = (say: string) => host.turn({ name, folder, ticket: get() }, { prompt: say, instructions, resume: get().session_id ?? undefined }, (session_id) => store.updateTicket(id, { session_id }), scope);
      let run = await turn(prompt);
      if (run.ok && run.reported === undefined && !run.tooBig) run = await turn(roles.nudgePrompt);
      stopped();
      if (run.tooBig) { this.handOver(id, name, run.tooBig.why, run.tooBig.goal); return "over"; }
      if (run.reported === undefined) return `You did not report the fix as done. ${run.result}`.trim();
      store.updateTicket(id, { status: "checking", result: run.reported });
      const commit = await repo.commitAll(folder, `Quick fix: ${titleOf(get())}\n\n${run.reported}`);
      if (commit.unresolved.length) return `These files still have merge conflict markers: ${commit.unresolved.join(", ")}`;
      const { files, lines } = await repo.size(this.branch(id), repo.main);
      if (!files.length) {
        if (!run.unchanged) return "Nothing was changed. If nothing has to change, call report_done again with nothing_to_change set to true, and say in the summary what you checked.";
        store.updateTicket(id, { status: "done", merge_sha: "", ended_at: Date.now() });
        host.log(name, "answered", `Nothing had to change. ${run.reported}`);
        this.tellChief(get(), `${name} looked at "${titleOf(get())}" on ${host.row().name}. Nothing had to change. ${run.reported}`);
        return "over";
      }
      if (files.length > most || lines > MAX_LINES) {
        this.handOver(id, name, `It grew to ${files.length} file${files.length === 1 ? "" : "s"} and ${lines} changed lines, which is more than a quick fix.`, `${get().text}\n\nAn intern started on this and found: ${run.reported}`);
        return "over";
      }
      const failure = await host.check(folder, scope);
      if (failure) return failure;
      const review = await host.review({ name, folder, branch: this.branch(id), ticket: get() }, scope);
      stopped();
      if (!review.approved) return `${host.row().crew.reviewer} asks for changes:\n${review.notes}`;
      if (!this.goesByItself(id)) { await this.waitForOwner(id, name); return "over"; }
      try { return await this.land(id, repo.main, scope); }
      catch (err) {
        if (err instanceof Stopped || err instanceof UsageLimit) throw err;
        // Usually unsaved changes in the owner's own copy. The fix is good, so keep it for them.
        await this.waitForOwner(id, name, err instanceof Error ? err.message : String(err));
        return "over";
      }
    };
    for (;;) {
      const problem = await attempt();
      if (problem === "over") return;
      if (problem === null) return this.finished(id);
      stopped();
      const attempts = get().attempts + 1;
      host.log("Platform", "sent back", problem);
      store.updateTicket(id, { attempts, feedback: problem });
      if (attempts >= TRIES) return this.handOver(id, name, `It did not work out after ${attempts} tries. The last problem was:\n${problem.slice(0, 1500)}`);
      prompt = roles.fixPrompt(problem);
    }
  }
  /** Only work that something automatic has checked goes into main without the owner. */
  private goesByItself(id: number): boolean {
    const row = this.host.row(), checked = row.checks === "sources" || row.checks === "tests" && !!row.test_command;
    return checked && !this.ticket(id).hold && this.store.setting("quick.merge", this.host.id) === "auto";
  }
  private async waitForOwner(id: number, name: string, trouble = ""): Promise<void> {
    const { repo } = this.host, t = this.ticket(id), { files, lines } = await repo.size(this.branch(id), repo.main);
    if (t.status === "dropped") throw new Stopped();
    this.store.updateTicket(id, { status: "ready" });
    await repo.removeWorktree(this.folder(id));
    this.store.addApproval({ floor_id: this.host.id, kind: "quick", actor: name, payload: { ticket: id, text: t.text, summary: t.result, files, lines, trouble } });
    this.host.log(name, "ready", `A quick fix is ready to merge: ${titleOf(t)}`);
  }

  /** Put a checked fix into main. Returns what has to be sorted out first, or null when it is in. */
  private land(id: number, main: string, scope?: Scope): Promise<string | null> {
    const { host } = this, { repo } = host, folder = this.folder(id), own: Scope = scope ?? { signal: new AbortController().signal, sessions: new Set() };
    return host.alone(async () => {
      if (own.signal.aborted || this.ticket(id).status === "dropped") throw new Stopped();
      const fresh = !scope;
      await repo.addWorktree(folder, this.branch(id), main);
      const update = await repo.updateFrom(folder, main), newest = "The project changed while you worked. Its newest version is merged into your folder.";
      if (update.conflicts.length) return `${newest} These files have conflict markers, because both sides changed the same lines: ${update.conflicts.join(", ")}. Resolve every marker so that both sides' intent is kept.`;
      if (update.changed) {
        if (fresh) { const trouble = await host.setUp(folder, own); if (trouble) return trouble; }
        const failure = await host.check(folder, own);
        if (failure) return `${newest} The two fit together, but the checks fail:\n${failure}`;
      }
      // The last moment to cancel.
      if (own.signal.aborted || this.ticket(id).status === "dropped") throw new Stopped();
      const t = this.ticket(id);
      const sha = await repo.mergeToMain(`Quick fix: ${titleOf(t)}\n\n${t.result.slice(0, 1500)}\n\nBuilt by JECH Enterprise.`, host.folder("main-quick"), this.branch(id));
      this.store.updateTicket(id, { status: "done", merge_sha: sha, ended_at: Date.now(), feedback: null });
      return null;
    });
  }
  private async finished(id: number): Promise<void> {
    const t = this.ticket(id), row = this.host.row();
    this.host.log(t.worker, "fixed", `${titleOf(t)}. ${t.result} ${row.main_branch} is now at ${t.merge_sha!.slice(0, 8)}.`);
    this.tellChief(t, `"${titleOf(t)}" on ${row.name} is done. ${t.result}`);
    await this.tidy(id);
  }
  private handOver(id: number, name: string, why: string, goal = ""): void {
    const t = this.ticket(id);
    if (t.status === "dropped") throw new Stopped();
    this.store.updateTicket(id, { status: "too_big", result: why });
    this.store.addApproval({ floor_id: this.host.id, kind: "handover", actor: name, payload: { ticket: id, text: t.text, why, goal: (goal.trim() || t.text).slice(0, 4000) } });
    this.host.log(name, "too big", `${titleOf(t)}: ${why}`);
    void this.tidy(id);
  }
  /** A leftover folder must never stop the work itself. */
  private async tidy(id: number): Promise<void> {
    await this.host.repo.removeWorktree(this.folder(id), this.branch(id)).catch((err) => this.host.log("Platform", "note", `Could not tidy up: ${err.message}`));
  }

  // ---- Starting and stopping ----

  /** Pick up what was in progress when the app closed. */
  recover(): void {
    for (const t of this.store.tickets(this.host.id)) if (t.status === "working" || t.status === "checking") this.store.updateTicket(t.id, { status: "waiting" });
  }
  async stop(): Promise<void> {
    this.closing = true;
    for (const x of this.now.values()) x.abort.abort();
    await Promise.allSettled([...this.now.values()].map((x) => x.over));
  }
}
