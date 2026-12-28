import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { App } from "../server/app.ts";
import { kindOf, kinds } from "../server/core/kinds.ts";
import { runSandboxed } from "../server/core/sandbox.ts";
import { presets } from "../server/core/staff.ts";
import { createProject, detect, folderName, listFolders, lookAt, shown, startGit, toPath } from "../server/project/folders.ts";
import { git, Repo } from "../server/core/git.ts";
import { project, sh, simple, startApp, task, type FakeTurn } from "./helpers.ts";

test("paths can be typed the Windows way", () => {
  assert.equal(toPath("C:\\Users\\Ann\\my app"), "/mnt/c/Users/Ann/my app");
  assert.equal(toPath('"d:/work"'), "/mnt/d/work");
  assert.equal(toPath("\\\\wsl.localhost\\Ubuntu\\home\\ann\\app"), "/home/ann/app");
  assert.equal(toPath("~/app"), join(homedir(), "app"));
  assert.equal(shown("/mnt/c/Users/Ann/app"), "C:\\Users\\Ann\\app");
  assert.equal(shown(join(homedir(), "app")), "~/app");
  assert.equal(folderName("Zoë's Meal Planner!"), "zoes-meal-planner");
  assert.deepEqual([folderName("???"), folderName("con"), folderName("../../etc")], ["", "", "etc"]);
});

test("every new project starts with checks that pass, and every kind names people who exist", async (t) => {
  const { projects } = await startApp(t, simple());
  assert.equal(new Set(kinds.map((k) => k.id)).size, kinds.length);
  for (const k of kinds) for (const h of k.hires) assert.ok(presets.some((p) => p.id === h), `${k.id}: ${h}`);
  for (const k of kinds.filter((k) => k.group === "project")) {
    const path = await createProject({ parent: projects, name: `My ${k.id} "one" <b>`, kind: k.id, idea: "Try it" });
    assert.equal(sh(path, "status", "--porcelain"), "", k.id);
    const found = detect(path);
    if (k.checks !== "tests") { assert.equal(found.testCommand, ""); continue; }
    assert.equal(found.testCommand, "npm test", k.id);
    const r = await runSandboxed(found.testCommand, { cwd: path, gitDir: join(path, ".git") });
    assert.ok(r.ok, `${k.id}: ${r.output}`);
  }
  await assert.rejects(createProject({ parent: projects, name: "My game one b", kind: "game", idea: "" }), /already exists/);
  await assert.rejects(createProject({ parent: join(projects, "nope"), name: "x", kind: "game", idea: "" }), /does not exist/);
  assert.throws(() => kindOf("bank"), /what this floor is for/);
});

test("folders can be browsed, and a folder without git is only set up after agreeing", async (t) => {
  const { projects, post, get } = await startApp(t, simple());
  mkdirSync(join(projects, "holiday"));
  writeFileSync(join(projects, "holiday", "index.html"), "<h1>Hi</h1>");
  writeFileSync(join(projects, "holiday", ".env"), "PASSWORD=hunter22");
  project(join(projects, "ready"));
  const list = await get("folders");
  assert.deepEqual(list.entries.map((e: any) => [e.name, e.git]), [["holiday", false], ["ready", true]]);
  assert.match((await get("folders?path=/nope")).error, /cannot be opened/);
  const look = await get(`folders/look?path=${encodeURIComponent(join(projects, "holiday"))}`);
  assert.deepEqual([look.git, look.kind, look.testCommand, look.first.files, look.first.left], ["none", "website", "", 1, [".env"]]);
  const form = { mode: "existing", path: join(projects, "holiday"), kind: "website", check: "setup", model: "haiku" };
  assert.match((await post("floors", form)).error, /agree to set that up/);
  assert.ok(!existsSync(join(projects, "holiday", ".git")));
  assert.equal((await post("floors", { ...form, initGit: true })).floor, 1);
  assert.equal(sh(join(projects, "holiday"), "ls-files"), ".gitignore\nindex.html", "secrets stay out");
  assert.match((await post("floors", form)).error, /already open/);
  await assert.rejects(startGit(homedir()), /one project/);
});

