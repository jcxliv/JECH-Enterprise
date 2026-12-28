import type { AgentEvent } from "../agents/engine.ts";
import type { Store } from "./store.ts";
import type { UsageState } from "./types.ts";

/** Work was stopped by the owner or because the app is closing. */
export class Stopped extends Error {}

interface Waiting { order: number; urgency: number; seq: number; go: () => void }

/**
 * What the whole building shares: how many people may work at once, and the
 * owner's Claude plan. Floors higher in the owner's order go first. Within a
 * floor, finishing work goes before starting more.
 */
export class Office {
  usage: UsageState = { status: "unknown" };
  private readonly store: Store;
  private readonly floors = new Map<number, { wake(): void; say(type: string, text: string): void }>();
  private readonly waiting: Waiting[] = [];
  private readonly usageWaiters = new Set<() => void>();
  private working = 0;
  private claims = 0;
  private seq = 0;
  private timer?: NodeJS.Timeout;
  private waking = false;
  private closed = false;

  constructor(store: Store) { this.store = store; }

  join(id: number, floor: { wake(): void; say(type: string, text: string): void }): void { this.floors.set(id, floor); }
  leave(id: number): void { this.floors.delete(id); this.wakeFloors(); }
  close(): void { this.closed = true; clearTimeout(this.timer); }

  get limit(): number { return this.store.setting("people.atOnce") as number; }
  get busy(): number { return this.working; }
  get inLine(): number { return this.waiting.length; }
  /** Whether someone could start right now without jumping the line. */
  get hasRoom(): boolean { return this.working + this.claims < this.limit && !this.waiting.length; }
  /** Keep a place for a task whose folder is still being prepared. Call the result to stop keeping it. */
  claim(): () => void {
    this.claims++;
    let held = true;
    return () => { if (held) { held = false; this.claims--; } };
  }

  /** Wait for a turn. Call the result to give it back. */
  enter(order: number, urgency: number, signal: AbortSignal, onWait?: () => void): Promise<() => void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new Stopped());
      const start = () => {
        signal.removeEventListener("abort", stop);
        this.working++;
        let given = false;
        resolve(() => { if (given) return; given = true; this.working--; this.next(); });
      };
      const entry: Waiting = { order, urgency, seq: ++this.seq, go: start };
      const stop = () => { const i = this.waiting.indexOf(entry); if (i >= 0) this.waiting.splice(i, 1); reject(new Stopped()); };
      if (this.working < this.limit && !this.waiting.length) return start();
      signal.addEventListener("abort", stop, { once: true });
      this.waiting.push(entry);
      this.waiting.sort((a, b) => a.order - b.order || a.urgency - b.urgency || a.seq - b.seq);
      onWait?.();
    });
  }
  /** Fill free places, for example after someone finishes or the owner raises the limit. */
  next(): void {
    while (this.waiting.length && this.working < this.limit) this.waiting.shift()!.go();
    if (this.hasRoom) this.wakeFloors();
    this.store.onChange();
  }
  private wakeFloors(): void {
    if (this.waking || this.closed) return;
    this.waking = true;
    // Later, so whoever is finishing can tidy up first.
    setImmediate(() => {
      this.waking = false;
      if (this.closed) return;
      const order = new Map(this.store.openFloors().map((f, i) => [f.id, i]));
      for (const [, floor] of [...this.floors].sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99))) floor.wake();
    });
  }

  // ---- People who work on several floors ----

  private readonly occupied = new Map<string, number>();
  private readonly lines = new Map<string, Promise<unknown>>();
  /** A maker is on one floor at a time. */
  isElsewhere(name: string, floorId: number): boolean { return this.occupied.has(name) && this.occupied.get(name) !== floorId; }
  occupy(name: string, floorId: number): () => void {
    this.occupied.set(name, floorId);
    // Another floor may be waiting for them.
    return () => { this.occupied.delete(name); this.wakeFloors(); };
  }
  /** An adviser finishes with one floor before starting on the next. */
  alone<T>(name: string, work: () => Promise<T>): Promise<T> {
    const mine = (this.lines.get(name) ?? Promise.resolve()).then(work), quiet = mine.catch(() => {}).then(() => { if (this.lines.get(name) === quiet) this.lines.delete(name); });
    this.lines.set(name, quiet);
    return mine;
  }

  // ---- The owner's Claude plan ----

  get paused(): boolean { return (this.usage.pausedUntil ?? 0) > Date.now(); }

  /** Track plan usage. Returns true if the plan refused the request. */
  note(e: Extract<AgentEvent, { type: "usage_limit" }>): boolean {
    const percent = e.usedPercent === undefined ? undefined : Math.round(e.usedPercent <= 1 ? e.usedPercent * 100 : e.usedPercent);
    this.usage = { ...this.usage, status: e.status, window: e.window, usedPercent: percent, resetsAt: e.resetsAt };
    const refused = e.status === "rejected";
    if ((refused || (percent ?? 0) >= (this.store.setting("usage.pauseAt") as number)) && !this.usage.pausedUntil) {
      const until = e.resetsAt ? e.resetsAt * 1000 + 60_000 : Date.now() + 30 * 60_000;
      this.usage.pausedUntil = until;
      this.tell("usage", `Your Claude plan is ${refused ? "at its limit" : `${percent}% used`}. New work waits until ${new Date(until).toLocaleTimeString()}.`);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.tell("usage", "The usage window reset. Resuming.");
        this.resume({ status: "unknown" });
      }, Math.min(Math.max(until - Date.now(), 0), 2 ** 31 - 1));
      this.timer.unref();
    }
    this.store.onChange();
    return refused;
  }
  /** Carry on, because the plan reset or the owner says so. */
  resume(usage: UsageState = { ...this.usage, pausedUntil: undefined }): void {
    this.usage = usage;
    for (const go of [...this.usageWaiters]) go();
    this.wakeFloors();
  }
  untilUsageReturns(signal: AbortSignal): Promise<void> {
    if (!this.paused) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const end = () => { this.usageWaiters.delete(go); signal.removeEventListener("abort", stop); };
      const go = () => { end(); resolve(); };
      const stop = () => { end(); reject(new Stopped()); };
      this.usageWaiters.add(go);
      signal.addEventListener("abort", stop, { once: true });
    });
  }
  private tell(type: string, text: string): void { for (const f of this.floors.values()) f.say(type, text); }
}
