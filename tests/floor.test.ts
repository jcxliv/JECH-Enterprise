import assert from "node:assert/strict";
import { existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Floor } from "../server/core/floor.ts";
import { setup, sh, task, until, waitFor, type FakeTurn, type Script } from "./helpers.ts";

const passing = (name: string) => `const t = require('node:test'), a = require('node:assert');\nt('${name}', () => a.equal(require('../${name}.js')(), '${name}'));\n`;
const keyOf = (t: FakeTurn) => /Your task: Add (\S+)/.exec(t.prompt)?.[1];
function build(t: FakeTurn, key: string) {
  t.write(`${key}.js`, `module.exports = () => '${key}';\n`);
  t.write(`test/${key}.test.js`, passing(key));
}
/** A well-behaved team, with room to override one role. */
const team = (tasks: unknown[], over: Partial<Record<FakeTurn["role"], Script>> = {}): Script => async (t) => {
  if (over[t.role]) return over[t.role]!(t);
  if (t.role === "manager" && t.prompt.includes("times without success")) return "Let them finish it.";
  if (t.role === "manager") { const r = await t.call("propose_plan", { summary: "Simple", tasks }); assert.equal(r.error, false, r.text); return; }
  if (t.role === "reviewer") { await t.call("review", { approved: true, notes: "Good" }); return; }
  build(t, keyOf(t)!);
  await t.call("report_done", { summary: `Added ${keyOf(t)}` });
};

test("a goal goes from plan to approved merge, and main only moves on approval", async (t) => {
  const { floor, store, repo } = await setup(t, team([task("a"), task("b"), task("c", ["a", "b"])]));
  const start = sh(repo, "rev-parse", "main");
  await floor.startGoal("Add three things");
  const plan = await waitFor(store, floor, "plan");
  assert.ok(store.tasks(plan.goal_id!).every((x) => x.status === "proposed"), "no work before approval");
  await floor.answer(plan.id, true, "");
  const merge = await waitFor(store, floor, "merge");
  assert.equal(sh(repo, "rev-parse", "main"), start, "main has not moved");
  assert.ok(store.tasks(plan.goal_id!).every((x) => x.status === "done"));
  await floor.answer(merge.id, true, "");
  for (const f of ["a.js", "b.js", "c.js"]) assert.ok(existsSync(join(repo, f)));
  assert.equal(store.goal(plan.goal_id!).status, "complete");
  assert.equal(sh(repo, "worktree", "list").split("\n").length, 1, "work folders are cleaned up");
  assert.equal(sh(repo, "branch", "--list", "jech/task-*"), "");
});

test("failing tests block a task, then escalate after three tries", async (t) => {
  let builds = 0;
  const { floor, store } = await setup(t, team([task("a")], { builder: async (b) => {
    builds++;
    b.write("math.js", `exports.one = () => ${builds + 1};\n`);
    await b.call("report_done", { summary: "done, trust me" });
  } }));
  await floor.startGoal("Break it");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  const blocked = await waitFor(store, floor, "blocked");
  assert.equal(builds, 3);
  assert.equal(store.task(blocked.task_id!).status, "blocked");
  assert.match(blocked.payload.reason, /official tests failed/);
  assert.ok(!store.events(floor.id).some((e) => e.type === "finished"));
  await floor.answer(blocked.id, true, "return 1");
  await until("another try", () => builds > 3);
});

