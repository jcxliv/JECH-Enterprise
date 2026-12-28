// Runs the real app with a scripted fake company, for trying the interface
// without using any of your Claude plan. Nothing here is saved.
//
// The building opens with three floors: notes-web is at work, recipe-box waits
// for you, and star-map is free. old-shop is closed. While you look around:
// - On notes-web an investigator comes by, more work waits in line, and after a
//   minute or two the manager asks to add something to the plan.
// - Ask Valerie "What is everyone working on?", "Add a dark mode to recipe-box"
//   or "I will be away tonight. What could the team finish?".
// - A goal that says "why" or "slow" sends three investigators at once.
// - On notes-web, a goal that says "download" shows a task that keeps failing.
// - On the Team tab, the manager can draft the project brief.
//
// Add -- --new for an empty building and a practice project to open.
// JECH_DEMO_PACE=0.3 makes everyone work faster.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { App } from "../server/app.ts";
import { Chief } from "../server/core/chief.ts";
import { Floor } from "../server/core/floor.ts";
import { WORK_BRANCH } from "../server/core/git.ts";
import { Office } from "../server/core/office.ts";
import { runSandboxed } from "../server/core/sandbox.ts";
import { presets } from "../server/core/staff.ts";
import { Store } from "../server/core/store.ts";
import type { Employee, Finding, FloorRow } from "../server/core/types.ts";
import { PlatformMcp } from "../server/mcp/server.ts";
import { fakeEngine, type FakeTurn } from "../tests/helpers.ts";
import { createSample } from "./sample.ts";

const base = join(homedir(), ".jech", "demo");
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, "d-")), store = new Store(":memory:"), pace = Number(process.env.JECH_DEMO_PACE ?? 1);
const git = (repo: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@localhost", ...a], { cwd: repo });
const day = 86_400_000, ago = (days: number) => Date.now() - days * day;

// ---- The other practice projects ----

const css = "body {\n  max-width: 640px;\n  margin: 40px auto;\n  padding: 0 20px;\n  font: 18px/1.5 system-ui, sans-serif;\n  color: #2b2440;\n  background: #fdf6e8;\n}\nbutton {\n  font: inherit;\n  padding: 4px 14px;\n}\n";
const page = (title: string, body: string) => `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>${title}</title>\n    <link rel="stylesheet" href="style.css" />\n    <script type="module" src="app.js"></script>\n  </head>\n  <body>\n    <h1>${title}</h1>\n${body}  </body>\n</html>\n`;
const testOf = (file: string, names: string, title: string, check: string) => `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { ${names} } from "../${file}";\n\ntest("${title}", () => {\n  ${check}\n});\n`;
const projects: Record<string, Record<string, string>> = {
  "recipe-box": {
    "README.md": "# Recipe box\n\nA small page with our family recipes.\n\n- `recipes.js` holds the recipes\n- `app.js` shows them on the page\n\nRun the tests with `npm test`.\n",
    "recipes.js": "/** What a recipe needs, for the number of people it serves. */\nexport const recipes = [\n  { name: \"Pancakes\", serves: 4, needs: [[250, \"g flour\"], [500, \"ml milk\"], [2, \"eggs\"]] },\n  { name: \"Tomato soup\", serves: 2, needs: [[6, \"tomatoes\"], [1, \"onion\"], [400, \"ml water\"]] },\n];\n",
    "app.js": "import { recipes } from \"./recipes.js\";\n\nconst list = document.querySelector(\"#recipes\");\nfor (const recipe of recipes) {\n  const item = document.createElement(\"li\");\n  item.textContent = `${recipe.name}, serves ${recipe.serves}: ${recipe.needs.map((n) => n.join(\" \")).join(\", \")}`;\n  list.append(item);\n}\n",
    "index.html": page("Recipe box", "    <ul id=\"recipes\"></ul>\n"), "style.css": css,
    "test/recipes.test.js": testOf("recipes.js", "recipes", "every recipe says how many it serves", "assert.ok(recipes.every((r) => r.serves > 0));"),
  },
  "star-map": {
    "README.md": "# Star map\n\nShows which bright stars you can see tonight.\n\nRun the tests with `npm test`.\n",
    "stars.js": "/** Bright stars, with the months they are easiest to see. */\nexport const stars = [\n  { name: \"Sirius\", from: 12, to: 4 },\n  { name: \"Vega\", from: 5, to: 10 },\n  { name: \"Capella\", from: 10, to: 4 },\n];\nexport const visible = (month) => stars.filter((s) => (s.from <= s.to ? month >= s.from && month <= s.to : month >= s.from || month <= s.to));\n",
    "app.js": "import { visible } from \"./stars.js\";\n\ndocument.querySelector(\"#tonight\").textContent = visible(new Date().getMonth() + 1).map((s) => s.name).join(\", \");\n",
    "index.html": page("Star map", "    <p>Tonight you can see <span id=\"tonight\"></span>.</p>\n"), "style.css": css,
    "test/stars.test.js": testOf("stars.js", "visible", "Sirius shines in January", "assert.ok(visible(1).some((s) => s.name === \"Sirius\"));"),
  },
  "old-shop": {
    "README.md": "# Old shop\n\nThe price list of our first shop. It is not used any more.\n", "prices.js": "export const prices = { candle: 4, soap: 3 };\n", "app.js": "", "index.html": page("Old shop", "    <p>Closed.</p>\n"), "style.css": css,
    "test/prices.test.js": testOf("prices.js", "prices", "nothing is free", "assert.ok(Object.values(prices).every((p) => p > 0));"),
  },
};
function create(name: string): string {
  const repo = join(dir, name);
  for (const [file, text] of Object.entries({ ...projects[name], "package.json": `${JSON.stringify({ name, private: true, type: "module", scripts: { test: "node --test" } }, null, 2)}\n` })) {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), text);
  }
  git(repo, "init", "-q", "-b", "main"); git(repo, "add", "-A"); git(repo, "commit", "-qm", "Start");
  return repo;
}

