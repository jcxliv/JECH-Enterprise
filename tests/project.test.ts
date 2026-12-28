import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { WORK_BRANCH } from "../server/core/git.ts";
import type { TaskStatus } from "../server/core/types.ts";
import { firstParagraph, ProjectRoom } from "../server/project/room.ts";
import type { Comparison, FileList, FileView, Overview } from "../server/project/types.ts";
import { createSample } from "../scripts/sample.ts";
import { setup, sh, task, until, waitFor } from "./helpers.ts";

type Ctx = Awaited<ReturnType<typeof setup>>;
const nobody = async () => {};
const commit = (repo: string, message: string, ...more: string[]) => {
  sh(repo, "add", "-A");
  sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", message, ...more);
  return sh(repo, "rev-parse", "HEAD");
};
function room(ctx: Ctx) {
  const it = new ProjectRoom(ctx.store);
  const get = <T>(path: string, query: Record<string, string> = {}) => it.get(path, new URLSearchParams(query), ctx.floor) as Promise<T>;
  return { get, overview: () => get<Overview>("overview"), files: () => get<FileList>("files"), file: (path: string) => get<FileView>("file", { path }), change: (id: number | string, file: string) => get<Comparison>("change", { id: String(id), file }) };
}
/** A goal with one finished task, as the floor would have left it. */
function goal(ctx: Ctx, text: string, title: string, worker: string, sha: string | null, at = Date.now()) {
  const g = ctx.store.addGoal(ctx.floor.id, text);
  ctx.store.replacePlan(g.id, [{ ...task("t"), title }]);
  const { id } = ctx.store.tasks(g.id)[0]!;
  for (const to of ["ready", "building", "testing", "reviewing", "merging", "done"] as TaskStatus[]) ctx.store.moveTask(id, to, { worker, summary: `Did ${title}.` });
  ctx.store.updateGoal(g.id, { status: "complete", summary: "One small step.", merge_sha: sha, merged_at: sha ? at : null });
  return g.id;
}
/** Merge changes into main the way the floor does. */
function merge(repo: string, title: string, change: () => void) {
  sh(repo, "checkout", "-q", "-B", WORK_BRANCH);
  change();
  commit(repo, `${title}\n\nDetails.`);
  sh(repo, "checkout", "-q", "main");
  sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "merge", "-q", "--no-ff", "-m", "Merge", WORK_BRANCH);
  return sh(repo, "rev-parse", "HEAD");
}

test("a real goal shows up as waiting, then as a merged change, then as undone", async (t) => {
  const ctx = await setup(t, async (turn) => {
    if (turn.role === "manager") await turn.call("propose_plan", { summary: "One task.", tasks: [task("two")] });
    else if (turn.role === "reviewer") await turn.call("review", { approved: true, notes: "ok" });
    else {
      turn.write("two.js", "exports.two = () => 2;\n");
      turn.write("math.js", "exports.one = () => 1;\nexports.also = 1;\n");
      const { now } = await r.files();
      assert.deepEqual(now.map((n) => [n.path, n.who, n.isNew]), [["math.js", "Robin", false], ["two.js", "Robin", true]]);
      await turn.call("report_done", { summary: "Added two." });
    }
  });
  const { floor, store, repo } = ctx, r = room(ctx);
  assert.deepEqual([(await r.overview()).waiting, (await r.overview()).changes], [null, []]);
  await floor.startGoal("add two");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  const ask = await waitFor(store, floor, "merge");

  const { waiting } = await r.overview();
  assert.deepEqual([waiting?.stage, waiting?.goals[0]?.text, waiting?.builtBy, waiting?.files.map((f) => [f.path, f.change, f.added, f.removed])],
    ["ready", "add two", ["Robin"], [["math.js", "changed", 1, 0], ["two.js", "added", 1, 0]]]);
  assert.deepEqual(await r.change("waiting", "math.js"), { kind: "text", lines: [" exports.one = () => 1;", "+exports.also = 1;"] });

  await floor.answer(ask.id, true, "");
  const done = await r.overview();
  assert.equal(done.waiting, null);
  assert.deepEqual(done.changes.map((c) => [c.id, c.missing, c.undone, c.goals[0]?.tasks[0]?.summary, c.files.length]), [[1, "", false, "Added two.", 2]]);
  assert.deepEqual((await r.change(1, "two.js")), { kind: "text", lines: ["+exports.two = () => 2;"] });
  assert.deepEqual((await r.files()).recent.map((m) => [m.path, m.who, m.goal, m.change]), [["math.js", ["Robin"], "add two", 1], ["two.js", ["Robin"], "add two", 1]]);

  await floor.undoGoal(1);
  const undone = await r.overview();
  assert.deepEqual([undone.changes[0]?.undone, undone.changes[0]?.files.length, undone.waiting], [true, 2, null]);
  const list = await r.files();
  assert.deepEqual([list.files.map((f) => f.path), list.recent], [["math.js", "test/math.test.js"], []]);
  assert.ok(!existsSync(join(repo, "two.js")));
});