test("a reviewer's request goes back to the builder, and edited tests are flagged", async (t) => {
  let reviews = 0, sawFeedback = false, sawFlag = false;
  const { floor, store } = await setup(t, team([task("a")], {
    builder: async (b) => {
      if (b.prompt.includes("Handle empty input")) { sawFeedback = b.resumed; b.write("a.js", "module.exports = () => 'a'; // v2\n"); }
      else build(b, "a");
      b.write("test/math.test.js", readFileSync(join(b.cwd, "test/math.test.js"), "utf8").replace("t('one'", "t('renamed'"));
      await b.call("report_done", { summary: "ok" });
    },
    reviewer: async (r) => {
      reviews++;
      sawFlag ||= r.prompt.includes("test/math.test.js (edited)");
      await r.call("review", reviews === 1 ? { approved: false, notes: "Handle empty input" } : { approved: true, notes: "ok" });
    },
  }));
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  const merge = await waitFor(store, floor, "merge");
  assert.equal(reviews, 2);
  assert.ok(sawFeedback && sawFlag);
  assert.match(merge.payload.testChanges, /math\.test\.js \(edited\)/);
});

test("adding to a test file is not reported as a changed test", async (t) => {
  let told = "";
  const { floor, store } = await setup(t, team([task("a")], {
    builder: async (b) => { build(b, "a"); b.write("test/math.test.js", readFileSync(join(b.cwd, "test/math.test.js"), "utf8") + "t('more', () => {});\n"); await b.call("report_done", { summary: "ok" }); },
    reviewer: async (r) => { told = r.prompt; assert.deepEqual(r.options.tools, ["Read", "Glob", "Grep"]); await r.call("review", { approved: true, notes: "ok" }); },
  }));
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  assert.equal((await waitFor(store, floor, "merge")).payload.testChanges, "");
  assert.match(told, /math\.test\.js \(added to\)/);
});

test("two builders changing the same file get a conflict to resolve", async (t) => {
  let resolved = 0, open!: () => void;
  const both = new Promise<void>((r) => { open = r; });
  let started = 0;
  const { floor, store, repo } = await setup(t, team([task("a"), task("b")], { builder: async (b) => {
    if (b.prompt.includes("conflict markers")) {
      resolved++;
      assert.match(readFileSync(join(b.cwd, "math.js"), "utf8"), /<{7}/);
      b.write("math.js", "exports.one = () => 1;\nexports.a = 1;\nexports.b = 1;\n");
    } else {
      const key = keyOf(b)!;
      if (++started === 2) open();
      await both;
      b.write("math.js", `exports.one = () => 1;\nexports.${key} = 1;\n`);
    }
    await b.call("report_done", { summary: "ok" });
  } }));
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await waitFor(store, floor, "merge");
  assert.equal(resolved, 1);
  assert.match(sh(repo, "show", "jech/work:math.js"), /exports\.a = 1;\nexports\.b = 1;/);
});

test("closing mid-task loses no finished work", async (t) => {
  let hang = true;
  const script = team([task("a"), task("b", ["a"])], { builder: async (b) => {
    if (b.prompt.includes("Add b") && hang) { b.write("b.js", "module.exports = () => 'b';\n"); return "hang"; }
    if (b.resumed) { assert.ok(existsSync(join(b.cwd, "b.js")), "unfinished files are still there"); build(b, "b"); }
    else build(b, "a");
    await b.call("report_done", { summary: "ok" });
  } });
  const ctx = await setup(t, script);
  await ctx.floor.startGoal("x");
  await ctx.floor.answer((await waitFor(ctx.store, ctx.floor, "plan")).id, true, "");
  await until("b to be half done", () => { const b = ctx.store.tasks(1).find((x) => x.key === "b"); return b?.status === "building" && b.session_id && existsSync(join(ctx.deps.workRoot, `floor-1-task-${b.id}`, "b.js")); });
  await ctx.floor.close();
  hang = false;
  ctx.floor = await Floor.open(ctx.store.floor(1), ctx.deps);
  await waitFor(ctx.store, ctx.floor, "merge");
  assert.equal(sh(ctx.repo, "show", "jech/work:a.js"), "module.exports = () => 'a';");
});