// ---- What already happened ----

type Past = { goal: string; days: number; tasks: [title: string, worker: string, attempts: number][] }[];
/** Goals that were merged over the last days, as real commits, so the archive, levels and trophies have something to show. */
function history({ id: floor, repo }: FloorRow, past: Past) {
  for (const { goal, days, tasks } of past) {
    const id = store.addGoal(floor, goal).id;
    store.replacePlan(id, tasks.map(([title], i) => ({ key: `t${i}`, title, description: `${title}.`, done_when: "Proven by tests", depends_on: [] })));
    git(repo, "checkout", "-qb", "past");
    store.tasks(id).forEach((t, i) => {
      const [title, worker, attempts] = tasks[i]!, file = title.toLowerCase().replaceAll(/[^a-z]+/g, "-");
      mkdirSync(join(repo, "earlier"), { recursive: true });
      writeFileSync(join(repo, "earlier", `${file}.js`), `// ${title}\nexport const run = (notes) => notes;\n`);
      git(repo, "add", "-A"); git(repo, "commit", "-qm", title);
      store.moveTask(t.id, "ready");
      store.moveTask(t.id, "building", { worker, attempts });
      for (const s of ["testing", "reviewing", "merging", "done"] as const) store.moveTask(t.id, s, { summary: `Added ${file}.js.` });
    });
    git(repo, "checkout", "-q", "main"); git(repo, "merge", "-q", "--no-ff", "past", "-m", goal); git(repo, "branch", "-qd", "past");
    store.updateGoal(id, { status: "complete", summary: goal, merge_sha: git(repo, "rev-parse", "HEAD").toString().trim(), merged_at: ago(days) });
  }
}
/** There is no way to hire in the past, except here. */
const since = (e: Employee, days: number, left?: number) => { store["patch"]("employees", e.id, { created_at: ago(days), ...(left === undefined ? {} : { left_at: ago(left) }) }); return e.id; };
function hire(preset: string, name: string, floors: number[], notes = ""): number {
  const p = presets.find((x) => x.id === preset)!;
  const id = since(store.addEmployee({ name, title: p.title, brief: p.brief, access: p.access, runs: p.runs, kind: "full", status: "active", preset }, floors[0]!), 7);
  for (const f of floors.slice(1)) store.assign(id, f, true);
  if (notes) store.setNotes(id, floors[0]!, notes);
  return id;
}

