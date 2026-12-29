import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { App } from "../server/app.ts";
import { Chief } from "../server/core/chief.ts";
import { Company } from "../server/core/company.ts";
import { Floor } from "../server/core/floor.ts";
import { CREWS, everyone, newCrew } from "../server/core/names.ts";
import { checkValue, settingFor, settings } from "../server/core/settings.ts";
import { Store } from "../server/core/store.ts";
import type { Mode } from "../server/core/types.ts";
import { PlatformMcp } from "../server/mcp/server.ts";
import { beforeKinds, fakeEngine, setup, sh, task, until, waitFor, type FakeTurn, type Script } from "./helpers.ts";

const nameOf = (t: FakeTurn) => /You are ([^,]+), /.exec(t.options.instructions!)![1]!;
const keyOf = (t: FakeTurn) => /Your task: Add (\S+)/.exec(t.prompt)?.[1] ?? "fix";
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function build(t: FakeTurn, extra = {}) {
  t.write(`${keyOf(t)}.js`, "module.exports = 1;\n");
  await t.call("report_done", { summary: `Added ${keyOf(t)}`, ...extra });
}
const crew = (over: Partial<Record<FakeTurn["role"], Script>> = {}, tasks = [task("a")]): Script => async (t) => {
  if (over[t.role]) return over[t.role]!(t);
  if (t.role === "builder") return build(t);
  if (t.role === "reviewer") { await t.call("review", { approved: true, notes: "ok" }); return; }
  if (t.role === "adviser") { await t.call("give_advice", { summary: "Fine", findings: [] }); return; }
  if (t.role === "chief") return "Hello.";
  if (/times without success|says the goal still needs/.test(t.prompt)) return "No.";
  await t.call("propose_plan", { summary: "s", tasks });
};
/** A second floor with its own project, sharing the building with the first. */
async function second(t: TestContext, ctx: Awaited<ReturnType<typeof setup>>, name = "Two") {
  const repo = join(ctx.dir, name.toLowerCase());
  mkdirSync(repo);
  writeFileSync(join(repo, "two.test.js"), "require('node:test')('ok', () => {});\n");
  sh(repo, "init", "-q", "-b", "main"); sh(repo, "add", "-A"); sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "start");
  const row = ctx.store.addFloor({ name, repo, main_branch: "main", test_command: "node --test", setup_command: "", model: "fake" });
  const floor = await Floor.open(row, ctx.deps);
  t.after(() => floor.close());
  return { repo, row, floor };
}
const approve = async (ctx: { store: Store }, floor: Floor, kind: "plan" | "merge") => floor.answer((await waitFor(ctx.store, floor, kind)).id, true, "");
const mission = (mode: Mode, over = {}) => ({ text: "Big", finish: "done", mode, maxHours: 5, maxTasks: 10, ...over });

// ---- One building, one limit ----

test("two busy floors never have more people working than the shared limit", async (t) => {
  for (const limit of [2, 3]) await t.test(`limit ${limit}`, async (t) => {
    let now = 0, most = 0;
    const base = crew({}, [task("a"), task("b"), task("c")]);
    const ctx = await setup(t, async (x) => { most = Math.max(most, ++now); await nap(15); try { return await base(x); } finally { now--; } });
    ctx.store.changeSetting(0, "people.atOnce", limit);
    let peak = 0;
    ctx.store.onChange = () => { peak = Math.max(peak, ctx.deps.office.busy); };
    const two = await second(t, ctx);
    await ctx.floor.startGoal("one"); await two.floor.startGoal("two");
    await Promise.all([approve(ctx, ctx.floor, "plan"), approve(ctx, two.floor, "plan")]);
    await Promise.all([waitFor(ctx.store, ctx.floor, "merge"), waitFor(ctx.store, two.floor, "merge")]);
    assert.ok(most <= limit && peak <= limit, `${most} worked and ${peak} had a place at once, with a limit of ${limit}`);
    assert.ok(most >= 2, "they do work side by side");
    assert.equal(ctx.deps.office.busy, 0);
  });
});

