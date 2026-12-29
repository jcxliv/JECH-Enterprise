import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Floor } from "../server/core/floor.ts";
import { reports } from "../server/core/reports.ts";
import { progress } from "../server/game/progress.ts";
import { setup, sh, simple, startApp, task, until, waitFor, type FakeTurn, type Script } from "./helpers.ts";

const isIntern = (t: FakeTurn) => t.options.instructions!.includes("an intern at the quick desk");
const asks = (t: FakeTurn) => t.options.instructions!.includes("You answer the owner's question");
/** Interns do what `intern` says; everyone else does the simplest thing that works. */
const desk = (intern: Script, over: Parameters<typeof simple>[0] = {}, tasks?: unknown[]): Script => { const rest = simple(over, tasks); return (t) => (isIntern(t) ? intern(t) : rest(t)); };
const fixes = (file = "two.js", text = "module.exports = 2;\n"): Script => async (t) => { t.write(file, text); await t.call("report_done", { summary: "Two is there now." }); };
const over = (store: any, id: number, status = "done") => until(`ticket ${id} to be ${status}`, () => store.ticket(id).status === status && store.ticket(id));
const branches = (repo: string) => sh(repo, "branch", "--list", "jech/quick-*");

test("a quick fix is tested, reviewed and merged by itself, and can be undone", async (t) => {
  let reviewed = "";
  const { floor, store, repo } = await setup(t, desk(fixes(), { reviewer: async (r) => { reviewed = r.prompt; await r.call("review", { approved: true, notes: "ok" }); } }));
  const { id } = floor.quick.add("fix", "Add the number two");
  const done = await over(store, id);
  assert.ok(existsSync(join(repo, "two.js")));
  assert.match(sh(repo, "log", "-1", "--format=%s"), /^Quick fix: Add the number two$/);
  assert.match(reviewed, /Add the number two[\s\S]*official tests passed[\s\S]*module\.exports = 2/);
  assert.ok(done.worker && !store.employees().length, "interns are not on the payroll");
  await until("the intern to leave", () => floor.agents.length === 4);
  assert.equal(branches(repo), "", "nothing is left behind");
  assert.equal(store.pending(1).length, 0, "the owner was not asked");
  assert.equal(progress(store, 1).floor.xp, 5);
  assert.match(await floor.quick.diff(id), /\+module\.exports = 2/);
  await floor.quick.undo(id);
  assert.ok(!existsSync(join(repo, "two.js")));
  assert.equal(progress(store, 1).floor.xp, 0);
  await assert.rejects(floor.quick.undo(id), /already undone/);
});

test("a fix goes into main while the team builds, and their work is combined with it later", async (t) => {
  let release = () => {}; const held = new Promise<void>((r) => { release = r; });
  const { floor, store, repo } = await setup(t, desk(fixes(), { builder: async (b) => { await held; b.write("a.js", "module.exports = 'a';\n"); await b.call("report_done", { summary: "a" }); } }));
  await floor.startGoal("Add a");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await until("the builder", () => floor.agents.some((a) => a.role === "builder" && a.activity !== "idle"));
  const { id } = floor.quick.add("fix", "Add the number two");
  await over(store, id);
  assert.ok(existsSync(join(repo, "two.js")) && !existsSync(join(repo, "a.js")), "only the fix is in");
  release();
  await floor.answer((await waitFor(store, floor, "merge")).id, true, "");
  assert.ok(existsSync(join(repo, "two.js")) && existsSync(join(repo, "a.js")));
});

test("a mission on Autopilot takes a quick fix in before its next milestone", async (t) => {
  let release = () => {}, sawFix: boolean[] = []; const held = new Promise<void>((r) => { release = r; });
  const { floor, store, repo } = await setup(t, desk(fixes(), {
    builder: async (b) => { const key = /Your task: Add (\S+)/.exec(b.prompt)![1]!; if (key === "a") await held; sawFix.push(existsSync(join(b.cwd, "two.js"))); b.write(`${key}.js`, "module.exports = 1;\n"); await b.call("report_done", { summary: key }); },
    manager: async (m) => { const next = ["a", "b"].find((k) => !existsSync(join(m.cwd, `${k}.js`))); await (next ? m.call("propose_plan", { summary: next, milestone: next, tasks: [task(next)] }) : m.call("finish_mission", { evidence: "both" })); },
  }));
  await floor.startMission({ text: "a and b", finish: "both exist", mode: "autopilot", maxHours: 1, maxTasks: 5 });
  await until("the builder", () => floor.agents.some((a) => a.role === "builder" && a.activity !== "idle"));
  const { id } = floor.quick.add("fix", "Add the number two");
  await over(store, id);
  const main = sh(repo, "rev-parse", "main");
  release();
  const card = await waitFor(store, floor, "merge");
  assert.deepEqual(sawFix, [false, true]);
  assert.equal(sh(repo, "rev-parse", "main"), main, "the mission itself did not touch main");
  await floor.answer(card.id, true, "");
  for (const f of ["a.js", "b.js", "two.js"]) assert.ok(existsSync(join(repo, f)), f);
});