const SEARCH = "Help me find a note again quickly";
function seed() {
  const open = (name: string, repo: string, model = "sonnet") => store.addFloor({ name, repo, main_branch: "main", test_command: "npm test", setup_command: "", model });
  const notesWeb = open("notes-web", createSample(join(dir, "notes-web"))), recipes = open("recipe-box", create("recipe-box"));
  open("star-map", create("star-map"), "haiku");
  const shop = open("old-shop", create("old-shop"));
  const crew = (f: FloorRow) => [...f.crew.builders, f.crew.reviewer] as [string, string, string];
  const [robin, sam] = crew(notesWeb), [nico, bea] = crew(recipes), [arlo] = crew(shop);
  history(notesWeb, [
    { goal: "Let people add and delete notes", days: 6, tasks: [["Add a note", robin, 0], ["Delete a note", sam, 0]] },
    { goal: "Save notes to a file", days: 5, tasks: [["Read and write notes.json", robin, 1], ["Keep a backup copy", sam, 0], ["Safe file format", "Billie", 0]] },
    { goal: "Sort and pin notes", days: 3, tasks: [["Sort by date", robin, 0], ["Pin a note", sam, 0], ["Remember the order", robin, 0], ["Tests for sorting", "Maya", 0]] },
    { goal: "Show when a note was last changed", days: 2, tasks: [["Last changed date", sam, 0], ["Tests for dates", "Maya", 0]] },
    { goal: "Print a note as plain text", days: 1, tasks: [["Plain text format", sam, 0], ["Print command", robin, 2], ["Tests for odd notes", "Maya", 0]] },
  ]);
  history(recipes, [{ goal: "Show our recipes on a page", days: 4, tasks: [["Recipe list", nico, 0], ["Page for the list", bea, 0]] }, { goal: "Print one recipe", days: 2, tasks: [["Plain page for printing", nico, 1]] }]);
  history(shop, [{ goal: "Put the price list online", days: 40, tasks: [["Price list", arlo, 0]] }]);
  store.updateFloor(shop.id, { archived: 1 });
  store.updateFloor(recipes.id, { brief: "Our family recipes on one page, for people who cook from a phone in the kitchen.\n\nIt must be readable from a distance and work without an account." });

  const ines = hire("alignment", "Ines", [notesWeb.id], "- The README lists ideas that are not promises.\n- The owner cares most about finding notes quickly.");
  hire("tests", "Maya", [notesWeb.id, recipes.id], "- Tests run with `npm test`, and each file in test/ covers one feature.\n- A note's text is trimmed before it is saved.");
  const kofi = hire("experience", "Kofi", [notesWeb.id]);
  hire("writer", "Nia", [recipes.id]);
  hire("designer", "Otto", [shop.id]);
  const done = store.goals(notesWeb.id);
  since(store.addEmployee({ name: "Billie", title: "Data storage expert", brief: "Knows how to keep files safe when a program stops halfway, and how to read old versions of a file.", why: "Nobody here has worked with files that must survive a crash.", access: "maker", runs: "asked", kind: "contract", status: "left", goal_id: done[1]!.id }, notesWeb.id), 5, 5);
  const said = (who: number, goal: number, trigger: "milestone" | "scout", question: string, summary: string, findings: Finding[]) => {
    const id = store.addAdvice({ floor_id: notesWeb.id, goal_id: done[goal]!.id, mission_id: null, task_id: null, employee_id: who, trigger, question });
    store.closeAdvice(id, { status: "done", summary, findings });
    store["patch"]("advice", id, { created_at: done[goal]!.merged_at });
  };
  // Investigators from earlier goals, long gone.
  for (const [name, title, question, summary] of [["Casey", "Bug investigator", "Why do some notes lose their last line when they are saved?", "The file is cut at the first empty line, in notes.js."], ["Devon", "Code historian", "Is the old text format still read anywhere?", "No. Only notes.json is read now."]] as const)
    said(since(store.addEmployee({ name, title, brief: `Finds things out by reading the project. Came to answer: ${question}`, why: question, access: "adviser", runs: "asked", kind: "contract", status: "left", goal_id: done[1]!.id }, notesWeb.id), 5, 5), 1, "scout", question, summary, []);
  said(ines, 2, "milestone", "", "Sorting and pinning both work as described.", []);
  said(kofi, 3, "milestone", "", "The date is easy to read.", [{ level: "low", what: "The date shows seconds, which nobody needs.", where: "app.js" }]);
  said(ines, 4, "milestone", "", "Printing works, but the README does not mention it.", [{ level: "medium", what: "Add one line about printing to the README, or people will not find it.", where: "README.md" }]);

  // The branch where finished work comes together, as it is while a goal is going on.
  for (const f of [notesWeb, recipes]) git(f.repo, "branch", WORK_BRANCH);
  // notes-web is in the middle of something, with more to come after it.
  const now = store.addGoal(notesWeb.id, SEARCH), first = notes[0]!;
  store.replacePlan(now.id, first.jobs.filter((j) => j.key !== "print").map((j) => ({ key: j.key, title: j.title, description: `${j.title} on the notes page.`, done_when: j.done_when, depends_on: j.depends_on, ...(j.key === "odd" ? { assign_to: "Maya" } : {}), check_with: j.key === "box" ? ["Kofi"] : [] })));
  store.updateGoal(now.id, { status: "running", summary: first.summary });
  store.log(notesWeb.id, "You", "goal", SEARCH);
  for (const t of store.tasks(now.id)) store.moveTask(t.id, "ready");
  const later = { kind: "goal" as const, finish: "", max_hours: 0, max_tasks: 0, max_contractors: 0 };
  store.enqueue(notesWeb.id, { ...later, text: "Give every note a delete button", mode: "milestone" });
  store.enqueue(notesWeb.id, { ...later, text: "Make the board easy to use on a phone", mode: "supervised" });

  // recipe-box has a plan that waits for the owner.
  const plan = recipe[0]!, next = store.addGoal(recipes.id, "Let me cook any recipe for more or fewer people"), extra = plan.jobs.find((j) => j.contractor)!;
  store.addEmployee({ name: "Ash", ...extra.contractor!, access: "maker", runs: "asked", kind: "contract", status: "proposed", goal_id: next.id }, recipes.id);
  store.replacePlan(next.id, plan.jobs.map((j) => ({ key: j.key, title: j.title, description: `${j.title}.`, done_when: j.done_when, depends_on: j.depends_on, ...(j.contractor ? { assign_to: "Ash" } : j.builder === "Documentation writer" ? { assign_to: "Nia" } : {}) })));
  store.updateGoal(next.id, { status: "awaiting_plan", summary: plan.summary });
  store.log(recipes.id, "You", "goal", next.text);
  store.log(recipes.id, recipes.crew.manager, "plan", `Proposed ${plan.jobs.length} tasks: ${plan.summary}`);
  store.addApproval({ floor_id: recipes.id, goal_id: next.id, kind: "plan", actor: recipes.crew.manager, payload: { summary: plan.summary, staffing: plan.staffing, count: plan.jobs.length, contractors: [{ name: "Ash", ...extra.contractor! }] } });
}