test("the floor higher in the owner's order goes first", async (t) => {
  const order: string[] = [];
  let hold = true;
  const base = crew();
  const ctx = await setup(t, async (x) => {
    if (x.role === "manager") order.push(nameOf(x));
    if (x.role === "manager" && x.prompt.includes("first")) { while (hold) await nap(5); }
    return base(x);
  });
  ctx.store.changeSetting(0, "people.atOnce", 1);
  const two = await second(t, ctx, "Two"), three = await second(t, ctx, "Three");
  ctx.store.orderFloors([1, three.row.id, two.row.id]);
  await ctx.floor.startGoal("first"); await until("the first to start", () => order.length === 1);
  await two.floor.startGoal("x"); await three.floor.startGoal("x");
  await until("both to wait", () => ctx.deps.office.inLine === 2);
  assert.equal(two.floor.agents[0]!.detail, "Waiting for a turn");
  hold = false;
  await until("all three", () => order.length === 3);
  assert.deepEqual(order, [ctx.store.floor(1), ctx.store.floor(three.row.id), ctx.store.floor(two.row.id)].map((f) => f.crew.manager));
});

test("with room for one person, asking a colleague never gets anyone stuck", async (t) => {
  let answer = "", found = "";
  const ctx = await setup(t, crew({
    manager: async (m) => { if (m.prompt.includes("asks:")) return "Use strings."; await m.call("propose_plan", { summary: "s", tasks: [task("a")] }); },
    builder: async (b) => {
      answer = (await b.call("ask_manager", { question: "Which type?" })).text;
      found = (await b.call("investigate", { title: "Digger", question: "Where is one() used in this project?" })).text;
      return build(b);
    },
    adviser: async (a) => { await a.call("give_advice", { summary: "Only in the tests.", findings: [] }); },
  }));
  ctx.store.changeSetting(0, "people.atOnce", 1);
  await ctx.floor.startGoal("x"); await approve(ctx, ctx.floor, "plan"); await waitFor(ctx.store, ctx.floor, "merge");
  assert.deepEqual([answer, found], ["Use strings.", "Only in the tests."]);
});

test("when the Claude plan runs out on one floor, every floor waits, and all go on together", async (t) => {
  let limited = false;
  const base = crew();
  const ctx = await setup(t, async (x) => {
    if (x.role === "builder" && !limited) { limited = true; x.emit({ type: "usage_limit", status: "rejected", resetsAt: Date.now() / 1000 + 3600 }); x.emit({ type: "turn_done", ok: false, result: "", turns: 1 }); return "hang"; }
    return base(x);
  });
  const two = await second(t, ctx);
  await ctx.floor.startGoal("x"); await approve(ctx, ctx.floor, "plan");
  await until("the pause", () => ctx.deps.office.paused);
  assert.throws(() => two.floor.draftBrief(), /at its limit/);
  assert.ok(ctx.store.events(two.row.id).some((e) => e.type === "usage"), "the other floor says why it is waiting");
  ctx.floor.setPaused(false);
  await waitFor(ctx.store, ctx.floor, "merge");
});

test("floors keep their people, files and approvals apart", async (t) => {
  const seen: Record<string, string> = {};
  const ctx = await setup(t, crew({ builder: async (b) => { seen[nameOf(b)] = b.cwd; return build(b); } }));
  const two = await second(t, ctx), [one, other] = [ctx.store.floor(1).crew, ctx.store.floor(two.row.id).crew];
  assert.equal(everyone(one).filter((n) => everyone(other).includes(n)).length, 0, "nobody is on both");
  await ctx.floor.startGoal("x"); await two.floor.startGoal("y");
  await approve(ctx, ctx.floor, "plan"); await approve(ctx, two.floor, "plan");
  const mine = await waitFor(ctx.store, ctx.floor, "merge"); await waitFor(ctx.store, two.floor, "merge");
  await assert.rejects(two.floor.answer(mine.id, true, ""), /no such approval/);
  await ctx.floor.answer(mine.id, true, "");
  assert.ok(existsSync(join(ctx.repo, "a.js")) && !existsSync(join(two.repo, "a.js")));
  assert.ok(seen[one.builders[0]!]!.includes("floor-1-") && seen[other.builders[0]!]!.includes(`floor-${two.row.id}-`));
});

