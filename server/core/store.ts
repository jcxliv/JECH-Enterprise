import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CREWS, everyone, newCrew, type Crew } from "./names.ts";
import { checkValue, settingFor, type Value } from "./settings.ts";
import { assertTransition } from "./tasks.ts";
import type { Advice, ApprovalKind, ApprovalRow, DeskRow, Employee, EventRow, FloorRow, GoalRow, LessonRow, MissionRow, Mode, NewWork, Offer, PlannedTask, QueuedRow, TaskRow, TaskStatus, TicketRow } from "./types.ts";

const schema = `
CREATE TABLE IF NOT EXISTS floors (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, repo TEXT NOT NULL, main_branch TEXT NOT NULL,
  test_command TEXT NOT NULL, setup_command TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT 'sonnet',
  paused INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL REFERENCES floors(id), text TEXT NOT NULL,
  status TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', manager_session TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, goal_id INTEGER NOT NULL REFERENCES goals(id), key TEXT NOT NULL,
  title TEXT NOT NULL, description TEXT NOT NULL, done_when TEXT NOT NULL, status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, worker TEXT, session_id TEXT, feedback TEXT, summary TEXT,
  test_changes TEXT NOT NULL DEFAULT '', deps TEXT NOT NULL, UNIQUE (goal_id, key));
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL, goal_id INTEGER, task_id INTEGER, kind TEXT NOT NULL,
  actor TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  answer TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL, task_id INTEGER, ts INTEGER NOT NULL,
  actor TEXT NOT NULL, type TEXT NOT NULL, text TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_by_floor ON events (floor_id, id);
`;

