import assert from "node:assert/strict";
import { mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { App } from "../server/app.ts";
import { Store } from "../server/core/store.ts";
import { shown } from "../server/project/folders.ts";
import { beforeKinds, fakeEngine, setup, sh, task, type Script } from "./helpers.ts";

const crew: Script = async (t) => {
  if (t.role === "manager") { await t.call("propose_plan", { summary: "s", tasks: [task("a")] }); return; }
  if (t.role === "reviewer") { await t.call("review", { approved: true, notes: "ok" }); return; }
  t.write("a.js", "module.exports = 1;\n");
  await t.call("report_done", { summary: "Added a" });
};
async function open(t: TestContext) {
  const ctx = await setup(t, crew);
  await ctx.floor.close();
  ctx.store.updateFloor(1, { archived: 1 });
  const app = new App({ ...ctx.deps, engine: fakeEngine(crew) }, "k", ctx.dir);
  const url = `http://localhost:${await app.start(0)}/api/`;
  t.after(() => app.close());
  const headers = { cookie: "jech_key=k", "content-type": "application/json" };
  const post = async (path: string, body: unknown = {}, floor = 1) => { const r = await fetch(`${url}${path}?floor=${floor}`, { method: "POST", headers, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json() as any) }; };
  const state = async (floor = 1) => { const r = await fetch(`${url}stream?floor=${floor}`, { headers }), rd = r.body!.getReader(); const s = JSON.parse(new TextDecoder().decode((await rd.read()).value).split("\n\n")[0]!.slice(6)); await rd.cancel(); return s; };
  const until = async (what: string, get: (s: any) => any) => { for (let i = 0; i < 400; i++) { const v = get(await state()); if (v) return v; await new Promise((r) => setTimeout(r, 25)); } throw new Error(`timed out: ${what}`); };
  const goal = async () => { await post("goal", { text: "Add a" }); for (const kind of ["plan", "merge"]) await post(`approvals/${(await until(kind, (s) => s.approvals.find((a: any) => a.kind === kind))).id}`, { ok: true }); };
  return { ...ctx, post, state, goal };
}
const form = (repo: string, over = {}) => ({ repo, testCommand: "node --test", setupCommand: "", model: "haiku", ...over });

test("reopening a project brings back its history and XP, by click or by typing its folder", async (t) => {
  const { repo, post, state, goal, store } = await open(t);
  assert.equal((await post("floors/1/open")).status, 200);
  await goal();
  const before = await state();
  assert.ok(before.progress.floor.xp > 0);
  await post("floor/leave");
  assert.deepEqual((await state()).past, [{ id: 1, name: "Sample", repo, shown: shown(repo), kind: "software", level: before.progress.floor.level, merged: 1 }]);
  assert.equal((await post("floors", form(repo))).status, 200);
  const again = await state();
  assert.deepEqual([again.floor.id, again.floor.model, again.goal.text, again.progress.floor.xp], [1, "haiku", "Add a", before.progress.floor.xp]);
  assert.equal(again.floor.name, "Sample", "a blank name keeps the old one");
  await post("floor/leave");
  await post("floors/1/open");
  assert.equal((await state()).progress.floor.xp, before.progress.floor.xp);
  assert.equal(store.pastFloors().length, 0);
});

test("a project is open once, and a floor with work in progress cannot be left", async (t) => {
  const { repo, post } = await open(t);
  await post("floors/1/open");
  assert.match((await post("floors", form(repo))).error, /already open/);
  assert.match((await post("floors/1/open")).error, /already open/);
  await post("mission", { text: "x", finish: "y", mode: "milestone", maxHours: 1, maxTasks: 2 });
  assert.match((await post("floor/leave")).error, /current work first/);
});

test("a renamed branch is followed, and a missing folder leaves the project in the list", async (t) => {
  const { repo, post, state } = await open(t);
  sh(repo, "branch", "-m", "main", "trunk");
  assert.equal((await post("floors/1/open")).status, 200);
  assert.equal((await state()).floor.main_branch, "trunk");
  await post("floor/leave");
  renameSync(repo, `${repo}-moved`);
  assert.match((await post("floors/1/open")).error, /does not exist/);
  assert.equal((await state()).past.length, 1);
});

test("floors split by the earlier version are joined again", (t) => {
  t.diagnostic("history from two floors of one project ends up on the open one");
  const store = new Store(":memory:"), db = (store as any).db;
  const floor = (repo: string, archived: number) => { const f = store.addFloor({ name: "n", repo, main_branch: "main", test_command: "x", setup_command: "", model: "haiku" }); store.updateFloor(f.id, { archived }); return f.id; };
  const [one, two, other, three] = [floor("/p", 1), floor("/p", 1), floor("/q", 1), floor("/p", 0)];
  const g1 = store.addGoal(one, "first").id, g2 = store.addGoal(two, "second").id, gq = store.addGoal(other, "elsewhere").id;
  store.log(one, "You", "goal", "first");
  mkdirSync(join(process.env.HOME!, ".jech", "tests"), { recursive: true });
  const file = join(process.env.HOME!, ".jech", "tests", `split-${process.pid}.db`);
  // Take away what later versions added, to get a database as version 1 left it.
  db.exec(`${beforeKinds} DROP TABLE employee_floors; DROP TABLE employees; DROP TABLE advice; DROP TABLE settings; DROP TABLE queue; DROP TABLE desk; DROP TABLE meta; ALTER TABLE floors DROP COLUMN crew; ALTER TABLE floors DROP COLUMN position; ALTER TABLE floors DROP COLUMN brief;
    ALTER TABLE missions DROP COLUMN max_contractors; ALTER TABLE tasks DROP COLUMN assignee; ALTER TABLE tasks DROP COLUMN check_with;
    PRAGMA user_version = 1; VACUUM INTO '${file}'`);
  store.close();
  const joined = new Store(file);
  t.after(async () => { joined.close(); const { rmSync } = await import("node:fs"); for (const x of ["", "-wal", "-shm"]) rmSync(file + x, { force: true }); });
  assert.deepEqual(joined.goals(three).map((g) => g.id), [g1, g2]);
  assert.deepEqual(joined.goals(other).map((g) => g.id), [gq]);
  assert.equal(joined.events(three).length, 1);
  assert.throws(() => joined.floor(one), /no such floor/);
  assert.equal(joined.openFloors()[0]!.id, three);
});
