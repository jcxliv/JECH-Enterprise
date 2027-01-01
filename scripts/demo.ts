// Runs the real app with a scripted fake company, for trying the interface
// without using any of your Claude plan. Nothing here is saved.
//
// The building opens with six floors: notes-web is at work, recipe-box waits
// for you and has a testing department with work planned for tonight, star-map
// finished a mission overnight, Heat pumps answered a question, and a small
// letter project has no tests. old-shop is closed. While you look around:
// - The morning summary at the top says what happened overnight.
// - The merge card of star-map has pictures from before and after.
// - On notes-web an investigator comes by, more work waits in line, and after a
//   minute or two the manager asks to add something to the plan.
// - Ask Valerie "What is everyone working on?", "I want something to plan our
//   meals", "Start a design team for star-map", "Open old-shop again", "Close
//   Letters", or "I will be away tonight. What could the team finish?".
// - A goal that says "why" or "slow" sends three investigators at once.
// - On notes-web, a goal that says "download" shows a task that keeps failing.
// - Publish to GitHub is on the Project tab. It only pretends: everything goes
//   to a folder on this computer, and recipe-box has a password to find.
//
// Add -- --new for an empty building, with folders to open that have saved
// versions and that have none. New projects go into the demo's own folder.
// JECH_DEMO_PACE=0.3 makes everyone work faster.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { App } from "../server/app.ts";
import { Chief } from "../server/core/chief.ts";
import { Floor } from "../server/core/floor.ts";
import { WORK_BRANCH } from "../server/core/git.ts";
import { Office } from "../server/core/office.ts";
import { runSandboxed } from "../server/core/sandbox.ts";
import { presets } from "../server/core/staff.ts";
import { Store } from "../server/core/store.ts";
import type { Employee, Finding, FloorRow, TicketRow } from "../server/core/types.ts";
import { PlatformMcp } from "../server/mcp/server.ts";
import { createProject } from "../server/project/folders.ts";
import { canTakePictures, SIZES, takePictures, type Shooter } from "../server/project/pictures.ts";
import { readSteps, tryPage } from "../server/project/trying.ts";
import { fakeEngine, type FakeTurn } from "../tests/helpers.ts";
import { glyphs } from "../web/src/floor/font.ts";
import { createSample } from "./sample.ts";

const base = join(homedir(), ".jech", "demo");
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, "d-")), store = new Store(":memory:"), pace = Number(process.env.JECH_DEMO_PACE ?? 1);
const day = 86_400_000, ago = (days: number) => Date.now() - days * day;

// ---- A pretend GitHub ----

// Nothing in the demo may reach the real one. The program that talks to GitHub
// is a stand-in, and git's own program for web addresses leads to a folder here.
const hub = join(dir, "github"), OWNER = "demo-owner";
mkdirSync(join(dir, "bin")); mkdirSync(join(dir, "git")); mkdirSync(hub); mkdirSync(join(dir, "projects")); mkdirSync(join(dir, "work"));
writeFileSync(join(dir, "bin", "gh"), `#!/bin/sh\ncase "$1 $2" in\n  "api user") echo ${OWNER};;\n  "repo create") [ -e "${hub}/\${3#*/}.git" ] && { echo "Name already exists on this account" >&2; exit 1; }; git init -q --bare "${hub}/\${3#*/}.git";;\n  *) echo "The demo does not use the real GitHub." >&2; exit 1;;\nesac\n`, { mode: 0o755 });
const gitParts = execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim();
for (const f of readdirSync(gitParts)) if (!/^git-remote-(https?|ftps?)$/.test(f)) symlinkSync(join(gitParts, f), join(dir, "git", f));
for (const f of ["git-remote-http", "git-remote-https"]) writeFileSync(join(dir, "git", f), `#!/bin/sh\nwhile read -r line; do case "$line" in\n  capabilities) printf 'connect\\n\\n';;\n  "connect "*) printf '\\n'; exec "\${line#connect }" "${hub}/\${2##*/}";;\nesac; done\n`, { mode: 0o755 });
Object.assign(process.env, { PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`, GIT_EXEC_PATH: join(dir, "git") });
const git = (repo: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@localhost", ...a], { cwd: repo, stdio: ["ignore", "pipe", "pipe"] });
/** Put a project on the pretend GitHub as it was `back` changes ago. */
function online(repo: string, name: string, back = 0) {
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(hub, `${name}.git`)]);
  git(repo, "remote", "add", "origin", `https://github.com/${OWNER}/${name}.git`);
  git(repo, "push", "-q", "origin", `main~${back}:refs/heads/main`);
}

// ---- Pictures of pages ----

/** Draws the words of a page in our own letters, for computers without the browser that takes real pictures. */
const drawPictures: Shooter = async (folder, { pages }) => ({ problem: "", pictures: pages.flatMap((page) => {
  const read = (f: string) => { try { return readFileSync(join(folder, f), "utf8"); } catch { return ""; } }, html = read(page || "index.html"), css = read("style.css");
  const tone = (name: string, or: string) => (new RegExp(`[^-]${name}:\\s*(#[0-9a-f]{6})`, "i").exec(css)?.[1] ?? or).slice(1).match(/../g)!.map((x) => parseInt(x, 16));
  const paper = tone("background", "#ffffff"), ink = tone("color", "#222222"), words = [...html.matchAll(/<(h1|h2|p|li|label|button)[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ big: m[1] === "h1", boxed: m[1] === "button", text: m[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() })).filter((x) => x.text);
  return SIZES.map((size) => {
    const { w, h } = size, wide = Math.min(w - 40, 640), left = (w - wide) / 2, px = Buffer.alloc(w * h * 3);
    const box = (x: number, y: number, bw: number, bh: number, c: number[]) => { for (let j = Math.max(0, y); j < Math.min(h, y + bh); j++) for (let i = Math.max(0, x); i < Math.min(w, x + bw); i++) px.set(c, (j * w + i) * 3); };
    box(0, 0, w, h, paper);
    let y = 50;
    for (const { big, boxed, text } of words) {
      const z = big ? 5 : 2, line = z * 13, start = y;
      let x = left + (boxed ? 14 : 0);
      for (const word of text.split(" ")) {
        const letters = [...word].map((ch) => glyphs.get(ch) ?? glyphs.get("?")!), width = letters.reduce((n, g) => n + (g[0]!.length + 1) * z, 0);
        if (x + width > left + wide) { x = left; y += line; }
        for (const g of letters) { g.forEach((row, j) => [...row].forEach((dot, i) => { if (dot === "#") box(x + i * z, y + j * z, z, z, ink); })); x += (g[0]!.length + 1) * z; }
        x += 4 * z;
      }
      if (boxed) for (const [bx, by, bw, bh] of [[left, start - 10, x - left + 6, 2], [left, y + 24, x - left + 6, 2], [left, start - 10, 2, y - start + 36], [x + 4, start - 10, 2, y - start + 36]] as const) box(bx, by, bw, bh, ink);
      y += line + (big ? 24 : 14);
    }
    const chunk = (type: string, data: Buffer) => { const all = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(all.length + 8); out.writeUInt32BE(data.length); all.copy(out, 4); out.writeUInt32BE(crc32(all), all.length + 4); return out; };
    const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2], 8);
    const rows = Buffer.concat(Array.from({ length: h }, (_, j) => Buffer.concat([Buffer.from([0]), px.subarray(j * w * 3, (j + 1) * w * 3)])));
    return { page: page || "the page", size: size.id, png: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]) };
  });
}) });
const fresh = process.argv.includes("--new"), real = canTakePictures(true);
/** In a new building the browser still has to be fetched, to show how that goes. */
let sees = !fresh;
const pictures = { take: real ? takePictures : drawPictures, ...(real ? { try: tryPage } : {}), ready: () => sees, keep: join(dir, "pictures") };