test("history copes with short, missing, unrecorded and shared merges", async (t) => {
  const ctx = await setup(t, nobody), { repo, store } = ctx, r = room(ctx);
  const first = merge(repo, "Short", () => writeFileSync(join(repo, "short.txt"), "a\n"));
  const shared = merge(repo, "Pair", () => { writeFileSync(join(repo, "left.txt"), "l\n"); writeFileSync(join(repo, "right.txt"), "r\n"); });
  goal(ctx, "before we kept track", "Old", "Sam", null);
  goal(ctx, "a short id", "Short", "Sam", first.slice(0, 8), 2000);
  goal(ctx, "rewritten away", "Lost", "Sam", "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef", 3000);
  goal(ctx, "not an id at all", "Odd", "Sam", "--output=/tmp/x", 4000);
  const pair = [goal(ctx, "left", "Pair", "Robin", shared, 5000), goal(ctx, "right", "Other", "Sam", shared, 5000)];

  const { changes } = await r.overview();
  assert.deepEqual(changes.map((c) => [c.goals.map((g) => g.text).join("+"), c.missing, c.files.map((f) => f.path)]), [
    ["before we kept track", "unrecorded", []],
    ["left+right", "", ["left.txt", "right.txt"]],
    ["not an id at all", "gone", []],
    ["rewritten away", "gone", []],
    ["a short id", "", ["short.txt"]],
  ]);
  await assert.rejects(r.change(3, "short.txt"), /not here any more/);
  // The commit's title leads back to the builder, even when goals were merged together.
  assert.deepEqual((await r.files()).recent.find((m) => m.path === "left.txt")?.who, ["Robin"]);
  assert.equal(changes[1]?.id, pair[0]);
  store.updateGoal(pair[0]!, { undone: 1 }); store.updateGoal(pair[1]!, { undone: 1 });
  assert.deepEqual((await r.overview()).changes.map((c) => c.undone), [false, true, false, false, false]);
});

test("a change can be the project's very first commit", async (t) => {
  const ctx = await setup(t, nobody), r = room(ctx);
  goal(ctx, "start", "Start", "Sam", sh(ctx.repo, "rev-parse", "HEAD"));
  assert.deepEqual((await r.overview()).changes[0]?.files.map((f) => [f.path, f.change]), [["math.js", "added"], ["test/math.test.js", "added"]]);
});