// ---- What the fake team can do ----

const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000 * pace));
const step = async (t: FakeTurn, name: string, input: unknown, s: number) => { t.emit({ type: "tool", id: "1", name, input }); await wait(s); t.emit({ type: "tool_result", id: "1", ok: true }); };

// Real, visible changes to the practice pages, one group per goal or milestone.
type Read = (file: string) => string;
type Edit = (read: Read, write: (file: string, text: string) => void) => string;
interface Job {
  key: string; title: string; done_when: string; depends_on: string[]; edit: Edit; asks?: string; runs?: string;
  /** Job titles. The work goes to whoever has that job here, or to the usual builders. */
  builder?: string; checker?: string; contractor?: { title: string; brief: string; why: string };
  /** Breaks something on the first two tries. */
  trouble?: Edit;
}
interface Group { name: string; summary: string; staffing: string; built: (read: Read) => boolean; jobs: Job[] }
const swap = (text: string, from: string, to: string) => { if (!text.includes(from)) throw new Error(`demo edit does not fit: ${from}`); return text.replace(from, to); };
const notes: Group[] = [
  { name: "Find a note", summary: "Teach the notebook to search, add a help page alongside, then put a search box on the page and make the board print well.", staffing: "Search is ordinary work for the builders. The tests, the page and the help text go to the people here who know them best. Printing needs someone who knows paper, so I suggest a contractor for that part.", built: (read) => read("notes.js").includes("search("), jobs: [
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
  { name: "Delete a note", summary: "The notebook learns to remove a note, then each note gets a button.", staffing: "Two small parts that touch the same files, so the usual builders do them one after the other.", built: (read) => read("notes.js").includes("remove("), jobs: [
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
const download: Group = { name: "Download notes", summary: "One task: the notebook turns every note into a line of text, ready to download.", staffing: "One builder is enough.", built: (read) => read("notes.js").includes("toText("), jobs: [
  { key: "download", title: "Download all notes", done_when: "Every note becomes one line of text, proven by a test", depends_on: [],
    trouble: (read, write) => { write("notes.js", downloadCode(read, "note.text + \"\\n\"")); write("test/download.test.js", lineTest); return "Added `toText()` to the notebook."; },
    edit: (read, write) => { write("notes.js", downloadCode(read, "note.text.replace(/\\s*\\n\\s*/g, \" \") + \"\\n\"")); write("test/download.test.js", lineTest); return "Notes with several lines are now joined into one, so every note stays on its own line."; } },
] };

/** A new file with its own test, for the smaller projects. */
const adds = (file: string, code: string, names: string, title: string, check: string, says: string): Edit => (_read, write) => { write(file, code); write(`test/${file.replace(".js", ".test.js")}`, testOf(file, names, title, check)); return says; };
const recipe: Group[] = [
  { name: "Cook for more people", summary: "Work out the amounts for any number of people, round them to something you can measure, and put buttons on the page.", staffing: "The amounts and the page are ordinary work for the builders here, and Nia explains it in the README. Rounding is where dishes go wrong and no test would notice, so I suggest a contractor who knows kitchen measures.", built: (read) => { try { return !!read("scale.js"); } catch { return false; } }, jobs: [
    { key: "scale", title: "Work out the amounts", done_when: "Doubling a recipe doubles every amount, proven by a test", depends_on: [], edit: adds("scale.js", "/** The amounts of a recipe for another number of people. */\nexport const scale = (recipe, people) => recipe.needs.map(([amount, what]) => [(amount * people) / recipe.serves, what]);\n", "scale", "doubling a recipe doubles every amount", "assert.deepEqual(scale({ serves: 2, needs: [[3, \"eggs\"]] }, 4), [[6, \"eggs\"]]);", "Added `scale(recipe, people)`.") },
    { key: "measures", title: "Round to amounts people can measure", done_when: "No recipe asks for a third of an egg, proven by a test", depends_on: ["scale"], contractor: { title: "Kitchen measures expert", brief: "Knows which amounts people can really measure: whole eggs, half spoons, grams in steps of five. Rounding must never change how a dish turns out.", why: "Two and two thirds of an egg passes every test and still ruins the dish. Nobody here cooks for a living." },
      edit: adds("measures.js", "/** The nearest amount someone can measure. */\nexport const measurable = (amount) => (amount >= 50 ? Math.round(amount / 5) * 5 : Math.max(0.5, Math.round(amount * 2) / 2));\n", "measurable", "nobody has to measure a third of an egg", "assert.deepEqual([measurable(2.67), measurable(333)], [2.5, 335]);", "Added `measurable(amount)`: steps of five for grams, and halves for small things.") },
    { key: "buttons", title: "Buttons for the number of people", done_when: "Plus and minus change every amount on the page", depends_on: ["scale", "measures"], edit: (read, write) => {
      write("index.html", swap(read("index.html"), "    <ul id=\"recipes\">", "    <p>For <button id=\"less\">-</button> <b id=\"people\">4</b> <button id=\"more\">+</button> people</p>\n    <ul id=\"recipes\">"));
      write("app.js", "import { recipes } from \"./recipes.js\";\nimport { scale } from \"./scale.js\";\nimport { measurable } from \"./measures.js\";\n\nconst list = document.querySelector(\"#recipes\");\nconst count = document.querySelector(\"#people\");\nlet people = 4;\n\nfunction show() {\n  count.textContent = people;\n  list.replaceChildren(...recipes.map((recipe) => {\n    const item = document.createElement(\"li\");\n    item.textContent = `${recipe.name}: ${scale(recipe, people).map(([n, what]) => `${measurable(n)} ${what}`).join(\", \")}`;\n    return item;\n  }));\n}\nfor (const [id, by] of [[\"less\", -1], [\"more\", 1]]) document.querySelector(`#${id}`).addEventListener(\"click\", () => { people = Math.max(1, people + by); show(); });\nshow();\n");
      return "The page starts with 4 people, and the buttons change every amount.";
    } },
    { key: "explain", title: "Explain it in the README", done_when: "The README says how amounts are worked out", depends_on: ["buttons"], builder: "Documentation writer", edit: (read, write) => { write("README.md", `${read("README.md")}\n## Cooking for more people\n\nUse the plus and minus buttons. Amounts are rounded to something you can measure.\n`); return "Added a short part on cooking for more people."; } },
  ] },
  { name: "Shopping list", summary: "One list with everything the chosen recipes need.", staffing: "One builder can do this.", built: (read) => { try { return !!read("shopping.js"); } catch { return false; } }, jobs: [
    { key: "list", title: "Add up a shopping list", done_when: "The same thing in two recipes shows once, proven by a test", depends_on: [], edit: adds("shopping.js", "/** One line for each thing to buy. */\nexport function shopping(recipes) {\n  const all = new Map();\n  for (const [amount, what] of recipes.flatMap((r) => r.needs)) all.set(what, (all.get(what) ?? 0) + amount);\n  return [...all].map(([what, amount]) => `${amount} ${what}`);\n}\n", "shopping", "the same thing shows once", "assert.deepEqual(shopping([{ needs: [[1, \"onion\"]] }, { needs: [[2, \"onion\"]] }]), [\"3 onion\"]);", "Added `shopping(recipes)`.") },
  ] },
];
const star: Group[] = [
  { name: "Say when a star rises", summary: "Work out how long each star stays visible, and say it on the page.", staffing: "Two small parts for the builders. The second needs the first.", built: (read) => { try { return !!read("season.js"); } catch { return false; } }, jobs: [
    { key: "season", title: "How long a star stays", done_when: "A season over New Year is counted right, proven by a test", depends_on: [], edit: adds("season.js", "/** For how many months a star is easy to see. */\nexport const months = (s) => (s.from <= s.to ? s.to - s.from : s.to + 12 - s.from) + 1;\n", "months", "a season can run over New Year", "assert.equal(months({ from: 12, to: 4 }), 5);", "Added `months(star)`, which also works over New Year.") },
    { key: "say", title: "Say it on the page", done_when: "The page says how long each star stays", depends_on: ["season"], edit: (read, write) => { write("app.js", swap(swap(read("app.js"), "import { visible } from \"./stars.js\";", "import { visible } from \"./stars.js\";\nimport { months } from \"./season.js\";"), "s.name)", "`${s.name} (${months(s)} months a year)`)")); return "Every star now says how many months a year you can see it."; } },
  ] },
];
const groupsOf: Record<string, Group[]> = { "notes-web": notes, "recipe-box": recipe, "star-map": star };

// ---- Investigators ----

const lookups: { title: string; question: string; summary: string; findings: Finding[] }[] = [
  { title: "Code guide", question: "Which code decides the notes that are shown, and does anything else read the list?", summary: "Only show() in app.js reads the list, so a search can go there without touching anything else.", findings: [{ level: "low", what: "show() is the only place that calls book.list().", where: "app.js:31" }] },
  { title: "Bug investigator", question: "What makes this happen? Follow it from what the owner sees back to the line that causes it.", summary: "It starts where the page is drawn: everything is worked out again for every change, also what did not change.", findings: [{ level: "high", what: "The whole list is rebuilt on every change.", where: "app.js" }] },
  { title: "Code historian", question: "Did this work better before? Look for a change that made it worse.", summary: "It has been like this since the first version, so there is nothing to put back.", findings: [] },
  { title: "Test guide", question: "Which tests would notice if this breaks again?", summary: "None. The tests cover the data and never the page.", findings: [{ level: "medium", what: "Nothing checks what the page shows.", where: "test/" }] },
];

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

// ---- Valerie ----

/** Scripted, but honest: she only knows what the store knows, and only suggests. */
async function valerie(t: FakeTurn): Promise<string> {
  const said = t.prompt.split("The owner says:\n\n")[1]?.trim() ?? "", low = said.toLowerCase(), floors = store.openFloors();
  await wait(3);
  if (!floors.length) return "It starts with a floor. A floor is one project with its own team: a manager who plans, two builders and a reviewer.\n\nTo open one, I need the folder of a project that uses git, and the command that runs its tests. The form for that is on this page.";
  const has = (...words: string[]) => words.some((w) => low.includes(w)), busy = (f: FloorRow) => !!store.activeGoal(f.id) || !!store.activeMission(f.id);
  if (has("working on", "everyone", "going on", "status", "how are")) return floors.map((f) => { const g = store.activeGoal(f.id), needs = store.pending(f.id).length; return `${f.name}: ${g ? `"${g.text}". ${needs ? `${f.crew.manager} waits for your answer.` : `${f.crew.manager}'s team is on it.`}` : "free, so it could take something new."}`; }).join("\n");
  const named = floors.filter((f) => low.includes(f.name.toLowerCase())), topic = floors.find((f) => (f.name === "recipe-box" && has("recipe", "cook", "kitchen", "dish")) || (f.name === "notes-web" && has("note", "board")) || (f.name === "star-map" && has("star", "sky", "night sky")));
  const suggest = (f: FloorRow, more: Record<string, unknown>) => t.call("suggest_work", { floor: f.name, kind: "goal", mode: "milestone", ...more }), free = floors.find((f) => !busy(f)) ?? floors.at(-1)!;
  if (has("away", "tonight", "weekend", "overnight", "holiday")) {
    const f = named[0] ?? free, f2 = floors.find((x) => x !== f);
    await suggest(f, { kind: "mission", mode: "autopilot", text: `Make ${f.name} something I would show to a friend: a clear first page, a word of explanation, and no surprises on a phone.`, finish: "Someone new understands the page within ten seconds, it works on a phone, and every new part has a test.", why: `${f.name} is ${busy(f) ? "the best fit, even though it is busy now" : "free"}, and a mission on Autopilot can go on while you are away.`, hires: [{ preset: "tests" }, { preset: "designer" }] });
    if (f2) await suggest(f2, { text: "Check every page with a screen reader and fix what it cannot read.", why: "A small job that needs no decisions from you." });
    return "Enjoy your evening. I would give the big job to one floor and something small to another. On Autopilot nothing waits for you, and nothing reaches main before you are back and say yes.";
  }
  const f = named[0] ?? topic ?? (floors.length === 1 ? floors[0] : undefined);
  if (!f) return `Which project is this for: ${new Intl.ListFormat("en", { type: "disjunction" }).format(floors.map((x) => x.name))}?`;
  await suggest(f, { text: said.replace(new RegExp(`\\s*(to|on|for|in) ${f.name}`, "i"), "").replace(/^./, (c) => c.toUpperCase()), why: `This belongs to ${f.name}, and ${f.crew.manager}'s team knows that page.${busy(f) ? " They are busy now, so it would come next." : ""}`, ...(has("design", "dark", "color", "colour", "pretty", "share") ? { hires: [{ preset: "designer" }] } : {}) });
  return busy(f) ? `That is one for ${f.name}. They are in the middle of something, so it can wait in line there.` : `That is one for ${f.name}. Change the words if I got something wrong.`;
}

// ---- The fake company ----

// A fake agent only sees its own prompt, so its earlier tries are kept here.
const tries = new Map<string, { job: Job | undefined; n: number; seeded: boolean }>();
const talks = new Map<string, { goal: string; contractors: boolean }>();
const engine = fakeEngine(async (t) => {
  if (t.role === "chief") return valerie(t);
  const rules = t.options.instructions!, whoIs = (title: string | undefined) => title && new RegExp(`^- ([^,\\n]+), ${title}\\.`, "m").exec(rules)?.[1];
  const read = (file: string) => readFileSync(join(t.cwd, file), "utf8"), exists = (file: string) => existsSync(join(t.cwd, file));
  const project = exists("package.json") ? String(JSON.parse(read("package.json")).name) : "", mine = groupsOf[project] ?? [], look = exists("app.js") ? "app.js" : "README.md";
  t.emit({ type: "usage_limit", status: "allowed_warning", window: "five_hour", usedPercent: 0.42, resetsAt: Date.now() / 1000 + 7200 });
  await wait(1);
  if (t.role === "manager") {
    if (t.prompt.includes("asks:")) { await wait(4); return "Keep it separate, so the board stays clean."; }
    if (t.prompt.startsWith("Write a short brief")) {
      await step(t, "Read", { file_path: "README.md" }, 3); await step(t, "Read", { file_path: look }, 3);
      await t.call("propose_brief", { text: project === "notes-web" ? "A small web page for jotting down notes, for one person on their own computer.\n\nIt must:\n- add a note in one step\n- keep notes between visits\n- make any note easy to find again\n\nLeft out on purpose: accounts, sharing and anything that needs a server.\n\nI am guessing that it should also work well on a phone." : `${exists("README.md") ? read("README.md").replace(/^#.*\n+/, "").split("\n\n")[0] : "A small project."}\n\nIt must stay small and work without an account.\n\nI am guessing that it is mostly used on a phone.` });
      return;
    }
    if (t.prompt.includes("times without success")) {
      await wait(4);
      await t.call("get_help", { contractor: { title: "Text format expert", brief: "Knows how text files go wrong: line breaks, odd characters and empty lines. Look at what the failing test really compares before changing anything.", why: "The same line break problem came back twice. Someone who works with text files every day would spot it." } });
      return;
    }
    const room = /You may add up to \d+ to a plan/.test(rules);
    if (t.prompt.includes("says the goal still needs something")) {
      await step(t, "Read", { file_path: "style.css" }, 4);
      const print = notes[0]!.jobs.find((j) => j.key === "print")!;
      if (project === "notes-web" && !read("style.css").includes("@media print")) await t.call("add_tasks", { staffing: `One more task.${room ? " Nobody here knows how a page behaves on paper, so I suggest a contractor for it." : " One of the builders can do it."}`, contractors: room ? [print.contractor] : [],
        tasks: [{ key: print.key, title: print.title, description: "Print the notes page on paper.", done_when: print.done_when, depends_on: ["box"], ...(room ? { assign_to: print.contractor!.title } : {}) }] });
      return "Done.";
    }
    const talk = talks.get(project) ?? { goal: "", contractors: true };
    talks.set(project, talk);
    if (t.prompt.startsWith("The owner's goal") || t.prompt.startsWith("You are leading a mission")) { talk.goal = t.prompt; talk.contractors = true; }
    if (t.prompt.startsWith("The owner wants the plan changed")) talk.contractors = !/without contractors/i.test(t.prompt);
    await step(t, "Read", { file_path: look }, 3);
    if (/why|slow|bug|broken/i.test(talk.goal) && !t.resumed) await Promise.all(lookups.slice(1).map(({ title, question }) => t.call("investigate", { title, question })));
    const group = project === "notes-web" && /download/i.test(talk.goal) && !download.built(read) ? download : mine.find((g) => !g.built(read));
    if (!group && t.prompt.includes("mission")) { await t.call("finish_mission", { evidence: "Everything in the finish condition works on the page, and each part has a test." }); return; }
    // Out of ideas: a tiny change still shows the whole flow.
    const jobs: Omit<Job, "edit">[] = group?.jobs ?? [{ key: "note", title: "Tidy the README", done_when: "The README mentions what is new", depends_on: [], builder: "Documentation writer" }], hires = room && talk.contractors;
    await t.call("propose_plan", { summary: group?.summary ?? "Everything scripted is built, so this is a small tidy-up.", milestone: group?.name, staffing: !hires && group?.jobs.some((j) => j.contractor) ? "The people who already work here do all of it, as you asked." : group?.staffing ?? "One person is enough for this.",
      contractors: hires ? jobs.flatMap((j) => j.contractor ?? []) : [],
      tasks: jobs.map(({ key, title, done_when, depends_on, builder, checker, contractor }) => ({ key, title, description: `${title} on the page.`, done_when, depends_on,
        assign_to: (hires && contractor?.title) || whoIs(builder) || undefined, check_with: [whoIs(checker)].filter(Boolean) })) });
    return;
  }
  if (t.role === "reviewer") { await step(t, "Read", { file_path: "change" }, 5); await t.call("review", { approved: true, notes: "Meets the finish condition, and the tests cover it." }); return; }
  if (t.role === "adviser") {
    const found = rules.includes("brought in for one question") && (lookups.find((x) => x.question === t.prompt.trim()) ?? { summary: "The files do not say. This is a scripted demo, so I did not really look.", findings: [] });
    await step(t, "Read", { file_path: "README.md" }, 4); await step(t, "Grep", { pattern: found ? "show" : "help" }, 4);
    if (found) await step(t, "Read", { file_path: look }, 5);
    await t.call("give_advice", found ? { summary: found.summary, findings: found.findings } : opinion(/Your job here is (.+?)\. Your job/.exec(rules)?.[1] ?? "", t.prompt, read));
    return;
  }
  const before = tries.get(t.cwd), job = before?.job ?? [...Object.values(groupsOf).flat(), download].flatMap((g) => g.jobs).find((x) => t.prompt.includes(`Your task: ${x.title}`)), seeded = before?.seeded ?? t.prompt.includes(`Overall goal: ${SEARCH}`);
  const n = (before?.n ?? 0) + 1, again = n > 1 && !job?.trouble;
  tries.set(t.cwd, { job, n, seeded });
  await step(t, "Read", { file_path: look }, 3);
  if (seeded && job?.key === "search" && !again) { const { title, question } = lookups[0]!; await t.call("investigate", { title, question }); }
  if (job?.asks && !again) { t.emit({ type: "tool", id: "2", name: "mcp__jech__ask_manager", input: { question: job.asks } }); await t.call("ask_manager", { question: job.asks }); t.emit({ type: "tool_result", id: "2", ok: true }); }
  if (job?.runs && !again && !seeded) await t.call("approve", { tool_name: "Bash", input: { command: job.runs } });
  await step(t, "Write", { file_path: job ? `${job.key}.js` : "README.md" }, seeded ? 12 : 5);
  const write = (file: string, text: string) => t.write(file, text), help = exists("help.html") && !read("index.html").includes("help.html");
  const summary = job && !again ? (n < 3 && job.trouble ? job.trouble : job.edit)(read, write)
    : help ? (write("index.html", swap(read("index.html"), "        <p id=\"count\"", "        <a href=\"help.html\">Help</a>\n        <p id=\"count\"")), "Added a link to the help page next to the title.")
    : (write("README.md", `${exists("README.md") ? read("README.md") : ""}\nUpdated by the demo team.\n`), "Updated the README.");
  await step(t, "Bash", { command: "npm test" }, seeded ? 6 : 3);
  await t.call("report_done", { summary, ...(job?.key === "odd" ? { learned: "Searching with only spaces shows every note, on purpose." } : {}), ...(seeded && job?.key === "box" ? { remaining: "On paper the new search box and the form are printed too, and the notes run off the page. You asked to find a note quickly, also in a printed board." } : {}) });
});

const fresh = process.argv.includes("--new");
if (!fresh) seed();
const mcp = new PlatformMcp<any>([...Floor.tools(), ...Chief.tools()]);
await mcp.listen();
mkdirSync(join(dir, "work"));
const app = new App({ store, office: new Office(store), engine, mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed: true }, "demo", join(import.meta.dirname, "..", "dist"));
const port = await app.start(Number(process.env.JECH_PORT ?? 4748));
console.log(`Demo building (no Claude usage): http://localhost:${port}/?key=demo`);
if (fresh) console.log(`The building is empty. A practice project you can open:\n  Project folder: ${createSample(join(dir, "notes-web"))}\n  Test command:   npm test`);
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, async () => { await app.close(); await mcp.close(); rmSync(dir, { recursive: true, force: true }); process.exit(0); });
