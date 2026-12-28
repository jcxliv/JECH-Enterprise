import assert from "node:assert/strict";
import { test } from "node:test";
import { Store } from "../server/core/store.ts";
import type { GoalStatus, TaskStatus } from "../server/core/types.ts";
import { levelFor, progress, rewards, STEP, XP } from "../server/game/progress.ts";
import { task } from "./helpers.ts";

const DAY = 86_400_000;
interface Work { worker?: string; attempts?: number; to?: TaskStatus; stuck?: boolean }

function office() {
  const store = new Store(":memory:");
  const add = () => store.addFloor({ name: "f", repo: "/r", main_branch: "main", test_command: "t", setup_command: "", model: "m" }).id;
  const floor = add();
  let day = 0;
  const goal = (status: GoalStatus, work: Work[], over: { floor?: number; mission?: number; day?: number } = {}) => {
    const g = store.addGoal(over.floor ?? floor, "g", "milestone", over.mission ?? null);
    store.replacePlan(g.id, work.map((_, i) => task(`t${i}`)));
    store.tasks(g.id).forEach((t, i) => {
      const { worker = "Robin", attempts = 0, to = "done", stuck } = work[i]!;
      if (to === "cancelled") return store.moveTask(t.id, "cancelled");
      store.moveTask(t.id, "ready");
      store.moveTask(t.id, "building", { worker, attempts });
      if (stuck) store.addApproval({ floor_id: over.floor ?? floor, task_id: t.id, kind: "blocked", actor: worker, payload: {} });
      for (const s of ["testing", "reviewing", "merging", "done"] as const) if (to !== "building" && to !== "blocked") store.moveTask(t.id, s);
      if (to === "blocked") store.moveTask(t.id, "blocked");
    });
    store.updateGoal(g.id, { status, ...(status === "complete" ? { merged_at: Date.UTC(2026, 0, 1, 12) + (over.day ?? day++) * DAY } : {}) });
    return g.id;
  };
  return { store, floor, add, goal, now: () => progress(store, floor), xp: () => Object.fromEntries(progress(store, floor).agents.map((a) => [a.name, a.xp])),
    trophy: (id: string) => progress(store, floor).trophies.find((t) => t.id === id)! };
}

test("a merged goal pays the builders, Quinn and Morgan, and the floor gets the total", () => {
  const o = office();
  o.goal("complete", [{ worker: "Robin" }, { worker: "Sam", attempts: 1 }]);
  assert.deepEqual(o.xp(), { Morgan: XP.goal, Robin: XP.task + XP.firstTry, Sam: XP.task, Quinn: 2 * XP.review });
  assert.equal(o.now().floor.xp, XP.goal + 2 * XP.task + XP.firstTry + 2 * XP.review);
  assert.equal(o.now().pending, 0);
  assert.deepEqual(o.now().merged, { goals: 1, tasks: 2 });
});

test("finished work only counts as pending until it is merged", () => {
  const o = office(), one = XP.task + XP.firstTry + XP.review;
  o.goal("running", [{}, { to: "building" }]);
  assert.equal(o.now().pending, one);
  o.goal("banked", [{}]);
  o.goal("awaiting_merge", [{}]);
  assert.equal(o.now().pending, one * 3 + XP.goal * 2);
  assert.equal(o.now().floor.xp, 0);
  assert.ok(o.now().trophies.every((t) => t.earnedAt === null));
});

test("dropped, stuck, stopped and unfinished work earns nothing, however busy it was", () => {
  const o = office();
  o.goal("complete", [{ to: "cancelled" }]);
  o.goal("stopped", [{}, {}]);
  o.goal("running", [{ to: "blocked" }, { to: "building" }]);
  o.goal("planning", []);
  for (let i = 0; i < 500; i++) o.store.log(o.floor, "Robin", "writing", "file.js");
  assert.equal(o.now().floor.xp, 0);
  assert.equal(o.now().pending, 0);
  assert.deepEqual(o.now().merged, { goals: 0, tasks: 0 });
});