test("a hired person is on one floor at a time", async (t) => {
  let now = 0, most = 0;
  const ctx = await setup(t, crew({
    manager: async (m) => { await m.call("propose_plan", { summary: "s", tasks: [{ ...task("a"), assign_to: "Tess" }] }); },
    builder: async (b) => { assert.equal(nameOf(b), "Tess"); most = Math.max(most, ++now); await nap(60); await build(b); now--; },
  }));
  const two = await second(t, ctx), company = new Company(ctx.store), tess = company.hire(ctx.store.floor(1), { preset: "tests", name: "Tess" });
  company.assign(tess, two.row.id, true); ctx.floor.staffMoved(); two.floor.staffMoved();
  await ctx.floor.startGoal("x"); await two.floor.startGoal("y");
  await approve(ctx, ctx.floor, "plan"); await approve(ctx, two.floor, "plan");
  await waitFor(ctx.store, ctx.floor, "merge"); await waitFor(ctx.store, two.floor, "merge");
  assert.equal(most, 1);
});

// ---- Contractors as an extra pair of eyes or hands ----

test("an investigator reads, answers and leaves, and there is a limit", async (t) => {
  let options: any, replies: { text: string; error: boolean }[] = [], tried: any[] = [];
  const ctx = await setup(t, crew({
    manager: async (m) => {
      for (let i = 0; i < 3; i++) replies.push(await m.call("investigate", { title: "Bug investigator", question: `Why does one() return 1? Attempt ${i}` }));
      await m.call("propose_plan", { summary: "s", tasks: [task("a")] });
    },
    adviser: async (a) => {
      options = a.options;
      tried = [JSON.parse((await a.call("approve", { tool_name: "Edit", input: { file_path: join(a.cwd, "math.js") } })).text).behavior, (await a.call("investigate", { title: "x", question: "can I send someone else as well?" })).error];
      await a.call("give_advice", { summary: "It is a constant.", findings: [{ level: "low", what: "Returns 1", where: "math.js:1" }] });
    },
  }));
  ctx.store.changeSetting(0, "scouts.perGoal", 2);
  await ctx.floor.startGoal("x");
  await waitFor(ctx.store, ctx.floor, "plan");
  assert.deepEqual(options.tools, ["Read", "Glob", "Grep"]);
  assert.match(options.instructions, /brought in for one question from Morgan/);
  assert.deepEqual(tried, ["deny", true], "they cannot change files or send others");
  assert.match(replies[0]!.text, /It is a constant\.[\s\S]*math\.js:1/);
  assert.ok(replies[2]!.error);
  assert.deepEqual(ctx.store.employees().map((e) => [e.title, e.access, e.status]), [["Bug investigator", "adviser", "left"], ["Bug investigator", "adviser", "left"]]);
  assert.equal(ctx.floor.agents.length, 4);
  await approve(ctx, ctx.floor, "plan");
  assert.deepEqual((await waitFor(ctx.store, ctx.floor, "merge")).payload.advice, [], "their answers are not advice to the owner");
});

