import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Floor } from "../server/core/floor.ts";
import type { Mode } from "../server/core/types.ts";
import { setup, sh, task, until, waitFor, type FakeTurn, type Script } from "./helpers.ts";

const mission = (mode: Mode, over = {}) => ({ text: "Build an alphabet", finish: "a.js and b.js exist with tests", mode, maxHours: 5, maxTasks: 10, ...over });
const keyOf = (t: FakeTurn) => /Your task: Add (\S+)/.exec(t.prompt)?.[1] ?? "fix";
async function build(t: FakeTurn) {
  const key = keyOf(t);
  t.write(`${key}.js`, `module.exports = () => '${key}';\n`);
  t.write(`test/${key}.test.js`, `require('node:test')('${key}', () => require('../${key}.js')());\n`);
  await t.call("report_done", { summary: `Added ${key}` });
}
/** Plans one letter per milestone, then says it is finished once they are all there. */
const crew = (letters: string[], over: Partial<Record<FakeTurn["role"], Script>> = {}): Script => async (t) => {
  if (over[t.role]) return over[t.role]!(t);
  if (t.role === "builder") return build(t);
  if (t.role === "reviewer") { await t.call("review", { approved: true, notes: "Good" }); return; }
  const next = letters.find((l) => !existsSync(join(t.cwd, `${l}.js`)));
  const r = next ? await t.call("propose_plan", { summary: `Add ${next}`, tasks: [task(next)], milestone: `Letter ${next}` }) : await t.call("finish_mission", { evidence: "Both files exist" });
  assert.equal(r.error, false, r.text);
};
const ended = (store: any, status: string) => until(`the mission to be ${status}`, () => store.mission(1).status === status);

test("Autopilot finishes a mission with no input, and main does not move until the owner approves", async (t) => {
  const { floor, store, repo } = await setup(t, crew(["a", "b"]));
  const start = sh(repo, "rev-parse", "main");
  await floor.startMission(mission("autopilot"));
  const merge = await waitFor(store, floor, "merge");
  assert.equal(sh(repo, "rev-parse", "main"), start);
  assert.deepEqual(store.missionGoals(1).map((g) => [g.text, g.status]), [["Letter a", "banked"], ["Letter b", "banked"]]);
  assert.deepEqual(merge.payload.milestones, ["Letter a", "Letter b"]);
  assert.match(merge.payload.report, /finish condition is met/);
  assert.equal(store.pending(1).length, 1, "nothing else was asked");
  await floor.answer(merge.id, true, "");
  assert.ok(existsSync(join(repo, "a.js")) && existsSync(join(repo, "b.js")));
  const [a, b] = store.missionGoals(1);
  assert.ok(a!.merge_sha && a!.merge_sha === b!.merge_sha);
  assert.equal(store.mission(1).status, "complete");
  await floor.undoGoal(a!.id);
  assert.ok(!existsSync(join(repo, "a.js")) && !existsSync(join(repo, "b.js")), "a mission is undone as one");
  assert.equal(store.goal(b!.id).undone, 1);
});

test("the manager cannot declare a mission finished on its own", async (t) => {
  let checks = 0, told = "";
  const { floor, store } = await setup(t, crew(["a"], {
    manager: async (m) => {
      if (m.prompt.includes("not finished yet")) { told = m.prompt; await m.call("propose_plan", { summary: "b", tasks: [task("b")], milestone: "Letter b" }); return; }
      if (!existsSync(join(m.cwd, "a.js"))) { await m.call("propose_plan", { summary: "a", tasks: [task("a")], milestone: "Letter a" }); return; }
      await m.call("finish_mission", { evidence: "trust me" });
    },
    reviewer: async (r) => {
      const whole = r.prompt.includes("check of a whole mission");
      if (whole) checks++;
      await r.call("review", whole && checks === 1 ? { approved: false, notes: "b.js is missing" } : { approved: true, notes: "ok" });
    },
  }));
  await floor.startMission(mission("autopilot"));
  await waitFor(store, floor, "merge");
  assert.equal(checks, 2);
  assert.match(told, /b\.js is missing/);
  assert.equal(store.missionGoals(1).length, 2);
});

