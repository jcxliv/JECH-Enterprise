import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { digest } from "../server/core/digest.ts";
import { Floor } from "../server/core/floor.ts";
import { Office } from "../server/core/office.ts";
import { runSandboxed } from "../server/core/sandbox.ts";
import { Store } from "../server/core/store.ts";
import { PlatformMcp } from "../server/mcp/server.ts";
import { canTakePictures, isVisible, pagesOf, takePictures, type ShootOptions } from "../server/project/pictures.ts";
import { project, setup, sh, simple, startApp, task, until, waitFor } from "./helpers.ts";

const HOUR = 3_600_000;
const mission = { text: "Big", finish: "a exists", mode: "autopilot" as const, maxHours: 1, maxTasks: 5 };
/** Plans one milestone, then says it is finished. */
const night = (over = {}) => simple({ manager: async (m) => {
  if (/\bfinish_mission\b/.test(m.prompt) && existsSync(join(m.cwd, "a.js"))) { await m.call("finish_mission", { evidence: "a.js" }); return; }
  await m.call("propose_plan", { summary: "s", tasks: [task("a")], milestone: "First" });
}, ...over });

// ---- Waiting for the plan ----

test("a wait for the Claude plan survives closing the app, and costs a mission no time", async (t) => {
  const { store, deps, floor } = await setup(t, async () => "hang");
  await floor.startMission(mission);
  deps.office.note({ type: "usage_limit", status: "rejected", window: "five_hour", resetsAt: (Date.now() + 2 * HOUR) / 1000 });
  assert.ok(deps.office.paused);
  deps.office.close();
  const again = new Office(store);
  assert.ok(again.paused, "still waiting after a restart");
  assert.ok(again.usage.pausedUntil! > Date.now() + 1.9 * HOUR);
  again.close();
  // Pretend it began three hours ago: the mission's one hour is still untouched.
  const db = (store as any).db;
  db.exec(`UPDATE missions SET created_at = created_at - ${3 * HOUR}`);
  store.meta("usage.pause", JSON.stringify({ since: Date.now() - 2.5 * HOUR, until: Date.now() - 60_000 }));
  store.meta("office.alive", String(Date.now() - 1000));
  const later = new Office(store);
  later.close();
  assert.equal(later.paused, false);
  assert.ok(Math.abs(store.mission(1).waited_ms - (2.5 * HOUR - 60_000)) < 2000, String(store.mission(1).waited_ms));
  assert.equal(store.meta("usage.pause"), null);
});

test("time while the computer slept or the app was closed does not count either", (t) => {
  const store = new Store(":memory:"), id = store.addFloor({ name: "n", repo: "/n", main_branch: "main", test_command: "x", setup_command: "", model: "haiku" }).id;
  store.addMission({ floor_id: id, text: "x", finish: "y", mode: "autopilot", max_hours: 1, max_tasks: 1, max_contractors: 0 });
  store.meta("office.alive", String(Date.now() - 5 * HOUR));
  const office = new Office(store);
  t.after(() => office.close());
  assert.ok(store.mission(1).waited_ms < 1000, "only counts from when the mission began");
  (store as any).db.exec(`UPDATE missions SET created_at = created_at - ${6 * HOUR}`);
  (office as any).beat(Date.now() - 4 * HOUR);
  assert.ok(Math.abs(store.mission(1).waited_ms - 4 * HOUR) < 2000);
});

test("work goes on by itself when the plan resets", async (t) => {
  let limited = false;
  const { store, floor } = await setup(t, night({ builder: async (b: any) => {
    if (!limited) { limited = true; b.emit({ type: "usage_limit", status: "rejected", window: "five_hour", resetsAt: Date.now() / 1000 - 58.8 }); b.emit({ type: "turn_done", ok: false, result: "", turns: 1 }); return "hang"; }
    b.write("a.js", "module.exports = 1;\n"); await b.call("report_done", { summary: "a" });
  } }));
  await floor.startMission(mission);
  const card = await waitFor(store, floor, "merge");
  assert.equal(card.payload.finished, true);
  assert.ok(limited);
  assert.ok(store.mission(1).waited_ms > 500, "the wait was noted");
  assert.equal(store.tasks(1)[0]!.attempts, 0, "a limit is not a failed try");
  assert.ok(store.events(1).some((e) => e.type === "usage" && /continues by itself/.test(e.text)));
});

