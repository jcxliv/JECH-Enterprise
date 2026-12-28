import type { AgentEngine, AgentEvent, AgentSession, AgentStart } from "../agents/engine.ts";
import type { PlatformMcp } from "../mcp/server.ts";
import { Stopped, type Office } from "./office.ts";

/** The owner's Claude plan refused to go on. */
export class UsageLimit extends Error {}

/** What every caller of a platform tool has, whoever they are. */
export interface Running {
  /** Above zero while they wait for a person or a colleague. */
  waiting: number;
  /** Wait for something without taking up a place in the building. */
  away<T>(work: () => Promise<T>): Promise<T>;
}
/** How soon someone gets a turn. Lower goes first. */
export const URGENCY = { returning: 0, answering: 1, reviewing: 2, advising: 3, building: 4, planning: 5 } as const;

export interface RunOptions<C extends Running> {
  engine: AgentEngine; mcp: PlatformMcp<any>; office: Office; signal: AbortSignal;
  order: number; urgency: number;
  start: Omit<AgentStart, "prompt" | "resume" | "platform">; prompt: string; resume?: string; restartPrompt: string;
  /** A fresh caller for each start, so tools know who is asking. */
  caller: (base: Running) => C;
  reported: (c: C) => boolean;
  allowedTools: (c: C) => string[];
  quietMs: number; restarts: number;
  onSession(id: string): void;
  onEvent(e: AgentEvent, c: C): void;
  onWait(): void; onStart(): void;
  onTrouble(text: string): void;
  /** Claude could not be reached. Called before each wait. */
  onOffline(tries: number, waitMs: number): void;
  /** How often to try again without a connection, and how long to wait first. */
  offlineTries: number; offlineWaitMs: number;
  sessions: Set<AgentSession>;
}

/** Run one turn of an agent, in line with everyone else. Restarts it if it goes silent or stops. */
export async function runTurn<C extends Running>(o: RunOptions<C>): Promise<{ result: string; ok: boolean; caller: C }> {
  let { prompt, resume } = o, offline = 0;
  for (let restarts = 0; ; restarts++) {
    const over = new AbortController(), signal = AbortSignal.any([o.signal, over.signal]);
    let release: (() => void) | null = await o.office.enter(o.order, o.urgency, o.signal, o.onWait);
    o.onStart();
    const base: Running = {
      waiting: 0,
      async away(work) {
        if (++caller.waiting === 1) { release?.(); release = null; }
        try { return await work(); }
        finally { if (--caller.waiting === 0 && !over.signal.aborted) release = await o.office.enter(o.order, URGENCY.returning, signal); }
      },
    };
    const caller = o.caller(base);
    // The caller is a copy, so its own counter is the one that matters.
    caller.away = base.away;
    const token = o.mcp.register(caller);
    let session: AgentSession | undefined;
    let end: End;
    try {
      session = o.engine.start({ ...o.start, prompt, resume, allowedTools: o.allowedTools(caller), platform: { url: o.mcp.url, token } });
      o.sessions.add(session);
      o.onSession(session.sessionId);
      end = await watch(session, caller, o);
    } finally {
      over.abort();
      if (session) { o.sessions.delete(session); await session.stop(); }
      o.mcp.revoke(token);
      release?.(); release = null;
    }
    if (o.signal.aborted) throw new Stopped();
    if (end.kind === "limit") throw new UsageLimit();
    const lost = end.kind === "done" ? !end.ok && noConnection.test(end.result) : end.kind === "exit" && noConnection.test(end.detail);
    if (lost && !o.reported(caller) && offline < o.offlineTries) {
      // Not their fault, so it is neither a failed try nor a restart.
      const wait = Math.min(o.offlineWaitMs * 2 ** offline, 10 * 60_000);
      o.onOffline(++offline, wait);
      await sleep(wait, o.signal);
      restarts--;
      if (end.kind === "done" || end.kind === "exit" && end.started) { resume = session!.sessionId; prompt = o.restartPrompt; }
      continue;
    }
    if (end.kind === "done") return { result: end.result, ok: end.ok, caller };
    // Whatever they reported before they stopped still counts.
    if (o.reported(caller)) return { result: "", ok: true, caller };
    o.onTrouble(end.kind === "stuck" ? "Went silent, so the platform restarted it." : `Stopped unexpectedly. ${end.detail}`);
    if (restarts >= o.restarts) return { result: end.detail || "The agent kept stopping.", ok: false, caller };
    if (end.started) { resume = session!.sessionId; prompt = o.restartPrompt; }
  }
}

/** How Claude Code words a lost connection or an outage on the other side. */
const noConnection = /API Error[^\n]{0,80}(connection|connect|5\d\d|overloaded|timed? ?out|network|socket|fetch)|connection error|unable to connect|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ETIMEDOUT|fetch failed|temporarily unavailable/i;
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(new Stopped()); }, timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
  if (signal.aborted) return stop();
  signal.addEventListener("abort", stop, { once: true });
});

type End = { kind: "done"; ok: boolean; result: string } | { kind: "limit" } | { kind: "stuck" | "exit"; detail: string; started: boolean };

function watch<C extends Running>(session: AgentSession, c: C, o: RunOptions<C>): Promise<End> {
  return new Promise((resolve) => {
    let started = false, limited = false, last = Date.now();
    const timer = setInterval(() => {
      if (c.waiting) last = Date.now();
      else if (Date.now() - last > o.quietMs) end({ kind: "stuck", detail: "", started });
    }, Math.min(o.quietMs / 2, 10_000));
    const abort = () => end({ kind: "exit", detail: "", started });
    const end = (v: End) => { clearInterval(timer); off(); o.signal.removeEventListener("abort", abort); resolve(v); };
    o.signal.addEventListener("abort", abort, { once: true });
    const off = session.onEvent((e) => {
      last = Date.now();
      if (e.type === "ready") started = true;
      else if (e.type === "usage_limit") limited = o.office.note(e) || limited;
      else if (e.type === "turn_done") end(limited && !e.ok ? { kind: "limit" } : { kind: "done", ok: e.ok, result: e.result });
      else if (e.type === "exit") end(limited ? { kind: "limit" } : { kind: "exit", detail: e.stderr.trim().slice(-500), started });
      else o.onEvent(e, c);
    });
  });
}