test("stopping the team's goal leaves a quick fix alone", async (t) => {
  let release = () => {}; const held = new Promise<void>((r) => { release = r; });
  const { floor, store, repo } = await setup(t, desk(async (i) => { await held; return fixes()(i); }, { builder: async () => "hang" }));
  await floor.startGoal("Add a");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  const { id } = floor.quick.add("fix", "Add the number two");
  await until("the intern", () => store.ticket(id).session_id);
  await floor.stopGoal();
  release();
  await over(store, id);
  assert.ok(existsSync(join(repo, "two.js")));
});

test("a fix that is sent back gets one more try, and then goes to the team as a goal", async (t) => {
  const asked: string[] = [];
  const { floor, store, repo } = await setup(t, desk(async (i) => { asked.push(i.prompt); return fixes("two.js", `module.exports = ${asked.length};\n`)(i); }, { reviewer: async (r) => { await r.call("review", { approved: !r.prompt.includes("A quick fix"), notes: "It should be a function" }); } }));
  const { id } = floor.quick.add("fix", "Add the number two");
  const card = await waitFor(store, floor, "handover");
  assert.equal(asked.length, 2);
  assert.match(asked[1]!, /It should be a function/);
  assert.match(card.payload.why, /after 2 tries/);
  assert.ok(!existsSync(join(repo, "two.js")));
  await floor.answer(card.id, true, "Add the number two as a function");
  assert.equal(store.ticket(id).status, "handed");
  assert.equal(store.lastGoal(1)!.text, "Add the number two as a function");
});

test("an intern says when it is too big, and a change that grew is not merged", async (t) => {
  const { floor, store, repo } = await setup(t, desk(async (i) => {
    if (i.prompt.includes("login")) { await i.call("too_big", { why: "It needs accounts.", goal: "Add a login with accounts" }); return; }
    for (let n = 0; n < 9; n++) i.write(`many${n}.js`, "module.exports = 1;\n");
    await i.call("report_done", { summary: "Done everywhere" });
  }));
  const a = floor.quick.add("fix", "Add a login");
  const first = await waitFor(store, floor, "handover");
  assert.equal(first.payload.goal, "Add a login with accounts");
  await floor.answer(first.id, false, "");
  assert.equal(store.ticket(a.id).status, "dropped");
  floor.quick.add("fix", "Rename everything");
  const second = await waitFor(store, floor, "handover");
  assert.match(second.payload.why, /9 files/);
  assert.ok(!existsSync(join(repo, "many0.js")));
});

test("the owner can ask to merge fixes themselves: always, or for one ticket", async (t) => {
  let release = () => {}; const held = new Promise<void>((r) => { release = r; });
  const { floor, store, repo } = await setup(t, desk(async (i) => { if (i.prompt.includes("three")) { await held; return fixes("three.js", "module.exports = 3;\n")(i); } return fixes()(i); }));
  store.changeSetting(1, "quick.merge", "ask");
  const { id } = floor.quick.add("fix", "Add the number two");
  const card = await waitFor(store, floor, "quick");
  assert.deepEqual(card.payload.files, ["two.js"]);
  assert.ok(!existsSync(join(repo, "two.js")));
  assert.match(await floor.quick.diff(id), /\+module\.exports = 2/);
  const twice = await Promise.allSettled([floor.answer(card.id, true, ""), floor.answer(card.id, true, "")]);
  assert.deepEqual(twice.map((x) => x.status), ["fulfilled", "rejected"]);
  assert.equal(sh(repo, "rev-list", "--count", "--merges", "main"), "1");
  assert.ok(existsSync(join(repo, "two.js")));
  store.changeSetting(1, "quick.merge", null);
  const other = floor.quick.add("fix", "Add the number three");
  await until("the intern", () => store.ticket(other.id).session_id);
  floor.quick.setHold(other.id, true);
  release();
  const kept = await waitFor(store, floor, "quick");
  await floor.answer(kept.id, false, "");
  assert.equal(store.ticket(other.id).status, "dropped");
  assert.ok(!existsSync(join(repo, "three.js")));
  assert.equal(branches(repo), "");
});