test("a lost connection is waited out and never counts as a failed try", async (t) => {
  let tries = 0;
  const { store, floor } = await setup(t, simple({ builder: async (b) => {
    if (++tries <= 3) { b.emit({ type: "turn_done", ok: false, result: "API Error: Connection error.", turns: 0 }); return "hang"; }
    b.write("a.js", "module.exports = 1;\n"); await b.call("report_done", { summary: "a" });
  } }), { offlineWaitMs: 5 });
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await waitFor(store, floor, "merge");
  assert.equal(tries, 4);
  assert.equal(store.tasks(1)[0]!.attempts, 0);
  assert.equal(store.events(1).filter((e) => e.type === "offline").length, 1, "said once, not every time");
});

// ---- Planned starts ----

test("work can start later, and does not hold up what comes before", async (t) => {
  const { store, floor } = await setup(t, night());
  await assert.rejects(floor.request({ kind: "goal", text: "x", finish: "", mode: "milestone", max_hours: 0, max_tasks: 0, max_contractors: 0, start_at: Date.now() + 40 * 24 * HOUR }), /two weeks/);
  const start_at = Date.now() + 1500;
  assert.equal(await floor.request({ kind: "mission", text: "Tonight", finish: "a exists", mode: "autopilot", max_hours: 1, max_tasks: 3, max_contractors: 0, start_at }), "queued");
  assert.equal(await floor.request({ kind: "goal", text: "Now", finish: "", mode: "milestone", max_hours: 0, max_tasks: 0, max_contractors: 0 }), "started");
  await waitFor(store, floor, "plan");
  await floor.stopGoal();
  assert.equal(store.activeMission(1), undefined);
  await until("the mission to start", () => store.activeMission(1));
  assert.ok(store.activeMission(1)!.created_at >= start_at);
  await waitFor(store, floor, "merge");
});
test("a planned start that passed while the app was closed begins when it opens", async (t) => {
  const { store, floor, deps } = await setup(t, night());
  await floor.request({ kind: "mission", text: "Tonight", finish: "a exists", mode: "autopilot", max_hours: 1, max_tasks: 3, max_contractors: 0, start_at: Date.now() + 300 });
  await floor.close();
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(store.missions(1).length, 0);
  const again = await Floor.open(store.floor(1), deps);
  t.after(() => again.close());
  await waitFor(store, again, "merge");
});

// ---- In the morning ----

test("the morning summary tells what was done, skipped and refused, once", async (t) => {
  const { projects, post, state, when, store } = await startApp(t, simple({
    manager: async (m) => {
      if (/\bfinish_mission\b/.test(m.prompt) && existsSync(join(m.cwd, "a.js"))) { await m.call("finish_mission", { evidence: "a.js" }); return; }
      await m.call("propose_plan", { summary: "s", tasks: [task("a"), task("b")], milestone: "First" });
    },
    builder: async (b) => {
      if (b.prompt.includes("Add b")) { await b.call("approve", { tool_name: "Bash", input: { command: "rm -rf /" } }); return "crash"; }
      b.write("a.js", "module.exports = 1;\n"); await b.call("report_done", { summary: "a" });
    },
  }));
  const path = project(join(projects, "p"));
  await post("floors", { mode: "existing", path, check: "command", testCommand: "node --test" });
  store.changeSetting(0, "agents.restarts", 0); store.changeSetting(0, "tasks.tries", 1);
  const main = sh(path, "rev-parse", "main");
  assert.equal((await state()).digest, null);
  await post("mission", { text: "Overnight", finish: "a exists", mode: "autopilot", maxHours: 1, maxTasks: 5 });
  const d = (await when("the summary", (s) => s.digest)).floors[0];
  assert.deepEqual([d.floor, d.missions[0].text, d.missions[0].finished, d.missions[0].status, d.done.map((x: any) => x.title), d.skipped.map((x: any) => x.title), d.refused, d.needs], ["p", "Overnight", true, "awaiting_merge", ["Add a"], ["Add b"], 1, 1]);
  assert.equal(sh(path, "rev-parse", "main"), main, "main does not move overnight");
  await post("digest/seen");
  assert.equal((await state()).digest, null);
  await post(`approvals/${store.pending(1)[0]!.id}`, { ok: true });
  assert.equal((await state()).digest, null, "merging it does not bring the summary back");
  assert.equal(digest(store, 0)!.floors.length, 1);
});

// ---- Seeing the page ----