// Each step upgrades a database made by an earlier version.
const upgrades: ((db: DatabaseSync) => void)[] = [
  (db) => {
    db.exec(`
      ALTER TABLE floors ADD COLUMN start_command TEXT NOT NULL DEFAULT '';
      ALTER TABLE goals ADD COLUMN mode TEXT NOT NULL DEFAULT 'milestone';
      ALTER TABLE goals ADD COLUMN mission_id INTEGER REFERENCES missions(id);
      ALTER TABLE goals ADD COLUMN merge_sha TEXT;
      ALTER TABLE goals ADD COLUMN merged_at INTEGER;
      ALTER TABLE goals ADD COLUMN undone INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE tasks ADD COLUMN done_at INTEGER;
      CREATE TABLE missions (
        id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL REFERENCES floors(id), text TEXT NOT NULL, finish TEXT NOT NULL,
        mode TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'running', max_hours REAL NOT NULL, max_tasks INTEGER NOT NULL,
        created_at INTEGER NOT NULL, ended_at INTEGER, report TEXT NOT NULL DEFAULT '');
    `);
    // The first version only logged where main ended up, so recover it from there.
    db.exec("UPDATE tasks SET done_at = (SELECT max(ts) FROM events WHERE task_id = tasks.id AND type = 'finished') WHERE status = 'done'");
    for (const { id: floor } of db.prepare("SELECT id FROM floors").all() as { id: number }[]) {
      const goals = db.prepare("SELECT id FROM goals WHERE floor_id = ? AND status = 'complete' ORDER BY id").all(floor) as { id: number }[];
      const merges = db.prepare("SELECT ts, text FROM events WHERE floor_id = ? AND type = 'merged' ORDER BY id").all(floor) as { ts: number; text: string }[];
      if (goals.length !== merges.length) continue;
      goals.forEach((g, i) => {
        const sha = / is now at ([0-9a-f]{8})\.$/.exec(merges[i]!.text)?.[1] ?? null;
        db.prepare("UPDATE goals SET merge_sha = ?, merged_at = ? WHERE id = ?").run(sha, merges[i]!.ts, g.id);
      });
    }
  },
  // Reopening a project used to start an empty floor. Bring each project's history back together on one.
  (db) => {
    const repos = db.prepare("SELECT repo FROM floors GROUP BY repo HAVING count(*) > 1").all() as { repo: string }[];
    for (const { repo } of repos) {
      const [keep, ...others] = db.prepare("SELECT id FROM floors WHERE repo = ? ORDER BY archived, id DESC").all(repo) as { id: number }[];
      for (const { id } of others) {
        for (const table of ["goals", "missions", "approvals", "events"]) db.prepare(`UPDATE ${table} SET floor_id = ? WHERE floor_id = ?`).run(keep!.id, id);
        db.prepare("DELETE FROM floors WHERE id = ?").run(id);
      }
    }
  },
  // Hired people belong to the company and are assigned to floors.
  (db) => db.exec(`
    ALTER TABLE floors ADD COLUMN brief TEXT NOT NULL DEFAULT '';
    ALTER TABLE missions ADD COLUMN max_contractors INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE tasks ADD COLUMN assignee TEXT;
    ALTER TABLE tasks ADD COLUMN check_with TEXT NOT NULL DEFAULT '[]';
    CREATE TABLE employees (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, title TEXT NOT NULL, brief TEXT NOT NULL,
      access TEXT NOT NULL, runs TEXT NOT NULL DEFAULT 'asked', kind TEXT NOT NULL, status TEXT NOT NULL, preset TEXT,
      why TEXT NOT NULL DEFAULT '', goal_id INTEGER, created_at INTEGER NOT NULL, left_at INTEGER);
    CREATE TABLE employee_floors (
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, floor_id INTEGER NOT NULL REFERENCES floors(id) ON DELETE CASCADE,
      assigned INTEGER NOT NULL DEFAULT 1, notes TEXT NOT NULL DEFAULT '', PRIMARY KEY (employee_id, floor_id));
    CREATE TABLE advice (
      id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL, goal_id INTEGER, mission_id INTEGER, task_id INTEGER, employee_id INTEGER NOT NULL,
      "trigger" TEXT NOT NULL, question TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'running', summary TEXT NOT NULL DEFAULT '',
      findings TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL);
  `),
  // The building: several floors open at once, each with its own core team.
  (db) => {
    db.exec(`
      ALTER TABLE floors ADD COLUMN crew TEXT NOT NULL DEFAULT '';
      ALTER TABLE floors ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE settings (floor_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (floor_id, key));
      CREATE TABLE queue (
        id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL REFERENCES floors(id), kind TEXT NOT NULL, text TEXT NOT NULL, finish TEXT NOT NULL,
        mode TEXT NOT NULL, max_hours REAL NOT NULL, max_tasks INTEGER NOT NULL, max_contractors INTEGER NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE desk (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL, offers TEXT NOT NULL DEFAULT '[]');
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    // Until now every floor had the same four people. The floor used last keeps them, and history elsewhere follows the new names.
    const floors = db.prepare("SELECT id FROM floors ORDER BY archived, (SELECT max(ts) FROM events WHERE floor_id = floors.id) DESC, id DESC").all() as { id: number }[];
    const taken = (db.prepare("SELECT name FROM employees").all() as { name: string }[]).map((e) => e.name);
    floors.forEach(({ id }, i) => {
      const crew = i === 0 ? CREWS[0]! : newCrew(taken);
      taken.push(...everyone(crew));
      db.prepare("UPDATE floors SET crew = ?, position = ? WHERE id = ?").run(JSON.stringify(crew), i + 1, id);
      if (i === 0) return;
      const names = everyone(CREWS[0]!), now = everyone(crew), rename = (sql: string) => {
        const cases = names.map(() => "WHEN ? THEN ?").join(" "), pairs = names.flatMap((n, k) => [n, now[k]!]);
        return db.prepare(sql.replaceAll("$CASE", cases).replaceAll("$IN", names.map(() => "?").join(","))).run(...pairs, ...names, id);
      };
      rename("UPDATE tasks SET worker = CASE worker $CASE END WHERE worker IN ($IN) AND goal_id IN (SELECT id FROM goals WHERE floor_id = ?)");
      rename("UPDATE events SET actor = CASE actor $CASE END WHERE actor IN ($IN) AND floor_id = ?");
      rename("UPDATE approvals SET actor = CASE actor $CASE END WHERE actor IN ($IN) AND floor_id = ?");
    });
  },
  // Kinds of floors, departments, and work that starts later.
  (db) => db.exec(`
    ALTER TABLE floors ADD COLUMN kind TEXT NOT NULL DEFAULT 'software';
    ALTER TABLE floors ADD COLUMN kind_note TEXT NOT NULL DEFAULT '';
    ALTER TABLE floors ADD COLUMN checks TEXT NOT NULL DEFAULT 'tests';
    ALTER TABLE floors ADD COLUMN work_branch TEXT NOT NULL DEFAULT 'jech/work';
    ALTER TABLE floors ADD COLUMN wants_tests INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE queue ADD COLUMN start_at INTEGER;
    ALTER TABLE missions ADD COLUMN waited_ms INTEGER NOT NULL DEFAULT 0;
  `),
  // Small changes and questions, and what a floor learned.
  (db) => db.exec(`
    CREATE TABLE tickets (
      id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL REFERENCES floors(id), kind TEXT NOT NULL, text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'waiting', worker TEXT NOT NULL DEFAULT '', session_id TEXT, attempts INTEGER NOT NULL DEFAULT 0,
      feedback TEXT, result TEXT NOT NULL DEFAULT '', hold INTEGER NOT NULL DEFAULT 0, via TEXT NOT NULL DEFAULT 'desk',
      merge_sha TEXT, undone INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, ended_at INTEGER);
    CREATE INDEX tickets_by_floor ON tickets (floor_id, id);
    CREATE TABLE lessons (
      id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL REFERENCES floors(id), kind TEXT NOT NULL, text TEXT NOT NULL, why TEXT NOT NULL,
      "by" TEXT NOT NULL, ref INTEGER, before TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'suggested', created_at INTEGER NOT NULL, decided_at INTEGER);
    -- Trouble from before there were lessons is old news.
    INSERT OR IGNORE INTO meta (key, value) SELECT 'lessons.seen.' || floor_id, max(id) FROM events GROUP BY floor_id;
  `),
];

type TaskPatch = Partial<Pick<TaskRow, "assignee" | "attempts" | "worker" | "session_id" | "feedback" | "summary" | "test_changes">>;

export class Store {
  private readonly db: DatabaseSync;
  /** Called after any write, so the UI can refresh. */
  onChange: () => void = () => {};

  constructor(file: string) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.db.exec(schema);
    const version = (this.db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
    for (let v = version; v < upgrades.length; v++) {
      this.db.exec("BEGIN");
      try { upgrades[v]!(this.db); this.db.exec(`PRAGMA user_version = ${v + 1}; COMMIT`); }
      catch (err) { this.db.exec("ROLLBACK"); throw err; }
    }
  }
  close(): void { this.db.close(); }

  private all<T>(sql: string, ...args: any[]): T[] { return this.db.prepare(sql).all(...args) as T[]; }
  private one<T>(sql: string, ...args: any[]): T | undefined { return this.db.prepare(sql).get(...args) as T | undefined; }
  /** Goes up with every change except log lines, so work based on history can be reused until then. */
  revision = 0;
  private write(sql: string, ...args: any[]): number { this.revision++; return this.run(sql, ...args); }
  private run(sql: string, ...args: any[]): number {
    const id = Number(this.db.prepare(sql).run(...args).lastInsertRowid);
    this.onChange();
    return id;
  }
  private patch(table: string, id: number, fields: Record<string, unknown>): void {
    const keys = Object.keys(fields);
    if (keys.length) this.write(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, ...Object.values(fields), id);
  }

  // Floors
  addFloor(f: Pick<FloorRow, "name" | "repo" | "main_branch" | "test_command" | "setup_command" | "model"> & Partial<Pick<FloorRow, "kind" | "kind_note" | "checks" | "wants_tests" | "start_command">>): FloorRow {
    const taken = [...this.floors().flatMap((x) => everyone(x.crew)), ...this.employees().map((e) => e.name)];
    const id = this.write("INSERT INTO floors (name, repo, main_branch, test_command, setup_command, model, crew, position) VALUES (?,?,?,?,?,?,?,(SELECT coalesce(max(position), 0) + 1 FROM floors))",
      f.name, f.repo, f.main_branch, f.test_command, f.setup_command, f.model, JSON.stringify(newCrew(taken)));
    // The first floor of a project keeps the simple name; departments that join later get their own branch.
    const work_branch = this.projectFloors(f.repo).some((x) => x.id !== id) ? `jech/work-${id}` : "jech/work";
    this.patch("floors", id, { work_branch, kind: f.kind ?? "software", kind_note: f.kind_note ?? "", checks: f.checks ?? "tests", wants_tests: f.wants_tests ?? 0, start_command: f.start_command ?? "" });
    return this.floor(id);
  }
  floor(id: number): FloorRow {
    const row = this.one<any>("SELECT * FROM floors WHERE id = ?", id);
    if (!row) throw new Error("no such floor");
    return this.toFloor(row);
  }
  private toFloor = (r: any): FloorRow => ({ ...r, crew: JSON.parse(r.crew) as Crew });
  floors(): FloorRow[] { return this.all<any>("SELECT * FROM floors ORDER BY position, id").map(this.toFloor); }
  /** Floors that are open, in the owner's order. */
  openFloors(): FloorRow[] { return this.floors().filter((f) => !f.archived); }
  /** Every floor of one project: its first floor and its departments. */
  projectFloors(repo: string): FloorRow[] { return this.floors().filter((f) => f.repo === repo).sort((a, b) => a.id - b.id); }
  /** Put open floors in this order. */
  orderFloors(ids: number[]): void {
    const rest = this.floors().map((f) => f.id).filter((id) => !ids.includes(id));
    [...ids, ...rest].forEach((id, i) => this.patch("floors", id, { position: i + 1 }));
  }
  /** Floors the owner left, most recently used first. */
  pastFloors(): FloorRow[] {
    return this.all<any>("SELECT * FROM floors WHERE archived = 1 ORDER BY (SELECT max(ts) FROM events WHERE floor_id = floors.id) DESC, id DESC").map(this.toFloor);
  }
/** What the owner chose, for this floor or else for the company. */
  setting(key: string, floorId = 0): Value {
    const s = settingFor(key), get = (id: number) => this.one<{ value: string }>("SELECT value FROM settings WHERE floor_id = ? AND key = ?", id, key)?.value;
    const raw = (floorId && !s.companyOnly ? get(floorId) : undefined) ?? get(0);
    return raw === undefined ? s.default : JSON.parse(raw);
  }
  /** Only what differs from the default, by key. Floor 0 is the whole company. */
  changedSettings(floorId: number): Record<string, Value> {
    return Object.fromEntries(this.all<{ key: string; value: string }>("SELECT key, value FROM settings WHERE floor_id = ?", floorId).map((r) => [r.key, JSON.parse(r.value)]));
  }
  /** `null` goes back to the company's choice, or to the default. */
  changeSetting(floorId: number, key: string, raw: unknown): void {
    const s = settingFor(key);
    if (floorId && s.companyOnly) throw new Error(`${s.label} is the same for the whole company`);
    if (raw === null) this.write("DELETE FROM settings WHERE floor_id = ? AND key = ?", floorId, key);
    else this.write("INSERT INTO settings (floor_id, key, value) VALUES (?,?,?) ON CONFLICT DO UPDATE SET value = excluded.value", floorId, key, JSON.stringify(checkValue(s, raw)));
  }

  // Work waiting for its floor
  enqueue(floorId: number, w: NewWork): number {
    return this.write("INSERT INTO queue (floor_id, kind, text, finish, mode, max_hours, max_tasks, max_contractors, start_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      floorId, w.kind, w.text, w.finish, w.mode, w.max_hours, w.max_tasks, w.max_contractors, w.start_at ?? null, Date.now());
  }
  queue(floorId: number): QueuedRow[] { return this.all("SELECT * FROM queue WHERE floor_id = ? ORDER BY id", floorId); }
  dequeue(id: number): void { this.write("DELETE FROM queue WHERE id = ?", id); }

  // Valerie's desk
  say(who: DeskRow["who"], text: string, offers: Offer[] = []): number { return this.write("INSERT INTO desk (ts, who, text, offers) VALUES (?,?,?,?)", Date.now(), who, text.slice(0, 6000), JSON.stringify(offers)); }
  desk(limit = 60): DeskRow[] { return this.all<any>("SELECT * FROM desk ORDER BY id DESC LIMIT ?", limit).reverse().map((r) => ({ ...r, offers: JSON.parse(r.offers).map((o: Offer) => ({ ...o, action: o.action ?? "work" })) })); }
  updateOffers(deskId: number, offers: Offer[]): void { this.patch("desk", deskId, { offers: JSON.stringify(offers) }); }
  clearDesk(): void { this.write("DELETE FROM desk"); this.meta("chief.session", null); }
  meta(key: string, value?: string | null): string | null {
    if (value === undefined) return this.one<{ value: string }>("SELECT value FROM meta WHERE key = ?", key)?.value ?? null;
    if (value === null) this.write("DELETE FROM meta WHERE key = ?", key);
    else this.write("INSERT INTO meta (key, value) VALUES (?,?) ON CONFLICT DO UPDATE SET value = excluded.value", key, value);
    return value;
  }
  updateFloor(id: number, fields: Partial<Pick<FloorRow, "name" | "main_branch" | "paused" | "archived" | "test_command" | "setup_command" | "start_command" | "model" | "brief" | "kind" | "kind_note" | "checks" | "wants_tests">>): void { this.patch("floors", id, fields); }

  // Goals
  addGoal(floorId: number, text: string, mode: Mode = "milestone", missionId: number | null = null): GoalRow {
    const id = this.write("INSERT INTO goals (floor_id, text, status, mode, mission_id, created_at) VALUES (?,?,'planning',?,?,?)", floorId, text, mode, missionId, Date.now());
    return this.goal(id);
  }
  goal(id: number): GoalRow {
    const row = this.one<GoalRow>("SELECT * FROM goals WHERE id = ?", id);
    if (!row) throw new Error("no such goal");
    return row;
  }
  lastGoal(floorId: number): GoalRow | undefined { return this.one("SELECT * FROM goals WHERE floor_id = ? ORDER BY id DESC LIMIT 1", floorId); }
  finishedTasks(floorId: number): number {
    return this.one<{ n: number }>("SELECT count(*) AS n FROM tasks JOIN goals ON goals.id = goal_id WHERE floor_id = ? AND tasks.status = 'done'", floorId)!.n;
  }
  activeGoal(floorId: number): GoalRow | undefined {
    return this.one("SELECT * FROM goals WHERE floor_id = ? AND status NOT IN ('complete','stopped','banked') ORDER BY id DESC LIMIT 1", floorId);
  }
  updateGoal(id: number, fields: Partial<Pick<GoalRow, "text" | "status" | "summary" | "manager_session" | "merge_sha" | "merged_at" | "undone">>): void { this.patch("goals", id, fields); }
  /** Drop a goal that never got a plan. */
  removeGoal(id: number): void { this.write("DELETE FROM goals WHERE id = ? AND NOT EXISTS (SELECT 1 FROM tasks WHERE goal_id = goals.id)", id); }
  /** Every goal on a floor, oldest first. */
  goals(floorId: number): GoalRow[] { return this.all("SELECT * FROM goals WHERE floor_id = ? ORDER BY id", floorId); }

  // Missions
  addMission(m: Pick<MissionRow, "floor_id" | "text" | "finish" | "mode" | "max_hours" | "max_tasks" | "max_contractors">): MissionRow {
    return this.mission(this.write("INSERT INTO missions (floor_id, text, finish, mode, max_hours, max_tasks, max_contractors, created_at) VALUES (?,?,?,?,?,?,?,?)",
      m.floor_id, m.text, m.finish, m.mode, m.max_hours, m.max_tasks, m.max_contractors, Date.now()));
  }
  mission(id: number): MissionRow {
    const row = this.one<MissionRow>("SELECT * FROM missions WHERE id = ?", id);
    if (!row) throw new Error("no such mission");
    return row;
  }
  activeMission(floorId: number): MissionRow | undefined {
    return this.one("SELECT * FROM missions WHERE floor_id = ? AND status NOT IN ('complete','stopped') ORDER BY id DESC LIMIT 1", floorId);
  }
  lastMission(floorId: number): MissionRow | undefined { return this.one("SELECT * FROM missions WHERE floor_id = ? ORDER BY id DESC LIMIT 1", floorId); }
  missions(floorId: number): MissionRow[] { return this.all("SELECT * FROM missions WHERE floor_id = ? ORDER BY id", floorId); }
  missionGoals(id: number): GoalRow[] { return this.all("SELECT * FROM goals WHERE mission_id = ? ORDER BY id", id); }
  /** Time when nobody could work, such as waiting for the Claude plan, does not use up a mission's time. */
  addWaiting(from: number, to: number): void {
    if (to > from) this.write("UPDATE missions SET waited_ms = waited_ms + max(0, ? - max(?, created_at)) WHERE status NOT IN ('complete','stopped')", Math.round(to), Math.round(from));
  }
  updateMission(id: number, fields: Partial<Pick<MissionRow, "status" | "ended_at" | "report">>): void { this.patch("missions", id, fields); }

  // Tasks
  replacePlan(goalId: number, tasks: PlannedTask[]): void {
    this.db.exec("BEGIN");
    try {
      this.db.prepare("DELETE FROM tasks WHERE goal_id = ? AND status = 'proposed'").run(goalId);
      const insert = this.db.prepare("INSERT INTO tasks (goal_id, key, title, description, done_when, status, deps, assignee, check_with) VALUES (?,?,?,?,?,'proposed',?,?,?)");
      for (const t of tasks) insert.run(goalId, t.key, t.title, t.description, t.done_when, JSON.stringify(t.depends_on), t.assign_to ?? null, JSON.stringify(t.check_with ?? []));
      this.db.exec("COMMIT");
    } catch (err) { this.db.exec("ROLLBACK"); throw err; }
    this.revision++;
    this.onChange();
  }
  /** Tasks added while a goal is already running. They wait as proposed until approved. */
  addTasks(goalId: number, tasks: PlannedTask[]): void {
    const insert = this.db.prepare("INSERT INTO tasks (goal_id, key, title, description, done_when, status, deps, assignee, check_with) VALUES (?,?,?,?,?,'proposed',?,?,?)");
    for (const t of tasks) insert.run(goalId, t.key, t.title, t.description, t.done_when, JSON.stringify(t.depends_on), t.assign_to ?? null, JSON.stringify(t.check_with ?? []));
    this.revision++;
    this.onChange();
  }
  /** Forget tasks the owner did not accept. */
  dropProposedTasks(goalId: number): void { this.write("DELETE FROM tasks WHERE goal_id = ? AND status = 'proposed'", goalId); }
  private toTask = (r: any): TaskRow => ({ ...r, deps: JSON.parse(r.deps), check_with: JSON.parse(r.check_with) });
  tasks(goalId: number): TaskRow[] { return this.all<any>("SELECT * FROM tasks WHERE goal_id = ? ORDER BY id", goalId).map(this.toTask); }
  task(id: number): TaskRow {
    const row = this.one<any>("SELECT * FROM tasks WHERE id = ?", id);
    if (!row) throw new Error("no such task");
    return this.toTask(row);
  }
  /** The only way a task changes status. */
  moveTask(id: number, to: TaskStatus, fields: TaskPatch = {}): void {
    assertTransition(this.task(id).status, to);
    this.patch("tasks", id, { ...fields, status: to, ...(to === "done" ? { done_at: Date.now() } : {}) });
  }
  updateTask(id: number, fields: TaskPatch): void { this.patch("tasks", id, { ...fields }); }

  // Hired people
  addEmployee(e: Pick<Employee, "name" | "title" | "brief" | "access" | "runs" | "kind" | "status"> & Partial<Pick<Employee, "preset" | "why" | "goal_id">>, floorId: number): Employee {
    const id = this.write("INSERT INTO employees (name, title, brief, access, runs, kind, status, preset, why, goal_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      e.name, e.title, e.brief, e.access, e.runs, e.kind, e.status, e.preset ?? null, e.why ?? "", e.goal_id ?? null, Date.now());
    this.assign(id, floorId, true);
    return this.employee(id);
  }
  employee(id: number): Employee {
    const row = this.one<Employee>("SELECT * FROM employees WHERE id = ?", id);
    if (!row) throw new Error("no such employee");
    return row;
  }
  employees(): Employee[] { return this.all("SELECT * FROM employees ORDER BY id"); }
  /** People assigned to a floor, contractors included. */
  staff(floorId: number): Employee[] {
    return this.all("SELECT e.* FROM employees e JOIN employee_floors f ON f.employee_id = e.id WHERE f.floor_id = ? AND f.assigned = 1 AND e.status IN ('active','resting') ORDER BY e.kind = 'contract', e.id", floorId);
  }
  contractors(goalId: number): Employee[] { return this.all("SELECT * FROM employees WHERE goal_id = ? ORDER BY id", goalId); }
  updateEmployee(id: number, fields: Partial<Pick<Employee, "title" | "brief" | "runs" | "kind" | "status" | "left_at">>): void { this.patch("employees", id, fields); }
  /** Forget contractors from a plan the owner did not accept. */
  dropProposed(goalId: number): void { this.write("DELETE FROM employees WHERE goal_id = ? AND status = 'proposed'", goalId); }
  floorsOf(employeeId: number): number[] { return this.all<{ id: number }>("SELECT floor_id AS id FROM employee_floors WHERE employee_id = ? AND assigned = 1 ORDER BY floor_id", employeeId).map((r) => r.id); }
  /** Taking someone off a floor keeps their notes, in case they come back. */
  assign(employeeId: number, floorId: number, on: boolean): void {
    this.write("INSERT INTO employee_floors (employee_id, floor_id, assigned) VALUES (?,?,?) ON CONFLICT DO UPDATE SET assigned = excluded.assigned", employeeId, floorId, on ? 1 : 0);
  }
  notes(employeeId: number, floorId: number): string { return this.one<{ notes: string }>("SELECT notes FROM employee_floors WHERE employee_id = ? AND floor_id = ?", employeeId, floorId)?.notes ?? ""; }
  setNotes(employeeId: number, floorId: number, notes: string): void { this.write("UPDATE employee_floors SET notes = ? WHERE employee_id = ? AND floor_id = ?", notes, employeeId, floorId); }

  // Advice
  addAdvice(a: Pick<Advice, "floor_id" | "goal_id" | "mission_id" | "task_id" | "employee_id" | "trigger" | "question">): number {
    return this.write('INSERT INTO advice (floor_id, goal_id, mission_id, task_id, employee_id, "trigger", question, created_at) VALUES (?,?,?,?,?,?,?,?)',
      a.floor_id, a.goal_id, a.mission_id, a.task_id, a.employee_id, a.trigger, a.question, Date.now());
  }
  closeAdvice(id: number, a: Pick<Advice, "status" | "summary" | "findings">): void { this.patch("advice", id, { status: a.status, summary: a.summary, findings: JSON.stringify(a.findings) }); }
  /** Newest first. */
  advice(floorId: number, limit = 1000): Advice[] {
    return this.all<any>("SELECT * FROM advice WHERE floor_id = ? ORDER BY id DESC LIMIT ?", floorId, limit).map((r) => ({ ...r, findings: JSON.parse(r.findings) }));
  }

  // The quick desk
  addTicket(floorId: number, kind: TicketRow["kind"], text: string, via: TicketRow["via"]): TicketRow {
    return this.ticket(this.write("INSERT INTO tickets (floor_id, kind, text, via, created_at) VALUES (?,?,?,?,?)", floorId, kind, text, via, Date.now()));
  }
  ticket(id: number): TicketRow {
    const row = this.one<TicketRow>("SELECT * FROM tickets WHERE id = ?", id);
    if (!row) throw new Error("no such ticket");
    return row;
  }
  /** Oldest first. */
  tickets(floorId: number, limit = 1000): TicketRow[] { return this.all<TicketRow>("SELECT * FROM tickets WHERE floor_id = ? ORDER BY id DESC LIMIT ?", floorId, limit).reverse(); }
  updateTicket(id: number, fields: Partial<Pick<TicketRow, "status" | "worker" | "session_id" | "attempts" | "feedback" | "result" | "hold" | "merge_sha" | "undone" | "ended_at">>): void { this.patch("tickets", id, fields); }

  // Lessons
  addLesson(l: Pick<LessonRow, "floor_id" | "kind" | "text" | "why" | "by"> & Partial<Pick<LessonRow, "ref" | "status">>): number {
    return this.write('INSERT INTO lessons (floor_id, kind, text, why, "by", ref, status, created_at, decided_at) VALUES (?,?,?,?,?,?,?,?,?)',
      l.floor_id, l.kind, l.text, l.why, l.by, l.ref ?? null, l.status ?? "suggested", Date.now(), l.status === "kept" ? Date.now() : null);
  }
  lessons(floorId: number): LessonRow[] { return this.all("SELECT * FROM lessons WHERE floor_id = ? ORDER BY id", floorId); }
  updateLesson(id: number, fields: Partial<Pick<LessonRow, "text" | "status" | "decided_at" | "before">>): void { this.patch("lessons", id, fields); }

  // Approvals
  addApproval(a: { floor_id: number; goal_id?: number | null; task_id?: number | null; kind: ApprovalKind; actor: string; payload: unknown }): number {
    return this.write("INSERT INTO approvals (floor_id, goal_id, task_id, kind, actor, payload, created_at) VALUES (?,?,?,?,?,?,?)",
      a.floor_id, a.goal_id ?? null, a.task_id ?? null, a.kind, a.actor, JSON.stringify(a.payload), Date.now());
  }
  private toApproval = (r: any): ApprovalRow => ({ ...r, payload: JSON.parse(r.payload) });
  approval(id: number): ApprovalRow {
    const row = this.one<any>("SELECT * FROM approvals WHERE id = ?", id);
    if (!row) throw new Error("no such approval");
    return this.toApproval(row);
  }
  pending(floorId: number): ApprovalRow[] {
    return this.all<any>("SELECT * FROM approvals WHERE floor_id = ? AND status = 'pending' ORDER BY id", floorId).map(this.toApproval);
  }
  /** Tasks that were ever handed to the owner as stuck. */
  blockedTasks(floorId: number): number[] { return this.all<{ id: number }>("SELECT DISTINCT task_id AS id FROM approvals WHERE floor_id = ? AND kind = 'blocked' AND task_id IS NOT NULL", floorId).map((r) => r.id); }
  closeApproval(id: number, status: "approved" | "refused" | "expired", answer = ""): void {
    if (this.approval(id).status !== "pending") throw new Error("this request was already answered");
    this.patch("approvals", id, { status, answer });
  }

  // Events
  log(floorId: number, actor: string, type: string, text: string, taskId: number | null = null): void {
    this.run("INSERT INTO events (floor_id, task_id, ts, actor, type, text) VALUES (?,?,?,?,?,?)", floorId, taskId, Date.now(), actor, type, text.slice(0, 4000));
  }
  countEvents(floorId: number, type: string, since: number): number {
    return this.one<{ n: number }>("SELECT count(*) AS n FROM events WHERE floor_id = ? AND type = ? AND ts >= ?", floorId, type, since)!.n;
  }
  /** Everything logged after one entry. */
  eventsAfter(floorId: number, id: number): EventRow[] { return this.all("SELECT * FROM events WHERE floor_id = ? AND id > ? ORDER BY id", floorId, id); }
  eventsSince(floorId: number, since: number): EventRow[] { return this.all("SELECT * FROM events WHERE floor_id = ? AND ts > ? ORDER BY id", floorId, since); }
  events(floorId: number, limit = 300): EventRow[] {
    return this.all<EventRow>("SELECT * FROM events WHERE floor_id = ? ORDER BY id DESC LIMIT ?", floorId, limit).reverse();
  }
}