test("without automatic tests a fix always waits for the owner", async (t) => {
  const { floor, store } = await setup(t, desk(fixes()));
  store.updateFloor(1, { test_command: "", checks: "review" });
  floor.quick.add("fix", "Add the number two");
  await waitFor(store, floor, "quick");
});

test("the owner's words send a fix back, and it asks again when it is done", async (t) => {
  const asked: string[] = [];
  const { floor, store, repo } = await setup(t, desk(async (i) => { asked.push(i.prompt); return fixes("two.js", `module.exports = ${asked.length + 1};\n`)(i); }));
  store.changeSetting(1, "quick.merge", "ask");
  floor.quick.add("fix", "Add the number two");
  const first = await waitFor(store, floor, "quick");
  await floor.answer(first.id, false, "Make it three");
  const second = await until("another card", () => store.pending(1).find((a) => a.kind === "quick" && a.id !== first.id));
  assert.match(asked[1]!, /Make it three/);
  await floor.answer(second.id, true, "");
  assert.match(readFileSync(join(repo, "two.js"), "utf8"), /3/);
});

test("cancelling stops the intern and leaves nothing behind", async (t) => {
  const { floor, store, repo } = await setup(t, desk(async (i) => { i.write("two.js", "x\n"); return "hang"; }));
  const { id } = floor.quick.add("fix", "Add the number two");
  await until("the intern", () => store.ticket(id).session_id);
  await floor.quick.cancel(id);
  assert.equal(store.ticket(id).status, "dropped");
  assert.equal(branches(repo), "");
  assert.equal(floor.agents.length, 4);
  await assert.rejects(floor.quick.cancel(id), /over already/);
});

test("unsaved changes in the owner's copy keep a fix waiting instead of losing it", async (t) => {
  const { floor, store, repo } = await setup(t, desk(fixes()));
  writeFileSync(join(repo, "math.js"), "exports.one = () => 1; // mine\n");
  floor.quick.add("fix", "Add the number two");
  const card = await waitFor(store, floor, "quick");
  assert.match(card.payload.trouble, /uncommitted changes/);
  await assert.rejects(floor.answer(card.id, true, "") as Promise<unknown>, /uncommitted changes/);
  sh(repo, "checkout", "--", "math.js");
  await floor.answer(card.id, true, "");
  assert.ok(existsSync(join(repo, "two.js")));
});

test("a question is answered from the project, and whoever answers can only read", async (t) => {
  let tools: string[] = [], tried = "";
  const { floor, store, repo } = await setup(t, desk(async (i) => { tools = i.options.tools!; tried = (await i.call("report_done", { summary: "x" })).text; return `one() gives ${/=> (\d)/.exec(readFileSync(join(i.cwd, "math.js"), "utf8"))![1]}.`; }));
  const { id } = floor.quick.add("question", "What does one() give?");
  assert.equal((await over(store, id)).result, "one() gives 1.");
  assert.deepEqual(tools, ["Read", "Glob", "Grep"]);
  assert.match(tried, /unknown tool/);
  assert.equal(sh(repo, "rev-list", "--count", "main"), "1");
  assert.throws(() => floor.quick.add("question", " "), /ask something/);
  assert.throws(() => floor.quick.add("wish", "hello there"), /question or a quick fix/);
});

test("however many tickets there are, the team keeps a place to work", async (t) => {
  let now = 0, most = 0; const order: string[] = [];
  const { floor, store } = await setup(t, desk(async (i) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 40)); now--; order.push("intern"); return asks(i) ? "Yes." : fixes(`f${order.length}.js`)(i); }, { builder: async (b) => { order.push("team"); b.write("a.js", "module.exports = 1;\n"); await b.call("report_done", { summary: "a" }); } }));
  await floor.startGoal("Add a");
  for (let n = 0; n < 6; n++) floor.quick.add(n % 2 ? "fix" : "question", `Number ${n}, please`);
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await waitFor(store, floor, "merge");
  assert.equal(most, 1, "with two places in the building, interns use one");
  assert.ok(order.indexOf("team") >= 0 && order.indexOf("team") < 5, order.join());
});