test("a folder that only looks changed because of Windows line endings is clean", async (t) => {
  const { projects } = await startApp(t, simple());
  const path = project(join(projects, "win"), { "a.txt": "one\ntwo\n" });
  // The way Git for Windows leaves a project: Windows endings on disk, Linux ones in git.
  rmSync(join(path, "a.txt")); sh(path, "-c", "core.autocrlf=true", "checkout", "--", "a.txt");
  assert.equal(readFileSync(join(path, "a.txt"), "utf8"), "one\r\ntwo\r\n");
  // A different time makes git compare the text again, as it does when Linux looks at a Windows folder.
  utimesSync(join(path, "a.txt"), 1, 1);
  assert.notEqual(await git(["status", "--porcelain"], path), "");
  assert.equal(await git(["-c", "core.autocrlf=input", "status", "--porcelain"], path), "", "what the app uses for Windows folders");
  // A Windows editor saved a file in a project that has the Linux way: nothing really changed.
  sh(path, "config", "core.autocrlf", "input");
  rmSync(join(path, "a.txt")); sh(path, "checkout", "--", "a.txt");
  writeFileSync(join(path, "a.txt"), "one\r\ntwo\r\n");
  const repo = await Repo.open(path);
  assert.equal(await repo.unsaved(), false);
  writeFileSync(join(path, "a.txt"), "one\r\nthree\r\n");
  assert.equal(await repo.unsaved(), true);
});

