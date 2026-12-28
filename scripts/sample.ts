// Creates a small practice project. Usage: npm run sample [-- folder]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const files: Record<string, string> = {
  "package.json": `${JSON.stringify({ name: "notes-web", private: true, type: "module", scripts: { test: "node --test" } }, null, 2)}\n`,
  "README.md": `# Notes

A small web page for jotting down notes. Type one, press Enter, and it is pinned to the board.

It is a practice project for JECH Enterprise, so every change your team makes shows up on the page.

## What is in here

- \`index.html\` is the page
- \`style.css\` is how it looks
- \`app.js\` connects the page to the notebook
- \`notes.js\` is the notebook itself, with no page code in it
- \`test/notes.test.js\` checks the notebook

There is nothing to install or build. Run the tests with \`npm test\`.

## Ideas to try

- Let me delete a note
- Add a search box that filters as I type
- Let me pick a colour for each note
`,
  "notes.js": `/** Create an empty notebook, or one filled with saved notes. */
export function createNotebook(saved = []) {
  const notes = saved.map((note) => ({ ...note }));
  let nextId = Math.max(0, ...notes.map((note) => note.id)) + 1;
  return {
    add(text) {
      if (typeof text !== "string" || !text.trim()) throw new Error("a note needs text");
      const note = { id: nextId++, text: text.trim() };
      notes.push(note);
      return { ...note };
    },
    list() {
      return notes.map((note) => ({ ...note }));
    },
  };
}
`,
  "app.js": `import { createNotebook } from "./notes.js";

const KEY = "notes-web";
const welcome = [
  { id: 1, text: "Welcome! This is your board." },
  { id: 2, text: "Buy oat milk" },
  { id: 3, text: "Ask the team for a new feature" },
];

// Some browsers block storage, so the page must work without it.
function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? welcome; } catch { return welcome; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(book.list())); } catch { /* Kept until the page closes. */ }
}

const book = createNotebook(load());
const board = document.querySelector("#board");
const form = document.querySelector("#new-note");
const count = document.querySelector("#count");

function card(note) {
  const item = document.createElement("li");
  item.className = "note";
  item.textContent = note.text;
  return item;
}

function show() {
  const notes = book.list().reverse();
  board.replaceChildren(...notes.map(card));
  count.textContent = notes.length === 1 ? "1 note" : \`\${notes.length} notes\`;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const field = form.elements.text;
  if (!field.value.trim()) return;
  book.add(field.value);
  field.value = "";
  save();
  show();
});

show();
`,
  "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Notes</title>
    <link rel="stylesheet" href="style.css" />
    <script type="module" src="app.js"></script>
  </head>
  <body>
    <main>
      <header>
        <h1>Notes</h1>
        <p id="count" aria-live="polite"></p>
      </header>
      <form id="new-note">
        <label for="text">New note</label>
        <div class="row">
          <input id="text" name="text" autocomplete="off" placeholder="What is on your mind?" />
          <button>Add note</button>
        </div>
      </form>
      <ul id="board" aria-label="Your notes"></ul>
    </main>
  </body>
</html>
`,
  "style.css": `:root {
  --board: #2f5d50;
  --board-dark: #274d43;
  --chalk: #f4f1e6;
  --ink: #2b2a27;
  --accent: #e4572e;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  font: 17px/1.5 "Trebuchet MS", "Segoe UI", system-ui, sans-serif;
  color: var(--chalk);
  background: var(--board) radial-gradient(var(--board-dark) 1.5px, transparent 1.5px) 0 0 / 22px 22px;
}

main {
  max-width: 940px;
  margin: 0 auto;
  padding: 40px 20px;
}

header {
  display: flex;
  align-items: baseline;
  gap: 16px;
}

h1 {
  margin: 0;
  font-size: 44px;
  line-height: 1.1;
}

#count {
  margin: 0;
}

form {
  margin: 24px 0 36px;
  max-width: 560px;
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}

input {
  flex: 1 1 220px;
  padding: 11px 14px;
  font: inherit;
  color: var(--ink);
  background: var(--chalk);
  border: 0;
  border-radius: 4px;
}

button {
  padding: 11px 18px;
  font: inherit;
  font-weight: 700;
  color: #fff;
  background: #b93f1c;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}

button:hover {
  background: #a03414;
}

:focus-visible {
  outline: 3px solid #ffd166;
  outline-offset: 2px;
}

#board {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 30px 24px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.note {
  position: relative;
  min-height: 130px;
  padding: 30px 18px 18px;
  color: var(--ink);
  background: #ffe9a8;
  box-shadow: 0 6px 10px #0003;
  overflow-wrap: anywhere;
}

.note:nth-child(3n + 2) {
  background: #cfe8f3;
}

.note:nth-child(3n) {
  background: #f8d0c4;
}

.note:nth-child(odd) {
  rotate: -1.2deg;
}

.note:nth-child(even) {
  rotate: 1deg;
}

.note::before {
  content: "";
  position: absolute;
  top: 9px;
  left: 50%;
  width: 14px;
  height: 14px;
  margin-left: -7px;
  background: var(--accent);
  border-radius: 50%;
  box-shadow: 1px 3px 2px #0004;
}
`,
  "test/notes.test.js": `import assert from "node:assert/strict";
import { test } from "node:test";
import { createNotebook } from "../notes.js";

test("adds and lists notes", () => {
  const book = createNotebook();
  book.add(" milk ");
  assert.deepEqual(book.list(), [{ id: 1, text: "milk" }]);
});

test("refuses empty notes", () => {
  assert.throws(() => createNotebook().add("  "), /needs text/);
});

test("carries on from saved notes", () => {
  const book = createNotebook([{ id: 4, text: "eggs" }]);
  assert.equal(book.add("tea").id, 5);
  assert.equal(book.list().length, 2);
});
`,
};

/** Make a small notes page in its own git repository. */
export function createSample(dir: string): string {
  if (existsSync(dir)) throw new Error(`${dir} already exists`);
  mkdirSync(join(dir, "test"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=JECH Sample", "-c", "user.email=sample@localhost", ...a], { cwd: dir });
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "A small notes page");
  return dir;
}
if (import.meta.main) {
  const dir = createSample(resolve(process.argv[2] ?? join(homedir(), "jech-samples", "notes-web")));
  console.log(`Practice project ready.\n\n  Project folder: ${dir}\n  Test command:   npm test\n\nOnce it is open, the Project tab shows the page and everything your team changes.`);
}