const finds = (over: Partial<Record<FakeTurn["role"], Script>> = {}) => crew({
  manager: async (m) => {
    if (!m.prompt.includes("says the goal still needs")) { assert.ok((await m.call("add_tasks", { staffing: "", tasks: [task("z")] })).error, "only when something was found"); await m.call("propose_plan", { summary: "s", tasks: [task("a")] }); return; }
    const r = await m.call("add_tasks", { staffing: "It needs a page too.", tasks: [{ ...task("b", ["a"]), assign_to: "Page expert" }], contractors: [{ title: "Page expert", brief: "Knows how to build clear pages.", why: "Separate piece" }] });
    assert.equal(r.error, false, r.text);
  },
  builder: async (b) => build(b, keyOf(b) === "a" ? { remaining: "There is no page to show it." } : {}),
  ...over,
});
test("a plan grows when a builder finds missing work, once the owner agrees", async (t) => {
  const ctx = await setup(t, finds());
  await ctx.floor.startGoal("x"); await approve(ctx, ctx.floor, "plan");
  const more = await waitFor(ctx.store, ctx.floor, "more");
  assert.deepEqual([more.payload.found, more.payload.count, more.payload.contractors[0].title], ["There is no page to show it.", 1, "Page expert"]);
  assert.equal(ctx.store.pending(1).some((a) => a.kind === "merge"), false, "the goal waits for the answer");
  assert.equal(ctx.store.tasks(1)[1]!.status, "proposed");
  await ctx.floor.answer(more.id, true, "");
  await waitFor(ctx.store, ctx.floor, "merge");
  assert.deepEqual(ctx.store.tasks(1).map((x) => [x.key, x.status]), [["a", "done"], ["b", "done"]]);
  assert.equal(ctx.store.tasks(1)[1]!.worker, ctx.store.employees()[0]!.name);
});
test("if the owner says no to more work, the goal finishes as planned and nobody is hired", async (t) => {
  const ctx = await setup(t, finds());
  await ctx.floor.startGoal("x"); await approve(ctx, ctx.floor, "plan");
  await ctx.floor.answer((await waitFor(ctx.store, ctx.floor, "more")).id, false, "");
  await waitFor(ctx.store, ctx.floor, "merge");
  assert.deepEqual([ctx.store.tasks(1).length, ctx.store.employees().length], [1, 0]);
});
test("a plan cannot grow past the owner's limits, and a restart drops an unanswered request", async (t) => {
  const never = await setup(t, finds());
  never.store.changeSetting(0, "plan.extensions", 0);
  await never.floor.startGoal("x"); await approve(never, never.floor, "plan");
  await waitFor(never.store, never.floor, "merge");
  assert.ok(never.store.events(1).some((e) => e.type === "found more"), "it is still in the log");
  const ctx = await setup(t, finds());
  await ctx.floor.startGoal("x"); await approve(ctx, ctx.floor, "plan");
  await waitFor(ctx.store, ctx.floor, "more"); await ctx.floor.close();
  ctx.floor = await Floor.open(ctx.store.floor(1), ctx.deps);
  await waitFor(ctx.store, ctx.floor, "merge");
  assert.deepEqual([ctx.store.tasks(1).length, ctx.store.employees().length], [1, 0]);
});

test("the contractor setting decides whether anyone is asked", async (t) => {
  const contract = { title: "Database expert", brief: "Knows how to move data safely.", why: "Nobody here does." };
  for (const [policy, asked] of [["ask", true], ["auto", false], ["off", false]] as const) await t.test(policy, async (t) => {
    let tries = 0, offered = "";
    const ctx = await setup(t, crew({
      manager: async (m) => { offered = m.options.instructions!; if (m.prompt.includes("times without success")) { await m.call("get_help", { contractor: contract }); return; } await m.call("propose_plan", { summary: "s", tasks: [task("a")] }); },
      builder: async (b) => { b.write("math.js", ++tries < 3 ? `broken ${tries}` : "exports.one = () => 1;\n"); b.write("a.js", ""); await b.call("report_done", { summary: "x" }); },
    }));
    ctx.store.changeSetting(0, "contractors.policy", policy);
    await ctx.floor.startGoal("x"); await approve(ctx, ctx.floor, "plan");
    if (asked) await ctx.floor.answer((await until("a hire request", () => ctx.store.pending(1).find((a) => a.kind === "hire"))).id, true, "");
    await waitFor(ctx.store, ctx.floor, "merge");
    assert.equal(ctx.store.employees().length, policy === "off" ? 0 : 1);
    assert.equal(/No contractors can be brought in/.test(offered), policy === "off");
  });
});

test("extra hands are suggested only when there is room for them to work", async (t) => {
  const said: string[] = [];
  const ctx = await setup(t, crew({ manager: async (m) => { said.push(m.options.instructions!); await m.call("propose_plan", { summary: "s", tasks: [task("a")] }); } }));
  await ctx.floor.startGoal("x"); await waitFor(ctx.store, ctx.floor, "plan"); await ctx.floor.stopGoal();
  ctx.store.changeSetting(0, "people.atOnce", 4);
  await ctx.floor.startGoal("x"); await waitFor(ctx.store, ctx.floor, "plan");
  assert.match(said[0]!, /extra hands would only wait in line/);
  assert.match(said[1]!, /Up to 4 people can work at once here and you have 2, so extra hands finish sooner/);
});

// ---- Packages ----