test("on Autopilot nothing waits: commands are refused, Morgan answers, stuck tasks are skipped", async (t) => {
  let refused: any, answer = "";
  const { floor, store } = await setup(t, crew([], {
    manager: async (m) => {
      if (m.prompt.includes("asks:")) return "Pick the simple one.";
      if (existsSync(join(m.cwd, "good.js"))) { await m.call("finish_mission", { evidence: "done" }); return; }
      await m.call("propose_plan", { summary: "s", tasks: [task("good"), task("bad"), task("later", ["bad"])], milestone: "Both" });
    },
    builder: async (b) => {
      if (keyOf(b) === "good") {
        refused = JSON.parse((await b.call("approve", { tool_name: "Bash", input: { command: "curl example.com" } })).text);
        answer = (await b.call("ask_owner", { question: "Which one?" })).text;
        return build(b);
      }
      b.write("math.js", `broken ${Math.random()}`);
      await b.call("report_done", { summary: "hm" });
    },
  }));
  await floor.startMission(mission("autopilot"));
  const merge = await waitFor(store, floor, "merge");
  assert.equal(refused.behavior, "deny");
  assert.equal(answer, "Pick the simple one.");
  assert.deepEqual(merge.payload.skipped.sort(), ["Add bad", "Add later"]);
  assert.equal(merge.payload.refused, 1);
  assert.ok(!store.events(1).some((e) => e.type === "finished" && e.text === "Add bad"));
});

test("a mission stops at its task limit, its time limit, or when it makes no progress", async (t) => {
  await t.test("tasks", async (t) => {
    let tooMany = "";
    const { floor, store } = await setup(t, crew([], { manager: async (m) => {
      const r = await m.call("propose_plan", { summary: "s", tasks: [task("x"), task("y"), task("z")], milestone: "Three" });
      tooMany = r.text;
      await m.call("propose_plan", { summary: "s", tasks: [task("x"), task("y")], milestone: "Two" });
    } }));
    await floor.startMission(mission("autopilot", { maxTasks: 2 }));
    const merge = await waitFor(store, floor, "merge");
    assert.match(tooMany, /only 2 tasks are left/);
    assert.match(merge.payload.report, /finish condition is met, and Quinn checked it\. It used all 2 tasks/);
    assert.equal(merge.payload.finished, true);
    assert.equal(store.missionGoals(1).length, 1);
  });
  await t.test("time", async (t) => {
    const ctx = await setup(t, crew(["a", "b", "c"], { builder: async (b) => {
      (ctx.store as any).db.prepare("UPDATE missions SET created_at = created_at - 6 * 3600000").run();
      return build(b);
    } }));
    await ctx.floor.startMission(mission("autopilot"));
    const merge = await waitFor(ctx.store, ctx.floor, "merge");
    assert.match(merge.payload.report, /time limit of 5 hours/);
    assert.deepEqual(merge.payload.milestones, ["Letter a"]);
  });
  await t.test("no progress", async (t) => {
    const { floor, store, repo } = await setup(t, crew(["a"], { builder: async (b) => { b.write("math.js", `broken ${Math.random()}`); await b.call("report_done", { summary: "x" }); } }));
    await floor.startMission(mission("autopilot"));
    await ended(store, "stopped");
    assert.match(store.mission(1).report, /no progress/);
    assert.equal(store.missionGoals(1).length, 2);
    assert.equal(store.pending(1).length, 0);
    assert.equal(sh(repo, "worktree", "list").split("\n").length, 1);
  });
});

test("in Milestone mode every milestone is approved and merged before the next", async (t) => {
  const { floor, store, repo } = await setup(t, crew(["a", "b"]));
  await floor.startMission(mission("milestone"));
  for (const l of ["a", "b"]) {
    await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
    await floor.answer((await waitFor(store, floor, "merge")).id, true, "");
    assert.ok(existsSync(join(repo, `${l}.js`)));
  }
  await ended(store, "complete");
  assert.deepEqual(store.missionGoals(1).map((g) => g.status), ["complete", "complete"]);
});

test("in Supervised mode the owner accepts each task, and can send one back", async (t) => {
  let note = "";
  const { floor, store, repo } = await setup(t, crew(["a"], { builder: async (b) => { if (b.prompt.includes("louder")) note = b.prompt; return build({ ...b, prompt: "Your task: Add a" } as FakeTurn); } }));
  await floor.startGoal("Add a", "supervised");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await floor.answer((await waitFor(store, floor, "task")).id, false, "louder please");
  const second = await waitFor(store, floor, "task");
  assert.ok(note);
  assert.throws(() => sh(repo, "cat-file", "-e", "jech/work:a.js"), "not combined yet");
  await floor.answer(second.id, true, "");
  await waitFor(store, floor, "merge");
});

