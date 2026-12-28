// Runs the real app with a scripted fake team, for trying the interface
// without using any of your Claude plan. Nothing here is saved.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { App } from "../server/app.ts";
import { Floor, type Caller } from "../server/core/floor.ts";
import { runSandboxed } from "../server/core/sandbox.ts";
import { Store } from "../server/core/store.ts";
import { PlatformMcp } from "../server/mcp/server.ts";
import { fakeEngine, type FakeTurn } from "../tests/helpers.ts";

const base = join(homedir(), ".jech", "demo");
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, "d-")), repo = join(dir, "notes-app");
mkdirSync(join(repo, "test"), { recursive: true });
writeFileSync(join(repo, "notes.js"), "exports.notes = [];\n");
writeFileSync(join(repo, "test", "notes.test.js"), "require('node:test')('notes', () => {});\n");
const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@localhost", ...a], { cwd: repo });
git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "Start");

/** Goals that were merged over the last days, as real commits, so the archive, levels and trophies have something to show. */
function seedHistory() {
  const past: { goal: string; days: number; tasks: [title: string, worker: string, attempts: number][] }[] = [
    { goal: "Let people add and delete notes", days: 6, tasks: [["Add a note", "Robin", 0], ["Delete a note", "Sam", 0]] },
    { goal: "Save notes to a file", days: 5, tasks: [["Read and write notes.json", "Robin", 1], ["Keep a backup copy", "Sam", 0]] },
    { goal: "Sort and pin notes", days: 3, tasks: [["Sort by date", "Robin", 0], ["Pin a note", "Sam", 0], ["Remember the order", "Robin", 0]] },
    { goal: "Show when a note was last changed", days: 2, tasks: [["Last changed date", "Sam", 0]] },
    { goal: "Print a note as plain text", days: 1, tasks: [["Plain text format", "Sam", 0], ["Print command", "Robin", 2]] },
  ];
  const floor = store.activeFloor()!.id;
  for (const { goal, days, tasks } of past) {
    const at = Date.now() - days * 86_400_000, id = store.addGoal(floor, goal).id;
    store.replacePlan(id, tasks.map(([title], i) => ({ key: `t${i}`, title, description: `${title}.`, done_when: "Proven by tests", depends_on: [] })));
    git("checkout", "-qb", "past");
    store.tasks(id).forEach((t, i) => {
      const [title, worker, attempts] = tasks[i]!, file = title.toLowerCase().replaceAll(/[^a-z]+/g, "-");
      writeFileSync(join(repo, `${file}.js`), `// ${title}\nexports.run = (notes) => notes;\n`);
      git("add", "-A"); git("commit", "-qm", title);
      store.moveTask(t.id, "ready");
      store.moveTask(t.id, "building", { worker, attempts });
      for (const s of ["testing", "reviewing", "merging", "done"] as const) store.moveTask(t.id, s, { summary: `Added ${file}.js with tests.` });
    });
    git("checkout", "-q", "main"); git("merge", "-q", "--no-ff", "past", "-m", goal); git("branch", "-qd", "past");
    store.updateGoal(id, { status: "complete", summary: goal, merge_sha: git("rev-parse", "HEAD").toString().trim(), merged_at: at });
  }
}

const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const step = async (t: FakeTurn, name: string, input: unknown, s: number) => { t.emit({ type: "tool", id: "1", name, input }); await wait(s); t.emit({ type: "tool_result", id: "1", ok: true }); };
const plan = [
  { key: "search", title: "Search function", description: "Add search.js", done_when: "Matches ignore upper and lower case, proven by tests", depends_on: [] },
  { key: "tags", title: "Tag notes", description: "Add tags.js", done_when: "Notes can hold several tags, proven by tests", depends_on: [] },
  { key: "filter", title: "Filter by tag and text", description: "Add filter.js", done_when: "Both filters work together, proven by tests", depends_on: ["search", "tags"] },
];
const engine = fakeEngine(async (t) => {
  t.emit({ type: "usage_limit", status: "allowed_warning", window: "five_hour", usedPercent: 0.42, resetsAt: Date.now() / 1000 + 7200 });
  await wait(1);
  if (t.role === "manager") {
    if (t.prompt.includes("asks:")) { await wait(4); return "Keep tags lowercase so search stays simple."; }
    await step(t, "Read", { file_path: "notes.js" }, 2);
    await t.call("propose_plan", { summary: "Two independent pieces first, then combine them.", tasks: plan });
    return;
  }
  if (t.role === "reviewer") { await step(t, "Read", { file_path: "change" }, 5); await t.call("review", { approved: true, notes: "Meets the finish condition. Tests cover mixed case and empty input." }); return; }
  const key = plan.find((p) => t.prompt.includes(`Your task: ${p.title}`))!.key;
  await step(t, "Read", { file_path: "notes.js" }, 2);
  if (key === "tags") { t.emit({ type: "tool", id: "2", name: "mcp__jech__ask_manager", input: { question: "Should tags keep their capital letters?" } }); await t.call("ask_manager", { question: "Should tags keep their capital letters?" }); t.emit({ type: "tool_result", id: "2", ok: true }); }
  if (key === "search") await t.call("approve", { tool_name: "Bash", input: { command: "npm view fuse.js version" } });
  await step(t, "Write", { file_path: `${key}.js` }, 4);
  t.write(`${key}.js`, `exports.${key} = (notes) => notes;\n`);
  t.write(`test/${key}.test.js`, `require('node:test')('${key}', () => require('../${key}.js'));\n`);
  await step(t, "Bash", { command: "node --test" }, 3);
  await t.call("report_done", { summary: `Added ${key}.js with tests.` });
});
const store = new Store(":memory:");
store.addFloor({ name: "notes-app", repo, main_branch: "main", test_command: "node --test", setup_command: "", model: "sonnet" });
seedHistory();
const mcp = new PlatformMcp<Caller>(Floor.tools());
await mcp.listen();
mkdirSync(join(dir, "work"));
const app = new App({ store, engine, mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed: true }, "demo", join(import.meta.dirname, "..", "dist"));
const port = await app.start(Number(process.env.JECH_PORT ?? 4748));
console.log(`Demo floor (no Claude usage): http://localhost:${port}/?key=demo`);
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, async () => { await app.close(); await mcp.close(); rmSync(dir, { recursive: true, force: true }); process.exit(0); });