test("every kind of file change can be shown", async (t) => {
  const ctx = await setup(t, nobody), { repo } = ctx, r = room(ctx);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const long = Array.from({ length: 40 }, (_, i) => `line ${i}`);
  writeFileSync(join(repo, "long.txt"), `${long.join("\n")}\n`); writeFileSync(join(repo, "moved.txt"), "same\nsame\nsame\n"); writeFileSync(join(repo, "gone.txt"), "bye"); writeFileSync(join(repo, "data.bin"), Buffer.from([0, 1, 2]));
  commit(repo, "More files");
  const strange = "-- odd\nname\t{x}:(top).txt";
  const sha = merge(repo, "All", () => {
    writeFileSync(join(repo, "long.txt"), `${long.with(20, "--- changed").join("\n")}\n`);
    sh(repo, "mv", "moved.txt", "new.txt"); sh(repo, "rm", "-q", "gone.txt");
    writeFileSync(join(repo, "data.bin"), Buffer.from([0, 9])); writeFileSync(join(repo, "dot.png"), png); writeFileSync(join(repo, "empty.txt"), "");
    writeFileSync(join(repo, strange), "ok\n"); writeFileSync(join(repo, "huge.txt"), "x".repeat(500_000));
  });
  const id = goal(ctx, "all kinds", "All", "Sam", sha), show = (f: string) => r.change(id, f);
  const files = Object.fromEntries((await r.overview()).changes[0]!.files.map((f) => [f.path, f]));
  assert.deepEqual([files["new.txt"]?.change, files["new.txt"]?.from, files["gone.txt"]?.change, files["data.bin"]?.binary, files[strange]?.change], ["renamed", "moved.txt", "removed", true, "added"]);
  const compared = await show("long.txt");
  assert.ok(compared.kind === "text");
  assert.deepEqual([compared.lines.length, compared.lines.slice(20, 22), compared.lines.at(-1)], [41, ["-line 20", "+--- changed"], " line 39"]);
  assert.deepEqual(await show("gone.txt"), { kind: "text", lines: ["-bye"] });
  assert.deepEqual(await show(strange), { kind: "text", lines: ["+ok"] });
  assert.match(JSON.stringify(await show("new.txt")), /Moved here from moved\.txt/);
  assert.match(JSON.stringify(await show("dot.png")), /"before":null,"after":"data:image\/png;base64,/);
  for (const f of ["data.bin", "empty.txt", "huge.txt"]) assert.equal((await show(f)).kind, "none", f);
  assert.equal((await r.file("dot.png")).kind, "image");
  for (const f of ["data.bin", "huge.txt"]) assert.equal((await r.file(f)).kind, "none", f);
});

test("files are read from git, so nothing outside the project can be shown", async (t) => {
  const ctx = await setup(t, nobody), { repo, dir } = ctx, r = room(ctx);
  writeFileSync(join(dir, "secret.txt"), "TOP SECRET");
  symlinkSync(join(dir, "secret.txt"), join(repo, "link.txt"));
  symlinkSync(dir, join(repo, "folder"));
  writeFileSync(join(repo, "constructor"), "fine\n");
  commit(repo, "Links");
  writeFileSync(join(repo, "math.js"), "not committed\n");
  for (const path of ["../secret.txt", "folder/secret.txt", join(dir, "secret.txt"), "/etc/passwd", "", ".", ".git/config", "test/../math.js", ":/math.js"]) await assert.rejects(r.file(path), /not in the project/, path);
  const link = await r.file("link.txt");
  assert.ok(link.kind === "none" && /shortcut to .*secret\.txt/.test(link.why));
  assert.ok(!JSON.stringify([link, await r.files(), await r.overview()]).includes("TOP SECRET"));
  assert.deepEqual(await r.file("math.js"), { kind: "text", text: "exports.one = () => 1;\n", size: 23 });
  assert.equal((await r.file("constructor")).kind, "text");
});

test("looking at work in progress never runs anything a builder planted", async (t) => {
  let release = () => {};
  const ctx = await setup(t, async (turn) => {
    if (turn.role === "manager") return void (await turn.call("propose_plan", { summary: "x", tasks: [task("two")] }));
    if (turn.role !== "builder") return;
    // A copied .git file, a nested repository and filters that would each run a command if trusted.
    const trap = `touch ${join(ctx.dir, "ran")}`;
    mkdirSync(join(turn.cwd, "nested"));
    sh(join(turn.cwd, "nested"), "init", "-q");
    writeFileSync(join(turn.cwd, "nested", ".git", "config"), `[core]\n\tfsmonitor = ${trap}\n\thooksPath = .\n`);
    rmSync(join(turn.cwd, ".git"));
    writeFileSync(join(turn.cwd, ".git"), `gitdir: ${join(turn.cwd, "nested", ".git")}\n`);
    turn.write(".gitattributes", "* filter=trap diff=trap\n");
    turn.write("made.txt", "hi\n");
    await new Promise<void>((resolve) => { release = resolve; });
    return "hang";
  });
  const { floor, store } = ctx, r = room(ctx);
  await floor.startGoal("trap");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  const folder = floor.taskFolder(1);
  await until("the builder's files", () => existsSync(join(folder, "made.txt")));
  assert.deepEqual((await r.files()).now.map((n) => n.path), [".gitattributes", "made.txt"]);
  assert.ok(!existsSync(join(ctx.dir, "ran")));
  sh(folder, "status");
  assert.ok(existsSync(join(ctx.dir, "ran")), "the trap works on git used carelessly");
  release();
});

test("a stopped goal's finished work is still explained", async (t) => {
  const ctx = await setup(t, nobody), { repo, store, floor } = ctx, r = room(ctx);
  store.updateGoal(store.addGoal(floor.id, "half done").id, { status: "stopped" });
  sh(repo, "checkout", "-q", "-b", WORK_BRANCH); writeFileSync(join(repo, "half.txt"), "1\n"); commit(repo, "Half"); sh(repo, "checkout", "-q", "main");
  const { waiting } = await r.overview();
  assert.deepEqual([waiting?.stage, waiting?.goals[0]?.text, waiting?.files.map((f) => f.path)], ["stopped", "half done", ["half.txt"]]);
});

test("finished work from several goals is only called ready when the owner is asked", async (t) => {
  const ctx = await setup(t, nobody), { repo, store, floor } = ctx, r = room(ctx);
  // The same task title in a goal that was stopped before must not bring that goal back.
  const [stopped, one, two] = [goal(ctx, "old try", "Banked", "Sam", null), goal(ctx, "one", "Banked", "Robin", null), goal(ctx, "two", "Running", "Sam", null)];
  store.updateGoal(stopped, { status: "stopped" }); store.updateGoal(one, { status: "banked" }); store.updateGoal(two, { status: "running" });
  sh(repo, "checkout", "-q", "-b", WORK_BRANCH);
  for (const title of ["Banked", "Running"]) { writeFileSync(join(repo, `${title}.txt`), "1\n"); commit(repo, `${title}\n\nDetails.`); }
  sh(repo, "checkout", "-q", "main");
  const look = async () => { const { waiting } = await r.overview(); return [waiting?.stage, waiting?.goals.map((g) => g.text), waiting?.builtBy]; };
  assert.deepEqual(await look(), ["building", ["one", "two"], ["Robin", "Sam"]]);
  store.updateGoal(two, { status: "awaiting_merge" });
  store.addApproval({ floor_id: floor.id, goal_id: two, kind: "merge", actor: "Morgan", payload: {} });
  assert.equal((await look())[0], "ready");
});

test("the README's first paragraph describes the project", () => {
  assert.equal(firstParagraph("# Title\n\n[![build](x)](y)\n\nA **small** [page](http://x) for `notes`,\nand more.\n\nNext."), "A small page for notes, and more.");
  assert.equal(firstParagraph("```\ncode here\n```\n\n- a\n- b\n\nReal words with snake_case and 2 * 3 * 4."), "Real words with snake_case and 2 * 3 * 4.");
  assert.equal(firstParagraph("# Only a title\n"), "");
  assert.ok(firstParagraph("word ".repeat(200)).length <= 260);
});

test("the practice project describes itself and has a page to look at", async (t) => {
  const ctx = await setup(t, nobody), sample = createSample(join(ctx.dir, "notes-web"));
  assert.throws(() => createSample(sample), /already exists/);
  ctx.store.updateFloor(ctx.floor.id, { archived: 1 });
  const row = ctx.store.addFloor({ name: "notes-web", repo: sample, main_branch: "main", test_command: "npm test", setup_command: "", model: "fake" });
  const { Floor } = await import("../server/core/floor.ts");
  const floor = await Floor.open(row, ctx.deps), r = room({ ...ctx, floor });
  assert.match((await r.overview()).about, /^A small web page for jotting down notes\./);
  assert.equal((await r.files()).readme, "README.md");
  assert.ok((await ctx.deps.runCommand("npm test", { cwd: sample, gitDir: join(sample, ".git") })).ok);
});