const png = Buffer.from("89504e470d0a1a0a", "hex");
test("pictures reach the builder, the reviewer and the owner, but never the project", async (t) => {
  const shots: { folder: string; o: ShootOptions }[] = [];
  let seen = "", builder = "", reviewer = "";
  const keep = join(process.env.HOME!, ".jech", "tests", `pictures-${process.pid}`);
  t.after(async () => { const { rmSync } = await import("node:fs"); rmSync(keep, { recursive: true, force: true }); });
  const ctx = await setup(t, simple({
    builder: async (b) => {
      builder = b.options.allowedTools!.join();
      symlinkSync(ctx.repo, join(b.cwd, ".jech"));
      b.write("index.html", "<h1>New</h1>"); seen = (await b.call("see_page", {})).text;
      assert.match((await b.call("see_page", { page: "../../secret.html" })).text, /no page called/);
      await b.call("report_done", { summary: "page" });
    },
    reviewer: async (r) => { reviewer = r.prompt; for (const f of r.prompt.match(/\S+\/\.jech\/review\/\S+\.png/g) ?? []) assert.ok(readFileSync(f).equals(png)); await r.call("review", { approved: true, notes: "ok" }); },
  }), { pictures: { keep, ready: () => true, take: async (folder, o) => { shots.push({ folder, o }); return { problem: "", pictures: o.pages.flatMap((page) => [{ page, size: "desktop" as const, png }, { page, size: "phone" as const, png }]) }; } } });
  const { store, floor, repo } = ctx;
  writeFileSync(join(repo, "index.html"), "<h1>Old</h1>"); sh(repo, "add", "-A"); sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "page");
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  const card = await waitFor(store, floor, "merge");
  assert.match(builder, /see_page/);
  assert.match(seen, /\.jech\/look\/desktop-index\.html\.png/);
  assert.ok(!existsSync(join(repo, "look")), "a planted link is not followed");
  assert.match(reviewer, /Pictures of the page/);
  assert.deepEqual(card.payload.pictures.map((p: any) => [p.page, p.size, !!p.before]), [["index.html", "desktop", true], ["index.html", "phone", true]]);
  assert.ok(existsSync(join(keep, "floor-1", card.payload.pictures[0].after)));
  assert.equal(sh(repo, "ls-tree", "-r", "--name-only", "jech/work").includes(".jech"), false);
  await floor.answer(card.id, true, "");
  const before = shots.length;
  store.changeSetting(1, "pictures.take", false);
  await floor.startGoal("again");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await until("builder", () => !builder.includes("see_page"));
  assert.equal(shots.length, before, "none when turned off");
});

test("only changes that can be seen are photographed", () => {
  assert.deepEqual([["a.md"], ["test/a.test.js"], ["src/a.test.ts"], ["server.py"]].map(isVisible), [false, false, false, false]);
  assert.deepEqual([["index.html"], ["style.css"], ["a.md", "src/app.ts"]].map(isVisible), [true, true, true]);
});