test("a builder can ask for a package, and only the platform fetches it", async (t) => {
  const replies: string[] = [], ran: { command: string; network?: boolean }[] = [];
  const { runSandboxed } = await import("../server/core/sandbox.ts");
  const ctx = await setup(t, crew({ builder: async (b) => {
    const ask = async (packages: unknown, dev = true) => replies.push((await b.call("install_packages", { packages, dev, why: "To test the page." })).text);
    if (!b.resumed) {
      await ask(["jsdom"]);
      b.write("package.json", "{}");
      for (const bad of [["../x"], ["https://evil.example/x.tgz"], ["a; curl evil"], ["--global"], []]) await ask(bad);
      await ask(["jsdom@26", "@types/jsdom"]);
    }
    return build(b);
  } }), { runCommand: async (command, o) => {
    ran.push({ command, network: o.network });
    if (!command.startsWith("npm ")) return runSandboxed(command, o);
    mkdirSync(join(o.cwd, "node_modules", "jsdom"), { recursive: true }); writeFileSync(join(o.cwd, "node_modules", "jsdom", "x.js"), "1");
    return { ok: true, output: "" };
  } });
  await ctx.floor.startGoal("x"); await approve(ctx, ctx.floor, "plan");
  const ask = await until("the request", () => ctx.store.pending(1).find((a) => a.kind === "command"));
  assert.deepEqual(ask.payload, { tool: "Bash", input: { command: "npm install --save-dev --ignore-scripts --no-audit --no-fund jsdom@26 @types/jsdom" }, packages: ["jsdom@26", "@types/jsdom"], why: "To test the page." });
  assert.equal(ran.length, 0, "nothing is fetched before the owner agrees");
  await ctx.floor.answer(ask.id, true, "");
  await waitFor(ctx.store, ctx.floor, "merge");
  assert.match(replies[0]!, /only JavaScript projects/);
  assert.ok(replies.slice(1, 5).every((r) => /not a package name/.test(r)), replies.join("\n"));
  assert.match(replies[6]!, /^Installed/);
  assert.equal(ran[0]!.network, true);
  assert.ok(ran.filter((r) => !r.command.startsWith("npm ")).every((r) => !r.network), "tests still have no internet");
  assert.equal(ctx.store.floor(1).setup_command, "npm ci --ignore-scripts --no-audit --no-fund");
  assert.doesNotMatch(sh(ctx.repo, "ls-tree", "-r", "--name-only", "jech/work"), /node_modules/);
});
test("on Autopilot packages come only if the owner allowed them", async (t) => {
  for (const [policy, expected] of [["ask", /Not allowed/], ["allow", /^Installed/], ["refuse", /Not allowed/]] as const) await t.test(policy, async (t) => {
    let reply = "";
    const ctx = await setup(t, crew({
      manager: async (m) => { if (existsSync(join(m.cwd, "a.js"))) { await m.call("finish_mission", { evidence: "x" }); return; } await m.call("propose_plan", { summary: "s", milestone: "m", tasks: [task("a")] }); },
      builder: async (b) => { b.write("package.json", "{}"); reply = (await b.call("install_packages", { packages: ["left-pad"], why: "x" })).text; return build(b); },
    }), { runCommand: async () => ({ ok: true, output: "" }) });
    ctx.store.changeSetting(0, "packages.policy", policy);
    await ctx.floor.startMission(mission("autopilot")); await waitFor(ctx.store, ctx.floor, "merge");
    assert.match(reply, expected);
  });
});

// ---- Settings ----