test("stopping a mission offers what is finished, and closing that offer leaves main alone", async (t) => {
  const { floor, store, repo } = await setup(t, crew(["a", "b"], { builder: async (b) => keyOf(b) === "b" ? "hang" : build(b) }));
  const start = sh(repo, "rev-parse", "main");
  await floor.startMission(mission("autopilot"));
  await until("milestone two", () => store.missionGoals(1).length === 2 && store.tasks(store.missionGoals(1)[1]!.id)[0]?.status === "building");
  await floor.stopGoal();
  const merge = await waitFor(store, floor, "merge");
  assert.deepEqual(merge.payload.milestones, ["Letter a"]);
  await assert.rejects(floor.startGoal("something else"), /current work first/);
  await floor.stopGoal();
  assert.equal(store.mission(1).status, "stopped");
  assert.equal(sh(repo, "rev-parse", "main"), start);
  assert.ok(sh(repo, "show", "jech/work:a.js"));
  await floor.startGoal("something else");
});

test("a mission carries on after a restart", async (t) => {
  let hang = true;
  const ctx = await setup(t, crew(["a", "b"], { builder: async (b) => {
    if (keyOf(b) === "b" && hang) return "hang";
    return build(b.resumed ? { ...b, prompt: "Your task: Add b" } as FakeTurn : b);
  } }));
  await ctx.floor.startMission(mission("autopilot"));
  await until("milestone two", () => { const g = ctx.store.missionGoals(1)[1]; return g && ctx.store.tasks(g.id)[0]?.session_id; });
  await ctx.floor.close();
  hang = false;
  ctx.floor = await Floor.open(ctx.store.floor(1), ctx.deps);
  const merge = await waitFor(ctx.store, ctx.floor, "merge");
  assert.deepEqual(merge.payload.milestones, ["Letter a", "Letter b"]);
});

test("asking for changes after a mission adds one task, then offers the merge again", async (t) => {
  const { floor, store } = await setup(t, crew(["a"]));
  await floor.startMission(mission("autopilot"));
  await floor.answer((await waitFor(store, floor, "merge")).id, false, "also add fix.js");
  const again = await waitFor(store, floor, "merge");
  assert.ok(sh(floor.repo.path, "show", "jech/work:fix.js"));
  assert.equal(store.missionGoals(1).length, 1);
  await floor.answer(again.id, true, "");
  assert.equal(store.mission(1).status, "complete");
});

test("planning waits out a plan limit instead of failing", async (t) => {
  let tries = 0;
  const { floor, store } = await setup(t, crew(["a"], { manager: async (m) => {
    if (++tries === 1) {
      m.emit({ type: "usage_limit", status: "rejected", resetsAt: Date.now() / 1000 + 3600 });
      m.emit({ type: "turn_done", ok: false, result: "limit", turns: 1 });
      return "hang";
    }
    await (existsSync(join(m.cwd, "a.js")) ? m.call("finish_mission", { evidence: "x" }) : m.call("propose_plan", { summary: "a", tasks: [task("a")], milestone: "Letter a" }));
  } }));
  await floor.startMission(mission("autopilot"));
  await until("the pause", () => floor.usage.pausedUntil);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(tries, 1);
  assert.equal(store.pending(1).length, 0);
  floor.setPaused(false);
  await waitFor(store, floor, "merge");
});

test("a question while setting up an Autopilot mission does not wait forever", async (t) => {
  let answer = "";
  const { floor, store } = await setup(t, crew(["a"], { manager: async (m) => {
    if (existsSync(join(m.cwd, "a.js"))) { await m.call("finish_mission", { evidence: "x" }); return; }
    answer = (await m.call("ask_owner", { question: "Upper or lower case?" })).text;
    await m.call("propose_plan", { summary: "a", tasks: [task("a")], milestone: "Letter a" });
  } }), { firstQuestionMs: 200 });
  await floor.startMission(mission("autopilot"));
  await waitFor(store, floor, "merge");
  assert.match(answer, /did not reply/);
});

test("a mission needs a finish condition and sensible limits", async (t) => {
  const { floor } = await setup(t, crew([]));
  await assert.rejects(floor.startMission(mission("autopilot", { finish: " " })), /finished/);
  await assert.rejects(floor.startMission(mission("autopilot", { maxHours: 500 })), /time limit/);
  await assert.rejects(floor.startMission(mission("autopilot", { maxTasks: 0 })), /task limit/);
  await assert.rejects(floor.startMission(mission("yolo" as Mode)), /choose/);
  await assert.rejects(floor.startGoal("x", "autopilot"), /finish condition/);
});