test("tickets survive a restart", async (t) => {
  let stuck = true;
  const ctx = await setup(t, desk(async (i) => (stuck ? "hang" : fixes()(i))));
  const { id } = ctx.floor.quick.add("fix", "Add the number two");
  await until("the intern", () => ctx.store.ticket(id).session_id);
  await ctx.floor.close();
  assert.equal(ctx.store.ticket(id).status, "waiting");
  stuck = false;
  ctx.floor = await Floor.open(ctx.store.floor(1), ctx.deps);
  await over(ctx.store, id);
  assert.ok(existsSync(join(ctx.repo, "two.js")));
});

test("a script that edits files is turned down without asking the owner", async (t) => {
  const said: string[] = [];
  const { floor, store } = await setup(t, simple({ builder: async (b) => {
    for (const command of ["cat > a.js <<'EOF'\nmodule.exports = 1;\nEOF", "python3 - <<E\nprint(1)\nE"]) said.push((await b.call("approve", { tool_name: "Bash", input: { command } })).text);
    b.write("a.js", "module.exports = 1;\n"); await b.call("report_done", { summary: "a" });
  } }));
  await floor.startGoal("Add a");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await waitFor(store, floor, "merge");
  assert.equal(said.length, 2);
  for (const s of said) assert.match(s, /deny[\s\S]*Edit and Write tools/);
  assert.ok(!store.events(1).some((e) => e.type === "refused"));
});

// ---- Lessons ----

/** The reviewer sends the first version back, so there is something to learn. */
function learners(suggest: (m: FakeTurn) => Promise<unknown>, seen: { looked: number; builder: string[] }, trouble = true): Script {
  let first = trouble;
  return simple({
    reviewer: async (r) => { const send = first; first = false; await r.call("review", { approved: !send, notes: send ? "Every label needs a Spanish text too" : "ok" }); },
    builder: async (b) => { seen.builder.push(b.options.instructions!); const key = /Your task: Add (\S+)/.exec(b.prompt)?.[1]; if (key) b.write(`${key}.js`, "module.exports = 1;\n"); await b.call("report_done", { summary: "done" }); },
    manager: async (m) => { if (m.prompt.includes("These things went wrong")) { seen.looked++; await suggest(m); return; } await m.call("propose_plan", { summary: "s", tasks: [task(m.prompt.includes("Second") ? "b" : "a")] }); },
  });
}
const goal = async (ctx: any, text: string) => { await ctx.floor.startGoal(text); await ctx.floor.answer((await waitFor(ctx.store, ctx.floor, "plan")).id, true, ""); await ctx.floor.answer((await waitFor(ctx.store, ctx.floor, "merge")).id, true, ""); };

test("the team suggests lessons after trouble, and they count only once the owner keeps them", async (t) => {
  const seen = { looked: 0, builder: [] as string[] }; let prompt = "";
  const ctx = await setup(t, learners(async (m) => { prompt = m.prompt; await m.call("suggest_lessons", { lessons: [{ text: "Every new label needs an English and a Spanish text.", why: "A label was missing in Spanish." }, { text: "Prefer short functions here.", why: "x" }] }); }, seen));
  await goal(ctx, "First");
  const [one, two] = await until("suggestions", () => ctx.store.lessons(1).length === 2 && ctx.store.lessons(1));
  assert.match(prompt, /Every label needs a Spanish text too/);
  assert.ok(!seen.builder.some((i) => i.includes("handbook")));
  ctx.floor.decideLesson(one!.id, true, "Every new label needs an English and a Spanish text, in strings.js.");
  ctx.floor.decideLesson(two!.id, false);
  await goal(ctx, "Second");
  assert.match(seen.builder.at(-1)!, /handbook[\s\S]*- Every new label needs an English and a Spanish text, in strings\.js\./);
  assert.ok(!seen.builder.at(-1)!.includes("Prefer short functions"));
  assert.equal(seen.looked, 1, "the second goal went well, so nobody looked back");
  const { quality } = reports(ctx.store, 1);
  assert.deepEqual(quality.tasks.map((x) => x.first), [false, true]);
  assert.equal(quality.lessons.length, 1);
});

