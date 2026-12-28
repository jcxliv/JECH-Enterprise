// Runs the real app with a scripted fake team, for trying the interface
// without using any of your Claude plan. Nothing here is saved.
//
// Any goal shows a plan with a specialist, an adviser and a contractor. A goal
// that says "download" shows a task that keeps failing, so Morgan asks to hire.
// On the Team tab, "Ask Morgan to draft it" shows the project brief.
// Add -- --new for a floor with no history and nobody hired.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { App } from "../server/app.ts";
import { Floor, type Caller } from "../server/core/floor.ts";
import { Office } from "../server/core/office.ts";
import { runSandboxed } from "../server/core/sandbox.ts";
import { presets } from "../server/core/staff.ts";
import { Store } from "../server/core/store.ts";
import type { Finding } from "../server/core/types.ts";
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
    { goal: "Print a note as plain text", days: 1, tasks: [["Plain text format", "Sam", 0], ["Print command", "Robin", 2], ["Tests for odd notes", "Maya", 0]] },
  ];
  const floor = store.openFloors()[0]!.id;
  past[1]!.tasks.push(["Safe file format", "Billie", 0]);
  past[2]!.tasks.push(["Tests for sorting", "Maya", 0]);
  past[3]!.tasks.push(["Tests for dates", "Maya", 0]);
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
  seedStaff(floor);
}

/** People who were hired a while ago, with some work behind them. */
function seedStaff(floor: number) {
  const day = 86_400_000, goals = store.goals(floor), ago = (days: number) => Date.now() - days * day;
  const hire = (preset: string, name: string, on: number, notes = "") => {
    const p = presets.find((x) => x.id === preset)!;
    const e = store.addEmployee({ name, title: p.title, brief: p.brief, access: p.access, runs: p.runs, kind: "full", status: "active", preset }, on);
    if (notes) store.setNotes(e.id, on, notes);
    // There is no way to hire in the past, except here.
    store["patch"]("employees", e.id, { created_at: ago(7) });
    return e.id;
  };
  const ines = hire("alignment", "Ines", floor, "- The README lists ideas that are not promises.\n- The owner cares most about finding notes quickly.");
  hire("tests", "Maya", floor, "- Tests run with `npm test`, and each file in test/ covers one feature.\n- A note's text is trimmed before it is saved.");
  const kofi = hire("experience", "Kofi", floor);
  hire("writer", "Nia", store.addFloor({ name: "recipe-box", repo: createSample(join(dir, "recipe-box")), main_branch: "main", test_command: "npm test", setup_command: "", model: "sonnet" }).id);
  store.updateFloor(store.openFloors()[0]!.id, { archived: 1 });
  const billie = store.addEmployee({ name: "Billie", title: "Data storage expert", brief: "Knows how to keep files safe when a program stops halfway, and how to read old versions of a file.", why: "Nobody here has worked with files that must survive a crash.", access: "maker", runs: "asked", kind: "contract", status: "left", goal_id: goals[1]!.id }, floor).id;
  store["patch"]("employees", billie, { created_at: ago(5), left_at: ago(5) });
  const said = (who: number, goal: number, summary: string, findings: Finding[]) => {
    const id = store.addAdvice({ floor_id: floor, goal_id: goals[goal]!.id, mission_id: null, task_id: null, employee_id: who, trigger: "milestone", question: "" });
    store.closeAdvice(id, { status: "done", summary, findings });
    store["patch"]("advice", id, { created_at: goals[goal]!.merged_at });
  };
  said(ines, 2, "Sorting and pinning both work as described.", []);
  said(kofi, 3, "The date is easy to read.", [{ level: "low", what: "The date shows seconds, which nobody needs.", where: "app.js" }]);
  said(ines, 4, "Printing works, but the README does not mention it.", [{ level: "medium", what: "Add one line about printing to the README, or people will not find it.", where: "README.md" }]);
}