test("a real browser takes pictures without internet, and cannot be led to other files", { skip: !canTakePictures() && "the browser for pictures is not installed" }, async (t) => {
  const { dir, repo } = await setup(t, async () => {});
  const phone = '<!doctype html><meta name="viewport" content="width=device-width">';
  writeFileSync(join(dir, "secret.png"), Buffer.concat([png, Buffer.from("secret")]));
  writeFileSync(join(repo, "index.html"), `${phone}<title>x</title><h1>Hello</h1>`);
  mkdirSync(join(repo, "sub")); writeFileSync(join(repo, "sub", "two words.html"), `${phone}<h1>Two</h1>`);
  assert.deepEqual(pagesOf(repo, ["sub/two words.html", "gone.html", "a.css"]), ["index.html", "sub/two words.html"]);
  const o = { gitDir: join(repo, ".git"), startCommand: "", run: runSandboxed };
  const r = await takePictures(repo, { ...o, pages: pagesOf(repo, ["sub/two words.html"]) });
  assert.deepEqual([r.problem, r.pictures.length, r.pictures.some((p) => p.parts), r.errors], ["", 4, false, []]);
  assert.equal(r.pictures[0]!.png.readUInt32BE(16), 1280);
  assert.equal(r.pictures[1]!.png.readUInt32BE(16), 390);
  // A long page comes whole for the owner and in readable parts for the team, with the errors it reports.
  writeFileSync(join(repo, "long.html"), `${phone}<div style="height:3000px">Long</div><script src="gone.js"></script><script>lost()</script>`);
  const long = await takePictures(repo, { ...o, pages: ["long.html"] }), tall = (p: Buffer) => p.readUInt32BE(20);
  assert.deepEqual(long.pictures.map((p) => [tall(p.png) > 2900, p.parts!.length, p.parts!.reduce((n, x) => n + tall(x), 0) === tall(p.png)]), [[true, 3, true], [true, 3, true]]);
  assert.match(long.errors!.join("\n"), /gone\.js[\s\S]*lost is not defined/);
  writeFileSync(join(repo, "wide.html"), `${phone}<div style="width:700px">Wide</div>`);
  assert.match((await takePictures(repo, { ...o, pages: ["wide.html"] })).errors!.join(), /wide\.html: it is 7\d\d pixels wide on a screen of 390/);
  const own = await takePictures(repo, { ...o, pages: [], startCommand: `node -e 'require("http").createServer((q,s)=>s.end("<h1>Own</h1>")).listen(process.env.PORT)'` });
  assert.equal(own.pictures.length, 2);
  const bad = await takePictures(repo, { ...o, pages: [], startCommand: "echo broken; exit 1" });
  assert.match(bad.problem, /did not start[\s\S]*broken/);
  // A project that swaps the pictures for links to someone else's files gets nowhere.
  const trick = await takePictures(repo, { ...o, pages: [], startCommand: `(while true; do for f in 0-desktop 0-phone; do ln -sfn ${join(dir, "secret.png")} /tmp/pictures/$f.png; done; done) & node -e 'require("http").createServer((q,s)=>s.end("x")).listen(process.env.PORT)'` });
  assert.ok(trick.pictures.every((p) => !p.png.includes("secret")));
  assert.ok(lstatSync(join(dir, "secret.png")).isFile());
});

// ---- Questions that take the owner a while, and checks that change nothing ----

test("a waiting agent hears a sign of life, and its card goes away when it stops waiting", async (t) => {
  const { store, floor, deps } = await setup(t, simple({ builder: async () => "hang" }));
  const slow = new PlatformMcp<any>(Floor.tools(), 20);
  await slow.listen();
  t.after(() => slow.close());
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await until("work to start", () => store.tasks(1)[0]!.status === "building");
  const caller = { floor, role: "builder", name: "Robin", folder: deps.workRoot, taskId: store.tasks(1)[0]!.id, goalId: 1, waiting: false, outcome: {}, away: (work: any) => work() };
  const token = slow.register(caller), call = (tool: string, args: object, signal?: AbortSignal) => fetch(slow.url, { method: "POST", signal, headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: tool, arguments: args, _meta: { progressToken: "p" } } }) });
  const answer = call("ask_owner", { question: "Blue or green?" }).then((r) => r.text());
  const card = await waitFor(store, floor, "question");
  await new Promise((r) => setTimeout(r, 90));
  await floor.answer(card.id, true, "Green");
  const text = await answer;
  assert.ok(text.split('"notifications/progress"').length > 3, text);
  assert.match(text, /"id":7[\s\S]*Green/);
  const left = new AbortController(), second = call("ask_owner", { question: "And red?" }, left.signal).then((r) => r.text()).catch(() => "gone");
  const stale = await waitFor(store, floor, "question");
  left.abort();
  assert.equal(await second, "gone");
  await until("the card to go", () => store.approval(stale.id).status === "expired");
  assert.equal(store.pending(1).length, 0);
});

test("a check that finds nothing to change is reviewed and done, and needs no merge", async (t) => {
  let review = "", tries = 0;
  const { store, floor } = await setup(t, simple({
    builder: async (b) => { await b.call("report_done", { summary: "The Spanish reads well.", ...(++tries > 1 ? { nothing_to_change: true } : {}) }); },
    reviewer: async (r) => { review = r.prompt; await r.call("review", { approved: true, notes: "Right." }); },
  }));
  await floor.startGoal("Check the Spanish");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  await until("the goal to end", () => store.goal(1).status === "complete");
  assert.equal(tries, 2);
  assert.match(review, /Nothing was changed: the builder says[\s\S]*/);
  assert.equal(store.tasks(1)[0]!.status, "done");
  assert.equal(store.pending(1).length, 0);
  assert.ok(store.events(1).some((e) => /nothing to merge\. The Spanish reads well/.test(e.text)));
});