test("agents cannot leave their folder, use another role's tools, or skip the platform", async (t) => {
  const seen: Record<string, any> = {};
  const { floor, store, dir } = await setup(t, team([task("a")], {
    builder: async (b) => {
      const ask = async (tool_name: string, input: unknown) => JSON.parse((await b.call("approve", { tool_name, input })).text).behavior;
      symlinkSync(dir, join(b.cwd, "escape"));
      seen.inside = await ask("Write", { file_path: join(b.cwd, "src/new.js") });
      seen.outside = await ask("Write", { file_path: join(dir, "repo", "math.js") });
      seen.dots = await ask("Edit", { file_path: "../../repo/math.js" });
      seen.link = await ask("Write", { file_path: join(b.cwd, "escape", "x.js") });
      seen.git = await ask("Edit", { file_path: join(b.cwd, ".git") });
      seen.readOut = await ask("Read", { file_path: "/etc/passwd" });
      seen.review = await b.call("review", { approved: true, notes: "self" });
      seen.plan = await b.call("propose_plan", { summary: "", tasks: [] });
      seen.badToken = (await fetch(b.options.platform!.url, { method: "POST", headers: { authorization: "Bearer nope" }, body: "{}" })).status;
      seen.tools = b.options.tools;
      seen.settings = b.options.settings;
      return "hang";
    },
  }));
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await until("the checks", () => seen.settings);
  assert.deepEqual([seen.inside, seen.outside, seen.dots, seen.link, seen.git, seen.readOut], ["allow", "deny", "deny", "deny", "deny", "deny"]);
  assert.ok(seen.review.error && seen.plan.error);
  assert.equal(seen.badToken, 401);
  assert.deepEqual(seen.tools, ["Read", "Glob", "Grep", "Edit", "Write", "NotebookEdit", "Bash"]);
  assert.equal(seen.settings.sandbox.allowUnsandboxedCommands, false);
  assert.equal(store.tasks(1)[0]!.status, "building");
});

test("commands wait for the owner, and a refusal reaches the agent", async (t) => {
  let answer: any;
  const { floor, store } = await setup(t, team([task("a")], { builder: async (b) => {
    answer = JSON.parse((await b.call("approve", { tool_name: "Bash", input: { command: "curl example.com" } })).text);
    return "hang";
  } }));
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  const a = await waitFor(store, floor, "command");
  assert.equal(floor.agents.find((x) => x.name === a.actor)!.activity, "waiting");
  await floor.answer(a.id, false, "No network please");
  await until("the refusal", () => answer);
  assert.deepEqual(answer, { behavior: "deny", message: "No network please" });
});

test("silent and crashed agents are restarted", async (t) => {
  let runs = 0;
  const { floor, store } = await setup(t, team([task("a")], { builder: async (b) => {
    runs++;
    if (runs === 1) return "hang";
    if (runs === 2) return "crash";
    assert.ok(b.resumed);
    build(b, "a");
    await b.call("report_done", { summary: "ok" });
  } }), { stuckAfterMs: 1500 });
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await waitFor(store, floor, "merge");
  assert.equal(runs, 3);
  assert.equal(store.tasks(1)[0]!.attempts, 0, "restarts are not failed tries");
});

test("hitting the plan limit pauses work without using up a try", async (t) => {
  let runs = 0;
  const { floor, store } = await setup(t, team([task("a")], { builder: async (b) => {
    runs++;
    b.emit({ type: "usage_limit", status: "rejected", window: "five_hour", resetsAt: Date.now() / 1000 + 3600 });
    b.emit({ type: "turn_done", ok: false, result: "limit", turns: 1 });
    return "hang";
  } }));
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await until("the pause", () => floor.usage.pausedUntil && store.tasks(1)[0]!.status === "ready");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(runs, 1);
  assert.equal(store.tasks(1)[0]!.attempts, 0);
});

test("builders can ask the manager, but only a few times", async (t) => {
  const answers: { text: string; error: boolean }[] = [];
  const { floor, store } = await setup(t, team([task("a")], {
    manager: async (m) => {
      if (m.prompt.includes("asks:")) return "Use plain strings.";
      await m.call("propose_plan", { summary: "s", tasks: [task("a")] });
    },
    builder: async (b) => { for (let i = 0; i < 4; i++) answers.push(await b.call("ask_manager", { question: `q${i}` })); return "hang"; },
  }));
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await until("four answers", () => answers.length === 4);
  assert.equal(answers[0]!.text, "Use plain strings.");
  assert.ok(answers[3]!.error);
});

