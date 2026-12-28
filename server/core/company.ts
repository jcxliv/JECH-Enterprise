import { people } from "../game/progress.ts";
import type { Floor } from "./floor.ts";
import { checkJob, checkName, MAX_STAFF, presets } from "./staff.ts";
import type { Store } from "./store.ts";
import type { Employee, FloorRow, Runs, StaffView } from "./types.ts";

/** What the owner can do about people. Employees belong to the company and are assigned to floors. */
export class Company {
  private readonly store: Store;
  constructor(store: Store) { this.store = store; }

  /** `floor` is the one that is open now. New people start there. */
  hire(row: FloorRow, input: Record<string, unknown>): Employee {
    const preset = input.preset ? presets.find((p) => p.id === input.preset) : undefined;
    if (input.preset && !preset) throw new Error("there is no such specialist");
    const name = checkName(input.name, this.store.employees().map((e) => e.name));
    const { title, brief } = checkJob({ title: input.title || preset?.title, brief: input.brief || preset?.brief });
    const access = preset?.access ?? input.access;
    if (access !== "maker" && access !== "adviser") throw new Error("choose whether they may change files or only advise");
    this.assertRoom(row.id);
    const e = this.store.addEmployee({ name, title, brief, access, runs: access === "adviser" ? this.runs(input.runs ?? preset?.runs) : "asked", kind: "full", status: "active", preset: preset?.id ?? null }, row.id);
    this.store.log(row.id, "You", "hired", `${name}, ${title}.`);
    return e;
  }
  edit(e: Employee, input: Record<string, unknown>): void {
    this.assertEmployed(e);
    const { title, brief } = checkJob({ title: input.title ?? e.title, brief: input.brief ?? e.brief });
    this.store.updateEmployee(e.id, { title, brief, ...(e.access === "adviser" && input.runs !== undefined ? { runs: this.runs(input.runs) } : {}) });
  }
  rest(e: Employee, resting: boolean): void {
    this.assertEmployed(e);
    this.store.updateEmployee(e.id, { status: resting ? "resting" : "active" });
  }
  letGo(e: Employee, row: FloorRow): void {
    this.assertEmployed(e);
    this.store.updateEmployee(e.id, { status: "left", left_at: Date.now() });
    this.store.log(row.id, "You", "let go", `${e.name}, ${e.title}. Their past work stays in the history.`);
  }
  /** Give a contractor a permanent job, during their contract or after it. */
  keep(e: Employee, row: FloorRow): void {
    if (e.kind !== "contract" || e.status === "proposed") throw new Error("only a contractor can be offered a full-time job");
    this.assertRoom(row.id);
    this.store.updateEmployee(e.id, { kind: "full", status: "active", left_at: null });
    this.store.assign(e.id, row.id, true);
    this.store.log(row.id, "You", "hired", `${e.name}, ${e.title}, full-time after their contract.`);
  }
  assign(e: Employee, floorId: number, on: boolean): void {
    this.assertEmployed(e);
    const floor = this.store.floor(floorId);
    if (on && !this.store.floorsOf(e.id).includes(floorId)) this.assertRoom(floorId);
    this.store.assign(e.id, floorId, on);
    this.store.log(floorId, "You", on ? "assigned" : "moved", `${e.name}, ${e.title}, ${on ? "to" : "off"} ${floor.name}.`);
  }
  setNotes(e: Employee, floorId: number, notes: string): void {
    if (notes.length > 4000) throw new Error("keep notes under 4000 letters");
    this.store.setNotes(e.id, floorId, notes.trim());
  }

  /** Everyone employed. With a floor, also its contractors, past ones included so they can be offered a job. */
  view(row: FloorRow | null, open: Iterable<Floor> = []): StaffView[] {
    const xp = people(this.store), floors = [...open];
    const here = new Set(row ? this.store.goals(row.id).map((g) => g.id) : []);
    return this.store.employees()
      .filter((e) => e.kind === "full" ? e.status !== "left" : e.status !== "proposed" && e.goal_id !== null && here.has(e.goal_id))
      .map((e) => ({ ...e, floors: this.store.floorsOf(e.id), working: floors.some((f) => f.isWorking(e.name)), notes: row ? this.store.notes(e.id, row.id) : "", ...xp[e.name]! }));
  }

  private runs(v: unknown): Runs {
    if (v === undefined || v === "asked") return "asked";
    if (v !== "milestone" && v !== "finish") throw new Error("choose when they should be called");
    return v;
  }
  private assertEmployed(e: Employee): void {
    if (e.kind !== "full" || e.status === "left") throw new Error(`${e.name} is not an employee`);
  }
  private assertRoom(floorId: number): void {
    if (this.store.staff(floorId).filter((e) => e.kind === "full").length >= MAX_STAFF) throw new Error(`this floor has desks for ${MAX_STAFF} specialists; move someone first`);
  }
}