test("a new project goes from an idea to a first plan with its folder, people, brief and goal", async (t) => {
  let brief = "";
  const { projects, post, state, store, when, approve } = await startApp(t, simple({ manager: async (m) => {
    if (m.prompt.includes("propose_brief")) { brief = m.prompt; await m.call("propose_brief", { text: "A planner for meals." }); return; }
    await m.call("propose_plan", { summary: "s", tasks: [task("a")] });
  } }));
  const r = await post("floors", { mode: "new", name: "Meal planner", kind: "webapp", idea: "Plan our dinners", hires: [{ preset: "tests", name: "Tess" }, { preset: "nobody", name: "X" }], firstGoal: "Show a week", asks: "milestone" });
  assert.deepEqual([r.floor, r.note], [1, ""]);
  const s = await when("the plan", (s) => s.approvals.length === 2 && s, 1);
  assert.match(brief, /Plan our dinners/);
  assert.match(readFileSync(join(projects, "meal-planner", "README.md"), "utf8"), /# Meal planner\n\nPlan our dinners/);
  assert.deepEqual([s.floor.kind, s.floor.test_command, s.floor.checks, s.goal.text], ["webapp", "npm test", "tests", "Show a week"]);
  assert.deepEqual(store.staff(1).map((e) => e.name), ["Tess"]);
  await approve("brief", 1); await approve("plan", 1); await approve("merge", 1);
  assert.equal((await state(1)).goal.status, "complete");
  assert.ok(existsSync(join(projects, "meal-planner", "a.js")), "finished work is in the owner's folder");
});

test("tests can be set up by the team, and their command is remembered once the work is merged", async (t) => {
  const { projects, post, state, approve, store, when } = await startApp(t, simple({ builder: async (b) => {
    assert.match(b.options.instructions!, /which command runs all tests/);
    b.write("package.json", '{ "scripts": { "test": "node --test" } }'); b.write("x.test.js", "require('node:test')('x', () => {});\n");
    await b.call("report_done", { summary: "Tests" });
  } }));
  project(join(projects, "bare"), { "x.js": "1;\n" });
  await post("floors", { mode: "existing", path: join(projects, "bare"), kind: "software", check: "setup" });
  assert.match((await post("mission", { text: "x", finish: "y", mode: "autopilot", maxHours: 1, maxTasks: 2 })).error, /needs tests/);
  await post("goal", { text: "Set up tests" });
  await approve("plan", 1);
  const card = await when("merge", (s) => s.approvals.find((a: any) => a.kind === "merge"), 1);
  assert.equal(card.payload.checked, "tests");
  await approve("merge", 1);
  assert.deepEqual([store.floor(1).test_command, store.floor(1).wants_tests], ["npm test", 0]);
  await post("goal", { text: "again" });
  await when("a plan", (s) => s.approvals.length === 1, 1);
  await post("goal/stop");
  assert.equal((await state(1)).floor.test_command, "npm test");
});

test("tests that never reached main are not counted on later", async (t) => {
  const { projects, post, approve, store, when } = await startApp(t, simple({ builder: async (b) => { b.write("package.json", '{ "scripts": { "test": "node --test" } }'); await b.call("report_done", { summary: "Tests" }); } }));
  project(join(projects, "bare"), { "x.js": "1;\n" });
  await post("floors", { mode: "existing", path: join(projects, "bare"), check: "setup" });
  await post("goal", { text: "Set up tests" });
  await approve("plan", 1);
  await when("merge", (s) => s.approvals.find((a: any) => a.kind === "merge"), 1);
  assert.equal(store.floor(1).test_command, "npm test");
  await post("goal/stop");
  await post("goal", { text: "Something else" });
  assert.deepEqual([store.floor(1).test_command, store.floor(1).wants_tests], ["", 1]);
});

test("a floor without tests says so, and Autopilot is off there", async (t) => {
  let review = "";
  const { post, approve, when } = await startApp(t, simple({ builder: async (b) => { assert.ok(!b.options.tools!.includes("Bash"), "writers need no command line"); b.write("texts/01.md", "# One\n"); await b.call("report_done", { summary: "Wrote it" }); },
    reviewer: async (r) => { review = r.prompt + r.options.instructions; await r.call("review", { approved: true, notes: "Reads well" }); } }));
  await post("floors", { mode: "new", name: "Garden guide", kind: "writing" });
  await post("goal", { text: "Write chapter one" });
  await approve("plan", 1);
  const card = await when("merge", (s) => s.approvals.find((a: any) => a.kind === "merge"), 1);
  assert.equal(card.payload.checked, "review");
  assert.match(review, /your review is the only check[\s\S]*You are the editor/);
  await approve("merge", 1);
  assert.match((await post("mission", { text: "x", finish: "y", mode: "autopilot", maxHours: 1, maxTasks: 2 })).error, /Autopilot needs automatic checks/);
  assert.match((await post("floor/settings", { kind: "testing" })).error, /what this floor is for/);
  assert.equal((await post("floor/settings", { kind: "website", check: "command", testCommand: "node --test" })).status, 200);
});

const twoSides = (line: (t: FakeTurn) => string) => simple({ builder: async (b) => {
  if (b.prompt.includes("Combine with")) {
    const text = readFileSync(join(b.cwd, "list.txt"), "utf8");
    if (text.includes("<<<<<<<")) b.write("list.txt", text.split("\n").filter((l) => !/^(<<<<<<<|=======|>>>>>>>)/.test(l)).join("\n"));
  } else b.write("list.txt", `${line(b)}\n`);
  await b.call("report_done", { summary: "done" });
} });
test("two departments change one project at the same time, and nothing is lost", async (t) => {
  const { projects, post, state, approve, when, store } = await startApp(t, twoSides((b) => /the floor "([^"]+)"|on "([^"]+)"/.exec(b.options.instructions!)?.slice(1).find(Boolean) ?? "?"));
  const path = project(join(projects, "shared"), { "list.txt": "start\n", "ok.test.js": "require('node:test')('ok', () => {});\n" });
  await post("floors", { mode: "existing", path, kind: "software", check: "command", testCommand: "node --test" });
  assert.match((await post("floors", { mode: "department", of: 1, kind: "website" })).error, /what this floor is for/);
  assert.equal((await post("floors", { mode: "department", of: 1, kind: "testing" })).floor, 2);
  const two = await state(2);
  assert.deepEqual([two.floor.name, two.floor.repo, two.floor.test_command, two.floor.work_branch, two.siblings[0].id], ["shared testing and quality", path, "node --test", "jech/work-2", 1]);
  await Promise.all([post("goal", { text: "one" }, 1), post("goal", { text: "two" }, 2)]);
  await Promise.all([approve("plan", 1), approve("plan", 2)]);
  const cards = await Promise.all([1, 2].map((f) => when("merge", (s) => s.approvals.find((a: any) => a.kind === "merge"), f)));
  const answers = await Promise.all(cards.map((c) => post(`approvals/${c.id}`, { ok: true })));
  assert.equal(answers.filter((a) => /team is combining both/.test(a.note)).length, 1, "the second one is combined first");
  const late = answers[0]!.note ? 1 : 2;
  assert.equal(readFileSync(join(path, "list.txt"), "utf8").trim().split("\n").length, 1);
  await approve("merge", late);
  const text = readFileSync(join(path, "list.txt"), "utf8");
  assert.ok(text.includes("shared\n") && text.includes("testing and quality"), text);
  assert.ok(!text.includes("<<<<"));
  assert.deepEqual([store.goal(1).status, store.goal(2).status], ["complete", "complete"]);
  await post("floor/leave", {}, 2);
  assert.equal((await post("floors", { mode: "department", of: 1, kind: "testing" })).floor, 2, "a department comes back with its history");
});

// ---- Valerie ----

test("Valerie turns an idea into a floor, and the owner can change everything first", async (t) => {
  let replies: any[] = [];
  const { ask, post, projects, state, when, store } = await startApp(t, simple({ chief: async (v) => {
    replies = [await v.call("suggest_floor", { how: "new", name: "Meal planner", type: "testing", idea: "x", why: "x" }),
      await v.call("suggest_floor", { how: "new", name: "Meal planner", type: "webapp", idea: "Plan our dinners", first_goal: "Show a week", mode: "milestone", why: "It is something you use." })];
    return "Here is a start.";
  } }));
  const row = await ask("I want something to plan our meals"), offer = row.offers[0];
  assert.match(replies[0].text, /department types/);
  assert.deepEqual([offer.action, offer.open.mode, offer.open.kind, offer.open.parent, offer.hires.map((h: any) => h.preset)], ["open", "new", "webapp", projects, ["tests"]]);
  assert.equal(store.floors().length, 0, "nothing exists yet");
  const answer = (body: object) => post(`desk/${row.id}/offers/${offer.id}`, { ok: true, ...body });
  assert.match((await answer({ name: "???" })).error, /name with a few letters|few letters/);
  const done = await answer({ name: "Dinner club", text: "Show this week's dinners", hires: [{ index: 0, name: "Tess" }] });
  assert.deepEqual([done.started, done.floor, done.note], ["opened", 1, ""]);
  assert.ok(existsSync(join(projects, "dinner-club", "index.html")));
  const s = await when("brief and plan", (s) => s.approvals.length === 2 && s, 1);
  assert.deepEqual([s.floor.name, s.goal.text, s.approvals.map((a: any) => a.kind).sort()], ["Dinner club", "Show this week's dinners", ["brief", "plan"]]);
  assert.equal((await state()).desk.at(-1).offers[0].result, "opened");
});
test("an accepted idea that fails half way carries on with the same floor", async (t) => {
  const { ask, post, store } = await startApp(t, simple({ chief: async (v) => { await v.call("suggest_floor", { how: "new", name: "Shop", type: "website", idea: "A shop page", why: "x" }); } }));
  const row = await ask("a page for my shop"), path = `desk/${row.id}/offers/${row.offers[0].id}`;
  assert.match((await post(path, { ok: true, hires: [{ index: 0, name: "Morgan" }] })).error, /already works here/);
  assert.equal(store.floors().length, 1);
  assert.equal((await post(path, { ok: true, hires: [{ index: 0, name: "Dee" }] })).floor, 1);
  assert.equal(store.floors().length, 1, "no second floor");
});
test("Valerie finds folders, starts departments, and reopens and closes floors, always as a card", async (t) => {
  let step: (v: FakeTurn) => Promise<any> = async () => {}, got: any;
  const { ask, post, projects, state, store } = await startApp(t, simple({ chief: async (v) => { got = await step(v); return "Sure."; } }));
  const shop = project(join(projects, "shop-site"), { "index.html": "<h1>Shop</h1>", "ok.test.js": "require('node:test')('ok', () => {});\n" });
  step = (v) => v.call("find_folder", { name: "shop" });
  await ask("open my shop site");
  assert.match(got.text, /shop-site, a git project, looks like type website/);
  step = (v) => v.call("suggest_floor", { how: "new", name: "Shop site", type: "website", idea: "x", why: "x" });
  await ask("make a shop site");
  assert.match(got.text, /already a folder/);
  step = (v) => v.call("suggest_floor", { how: "existing", name: "Shop", type: "website", folder: shop, idea: "My shop", why: "x" });
  let row = await ask("open it then");
  assert.equal((await post(`desk/${row.id}/offers/${row.offers[0].id}`, { ok: true, check: "command", testCommand: "node --test" })).floor, 1);
  assert.equal(store.floor(1).test_command, "node --test");
  step = (v) => v.call("suggest_floor", { how: "department", name: "Shop tests", type: "testing", project_of: "shop", idea: "x", why: "x" });
  row = await ask("start a testing department for the shop");
  assert.equal((await post(`desk/${row.id}/offers/${row.offers[0].id}`, { ok: true })).floor, 2);
  step = (v) => v.call("suggest_close", { floor: "Shop tests", why: "x" });
  row = await ask("close that floor");
  assert.equal(store.pastFloors().length, 0, "still open until the owner agrees");
  // The brief that was being drafted has to end first; closing waits for it.
  assert.equal((await post(`desk/${row.id}/offers/${row.offers[0].id}`, { ok: true })).started, "closed");
  assert.deepEqual(store.pastFloors().map((f) => f.name), ["Shop tests"]);
  step = (v) => v.call("suggest_reopen", { floor: "shop tests", why: "x" });
  row = await ask("bring the testers back");
  assert.equal((await post(`desk/${row.id}/offers/${row.offers[0].id}`, { ok: true })).floor, 2);
  assert.equal((await state()).building.length, 2);
  await post("goal", { text: "busy" });
  step = (v) => v.call("suggest_close", { floor: "Shop", why: "x" });
  await ask("close the shop");
  assert.match(got.text, /still has work/);
});

test("floors from before there were kinds get a fitting one, once", async (t) => {
  const { projects, store, post, deps, dir } = await startApp(t, simple());
  const path = project(join(projects, "old"), { "index.html": "<h1>Notes</h1>", "app.js": "1;\n", "ok.test.js": "require('node:test')('ok', () => {});\n" });
  await post("floors", { mode: "existing", path, kind: "software", check: "command", testCommand: "node --test" });
  store.meta("kinds.guessed", null);
  const again = async () => { const app = new App(deps, "k", dir); await app.start(0); await app.close(); };
  await again();
  assert.equal(store.floor(1).kind, "webapp");
  store.updateFloor(1, { kind: "software" });
  await again();
  assert.equal(store.floor(1).kind, "software", "the owner's choice stays");
});