test("every setting is sound, and bad values are refused", () => {
  assert.equal(new Set(settings.map((s) => s.key)).size, settings.length);
  for (const s of settings) assert.deepEqual(checkValue(s, s.default), s.default, s.key);
  const bad = (key: string, v: unknown) => assert.throws(() => checkValue(settingFor(key), v), Error, `${key} ${v}`);
  bad("people.atOnce", 0); bad("people.atOnce", 99); bad("people.atOnce", ""); bad("people.atOnce", null); bad("people.atOnce", "two");
  bad("contractors.policy", "always"); bad("notes.keep", "yes"); bad("say.everyone", "x".repeat(2001));
  assert.throws(() => settingFor("sandbox.off"), /no such setting/);
  assert.equal(checkValue(settingFor("missions.hours"), "2.4"), 2.5);
});
test("a floor can differ from the company, and going back restores the company's choice", async (t) => {
  const { store } = await setup(t, crew());
  store.changeSetting(0, "tasks.tries", 4); store.changeSetting(1, "tasks.tries", 2);
  assert.deepEqual([store.setting("tasks.tries", 1), store.setting("tasks.tries", 7), store.setting("tasks.tries")], [2, 4, 4]);
  store.changeSetting(1, "tasks.tries", null);
  assert.equal(store.setting("tasks.tries", 1), 4);
  store.changeSetting(0, "tasks.tries", null);
  assert.equal(store.setting("tasks.tries", 1), 3);
  assert.throws(() => store.changeSetting(1, "people.atOnce", 3), /same for the whole company/);
});
test("settings really change how people work", async (t) => {
  const seen: Record<string, any> = {};
  let refused: any, tries = 0;
  const ctx = await setup(t, crew({
    builder: async (b) => { seen.builder = b.options; refused = JSON.parse((await b.call("approve", { tool_name: "Bash", input: { command: "curl x" } })).text); tries++; b.write("math.js", `broken ${tries}`); await b.call("report_done", { summary: "x" }); },
    manager: async (m) => { seen.manager = m.options; await m.call("propose_plan", { summary: "s", tasks: [task("a")] }); },
  }));
  for (const [k, v] of Object.entries({ "tasks.tries": 1, "model.builder": "opus", "effort.builder": "high", "agents.maxSteps": 50, "say.everyone": "Use British spelling.", "say.builder": "No new packages.", "commands.outside": "refuse", "ask.manager": 0 })) ctx.store.changeSetting(1, k, v);
  await ctx.floor.startGoal("x"); await approve(ctx, ctx.floor, "plan"); await waitFor(ctx.store, ctx.floor, "blocked");
  assert.equal(tries, 1);
  assert.deepEqual([seen.builder.model, seen.builder.effort, seen.builder.maxTurns], ["opus", "high", 50]);
  assert.deepEqual([seen.manager.model, seen.manager.effort], ["fake", undefined]);
  assert.match(seen.builder.instructions, /Standing instructions from the owner:\nUse British spelling\.\nNo new packages\.$/);
  assert.doesNotMatch(seen.manager.instructions, /No new packages/);
  assert.equal(refused.behavior, "deny");
  assert.ok(!seen.builder.allowedTools.includes("mcp__jech__ask_manager"));
});

// ---- Work in line ----

test("work given to a busy floor waits, starts by itself, and can be taken out", async (t) => {
  const ctx = await setup(t, crew());
  const goal = (text: string) => ({ kind: "goal" as const, text, finish: "", mode: "milestone" as Mode, max_hours: 0, max_tasks: 0, max_contractors: 0 });
  assert.equal(await ctx.floor.request(goal("one")), "started");
  assert.equal(await ctx.floor.request(goal("two")), "queued");
  assert.equal(await ctx.floor.request({ ...goal("three"), kind: "mission", finish: "f", max_hours: 1, max_tasks: 3 }), "queued");
  await assert.rejects(ctx.floor.request(goal(" ")), /describe a goal/);
  ctx.floor.dropQueued(ctx.store.queue(1)[1]!.id);
  await approve(ctx, ctx.floor, "plan"); await approve(ctx, ctx.floor, "merge");
  await until("the second goal", () => ctx.store.activeGoal(1)?.text === "two");
  assert.equal(ctx.store.queue(1).length, 0);
  await ctx.floor.request(goal("four")); ctx.floor.setPaused(true); await ctx.floor.stopGoal(); await nap(80);
  assert.equal(ctx.store.activeGoal(1), undefined, "a paused floor starts nothing");
  ctx.floor.setPaused(false);
  await until("the fourth goal", () => ctx.store.activeGoal(1)?.text === "four");
});

// ---- The app ----

async function openApp(t: TestContext, script: Script) {
  const ctx = await setup(t, script);
  await ctx.floor.close();
  const mcp = new PlatformMcp<any>([...Floor.tools(), ...Chief.tools()]); await mcp.listen(); t.after(() => mcp.close());
  const app = new App({ ...ctx.deps, mcp, engine: fakeEngine(script) }, "k", ctx.dir), url = `http://localhost:${await app.start(0)}/api/`;
  t.after(() => app.close());
  const headers = { cookie: "jech_key=k", "content-type": "application/json" };
  const post = async (path: string, body: unknown = {}, floor = 0): Promise<any> => { const r = await fetch(`${url}${path}?floor=${floor}`, { method: "POST", headers, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json() as any) }; };
  const state = async (floor = 0) => { const r = await fetch(`${url}stream?floor=${floor}`, { headers }), rd = r.body!.getReader(); const s = JSON.parse(new TextDecoder().decode((await rd.read()).value).split("\n\n")[0]!.slice(6)); await rd.cancel(); return s; };
  const when = async (what: string, get: (s: any) => any, floor = 0) => { for (let i = 0; i < 600; i++) { const v = get(await state(floor)); if (v) return v; await nap(20); } throw new Error(`timed out: ${what}`); };
  const add = async (name: string) => {
    const repo = join(ctx.dir, name); mkdirSync(repo); writeFileSync(join(repo, "x.test.js"), "require('node:test')('ok', () => {});\n");
    sh(repo, "init", "-q", "-b", "main"); sh(repo, "add", "-A"); sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "s");
    return post("floors", { repo, testCommand: "node --test", model: "haiku" });
  };
  return { ...ctx, post, state, when, add };
}