// ---- The other practice projects ----

const css = "body {\n  max-width: 640px;\n  margin: 40px auto;\n  padding: 0 20px;\n  font: 18px/1.5 system-ui, sans-serif;\n  color: #2b2440;\n  background: #fdf6e8;\n}\nbutton {\n  font: inherit;\n  padding: 4px 14px;\n}\n";
const page = (title: string, body: string) => `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>${title}</title>\n    <link rel="stylesheet" href="style.css" />\n    <script type="module" src="app.js"></script>\n  </head>\n  <body>\n    <h1>${title}</h1>\n${body}  </body>\n</html>\n`;
const testOf = (file: string, names: string, title: string, check: string) => `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { ${names} } from "../${file}";\n\ntest("${title}", () => {\n  ${check}\n});\n`;
const projects: Record<string, Record<string, string>> = {
  "recipe-box": {
    // Something for the check before publishing to find. It opens nothing.
    "config.js": "export const printer = { name: \"kitchen\", password: \"tomato-soup-1970\" };\n",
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
    store["patch"]("goals", id, { created_at: ago(days) - 25 * 60_000 });
    store.tasks(id).forEach((t, i) => store["patch"]("tasks", t.id, { done_at: ago(days) - (tasks.length - i) * 4 * 60_000 }));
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

const earlier: { hours: number; floor: number; actor: string; type: string; text: string; task: number | null }[] = [];
/** Something that happened some hours ago. It is written down once everything is known, in the right order. */
const before = (hours: number, floor: number, actor: string, type: string, text: string, task: number | null = null) => { earlier.push({ hours, floor, actor, type, text, task }); };
function writeLog() {
  for (const e of earlier.sort((a, b) => b.hours - a.hours)) { store.log(e.floor, e.actor, e.type, e.text, e.task); store["patch"]("events", store.events(e.floor, 1)[0]!.id, { ts: Date.now() - e.hours * 3_600_000 }); }
}
type Night = { goal: string; tasks: { title: string; worker: string; summary: string; at: number; files?: Record<string, string>; skipped?: string }[] }[];
/** A mission that ran overnight. Its work is on the floor's own branch as real commits, or already on main. */
function overnight(f: FloorRow, m: { text: string; finish: string; mode: "autopilot" | "milestone"; report: string; /** How many hours ago it began and ended. */ began: number; hours: number; waited: number }, night: Night, merged: boolean) {
  const mission = store.addMission({ floor_id: f.id, text: m.text, finish: m.finish, mode: m.mode, max_hours: 8, max_tasks: 12, max_contractors: 1 });
  store["patch"]("missions", mission.id, { created_at: Date.now() - m.began * 3_600_000, waited_ms: m.waited * 60_000 });
  before(m.began, f.id, "You", "mission", `${m.text}\nFinished when: ${m.finish}`);
  git(f.repo, "checkout", "-qB", f.work_branch, "main");
  for (const { goal, tasks } of night) {
    const id = store.addGoal(f.id, goal, m.mode, mission.id).id;
    store.replacePlan(id, tasks.map(({ title }, i) => ({ key: `n${i}`, title, description: `${title}.`, done_when: "Checked by the reviewer", depends_on: [] })));
    store.tasks(id).forEach((t, i) => {
      const { title, worker, summary, at, files, skipped } = tasks[i]!;
      store.moveTask(t.id, "ready");
      if (skipped) { store.moveTask(t.id, "cancelled"); before(at, f.id, "Platform", "skipped", `${title}: ${skipped}`, t.id); return; }
      for (const [file, text] of Object.entries(files ?? {})) { mkdirSync(dirname(join(f.repo, file)), { recursive: true }); writeFileSync(join(f.repo, file), text); }
      git(f.repo, "add", "-A"); git(f.repo, "commit", "-qm", title);
      store.moveTask(t.id, "building", { worker });
      for (const s of ["testing", "reviewing", "merging", "done"] as const) store.moveTask(t.id, s, { summary });
      before(at + 0.3, f.id, worker, "started", title, t.id); before(at, f.id, worker, "finished", title, t.id);
    });
    store.updateGoal(id, { status: "banked", summary: goal });
    before(tasks.at(-1)!.at - 0.05, f.id, f.crew.manager, "milestone", `Finished: ${goal}`);
  }
  git(f.repo, "checkout", "-q", "main");
  if (merged) {
    git(f.repo, "merge", "-q", "--no-ff", f.work_branch, "-m", m.text);
    for (const g of store.missionGoals(mission.id)) store.updateGoal(g.id, { status: "complete", merge_sha: git(f.repo, "rev-parse", "HEAD").toString().trim(), merged_at: Date.now() - m.hours * 3_600_000 });
  }
  before(m.hours, f.id, f.crew.manager, "mission report", m.report);
  store.updateMission(mission.id, { status: merged ? "complete" : "awaiting_merge", report: m.report, ...(merged ? { ended_at: Date.now() - m.hours * 3_600_000 } : {}) });
  return mission.id;
}
const tonight = () => { const d = new Date(); d.setHours(23, 0, 0, 0); if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1); return d.getTime(); };

const SEARCH = "Help me find a note again quickly";
async function seed() {
  const open = (name: string, repo: string, kind: string, more: Partial<FloorRow> = {}) => store.addFloor({ name, repo, main_branch: "main", test_command: "npm test", setup_command: "", model: "sonnet", kind, ...more });
  const notesWeb = open("notes-web", createSample(join(dir, "notes-web")), "webapp"), recipes = open("recipe-box", create("recipe-box"), "webapp"), testing = open("recipe-box testing", recipes.repo, "testing");
  const stars = open("star-map", create("star-map"), "website", { model: "haiku" });
  const pumps = open("Heat pumps", await createProject({ parent: join(dir, "projects"), name: "Heat pumps", kind: "research", idea: "Which heat pump fits our house from 1970?" }), "research", { checks: "sources", test_command: "" });
  const letters = open("Letters", await createProject({ parent: join(dir, "projects"), name: "Letters", kind: "writing", idea: "The letters grandfather wrote from sea, typed out and explained for the family." }), "writing", { checks: "review", test_command: "" });
  store.updateFloor(pumps.id, { brief: "Which heat pump fits our house from 1970?" });
  store.updateFloor(letters.id, { brief: "The letters grandfather wrote from sea, typed out and explained for the family." });
  const shop = open("old-shop", create("old-shop"), "website");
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
  hire("bugs", "Tariq", [testing.id]);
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

  // The quick desk had some small work already, and the team learned a few things.
  const ticket = (kind: TicketRow["kind"], text: string, worker: string, hours: number, result: string, edit?: [file: string, more: string]) => {
    const { id } = store.addTicket(notesWeb.id, kind, text, "desk"), at = Date.now() - hours * 3_600_000;
    let merge_sha: string | null = null;
    if (edit) {
      git(notesWeb.repo, "checkout", "-q", "-b", "quick"); writeFileSync(join(notesWeb.repo, edit[0]), readFileSync(join(notesWeb.repo, edit[0]), "utf8") + edit[1]);
      git(notesWeb.repo, "commit", "-qam", `Quick fix: ${text}`); git(notesWeb.repo, "checkout", "-q", "main"); git(notesWeb.repo, "merge", "-q", "--no-ff", "quick", "-m", `Quick fix: ${text}`); git(notesWeb.repo, "branch", "-D", "quick");
      merge_sha = git(notesWeb.repo, "rev-parse", "HEAD").toString().trim();
    }
    store["patch"]("tickets", id, { status: "done", worker, result, merge_sha, created_at: at - 120_000, ended_at: at });
  };
  ticket("fix", "The delete button is hard to read", "Dot", 30, "The text on the delete button is bold now.", ["style.css", "\n.delete { font-weight: 700; }\n"]);
  ticket("question", "Where are my notes saved?", "Moss", 26, "In your browser, on this computer only. Nothing is sent anywhere.\n\nThat also means they are not on your phone, and clearing the browser's data deletes them.");
  ticket("fix", "Say in the README that there is nothing to install", "Pip", 2, "The README now says in one line that nothing has to be installed.", ["README.md", "\nThere is nothing to install: open the page and start.\n"]);
  for (const [text, why, days] of [["A note's text is trimmed before it is saved, so compare trimmed text in tests.", "Two tasks were sent back because a test compared text with a space at the end.", 3], ["New buttons need a label for screen readers.", "Quinn sent the delete button back for this.", 2]] as const) {
    const id = store.addLesson({ floor_id: notesWeb.id, kind: "lesson", text, why, by: notesWeb.crew.manager, status: "kept" });
    store["patch"]("lessons", id, { created_at: Date.now() - days * 86_400_000, decided_at: Date.now() - days * 86_400_000 });
  }
  store.addLesson({ floor_id: notesWeb.id, kind: "lesson", text: "Check new pages on paper too, because this board is made to be printed.", why: "The print command needed three tries, each time because the notes ran off the page.", by: notesWeb.crew.manager });

  // The branch where finished work comes together, as it is while a goal is going on.
  for (const f of [notesWeb, recipes]) git(f.repo, "branch", WORK_BRANCH);
  git(recipes.repo, "branch", testing.work_branch);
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
  // Its testing department has something planned for tonight.
  store.enqueue(testing.id, { kind: "mission", text: "Find what breaks when a recipe is empty, very long or has odd amounts, and fix it", finish: "Every recipe can be shown, also the odd ones, and each case has a test.", mode: "autopilot", max_hours: 6, max_tasks: 10, max_contractors: 1, start_at: tonight() });

  // While the owner slept, star-map finished a mission and Heat pumps found an answer.
  store.meta("digest.seen", String(Date.now() - 9.5 * 3_600_000));
  const [lupe, finn] = stars.crew.builders as [string, string], [tilda, gus] = pumps.crew.builders as [string, string];
  const nightCss = css.replace("color: #2b2440", "color: #f4ecff").replace("background: #fdf6e8", "background: #1b1740") + "a {\n  color: #ffd98a;\n}\n", starPage = (extra = "") => page("Star map", `    <p>Look up! Tonight you can see <strong id="tonight"></strong>.</p>\n${extra}`);
  const link = "    <p><a href=\"seasons.html\">Which stars come when?</a></p>\n", report = "The finish condition is met, and " + stars.crew.reviewer + " checked it.";
  const guide = store.addEmployee({ name: "Marlowe", title: "Night sky guide", brief: "Knows what people can really see without a telescope.", why: "Nobody here knows the sky.", access: "maker", runs: "asked", kind: "contract", status: "left", goal_id: null }, stars.id);
  const mission = overnight(stars, { text: "Make star-map something I would show to a friend", finish: "Someone new understands the page at once, and it can be read in the dark.", mode: "autopilot", report, began: 8.6, hours: 1, waited: 42 }, [
    { goal: "A page that is easy on the eyes at night", tasks: [
      { title: "Dark colors like the night sky", worker: lupe, summary: "The page is dark blue with light text, so it does not blind anyone outside.", at: 7.5, files: { "style.css": nightCss } },
      { title: "A first sentence that says what this is", worker: finn, summary: "The page now greets people and names tonight's stars in one sentence.", at: 6.8, files: { "index.html": starPage() } }] },
    { goal: "Say which stars come when", tasks: [
      { title: "A page with the seasons", worker: "Marlowe", summary: "Added seasons.html, with what to look for in each season.", at: 4, files: { "seasons.html": page("Stars through the year", "    <ul>\n      <li>Winter: Sirius, low in the south</li>\n      <li>Spring: Capella, high in the west</li>\n      <li>Summer: Vega, right above you</li>\n      <li>Autumn: Capella comes back</li>\n    </ul>\n    <p><a href=\"index.html\">Back to tonight</a></p>\n").replace("    <script type=\"module\" src=\"app.js\"></script>\n", "") } },
      { title: "A link from the first page", worker: lupe, summary: "People find the seasons from the first page.", at: 3.2, files: { "index.html": starPage(link) } },
      { title: "Show the moon's phase", worker: finn, summary: "", at: 1.4, skipped: "Three tries did not get the date of the new moon right. It would need a small package, and nobody was there to allow it." }] },
  ], false);
  store["patch"]("employees", guide.id, { goal_id: store.missionGoals(mission)[1]!.id });
  before(4.6, stars.id, "Marlowe", "joined", "Night sky guide, on a contract. Nobody here knows what people can see without a telescope.");
  before(1.6, stars.id, "Platform", "refused", `${finn} wanted to add suncalc: to work out the moon's phase`);
  const seen = await overnightPictures(stars, store.missionGoals(mission).at(-1)!.id);
  store.addApproval({ floor_id: stars.id, goal_id: store.missionGoals(mission).at(-1)!.id, kind: "merge", actor: stars.crew.manager, payload: { mission: true, report, finished: true, tried: await overnightVisit(stars, store.missionGoals(mission).at(-1)!.id), advice: [{ who: stars.crew.reviewer, title: "as a first visitor", later: 0, summary: "Yes, I would show this to a friend. It says at once which stars to look for, and it is easy to read in the dark.",
    findings: [{ level: "low", what: "On a phone the link to the seasons is a little close to the text above it. Some space would make it easier to hit.", where: "Front page" }] }], milestones: store.missionGoals(mission).map((g) => g.text), stat: git(stars.repo, "diff", "--stat", `main...${stars.work_branch}`).toString(), pictures: seen, checked: "tests", skipped: ["Show the moon's phase"], refused: 1, testChanges: "" } });
  overnight(pumps, { text: "Which heat pump fits our house from 1970, and what does it cost?", finish: "One report answers it in plain words, with a source for every claim.", mode: "milestone", report: `The finish condition is met, and ${pumps.crew.reviewer} checked it.`, began: 6.9, hours: 5, waited: 0 }, [
    { goal: "Compare the kinds of heat pumps for an old house", tasks: [{ title: "Which kinds there are", worker: tilda, summary: "Two kinds fit. The report says when each one makes sense.", at: 6.1, files: { "reports/heat-pumps-for-an-old-house.md": heatReport } }, { title: "What to do before buying one", worker: gus, summary: "A short list of what to check first.", at: 5.4, files: { "reports/before-you-buy.md": buyReport } }] },
  ], true);

  writeLog();

  // What the pretend GitHub knows: an older notes-web, and a star-map with a change from somewhere else.
  online(notesWeb.repo, "notes-web", 2);
  online(stars.repo, "star-map");
  const elsewhere = join(dir, "elsewhere");
  execFileSync("git", ["clone", "-q", `https://github.com/${OWNER}/star-map.git`, elsewhere], { stdio: "ignore" });
  writeFileSync(join(elsewhere, "LICENSE"), "You may use this for anything.\n");
  git(elsewhere, "add", "-A"); git(elsewhere, "commit", "-qm", "Say who may use this"); git(elsewhere, "push", "-q", "origin", "HEAD:main");
}
/** The same pictures the platform takes for a merge card. */
async function overnightPictures(f: FloorRow, goal: number) {
  const take = async (from: string) => {
    const folder = join(dir, "work", `seed-${from.replace("/", "-")}`);
    git(f.repo, "worktree", "add", "-q", "--detach", folder, from);
    try { return (await pictures.take(folder, { gitDir: join(f.repo, ".git"), startCommand: "", pages: ["index.html", "seasons.html"].filter((x) => existsSync(join(folder, x))), run: runSandboxed })).pictures; } finally { git(f.repo, "worktree", "remove", "--force", folder); }
  };
  const old = await take("main"), keep = join(pictures.keep, `floor-${f.id}`), save = (p: (typeof old)[number], when: string) => { const name = `${goal}-${when}-${p.size}-${p.page}.png`; writeFileSync(join(keep, name), p.png); return name; };
  mkdirSync(keep, { recursive: true });
  return (await take(f.work_branch)).map((p) => { const b = old.find((o) => o.page === p.page && o.size === p.size); return { page: p.page, size: p.size, before: b ? save(b, "before") : null, after: save(p, "after") }; });
}

/** How the page looks after the reviewer used it. */
async function overnightVisit(f: FloorRow, goal: number) {
  if (!pictures.try) return [];
  const folder = join(dir, "work", "seed-visit"), keep = join(pictures.keep, `floor-${f.id}`), out: { size: "phone" | "desktop"; file: string }[] = [];
  git(f.repo, "worktree", "add", "-q", "--detach", folder, f.work_branch);
  try {
    for (const size of ["phone", "desktop"] as const) {
      const seen = await pictures.try(folder, { gitDir: join(f.repo, ".git"), startCommand: "", page: "", size, steps: readSteps([{ do: "click", on: "Which stars come when?" }]), run: runSandboxed });
      if (seen.whole) { const file = `${goal}-tried-${size}-page.png`; writeFileSync(join(keep, file), seen.whole); out.push({ size, file }); }
    }
  } finally { git(f.repo, "worktree", "remove", "--force", folder); }
  return out;
}

// Made up for the demo, and the reports say so. The addresses are for examples only.
const heatReport = `# Which heat pump fits a house from 1970?

**In short:** an air to water heat pump fits most houses of this age, if the radiators are large enough. This report was written for the demo, so its facts are made up.

## The two kinds that fit

| Kind | Takes its warmth from | Fits when |
|---|---|---|
| Air to water | The air outside | There is a quiet spot for the outdoor unit [1] |
| Ground source | The ground | You can drill or dig in the garden [2] |

An air to water heat pump is the simpler choice, because nothing has to be dug up [1]. A ground source heat pump uses less electricity in cold winters, but costs more to install [2].

## What decides it

- **How warm the radiators must be.** Below 55 degrees, both kinds work well [3].
- **How well the house keeps its warmth.** New windows and an insulated roof help more than a bigger heat pump [3].

> Ask for a warmth calculation before you ask for a price.

## Not found

No source said what an installation costs in your town. A local installer can tell you.

## Sources

[1] Air to water heat pumps explained, https://example.org/air-to-water, read on 27 December
[2] Ground source or air source, https://example.com/ground-source, read on 27 December
[3] Old houses and low temperatures, https://example.net/old-houses/heating, read on 27 December
`;
const buyReport = `# Before you buy a heat pump

Three things to do first. This report was written for the demo, so its facts are made up.

1. Turn the heating down to 55 degrees on a cold day, and see whether every room stays warm [1].
2. Look for a spot outside that is three meters from the neighbors [2].
3. Ask two installers for a warmth calculation [1].

## Sources

[1] A cold day test for radiators, https://example.org/cold-day-test, read on 27 December
[2] Where an outdoor unit may stand, https://example.com/outdoor-unit, read on 27 December
`;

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
/** A first version for projects that were opened here, told apart by their starting files. */
const fits = (file: string) => (read: Read) => { try { return !!read(file); } catch { return false; } };
const listCode = `/** The rules of the list, without any page code. */
export const add = (list, text) => (text.trim() ? [...list, { text: text.trim(), done: false }] : list);
export const toggle = (list, at) => list.map((item, i) => (i === at ? { ...item, done: !item.done } : item));
`;
const starters: { file: string; group: Group }[] = [
  { file: "model.js", group: { name: "A first version to try", summary: "Start with a list people can add to and tick off, and keep it between visits.", staffing: "The rules come first, so they can be tested. The page follows.", built: fits("list.js"), jobs: [
    { key: "list", title: "Rules for the list", done_when: "Adding and ticking off are proven by tests", depends_on: [], edit: adds("list.js", listCode, "add, toggle", "empty lines are not added", "assert.deepEqual(toggle(add(add([], \"soup\"), \" \"), 0), [{ text: \"soup\", done: true }]);", "Added `add` and `toggle`, with tests.") },
    { key: "page", title: "The list on the page", done_when: "People can add something, and it is still there after a reload", depends_on: ["list"], edit: (read, write) => {
      write("index.html", read("index.html").replace(/<p id="status">.*<\/p>/, "<form id=\"new\">\n        <label for=\"text\">What would you like to add?</label>\n        <input id=\"text\" autocomplete=\"off\" />\n        <button>Add</button>\n      </form>\n      <ul id=\"items\"></ul>\n      <p id=\"status\">Nothing here yet. Add the first one above.</p>"));
      write("app.js", "import { add, toggle } from \"./list.js\";\n\nconst find = (id) => document.querySelector(`#${id}`);\nlet list = JSON.parse(localStorage.getItem(\"list\") ?? \"[]\");\n\nfunction show() {\n  localStorage.setItem(\"list\", JSON.stringify(list));\n  find(\"status\").hidden = list.length > 0;\n  find(\"items\").replaceChildren(...list.map((item, i) => {\n    const row = document.createElement(\"li\"), label = document.createElement(\"label\"), box = document.createElement(\"input\");\n    box.type = \"checkbox\";\n    box.checked = item.done;\n    box.addEventListener(\"change\", () => { list = toggle(list, i); show(); });\n    label.append(box, ` ${item.text}`);\n    row.append(label);\n    return row;\n  }));\n}\nfind(\"new\").addEventListener(\"submit\", (e) => { e.preventDefault(); list = add(list, find(\"text\").value); e.target.reset(); show(); });\nshow();\n");
      write("style.css", `${read("style.css")}ul { list-style: none; padding: 0; }\nli { padding: .6rem 0; border-bottom: 1px solid currentColor; }\ninput:not([type=checkbox]), button { font: inherit; padding: .5rem .8rem; }\nform { display: flex; flex-wrap: wrap; gap: .6rem; align-items: center; }\n`);
      return "The page shows the list. What people add stays after a reload.";
    } }] } },
  { file: "reports/.gitkeep", group: { name: "The answer", summary: "One report that answers the question in plain words, with a source for every claim.", staffing: "One researcher looks things up and writes. The fact checker opens every source.", built: fits("reports/the-answer.md"), jobs: [
    { key: "report", title: "Find the answer and write it down", done_when: "The report answers the question, and every claim has a source", depends_on: [], edit: (_read, write) => { write("reports/the-answer.md", heatReport.replace(/^# .*/, "# The short answer")); return "Wrote the report. Nothing on costs in your town was found, and it says so."; } }] } },
  { file: "texts/00-outline.md", group: { name: "The first text", summary: "Start with the opening, so you can hear whether the tone is right.", staffing: "One writer, so it sounds like one voice.", built: fits("texts/01-the-beginning.md"), jobs: [
    { key: "text", title: "Write the opening", done_when: "A reader knows who is speaking and wants to go on", depends_on: [], edit: (_read, write) => { write("texts/01-the-beginning.md", "# The beginning\n\nThe harbor was still dark when the ship left. He wrote the first letter that same night, on the back of a cargo list, because there was no other paper.\n\n\"Do not worry about the wind,\" he wrote. \"It sounds worse than it is.\"\n\n*Still to check: the name of the ship.*\n"); return "Wrote the opening. The name of the ship is marked as still to check."; } }] } },
  { file: "index.html", group: { name: "A front page to show", summary: "Say who this is for in one sentence, and give the page a friendly look.", staffing: "One builder can do this.", built: (read) => { try { return read("style.css").includes(".cards"); } catch { return true; } }, jobs: [
    { key: "front", title: "A friendly first page", done_when: "Someone new knows what this is after one look", depends_on: [], edit: (read, write) => {
      write("index.html", read("index.html").replace(/<\/h1>[\s\S]*?<\/main>/, "</h1>\n      <p>Welcome! Here is what you can find.</p>\n      <ul class=\"cards\">\n        <li>What is new this week</li>\n        <li>Who we are</li>\n        <li>How to join in</li>\n      </ul>\n    </main>"));
      write("style.css", `${read("style.css")}.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: 1rem; padding: 0; list-style: none; }\n.cards li { padding: 1.2rem; border: 2px solid var(--accent, #0b6b5d); }\n`);
      return "The first page has a greeting and three cards. Their texts are placeholders.";
    } }] } },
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
  const has = (...words: string[]) => words.some((w) => new RegExp(`\\b${w}`).test(low)), past = store.pastFloors().find((f) => low.includes(f.name.toLowerCase())), open = floors.filter((f) => low.includes(f.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length);
  const answered = async (tool: string, input: unknown, yes: string) => { const r = await t.call(tool, input); return r.error ? `That does not work: ${r.text}.` : yes; };
  if (has("how does", "how do i")) return "It starts with a floor. A floor is one project with its own team: a manager who plans, two builders and a reviewer. You give them a goal, and nothing counts before you approve it.\n\nTell me what you would like to have, and I prepare the floor, the folder and the team for it. You do not need to know anything about programming.";
  if (past && has("open", "reopen", "back")) return answered("suggest_reopen", { floor: past.name, why: `${past.name} was closed, and everything about it was kept.` }, "Of course. It comes back just as you left it.");
  if (has("close") && open[0]) return answered("suggest_close", { floor: open[0].name, why: "Nothing is going on there, so it can rest until you need it." }, "That one can rest for a while.");
  const team = has("test", "bug", "quality") ? "testing" : has("design", "look") ? "design" : has("doc", "help page") ? "docs" : has("secur", "update", "clean") ? "upkeep" : "features";
  if (has("team", "department") && open[0]) return answered("suggest_floor", { how: "department", name: `${open[0].name} ${team === "features" ? "new features" : team}`, type: team, idea: said, project_of: open[0].name, first_goal: team === "testing" ? "Find the three things that would hurt people most if they broke, and prove each with a test." : team === "design" ? "Make the first page easier to read on a phone." : "", why: `They work on ${open[0].name} beside its own team, so neither has to wait for the other.` }, "A second team can work on the same project at the same time. Their changes are combined before anything is merged.");
  if (has("folder", "already have", "existing")) return answered("suggest_floor", { how: "existing", name: "My project", type: "software", idea: said, why: "You have the files already, so the team starts from those." }, "Good, then we start from what you have. Choose the folder on the card.");
  const about = floors.find((f) => (f.name === "recipe-box" && has("recipe", "dish")) || (f.name === "notes-web" && has("notes?\\b")) || (f.name === "star-map" && has("stars?\\b")));
  const small = open[0] ?? about;
  if (small && /\?\s*$/.test(said) && has("where", "why", "what", "how many", "which")) return answered("ask_floor", { floor: small.name, question: said }, `I asked the quick desk on ${small.name}. The answer shows up here in a moment.`);
  if (small && has("bigger", "smaller", "typo", "wording", "fix the", "title")) return answered("suggest_fix", { floor: small.name, text: said, why: "That is small enough for an intern, so nobody has to stop what they are doing." }, `That is quick work for ${small.name}.`);
  if (!open.length && !about && !has("away", "tonight", "everyone", "working on") && (!floors.length || has("i want", "i need", "i would like", "something", "make me", "build", "find out", "which", "write", "game", "plan our"))) {
    const type = has("game", "puzzle", "quiz") ? "game" : has("find out", "which", "compare", "research", "worth") ? "research" : has("budget", "spreadsheet", "numbers", "chart") ? "data" : has("rename", "sort", "automat") ? "automation" : has("story", "book", "guide", "write", "letter") ? "writing" : has("website", "homepage", "portfolio", "club") ? "website" : "webapp";
    const name = has("meal", "dinner", "cook") ? "Meal planner" : has("heat pump") ? "Heating choice" : said.replace(/^(i (want|need|would like)|make me|build|find out|write)\s+(something |a |an |the )?(to |for |about )?/i, "").split(/\s+/).slice(0, 3).join(" ").replace(/[^\w ]/g, "").replace(/^./, (c) => c.toUpperCase()) || "New idea";
    const goal = type === "research" ? said : type === "writing" ? "Write the opening, so I can hear whether the tone is right." : name === "Meal planner" ? "Show a list for this week that I can add dinners to, and that is still there tomorrow." : "A first small version that I can open and try.";
    return answered("suggest_floor", { how: "new", name, type, idea: said, first_goal: goal, why: type === "research" ? "This is a question, so a research team suits it best: every claim comes with a source." : type === "webapp" ? "Something you use every day fits best as a small app in the browser. It works on your phone's screen size too." : "I chose the kind that fits your idea best. You can change it." }, "I like that. I prepared a floor for it, with a folder, a team and a first small goal. Change whatever you like, and say yes when it looks right.");
  }
  if (!floors.length) return "Tell me a little more. What would you like to have in the end: something people use, something to read, or an answer to a question?";
  const busy = (f: FloorRow) => !!store.activeGoal(f.id) || !!store.activeMission(f.id);
  if (has("working on", "everyone", "going on", "status", "how are")) return floors.map((f) => { const g = store.activeGoal(f.id), needs = store.pending(f.id).length; return `${f.name}: ${g ? `"${g.text}". ${needs ? `${f.crew.manager} waits for your answer.` : `${f.crew.manager}'s team is on it.`}` : "free, so it could take something new."}`; }).join("\n");
  const named = floors.filter((f) => low.includes(f.name.toLowerCase())), topic = about ?? floors.find((f) => (f.name === "recipe-box" && has("cook", "kitchen")) || (f.name === "notes-web" && has("board")) || (f.name === "star-map" && has("sky")));
  const suggest = (f: FloorRow, more: Record<string, unknown>) => t.call("suggest_work", { floor: f.name, kind: "goal", mode: "milestone", ...more }), able = floors.filter((f) => f.test_command), free = able.find((f) => !busy(f) && !store.queue(f.id).length) ?? able[0] ?? floors[0]!;
  if (has("away", "tonight", "weekend", "overnight", "holiday")) {
    const f = named[0] ?? free, f2 = able.find((x) => x !== f && x.repo !== f.repo);
    await suggest(f, { kind: "mission", mode: "autopilot", text: `Make ${f.name} something I would show to a friend: a clear first page, a word of explanation, and no surprises on a phone.`, finish: "Someone new understands the page within ten seconds, it works on a phone, and every new part has a test.", why: `${f.name} is ${busy(f) ? "the best fit, even though it is busy now" : "free"}, and a mission on Autopilot can go on while you are away.`, hires: [{ preset: "tests" }, { preset: "designer" }] });
    if (f2) await suggest(f2, { kind: "mission", mode: "autopilot", text: `Check every page of ${f2.name} with a screen reader and by keyboard, and fix what does not work.`, finish: "Every page can be used without a mouse and without seeing it, and tests cover what was fixed.", why: "A careful job that needs no decisions from you." });
    return "Enjoy your evening. I would give one mission to each of two floors, and you choose when they start. On Autopilot nothing waits for you, and nothing reaches main before you are back and say yes.";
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
/** What someone at the quick desk does. Small things are really changed. */
async function intern(t: FakeTurn, read: (file: string) => string, exists: (file: string) => boolean): Promise<string | void> {
  const asked = t.prompt.split("\n\n")[1] ?? t.prompt, has = (...words: string[]) => words.some((w) => asked.toLowerCase().includes(w));
  await step(t, "Read", { file_path: exists("index.html") ? "index.html" : "README.md" }, 4);
  if (t.options.instructions!.includes("You answer the owner's question")) {
    await step(t, "Grep", { pattern: "localStorage" }, 5);
    return has("save", "store", "where") && exists("app.js") ? "In your browser, on this computer only. The page never sends anything away.\n\nThat also means nothing shows up on your phone, and clearing the browser's data deletes it." : "This is a scripted demo, so I did not really look. With a real team, you get an answer from your project's own files here, in plain words.";
  }
  if (has("login", "account", "everything", "rewrite", "app store", "chat")) { await t.call("too_big", { why: "This needs several steps that build on each other, and a choice from you about who may see what.", goal: `${asked}\n\nAn intern looked at it: the page has no idea of users yet, so that has to come first.` }); return; }
  const css = exists("style.css");
  await step(t, "Edit", { file_path: css ? "style.css" : "README.md" }, 7);
  if (css) t.write("style.css", `${read("style.css")}\n/* ${asked.replace(/[*/\n]/g, " ").slice(0, 80)} */\nh1 { ${has("colour", "color") ? "color: #ffe08a" : has("small") ? "font-size: 28px" : "font-size: 52px"}; }\n`);
  else t.write("README.md", `${exists("README.md") ? read("README.md") : ""}\nChanged by an intern: ${asked.slice(0, 100)}\n`);
  await step(t, "Bash", { command: "npm test" }, 3);
  await t.call("report_done", { summary: css ? (has("colour", "color") ? "The title has a warm yellow now." : has("small") ? "The title is smaller now." : "The title is bigger now.") : "Added it to the README." });
}
const engine = fakeEngine(async (t) => {
  if (t.role === "chief") return valerie(t);
  const rules = t.options.instructions!, whoIs = (title: string | undefined) => title && new RegExp(`^- ([^,\\n]+), ${title}\\.`, "m").exec(rules)?.[1];
  const read = (file: string) => readFileSync(join(t.cwd, file), "utf8"), exists = (file: string) => existsSync(join(t.cwd, file));
  const project = exists("package.json") ? String(JSON.parse(read("package.json")).name) : exists("reports") ? "reports" : exists("texts") ? "texts" : "", mine = groupsOf[project] ?? starters.filter((x) => exists(x.file) || (x.file === "reports/.gitkeep" && exists("reports"))).slice(0, 1).map((x) => x.group), look = exists("app.js") ? "app.js" : "README.md";
  t.emit({ type: "usage_limit", status: "allowed_warning", window: "five_hour", usedPercent: 0.42, resetsAt: Date.now() / 1000 + 7200 });
  await wait(1);
  if (rules.includes("an intern at the quick desk")) return intern(t, read, exists);
  if (t.role === "manager") {
    if (t.prompt.includes("These things went wrong")) {
      await step(t, "Read", { file_path: look }, 4);
      await t.call("suggest_lessons", { lessons: [{ text: "Lines in saved notes end with one line break, never two.", why: "The same line break problem came back twice before someone looked at the file itself." }] });
      return;
    }
    if (t.prompt.includes("asks:")) { await wait(4); return "Keep it separate, so the board stays clean."; }
    if (t.prompt.includes("propose_brief")) {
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
  if (t.role === "reviewer") { await step(t, "Read", { file_path: "change" }, 5); await t.call("review", { approved: true, notes: exists("reports") ? "I opened every source, and each one says what the report claims." : exists("texts") ? "It reads well and fits the other letters." : "Meets the finish condition, and the tests cover it." }); return; }
  if (t.role === "adviser") {
    const found = rules.includes("brought in for one question") && (lookups.find((x) => x.question === t.prompt.trim()) ?? { summary: "The files do not say. This is a scripted demo, so I did not really look.", findings: [] });
    await step(t, "Read", { file_path: "README.md" }, 4); await step(t, "Grep", { pattern: found ? "show" : "help" }, 4);
    if (found) await step(t, "Read", { file_path: look }, 5);
    await t.call("give_advice", found ? { summary: found.summary, findings: found.findings } : opinion(/Your job here is (.+?)\. Your job/.exec(rules)?.[1] ?? "", t.prompt, read));
    return;
  }
  const before = tries.get(t.cwd), job = before?.job ?? [...Object.values(groupsOf).flat(), download, ...starters.map((x) => x.group)].flatMap((g) => g.jobs).find((x) => t.prompt.includes(`Your task: ${x.title}`)), seeded = before?.seeded ?? t.prompt.includes(`Overall goal: ${SEARCH}`);
  const n = (before?.n ?? 0) + 1, again = n > 1 && !job?.trouble;
  tries.set(t.cwd, { job, n, seeded });
  // Both sides changed the same lines. Keeping the team's own is enough for a demo.
  if (t.prompt.includes("Combine with the latest version") || /conflict markers/.test(t.prompt)) for (const f of readdirSync(t.cwd).filter((x) => /\.(html|css|js|md)$/.test(x))) if (/^<{7}/m.test(read(f))) t.write(f, read(f).replace(/^<{7}[^\n]*\n([\s\S]*?)^={7}\n[\s\S]*?^>{7}[^\n]*\n/gm, "$1"));
  await step(t, "Read", { file_path: look }, 3);
  if (seeded && job?.key === "search" && !again) { const { title, question } = lookups[0]!; await t.call("investigate", { title, question }); }
  if (job?.asks && !again) { t.emit({ type: "tool", id: "2", name: "mcp__jech__ask_manager", input: { question: job.asks } }); await t.call("ask_manager", { question: job.asks }); t.emit({ type: "tool_result", id: "2", ok: true }); }
  if (job?.runs && !again && !seeded) await t.call("approve", { tool_name: "Bash", input: { command: job.runs } });
  const text = exists("reports") || exists("texts");
  await step(t, "Write", { file_path: job ? `${job.key}.${text ? "md" : "js"}` : "README.md" }, seeded ? 12 : 5);
  const write = (file: string, text: string) => t.write(file, text), help = exists("help.html") && !read("index.html").includes("help.html");
  const summary = job && !again ? (n < 3 && job.trouble ? job.trouble : job.edit)(read, write)
    : help ? (write("index.html", swap(read("index.html"), "        <p id=\"count\"", "        <a href=\"help.html\">Help</a>\n        <p id=\"count\"")), "Added a link to the help page next to the title.")
    : (write("README.md", `${exists("README.md") ? read("README.md") : ""}\nUpdated by the demo team.\n`), "Updated the README.");
  if (!text) await step(t, "Bash", { command: "npm test" }, seeded ? 6 : 3);
  await t.call("report_done", { summary, ...(job?.key === "odd" ? { learned: "Searching with only spaces shows every note, on purpose." } : {}), ...(seeded && job?.key === "box" ? { remaining: "On paper the new search box and the form are printed too, and the notes run off the page. You asked to find a note quickly, also in a printed board." } : {}) });
});

// New projects stay inside the demo, and never land next to the real app.
store.changeSetting(0, "projects.folder", join(dir, "projects"));
if (!fresh) await seed();
else {
  createSample(join(dir, "projects", "notes-web"));
  const holiday = join(dir, "projects", "holiday-page");
  mkdirSync(join(holiday, "node_modules", "something"), { recursive: true });
  for (const [file, text] of Object.entries({ "index.html": page("Our holiday", "    <p>Two weeks at the sea.</p>\n"), "style.css": css, "app.js": "", ".env": "MAP_KEY=not-a-real-key\n", "node_modules/something/index.js": "" })) writeFileSync(join(holiday, file), text);
}
const mcp = new PlatformMcp<any>([...Floor.tools(), ...Chief.tools()]);
await mcp.listen();
const app = new App({ store, office: new Office(store), engine, mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed: true, pictures }, "demo", join(import.meta.dirname, "..", "dist"),
  { installBrowser: async (say) => { say("Downloading the browser, about 120 MB…"); await wait(6); say("Getting the parts it needs…"); await wait(4); sees = true; } });
const port = await app.start(Number(process.env.JECH_PORT ?? 4748));
console.log(`Demo building (no Claude usage): http://localhost:${port}/?key=demo`);
if (fresh) console.log(`The building is empty. Under "Open a folder I have" you find a project with saved versions and a plain folder without.${real ? "" : " Pictures are drawn, because the browser is not installed."}`);
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, async () => { await app.close(); await mcp.close(); rmSync(dir, { recursive: true, force: true }); process.exit(0); });