const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const step = async (t: FakeTurn, name: string, input: unknown, s: number) => { t.emit({ type: "tool", id: "1", name, input }); await wait(s); t.emit({ type: "tool_result", id: "1", ok: true }); };

// Real, visible changes to the practice page, one group per goal or milestone.
type Edit = (read: (file: string) => string, write: (file: string, text: string) => void) => string;
interface Job {
  key: string; title: string; done_when: string; depends_on: string[]; edit: Edit; asks?: string; runs?: string;
  /** Job titles. The work goes to whoever has that job here, or to the usual builders. */
  builder?: string; checker?: string; contractor?: { title: string; brief: string; why: string };
  /** Breaks something on the first two tries. */
  trouble?: Edit;
}
const swap = (text: string, from: string, to: string) => { if (!text.includes(from)) throw new Error(`demo edit does not fit: ${from}`); return text.replace(from, to); };
const groups: { name: string; summary: string; built: (read: (file: string) => string) => boolean; jobs: Job[] }[] = [
  { name: "Find a note", summary: "Teach the notebook to search, add a help page alongside, then put a search box on the page and make the board print well.", built: (read) => read("notes.js").includes("search("), jobs: [
    { key: "search", title: "Search in the notebook", done_when: "Search ignores upper and lower case, proven by a test", depends_on: [], runs: "npm view fuse.js version", edit: (read, write) => {
      write("notes.js", swap(read("notes.js"), "    list() {", "    /** Notes that contain the text, in any mix of upper and lower case. */\n    search(text) {\n      const wanted = text.trim().toLowerCase();\n      return notes.filter((note) => note.text.toLowerCase().includes(wanted)).map((note) => ({ ...note }));\n    },\n    list() {"));
      write("test/search.test.js", "import assert from \"node:assert/strict\";\nimport { test } from \"node:test\";\nimport { createNotebook } from \"../notes.js\";\n\ntest(\"search ignores upper and lower case\", () => {\n  const book = createNotebook();\n  book.add(\"Buy MILK\");\n  book.add(\"Call mum\");\n  assert.deepEqual(book.search(\"milk\").map((n) => n.text), [\"Buy MILK\"]);\n});\n");
      return "The notebook can search its notes with `search(text)`, in any mix of upper and lower case.";
    } },
    { key: "help", title: "Write a help page", done_when: "help.html explains how to add a note", depends_on: [], builder: "Documentation writer", asks: "Should the help page be separate, or part of the board?", edit: (_read, write) => {
      write("help.html", "<!doctype html>\n<html lang=\"en\">\n  <head>\n    <meta charset=\"utf-8\" />\n    <title>Notes help</title>\n    <link rel=\"stylesheet\" href=\"style.css\" />\n  </head>\n  <body>\n    <main>\n      <h1>Help</h1>\n      <p>Type a note and press Enter to pin it to the board.</p>\n    </main>\n  </body>\n</html>\n");
      return "Added help.html, a short page that explains the board.";
    } },
    { key: "odd", title: "Tests for unusual searches", done_when: "Empty, very long and accented searches each have a test", depends_on: ["search"], builder: "Test engineer", edit: (_read, write) => {
      write("test/unusual-search.test.js", "import assert from \"node:assert/strict\";\nimport { test } from \"node:test\";\nimport { createNotebook } from \"../notes.js\";\n\ntest(\"an empty search shows every note\", () => {\n  const book = createNotebook();\n  book.add(\"one\");\n  book.add(\"two\");\n  assert.equal(book.search(\"  \").length, 2);\n});\n\ntest(\"a search nobody could match finds nothing\", () => {\n  const book = createNotebook();\n  book.add(\"Crème brûlée\");\n  assert.equal(book.search(\"x\".repeat(5000)).length, 0);\n  assert.equal(book.search(\"CRÈME\").length, 1);\n});\n");
      return "Added tests for empty, very long and accented searches. They all pass, so nothing else had to change.";
    } },
    { key: "box", title: "Search box on the page", done_when: "Typing in the box hides notes that do not match", depends_on: ["search"], builder: "Designer", checker: "User experience reviewer", edit: (read, write) => {
      write("index.html", swap(read("index.html"), "      <ul id=\"board\"", "      <label class=\"search\">Search <input id=\"search\" type=\"search\" placeholder=\"Find a note\" /></label>\n      <ul id=\"board\""));
      write("app.js", swap(swap(swap(read("app.js"), "const count = ", "const search = document.querySelector(\"#search\");\nconst count = "), "book.list().reverse()", "book.search(search.value).reverse()"), "\nshow();\n", "\nsearch.addEventListener(\"input\", show);\nshow();\n"));
      write("style.css", `${read("style.css")}\n.search {\n  display: block;\n  max-width: 320px;\n  margin-bottom: 28px;\n}\n`);
      return "Added a search box above the board. Notes that do not match disappear as you type.";
    } },
    { key: "print", title: "Print the board on paper", done_when: "Printing shows the notes in black on white, without the form", depends_on: ["box"],
      contractor: { title: "Print layout expert", brief: "Knows how web pages come out on paper: page breaks, margins and ink. Keep it to styles that only apply when printing, and leave the screen as it is.", why: "Nobody here knows how a page behaves on paper, and mistakes only show once it is printed." }, edit: (read, write) => {
      write("style.css", `${read("style.css")}\n@media print {\n  body {\n    color: #000;\n    background: none;\n  }\n  form,\n  .search {\n    display: none;\n  }\n  .note {\n    break-inside: avoid;\n    rotate: none;\n    border: 1px solid #000;\n    background: none;\n    box-shadow: none;\n  }\n}\n`);
      return "The board now prints as plain bordered notes, without the form or the search box. The screen looks the same as before.";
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
const lineTest = "import assert from \"node:assert/strict\";\nimport { test } from \"node:test\";\nimport { createNotebook } from \"../notes.js\";\n\ntest(\"saves every note on its own line\", () => {\n  const book = createNotebook();\n  book.add(\"milk\");\n  book.add(\"first line\\nsecond line\");\n  assert.equal(book.toText(), \"milk\\nfirst line second line\\n\");\n});\n";
const downloadCode = (read: (file: string) => string, line: string) => swap(read("notes.js").replace(/    \/\*\* Every note as text[\s\S]*?\n    },\n/, ""), "    list() {", `    /** Every note as text, one per line. */\n    toText() {\n      return notes.map((note) => ${line}).join("");\n    },\n    list() {`);
/** Only for goals that mention it. The first two tries forget that a note can have several lines. */
const download: (typeof groups)[number] = { name: "Download notes", summary: "One task: the notebook turns every note into a line of text, ready to download.", built: (read) => read("notes.js").includes("toText("), jobs: [
  { key: "download", title: "Download all notes", done_when: "Every note becomes one line of text, proven by a test", depends_on: [],
    trouble: (read, write) => { write("notes.js", downloadCode(read, "note.text + \"\\n\"")); write("test/download.test.js", lineTest); return "Added `toText()` to the notebook."; },
    edit: (read, write) => { write("notes.js", downloadCode(read, "note.text.replace(/\\s*\\n\\s*/g, \" \") + \"\\n\"")); write("test/download.test.js", lineTest); return "Notes with several lines are now joined into one, so every note stays on its own line."; } },
] };

/** What each adviser says. Anyone else you hire gives a short, honest non-answer. */
function opinion(title: string, prompt: string, read: (file: string) => string): { summary: string; findings: Finding[]; learned?: string } {
  const has = (file: string, text: string) => { try { return read(file).includes(text); } catch { return false; } };
  const search = has("index.html", "id=\"search\""), linked = has("index.html", "help.html");
  if (title === "Alignment lead") {
    if (!search) return { summary: "The page does what its README says. Searching is the clearest thing it still lacks.", findings: [{ level: "medium", what: "The README suggests a search box, and there is none yet.", where: "README.md" }] };
    return { summary: "Search, help and printing are all there and work as you asked. A few loose ends remain.", learned: "The help page is help.html, next to index.html.", findings: [
      ...(linked ? [] : [{ level: "high" as const, what: "Nothing links to the help page, so nobody will find it. Add a link under the title.", where: "index.html" }]),
      { level: "medium", what: "The README still lists search as an idea to try. Say that it exists.", where: "README.md" }, { level: "low", what: "The help page does not mention searching yet.", where: "help.html" }] };
  }
  if (title === "User experience reviewer") return prompt.includes("A builder made this change")
    ? { summary: "The search box is easy to find and works by keyboard.", findings: [{ level: "medium", what: "When nothing matches, the board is simply empty. Say \"No notes found\" so people know why.", where: "app.js" }] }
    : { summary: "Someone new can add a note without help. I can only read the code, so do try it on a phone.", findings: [{ level: "low", what: "\"What is on your mind?\" could also say that Enter adds the note.", where: "index.html" }] };
  if (title === "Code quality reviewer") return { summary: "Small and tidy. Page code and notebook code are kept apart.", findings: [{ level: "low", what: "`load` and `save` could move into their own file once a second page needs them.", where: "app.js" }] };
  return { summary: "This is a scripted demo, so I did not really look. A real specialist would answer here.", findings: [] };
}

// A fake agent only sees its own prompt, so its earlier tries are kept here.
const tries = new Map<string, { job: Job | undefined; n: number }>();
let goal = "", contractorsWelcome = true;
const engine = fakeEngine(async (t) => {
  const rules = t.options.instructions!, whoIs = (title: string | undefined) => title && new RegExp(`^- ([^,\\n]+), ${title}:`, "m").exec(rules)?.[1];
  const read = (file: string) => readFileSync(join(t.cwd, file), "utf8");
  t.emit({ type: "usage_limit", status: "allowed_warning", window: "five_hour", usedPercent: 0.42, resetsAt: Date.now() / 1000 + 7200 });
  await wait(1);
  if (t.role === "manager") {
    if (t.prompt.includes("asks:")) { await wait(4); return "Keep it separate, so the board stays clean."; }
    if (t.prompt.startsWith("Write a short brief")) {
      await step(t, "Read", { file_path: "README.md" }, 3); await step(t, "Read", { file_path: "app.js" }, 3);
      await t.call("propose_brief", { text: "A small web page for jotting down notes, for one person on their own computer.\n\nIt must:\n- add a note in one step\n- keep notes between visits\n- make any note easy to find again\n\nLeft out on purpose: accounts, sharing and anything that needs a server.\n\nI am guessing that it should also work well on a phone." });
      return;
    }
    if (t.prompt.includes("has failed this task twice")) {
      await wait(4);
      await t.call("get_help", { contractor: { title: "Text format expert", brief: "Knows how text files go wrong: line breaks, odd characters and empty lines. Look at what the failing test really compares before changing anything.", why: "The same line break problem came back twice. Someone who works with text files every day would spot it." } });
      return;
    }
    if (t.prompt.startsWith("The owner's goal")) { goal = t.prompt; contractorsWelcome = true; }
    if (t.prompt.startsWith("You are leading a mission")) { goal = ""; contractorsWelcome = true; }
    if (t.prompt.startsWith("The owner wants the plan changed")) contractorsWelcome = !/without contractors/i.test(t.prompt);
    await step(t, "Read", { file_path: "notes.js" }, 2);
    const group = /download/i.test(goal) && !download.built(read) ? download : groups.find((g) => !g.built(read));
    if (!group && t.prompt.includes("mission")) { await t.call("finish_mission", { evidence: "Search and delete both work on the page, and each has a test." }); return; }
    // Out of ideas: a tiny change still shows the whole flow.
    const jobs: Omit<Job, "edit">[] = group?.jobs ?? [{ key: "note", title: "Tidy the README", done_when: "The README mentions what is new", depends_on: [], builder: "Documentation writer" }];
    const room = contractorsWelcome && /add up to \d+ contractor/.test(rules);
    await t.call("propose_plan", { summary: group?.summary ?? "Everything scripted is built, so this is a small tidy-up.", milestone: group?.name,
      contractors: room ? jobs.flatMap((j) => j.contractor ?? []) : [],
      tasks: jobs.map(({ key, title, done_when, depends_on, builder, checker, contractor }) => ({ key, title, description: `${title} on the notes page.`, done_when, depends_on,
        assign_to: (room && contractor?.title) || whoIs(builder) || undefined, check_with: [whoIs(checker)].filter(Boolean) })) });
    return;
  }
  if (t.role === "reviewer") { await step(t, "Read", { file_path: "change" }, 4); await t.call("review", { approved: true, notes: "Meets the finish condition, and the tests cover it." }); return; }
  if (t.role === "adviser") {
    await step(t, "Read", { file_path: "README.md" }, 3); await step(t, "Grep", { pattern: "help" }, 3);
    await t.call("give_advice", opinion(/Your job here is (.+?)\. Your job/.exec(rules)?.[1] ?? "", t.prompt, read));
    return;
  }
  const before = tries.get(t.cwd), job = before?.job ?? [...groups, download].flatMap((g) => g.jobs).find((x) => t.prompt.includes(`Your task: ${x.title}`));
  const n = (before?.n ?? 0) + 1, again = n > 1 && !job?.trouble;
  tries.set(t.cwd, { job, n });
  await step(t, "Read", { file_path: "notes.js" }, 2);
  if (job?.asks && !again) { t.emit({ type: "tool", id: "2", name: "mcp__jech__ask_manager", input: { question: job.asks } }); await t.call("ask_manager", { question: job.asks }); t.emit({ type: "tool_result", id: "2", ok: true }); }
  if (job?.runs && !again) await t.call("approve", { tool_name: "Bash", input: { command: job.runs } });
  await step(t, "Write", { file_path: job ? `${job.key}.js` : "README.md" }, 4);
  const write = (file: string, text: string) => t.write(file, text), help = existsSync(join(t.cwd, "help.html")) && !read("index.html").includes("help.html");
  const summary = job && !again ? (n < 3 && job.trouble ? job.trouble : job.edit)(read, write)
    : help ? (write("index.html", swap(read("index.html"), "        <p id=\"count\"", "        <a href=\"help.html\">Help</a>\n        <p id=\"count\"")), "Added a link to the help page next to the title.")
    : (write("README.md", `${read("README.md")}\nUpdated by the demo team.\n`), "Updated the README.");
  await step(t, "Bash", { command: "npm test" }, 3);
  await t.call("report_done", { summary, ...(job?.key === "odd" ? { learned: "Searching with only spaces shows every note, on purpose." } : {}) });
});
const store = new Store(":memory:");
store.addFloor({ name: "notes-web", repo, main_branch: "main", test_command: "npm test", setup_command: "", model: "sonnet" });
if (!process.argv.includes("--new")) seedHistory();
const mcp = new PlatformMcp<Caller>(Floor.tools());
await mcp.listen();
mkdirSync(join(dir, "work"));
const app = new App({ store, office: new Office(store), engine, mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed: true }, "demo", join(import.meta.dirname, "..", "dist"));
const port = await app.start(Number(process.env.JECH_PORT ?? 4748));
console.log(`Demo floor (no Claude usage): http://localhost:${port}/?key=demo`);
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, async () => { await app.close(); await mcp.close(); rmSync(dir, { recursive: true, force: true }); process.exit(0); });