test("main is protected: unsaved changes stop a merge, and new commits are tested first", async (t) => {
  let fixes = "";
  const { floor, store, repo } = await setup(t, team([task("a")], { builder: async (b) => {
    // The second job is to make both sides work together.
    if (b.prompt.includes("Combine with")) { fixes = b.prompt; b.write("math.js", "exports.one = () => 1; // fixed\n"); } else b.write("a.js", "module.exports = 1;\n");
    await b.call("report_done", { summary: "done" });
  } }));
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  const merge = await waitFor(store, floor, "merge");
  writeFileSync(join(repo, "math.js"), "exports.one = () => 5;\n");
  await assert.rejects(floor.answer(merge.id, true, ""), /uncommitted changes/);
  sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "owner breaks a test");
  assert.match(await floor.answer(merge.id, true, "") as string, /Nothing was merged yet/);
  assert.ok(!existsSync(join(repo, "a.js")));
  const again = await waitFor(store, floor, "merge");
  assert.match(fixes, /already merged into your folder[\s\S]*checks fail/);
  await floor.answer(again.id, true, "");
  assert.ok(existsSync(join(repo, "a.js")));
  assert.match(readFileSync(join(repo, "math.js"), "utf8"), /fixed/);
});

test("a plan can be sent back, and stopping a goal cleans up", async (t) => {
  let plans = 0;
  const { floor, store, repo } = await setup(t, team([], {
    manager: async (m) => { plans++; await m.call("propose_plan", { summary: m.prompt.slice(0, 200), tasks: [task(`v${plans}`)] }); },
    builder: async () => "hang",
  }));
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, false, "smaller please");
  const second = await waitFor(store, floor, "plan");
  assert.match(second.payload.summary, /smaller please/);
  assert.deepEqual(store.tasks(1).map((x) => x.key), ["v2"]);
  await floor.answer(second.id, true, "");
  await until("work to start", () => store.tasks(1)[0]!.status === "building" && store.tasks(1)[0]!.session_id);
  await floor.stopGoal();
  assert.equal(store.goal(1).status, "stopped");
  assert.equal(store.tasks(1)[0]!.status, "cancelled");
  assert.equal(sh(repo, "worktree", "list").split("\n").length, 1);
});

test("a merged goal can be undone, but not if main would break or has unsaved changes", async (t) => {
  const { floor, store, repo } = await setup(t, team([task("a")]));
  await floor.startGoal("Add a");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await floor.answer((await waitFor(store, floor, "merge")).id, true, "");
  assert.equal(store.goal(1).merge_sha, sh(repo, "rev-parse", "main"));
  writeFileSync(join(repo, "math.js"), "exports.one = () => 1; // mine\n");
  await assert.rejects(floor.undoGoal(1), /uncommitted changes/);
  writeFileSync(join(repo, "test/uses-a.test.js"), "require('../a.js');\n");
  sh(repo, "add", "-A"); sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "owner now needs a");
  const before = sh(repo, "rev-parse", "main");
  await assert.rejects(floor.undoGoal(1), /checks fail without this change/);
  assert.equal(sh(repo, "rev-parse", "main"), before, "main did not move");
  sh(repo, "rm", "-q", "test/uses-a.test.js"); sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "not any more");
  await floor.undoGoal(1);
  assert.ok(!existsSync(join(repo, "a.js")));
  assert.match(readFileSync(join(repo, "math.js"), "utf8"), /mine/);
  assert.equal(store.goal(1).undone, 1);
  await assert.rejects(floor.undoGoal(1), /already undone/);
  assert.equal(sh(repo, "worktree", "list").split("\n").length, 1);
});
