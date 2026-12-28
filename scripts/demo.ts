// Runs the real app with a scripted fake team, for trying the interface
// without using any of your Claude plan. Nothing here is saved.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { App } from "../server/app.ts";
import { Floor, type Caller } from "../server/core/floor.ts";
import { runSandboxed } from "../server/core/sandbox.ts";
import { Store } from "../server/core/store.ts";
import { PlatformMcp } from "../server/mcp/server.ts";
import { fakeEngine, type FakeTurn } from "../tests/helpers.ts";
import { createSample } from "./sample.ts";

const base = join(homedir(), ".jech", "demo");
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, "d-")), repo = createSample(join(dir, "notes-web"));
const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@localhost", ...a], { cwd: repo });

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
      mkdirSync(join(repo, "earlier"), { recursive: true });
      writeFileSync(join(repo, "earlier", `${file}.js`), `// ${title}\nexport const run = (notes) => notes;\n`);
      git("add", "-A"); git("commit", "-qm", title);
      store.moveTask(t.id, "ready");
      store.moveTask(t.id, "building", { worker, attempts });
      for (const s of ["testing", "reviewing", "merging", "done"] as const) store.moveTask(t.id, s, { summary: `Added ${file}.js.` });
    });
    git("checkout", "-q", "main"); git("merge", "-q", "--no-ff", "past", "-m", goal); git("branch", "-qd", "past");
    store.updateGoal(id, { status: "complete", summary: goal, merge_sha: git("rev-parse", "HEAD").toString().trim(), merged_at: at });
  }
}

const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const step = async (t: FakeTurn, name: string, input: unknown, s: number) => { t.emit({ type: "tool", id: "1", name, input }); await wait(s); t.emit({ type: "tool_result", id: "1", ok: true }); };