test("a dropped lesson does not come back, and the handbook stays short", async (t) => {
  const seen = { looked: 0, builder: [] as string[] };
  const { floor, store } = await setup(t, learners(async () => {}, seen));
  store.addLesson({ floor_id: 1, kind: "lesson", text: "Use tabs for indenting files.", why: "", by: "Morgan" });
  floor.decideLesson(1, false);
  floor.addLesson("The page has no build step.");
  await goal({ floor, store }, "First");
  await until("the look back", () => seen.looked === 1 && store.events(1).some((e) => e.type === "looked back"));
  const c = { name: "Morgan", outcome: {} } as any;
  (floor as any).suggestLessons(c, { lessons: [{ text: "use tabs for indenting files." }, { text: "Dates are stored as text." }], outdated: [{ id: 2, why: "There is one now" }] });
  assert.deepEqual(store.lessons(1).filter((l) => l.status === "suggested").map((l) => [l.kind, l.text]), [["lesson", "Dates are stored as text."], ["remove", "The page has no build step."]]);
  assert.throws(() => (floor as any).suggestLessons({ name: "Morgan", outcome: {} }, { lessons: [{ text: "Short and fine as it is." }, { text: "x".repeat(241) }] }), /240 letters/);
  assert.equal(store.lessons(1).length, 4, "nothing is kept from a refused suggestion");
  floor.decideLesson(4, true);
  assert.equal(store.lessons(1).find((l) => l.id === 2)!.status, "dropped");
  assert.throws(() => floor.addLesson("short"), /full sentence/);
  for (let n = 0; n < 15; n++) floor.addLesson(`Lesson number ${n} about this project.`);
  assert.throws(() => floor.addLesson("One lesson too many for this book."), /holds 15 lessons/);
});

test("a better job description is only a suggestion until the owner agrees", async (t) => {
  const { floor, store } = await setup(t, simple());
  const e = store.addEmployee({ name: "Ines", title: "Designer", brief: "Make the pages look good and consistent.", access: "maker", runs: "asked", kind: "full", status: "active" }, 1);
  (floor as any).suggestLessons({ name: "Morgan", outcome: {} }, { lessons: [], job: { name: "ines", text: "Make the pages look good and consistent, and check them on a phone first.", why: "Two pages broke on phones." } });
  assert.equal(store.employee(e.id).brief, "Make the pages look good and consistent.");
  floor.decideLesson(1, true);
  assert.match(store.employee(e.id).brief, /phone first/);
  assert.equal(store.lessons(1)[0]!.before, "Make the pages look good and consistent.");
});

// ---- Valerie and the pages ----

test("Valerie passes questions on, suggests quick fixes, and the answers come back to her desk", async (t) => {
  const { store, post, state, when, ask, dir } = await startApp(t, desk(async (i) => (asks(i) ? "It is blue." : fixes()(i)), { chief: async (c) => {
    if (c.prompt.includes("What colour")) { await c.call("ask_floor", { floor: "Shop", question: "What colour is the button?" }); return "I asked the Shop floor."; }
    await c.call("suggest_fix", { floor: "shop", text: "Add the number two", why: "It is small." }); return "Here is a quick fix.";
  } }));
  const { project } = await import("./helpers.ts");
  const { floor } = await post("floors", { mode: "existing", path: project(join(dir, "shop")), name: "Shop", check: "command", testCommand: "node --test" });
  await ask("What colour is the button on Shop?");
  assert.match((await when("the answer", (s) => s.desk.find((d: any) => d.text.includes("It is blue.")))).text, /an intern on Shop/);
  const offer = (await ask("Add the number two to Shop")).offers[0];
  assert.equal(offer.action, "fix");
  assert.equal(store.tickets(floor).length, 1, "a fix waits for the owner's yes");
  const row = (await state()).desk.at(-1);
  await post(`desk/${row.id}/offers/${offer.id}`, { ok: true, text: "Add the number two, please" });
  await when("the news", (s) => s.desk.find((d: any) => d.text.includes("on Shop is done")));
  const card = (await state()).building[0];
  assert.deepEqual(card.quick, { open: 0, today: 1 });
  const { tickets } = await state(floor);
  assert.deepEqual(tickets.map((x: any) => [x.kind, x.status, x.text]), [["question", "done", "What colour is the button?"], ["fix", "done", "Add the number two, please"]]);
});

test("the Reports page gets goals and missions with what happened in them", async (t) => {
  const { floor, store } = await setup(t, simple());
  await goal({ floor, store }, "First");
  const { work } = reports(store, 1);
  assert.equal(work.length, 1);
  assert.deepEqual([work[0]!.status, work[0]!.firstTry, work[0]!.tasks[0]!.done, work[0]!.tasks[0]!.tries], ["merged", 1, true, 1]);
  await floor.undoGoal(1);
  assert.equal(reports(store, 1).work[0]!.status, "undone");
});