test("the lobby shows every floor, and answers approvals wherever they are", async (t) => {
  const { post, state, when, add, store } = await openApp(t, crew());
  const { floor: two } = await add("shop");
  assert.match((await add("Shop")).error ?? "", /^$/); // Same name, another folder.
  let s = await state();
  assert.deepEqual(s.building.map((f: any) => f.name), ["Sample", "shop", "Shop 2"]);
  assert.equal(new Set(s.building.flatMap((f: any) => f.people.map((p: any) => p.name))).size, 12);
  await post("goal", { text: "one" }, 1); await post("goal", { text: "two" }, two);
  const plans = await when("both plans", (x) => x.needs.length === 2 && x.needs);
  assert.deepEqual(plans.map((a: any) => a.floorName).sort(), ["Sample", "shop"]);
  for (const a of plans) assert.equal((await post(`approvals/${a.id}`, { ok: true })).status, 200);
  const merges = await when("both merges", (x) => x.needs.filter((a: any) => a.kind === "merge").length === 2 && x.needs);
  s = await state();
  assert.deepEqual(s.building.slice(0, 2).map((f: any) => [f.state, f.needs, f.doing]), [["waiting", 1, "one"], ["waiting", 1, "two"]]);
  assert.match((await post("floor/leave", {}, two)).error, /current work first/);
  await post(`approvals/${merges[0].id}`, { ok: true }); await post(`approvals/${merges[1].id}`, { ok: true });
  assert.equal((await post("floor/leave", {}, two)).status, 200);
  s = await state();
  assert.deepEqual([s.building.length, s.past.map((p: any) => [p.name, p.merged])], [2, [["shop", 1]]]);
  assert.equal(store.goals(1)[0]!.status, "complete");
  await post("floors/order", { ids: [3, 1] });
  assert.deepEqual((await state()).building.map((f: any) => f.id), [3, 1]);
  assert.match((await post("floors/order", { ids: [3] })).error, /try again/);
  assert.equal((await post("goal", { text: "x" }, 99)).error, "that floor is not open");
});

test("Valerie suggests and never starts anything, and the owner can change what she suggests", async (t) => {
  let options: any, prompt = "", replies: any[] = [];
  const { post, state, when, store } = await openApp(t, crew({ chief: async (v) => {
    options = v.options; prompt = v.prompt;
    replies = [await v.call("look_at_floor", { floor: "sample" }), await v.call("suggest_work", { floor: "Nowhere", kind: "goal", text: "Do something", mode: "milestone", why: "x" }), await v.call("propose_plan", { summary: "", tasks: [] }), await v.call("approve", { tool_name: "Read", input: { file_path: "/etc/passwd" } }),
      await v.call("suggest_work", { floor: "Sample", kind: "goal", text: "Add subtraction", mode: "autopilot", why: "It is the maths project.", hires: [{ preset: "tests" }] })];
    return "I suggest the Sample floor.";
  } }));
  await post("desk", { text: "I want subtraction" });
  const desk = await when("her answer", (s) => !s.chiefBusy && s.desk.length === 2 && s.desk), offer = desk[1].offers[0];
  assert.deepEqual([options.tools, options.allowedTools], [[], ["look_at_floor", "suggest_work", "suggest_fix", "ask_floor", "suggest_floor", "find_folder", "suggest_reopen", "suggest_close"].map((n) => `mcp__jech__${n}`)]);
  assert.match(prompt, /Floor "Sample", run by Morgan\.[\s\S]*Free\.[\s\S]*I want subtraction/);
  assert.equal(replies[1].error, true); assert.equal(replies[2].error, true, "she has no floor's tools"); assert.equal(JSON.parse(replies[3].text).behavior, "deny");
  assert.equal(offer.work.mode, "milestone", "Autopilot is only for missions");
  assert.equal(store.goals(1).length, 0, "nothing started");
  assert.equal((await post(`desk/${desk[1].id}/offers/${offer.id}`, { ok: true, text: "Add subtraction for whole numbers", hires: [{ index: 0, name: "Morgan" }] })).status, 400, "a taken name");
  const done = await post(`desk/${desk[1].id}/offers/${offer.id}`, { ok: true, text: "Add subtraction for whole numbers", hires: [{ index: 0, name: "Tess" }] });
  assert.deepEqual([done.started, done.floor], ["started", 1]);
  assert.equal(store.goals(1)[0]!.text, "Add subtraction for whole numbers");
  assert.deepEqual(store.staff(1).map((e) => e.name), ["Tess"]);
  assert.match((await post(`desk/${desk[1].id}/offers/${offer.id}`, { ok: true })).error, /already answered/);
  assert.deepEqual([(await state()).desk[1].offers[0].status, (await state()).desk[1].offers[0].result], ["accepted", "started"]);
  await post("desk/clear");
  assert.deepEqual([(await state()).desk, store.meta("chief.session")], [[], null]);
});