test("undoing a goal takes back its XP and trophies", () => {
  const o = office();
  const id = o.goal("complete", [{}, {}, {}]);
  assert.ok(o.now().floor.xp > 0 && o.trophy("open").earnedAt && o.trophy("sweep").earnedAt);
  o.store.updateGoal(id, { undone: 1 });
  assert.equal(o.now().floor.xp, 0);
  assert.equal(o.now().floor.level, 1);
  assert.equal(o.trophy("open").earnedAt, null);
  assert.equal(o.now().pending, 0);
});

test("a task that got stuck and was tried again is not a first try", () => {
  const o = office();
  o.goal("complete", [{ stuck: true, attempts: 0 }]);
  assert.equal(o.xp().Robin, XP.task);
  assert.ok(o.trophy("wind").earnedAt);
});

test("floors do not share progress", () => {
  const o = office(), other = o.add();
  o.goal("complete", [{}], { floor: other });
  assert.equal(o.now().floor.xp, 0);
  assert.ok(progress(o.store, other).floor.xp > 0);
});

test("levels take a little more each time", () => {
  assert.deepEqual(levelFor(0, 100), { xp: 0, level: 1, from: 0, to: 100 });
  assert.equal(levelFor(99, 100).level, 1);
  assert.deepEqual(levelFor(100, 100), { xp: 100, level: 2, from: 100, to: 300 });
  assert.deepEqual(levelFor(650, 100), { xp: 650, level: 4, from: 600, to: 1000 });
  const o = office();
  assert.deepEqual(o.now().agents.map((a) => a.title), ["New manager", "Apprentice builder", "Apprentice builder", "New reviewer"]);
  o.goal("complete", [{}, {}]);
  const robin = o.now().agents.find((a) => a.name === "Robin")!;
  assert.equal(robin.level, levelFor(robin.xp, STEP.agent).level);
  assert.equal(robin.title, "Builder");
  assert.equal(robin.count, 2);
});

test("trophies follow the merged history", () => {
  const o = office();
  o.goal("complete", [{ worker: "Robin" }, { worker: "Robin" }, { to: "cancelled" }], { day: 0 });
  assert.equal(o.trophy("together").earnedAt, null, "one builder is not a pair");
  assert.equal(o.trophy("sweep").earnedAt, null, "a dropped task is not a clean sweep");
  o.goal("complete", [{ worker: "Robin" }, { worker: "Sam" }, { worker: "Sam" }], { day: 1 });
  assert.equal(o.trophy("together").earnedAt, Date.UTC(2026, 0, 2, 12));
  assert.ok(o.trophy("sweep").earnedAt);
  o.goal("complete", [{ attempts: 2 }, {}], { day: 1 });
  assert.equal(o.trophy("roll").have, 5, "a second try ends the streak but keeps the best");
  assert.equal(o.trophy("pace").have, 2);
  assert.equal(o.trophy("ten").have, 7);
  const mission = o.store.addMission({ floor_id: o.floor, text: "m", finish: "f", mode: "autopilot", max_hours: 1, max_tasks: 5, max_contractors: 0 }).id;
  o.goal("banked", [{}], { mission });
  assert.equal(o.trophy("mission").earnedAt, null);
  o.goal("complete", [{}], { mission, day: 2 });
  assert.equal(o.trophy("mission").earnedAt, null, "one merged milestone does not complete a mission");
  o.store.updateMission(mission, { status: "complete" });
  assert.ok(o.trophy("mission").earnedAt);
  for (const t of o.now().trophies) assert.ok(t.have <= t.need && t.name && t.about, t.id);
});

test("every floor reward has its own level", () => {
  assert.deepEqual(rewards.map((r) => r.level), rewards.map((_, i) => i + 2));
});

test("sums are reused until something that counts changes", (t) => {
  const store = new Store(":memory:"), floor = store.addFloor({ name: "f", repo: "/r", main_branch: "main", test_command: "x", setup_command: "", model: "haiku" }).id;
  t.after(() => store.close());
  const first = progress(store, floor);
  store.log(floor, "Robin", "said", "hello");
  assert.equal(progress(store, floor), first, "a log line changes nothing");
  store.addGoal(floor, "x");
  assert.notEqual(progress(store, floor), first);
});