// Real, visible changes to the practice page, one group per goal or milestone.
type Edit = (read: (file: string) => string, write: (file: string, text: string) => void) => string;
interface Job { key: string; title: string; done_when: string; depends_on: string[]; edit: Edit; asks?: string; runs?: string }
const swap = (text: string, from: string, to: string) => { if (!text.includes(from)) throw new Error(`demo edit does not fit: ${from}`); return text.replace(from, to); };
const groups: { name: string; summary: string; built: (read: (file: string) => string) => boolean; jobs: Job[] }[] = [
  { name: "Find a note", summary: "Teach the notebook to search, add a help page alongside, then put a search box on the page.", built: (read) => read("notes.js").includes("search("), jobs: [
    { key: "search", title: "Search in the notebook", done_when: "Search ignores upper and lower case, proven by a test", depends_on: [], runs: "npm view fuse.js version", edit: (read, write) => {
      write("notes.js", swap(read("notes.js"), "    list() {", "    /** Notes that contain the text, in any mix of upper and lower case. */\n    search(text) {\n      const wanted = text.trim().toLowerCase();\n      return notes.filter((note) => note.text.toLowerCase().includes(wanted)).map((note) => ({ ...note }));\n    },\n    list() {"));
      write("test/search.test.js", "import assert from \"node:assert/strict\";\nimport { test } from \"node:test\";\nimport { createNotebook } from \"../notes.js\";\n\ntest(\"search ignores upper and lower case\", () => {\n  const book = createNotebook();\n  book.add(\"Buy MILK\");\n  book.add(\"Call mum\");\n  assert.deepEqual(book.search(\"milk\").map((n) => n.text), [\"Buy MILK\"]);\n});\n");
      return "The notebook can search its notes with `search(text)`, in any mix of upper and lower case.";
    } },
    { key: "help", title: "Write a help page", done_when: "help.html explains how to add a note", depends_on: [], asks: "Should the help page be separate, or part of the board?", edit: (_read, write) => {
      write("help.html", "<!doctype html>\n<html lang=\"en\">\n  <head>\n    <meta charset=\"utf-8\" />\n    <title>Notes help</title>\n    <link rel=\"stylesheet\" href=\"style.css\" />\n  </head>\n  <body>\n    <main>\n      <h1>Help</h1>\n      <p>Type a note and press Enter to pin it to the board.</p>\n    </main>\n  </body>\n</html>\n");
      return "Added help.html, a short page that explains the board.";
    } },
    { key: "box", title: "Search box on the page", done_when: "Typing in the box hides notes that do not match", depends_on: ["search"], edit: (read, write) => {
      write("index.html", swap(read("index.html"), "      <ul id=\"board\"", "      <label class=\"search\">Search <input id=\"search\" type=\"search\" placeholder=\"Find a note\" /></label>\n      <ul id=\"board\""));
      write("app.js", swap(swap(swap(read("app.js"), "const count = ", "const search = document.querySelector(\"#search\");\nconst count = "), "book.list().reverse()", "book.search(search.value).reverse()"), "\nshow();\n", "\nsearch.addEventListener(\"input\", show);\nshow();\n"));
      write("style.css", `${read("style.css")}\n.search {\n  display: block;\n  max-width: 320px;\n  margin-bottom: 28px;\n}\n`);
      return "Added a search box above the board. Notes that do not match disappear as you type.";
    } },
  ] },
  { name: "Delete a note", summary: "The notebook learns to remove a note, then each note gets a button.", built: (read) => read("notes.js").includes("remove("), jobs: [
    { key: "remove", title: "Remove a note from the notebook", done_when: "Removing a note is proven by a test", depends_on: [], edit: (read, write) => {
      write("notes.js", swap(read("notes.js"), "    list() {", "    /** Returns true if there was such a note. */\n    remove(id) {\n      const at = notes.findIndex((note) => note.id === id);\n      if (at < 0) return false;\n      notes.splice(at, 1);\n      return true;\n    },\n    list() {"));
      write("test/remove.test.js", "import assert from \"node:assert/strict\";\nimport { test } from \"node:test\";\nimport { createNotebook } from \"../notes.js\";\n\ntest(\"removes a note once\", () => {\n  const book = createNotebook();\n  const { id } = book.add(\"milk\");\n  assert.equal(book.remove(id), true);\n  assert.equal(book.remove(id), false);\n});\n");
      return "Added `remove(id)`, which says whether a note was removed.";
    } },
    { key: "button", title: "Delete button on each note", done_when: "Clicking Delete removes the note and saves", depends_on: ["remove"], edit: (read, write) => {
      write("app.js", swap(read("app.js"), "  item.textContent = note.text;\n", "  item.textContent = note.text;\n  const remove = document.createElement(\"button\");\n  remove.className = \"remove\";\n  remove.textContent = \"Delete\";\n  remove.addEventListener(\"click\", () => {\n    book.remove(note.id);\n    save();\n    show();\n  });\n  item.append(remove);\n"));
      write("style.css", `${read("style.css")}\n.remove {\n  display: block;\n  margin-top: 14px;\n  padding: 4px 10px;\n  font-size: 14px;\n}\n`);
      return "Every note now has a Delete button. Deleting is saved straight away.";
    } },
  ] },
];
const engine = fakeEngine(async (t) => {
  const read = (file: string) => readFileSync(join(t.cwd, file), "utf8");
  t.emit({ type: "usage_limit", status: "allowed_warning", window: "five_hour", usedPercent: 0.42, resetsAt: Date.now() / 1000 + 7200 });
  await wait(1);
  if (t.role === "manager") {
    if (t.prompt.includes("asks:")) { await wait(4); return "Keep it separate, so the board stays clean."; }
    await step(t, "Read", { file_path: "notes.js" }, 2);
    const group = groups.find((g) => !g.built(read));
    if (!group && t.prompt.includes("mission")) { await t.call("finish_mission", { evidence: "Search and delete both work on the page, and each has a test." }); return; }
    // Out of ideas: a tiny change still shows the whole flow.
    const jobs = group?.jobs ?? [{ key: "note", title: "Tidy the README", done_when: "The README mentions what is new", depends_on: [] }];
    await t.call("propose_plan", { summary: group?.summary ?? "Everything scripted is built, so this is a small tidy-up.", milestone: group?.name, tasks: jobs.map(({ key, title, done_when, depends_on }) => ({ key, title, description: `${title} on the notes page.`, done_when, depends_on })) });
    return;
  }
  if (t.role === "reviewer") { await step(t, "Read", { file_path: "change" }, 4); await t.call("review", { approved: true, notes: "Meets the finish condition, and the tests cover it." }); return; }
  const job = groups.flatMap((g) => g.jobs).find((x) => t.prompt.includes(`Your task: ${x.title}`));
  await step(t, "Read", { file_path: "notes.js" }, 2);
  if (job?.asks) { t.emit({ type: "tool", id: "2", name: "mcp__jech__ask_manager", input: { question: job.asks } }); await t.call("ask_manager", { question: job.asks }); t.emit({ type: "tool_result", id: "2", ok: true }); }
  if (job?.runs) await t.call("approve", { tool_name: "Bash", input: { command: job.runs } });
  await step(t, "Write", { file_path: job ? `${job.key}.js` : "README.md" }, 4);
  const summary = job && !t.resumed ? job.edit(read, (file, text) => t.write(file, text)) : (t.write("README.md", `${read("README.md")}\nUpdated by the demo team.\n`), "Updated the README.");
  await step(t, "Bash", { command: "npm test" }, 3);
  await t.call("report_done", { summary });
});
const store = new Store(":memory:");
store.addFloor({ name: "notes-web", repo, main_branch: "main", test_command: "npm test", setup_command: "", model: "sonnet" });
seedHistory();
const mcp = new PlatformMcp<Caller>(Floor.tools());
await mcp.listen();
mkdirSync(join(dir, "work"));
const app = new App({ store, engine, mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed: true }, "demo", join(import.meta.dirname, "..", "dist"));
const port = await app.start(Number(process.env.JECH_PORT ?? 4748));
console.log(`Demo floor (no Claude usage): http://localhost:${port}/?key=demo`);
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, async () => { await app.close(); await mcp.close(); rmSync(dir, { recursive: true, force: true }); process.exit(0); });