test("a problem with Valerie is said plainly and does not stop the next question", async (t) => {
  let calls = 0;
  const { post, when } = await openApp(t, crew({ chief: async () => (++calls <= 2 ? "crash" : "Hello again.") }));
  await post("desk", { text: "Hi" });
  await when("the problem", (s) => !s.chiefBusy && s.desk.at(-1).who === "Platform");
  await post("desk", { text: "Hi?" });
  const last = await when("an answer", (s) => !s.chiefBusy && s.desk.at(-1).who === "Valerie" && s.desk.at(-1));
  assert.equal(last.text, "Hello again.");
  assert.match((await post("desk", { text: " " })).error, /what you need/);
});

// ---- Names, and older history ----

test("every floor gets people nobody has met", () => {
  const taken: string[] = [];
  for (let i = 0; i < 20; i++) { const c = newCrew(taken); assert.ok(!everyone(c).some((n) => taken.includes(n))); taken.push(...everyone(c)); }
  assert.equal(new Set(CREWS.flatMap(everyone)).size, CREWS.length * 4);
});
test("when the building opens, the last used floor keeps its team and other floors' history follows their new names", (t) => {
  const file = join(homedir(), ".jech", "tests", `crews-${process.pid}.db`);
  mkdirSync(join(homedir(), ".jech", "tests"), { recursive: true });
  const old = new Store(file);
  const floor = (name: string) => old.addFloor({ name, repo: `/${name}`, main_branch: "main", test_command: "x", setup_command: "", model: "haiku" }).id;
  const [one, two] = [floor("one"), floor("two")];
  for (const id of [one, two]) { const g = old.addGoal(id, "g").id; old.replacePlan(g, [task("a")]); old.moveTask(old.tasks(g)[0]!.id, "ready"); old.moveTask(old.tasks(g)[0]!.id, "building", { worker: "Robin" }); old.log(id, "Morgan", "plan", "p"); old.log(id, "Tess", "joined", "x"); }
  old.updateFloor(one, { archived: 1 });
  old.close();
  const db = new DatabaseSync(file);
  db.exec(`${beforeKinds} DROP TABLE settings; DROP TABLE queue; DROP TABLE desk; DROP TABLE meta; ALTER TABLE floors DROP COLUMN crew; ALTER TABLE floors DROP COLUMN position; PRAGMA user_version = 3`);
  db.close();
  const store = new Store(file);
  t.after(() => { store.close(); for (const x of ["", "-wal", "-shm"]) rmSync(file + x, { force: true }); });
  assert.equal(store.floor(two).crew.manager, "Morgan");
  assert.equal(store.tasks(2)[0]!.worker, "Robin");
  const { crew: c } = store.floor(one);
  assert.notEqual(c.manager, "Morgan");
  assert.equal(store.tasks(1)[0]!.worker, c.builders[0]);
  assert.deepEqual(store.events(one).map((e) => e.actor), [c.manager, "Tess"], "hired people keep their names");
});
