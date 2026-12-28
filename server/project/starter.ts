import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// The first files of a new project. Small and working, so the first goal
// starts from something that can be opened and tested.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const json = (o: unknown) => `${JSON.stringify(o, null, 2)}\n`;
const pkg = (slug: string, extra = {}) => json({ name: slug, private: true, type: "module", scripts: { test: "node --test" }, ...extra });
const css = `:root { color-scheme: light dark; --ink: light-dark(#1d2430, #eef1f6); --paper: light-dark(#fbfaf7, #171b23); --accent: light-dark(#0b6b5d, #7fd6c4); }
* { box-sizing: border-box; }
body { margin: 0; font: 18px/1.6 system-ui, sans-serif; color: var(--ink); background: var(--paper); }
main { max-width: 42rem; margin: 0 auto; padding: clamp(1.5rem, 6vw, 4rem) 1.25rem; }
h1 { font-size: clamp(2rem, 7vw, 3rem); line-height: 1.15; text-wrap: balance; }
a { color: var(--accent); }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
`;
const html = (name: string, body: string, script = "") => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(name)}</title>
    <link rel="stylesheet" href="style.css" />${script ? `\n    <script type="module" src="${script}"></script>` : ""}
  </head>
  <body>
    <main>
${body}
    </main>
  </body>
</html>
`;
const pageTest = `import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

const skip = new Set(["node_modules", ".git"]);
const pages = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => skip.has(f.name) ? [] : f.isDirectory() ? pages(join(dir, f.name)) : f.name.endsWith(".html") ? [join(dir, f.name)] : []);

for (const file of pages(".")) {
  const html = readFileSync(file, "utf8");
  test(\`\${file} has the basics every page needs\`, () => {
    assert.match(html, /<html[^>]+lang="/, "a language");
    assert.match(html, /<title>\\s*\\S[^<]*<\\/title>/, "a title");
    assert.match(html, /name="viewport"/, "a phone-friendly size");
    assert.equal((html.match(/<h1[\\s>]/g) ?? []).length, 1, "one main heading");
  });
  test(\`\${file} links only to files that exist\`, () => {
    for (const [, to] of html.matchAll(/(?:href|src)="(?![a-z]+:|\\/\\/|#)([^"#?]+)/g)) {
      const target = to.startsWith("/") ? to.slice(1) : join(dirname(file), to);
      assert.ok(existsSync(target), \`\${to} does not exist\`);
    }
  });
}
`;

export function starterFiles(kind: string, name: string, slug: string, idea: string): Record<string, string> {
  const about = idea.trim() ? `${idea.trim()}\n` : "This project is new. Its brief says what it is for.\n";
  const readme = (extra: string) => `# ${name}\n\n${about}\n${extra}`;
  const ignore = "node_modules/\n.env*\n.DS_Store\nThumbs.db\n";
  const base = { ".gitignore": ignore, ".gitattributes": "* text=auto eol=lf\n" };
  const run = "Run the tests with `npm test`. There is nothing to install.\n";
  if (kind === "website") return { ...base, "README.md": readme(`Open \`index.html\` in a browser to see it. ${run}`), "package.json": pkg(slug), "style.css": css,
    "index.html": html(name, `      <h1>${esc(name)}</h1>\n      <p>This page is waiting for its first goal.</p>`), "test/pages.test.js": pageTest };
  if (kind === "webapp") return { ...base, "README.md": readme(`\`index.html\` is the page, \`app.js\` connects it, and the rules live in \`model.js\`, where they can be tested. ${run}`), "package.json": pkg(slug), "style.css": css,
    "index.html": html(name, `      <h1>${esc(name)}</h1>\n      <p id="status">Loading…</p>`, "app.js"), "app.js": `import { greeting } from "./model.js";\n\ndocument.querySelector("#status").textContent = greeting();\n`,
    "model.js": `/** The rules of the app live here, without any page code. */\nexport function greeting() {\n  return "This app is waiting for its first goal.";\n}\n`,
    "test/model.test.js": `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { greeting } from "../model.js";\n\ntest("has something to say", () => {\n  assert.ok(greeting().length > 0);\n});\n`, "test/pages.test.js": pageTest };
  if (kind === "game") return { ...base, "README.md": readme(`\`rules.js\` holds the rules without any drawing, \`game.js\` draws and listens. ${run}`), "package.json": pkg(slug), "style.css": css,
    "index.html": html(name, `      <h1>${esc(name)}</h1>\n      <p id="state" aria-live="polite"></p>\n      <button id="start">Start</button>`, "game.js"),
    "game.js": `import { newGame, start } from "./rules.js";\n\nlet game = newGame();\nconst show = () => { document.querySelector("#state").textContent = game.phase === "ready" ? "Ready when you are." : "The first goal will make this playable."; };\ndocument.querySelector("#start").addEventListener("click", () => { game = start(game); show(); });\nshow();\n`,
    "rules.js": `/** The rules, without drawing. Time and chance are passed in, so tests can replay a round. */\nexport const newGame = () => ({ phase: "ready" });\nexport const start = (game) => ({ ...game, phase: "playing" });\n`,
    "test/rules.test.js": `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { newGame, start } from "../rules.js";\n\ntest("a new game waits, then starts", () => {\n  const game = newGame();\n  assert.equal(game.phase, "ready");\n  assert.equal(start(game).phase, "playing");\n});\n`, "test/pages.test.js": pageTest };
  if (kind === "automation") return { ...base, "README.md": readme(`Run it with \`node run.js\`. It only shows what it would do. Add \`--apply\` to do it.\n\n${run}`), "package.json": pkg(slug),
    "run.js": `import { plan } from "./plan.js";\n\n// Without --apply nothing is changed.\nconst apply = process.argv.includes("--apply");\nconst steps = plan(process.argv.slice(2).filter((a) => !a.startsWith("--")));\nfor (const step of steps) console.log(\`\${apply ? "Doing" : "Would do"}: \${step}\`);\nif (!steps.length) console.log("Nothing to do yet. The first goal will change that.");\n`,
    "plan.js": `/** Works out what should happen, without doing it. */\nexport function plan(inputs) {\n  return inputs.map((name) => \`look at \${name}\`);\n}\n`,
    "test/plan.test.js": `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { plan } from "../plan.js";\n\ntest("plans nothing when there is nothing to do", () => {\n  assert.deepEqual(plan([]), []);\n});\n` };
  if (kind === "data") return { ...base, "README.md": readme(`Put your files in \`data/\`. They are never changed. ${run}`), "package.json": pkg(slug), "style.css": css,
    "index.html": html(name, `      <h1>${esc(name)}</h1>\n      <p>Charts appear here after the first goal.</p>`), "data/README.md": "Put the original files here, for example a CSV saved from your spreadsheet. Nothing in this folder is ever changed.\n",
    "csv.js": `/** Reads CSV text into rows of { column: value }. Handles quotes, commas and line breaks inside quotes. */\nexport function readCsv(text) {\n  const rows = [[""]];\n  let quoted = false;\n  for (let i = 0; i < text.length; i++) {\n    const c = text[i], row = rows.at(-1);\n    if (quoted) { if (c !== '"') row[row.length - 1] += c; else if (text[i + 1] === '"') { row[row.length - 1] += c; i++; } else quoted = false; }\n    else if (c === '"') quoted = true;\n    else if (c === ",") row.push("");\n    else if (c === "\\n") rows.push([""]);\n    else if (c !== "\\r") row[row.length - 1] += c;\n  }\n  const [head, ...body] = rows.filter((r) => r.length > 1 || r[0] !== "");\n  return (body ?? []).map((r) => Object.fromEntries((head ?? []).map((name, i) => [name.trim(), r[i] ?? ""])));\n}\n`,
    "test/csv.test.js": `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { readCsv } from "../csv.js";\n\ntest("reads quotes, commas and line breaks", () => {\n  assert.deepEqual(readCsv('name,note\\r\\n"Lee, Ann","said ""hi""\\nand left"\\n'), [{ name: "Lee, Ann", note: 'said "hi"\\nand left' }]);\n  assert.deepEqual(readCsv(""), []);\n});\n`, "test/pages.test.js": pageTest };
  if (kind === "writing") return { ...base, "README.md": readme("The texts are in `texts/`, one file each, in reading order.\n"), "texts/00-outline.md": `# Outline\n\nWho it is for:\n\nWhat they should take away:\n\nThe parts, in order:\n` };
  if (kind === "research") return { ...base, "README.md": readme("Each question gets a report in `reports/`. Every claim has a source, listed at the end of its report.\n"), "reports/.gitkeep": "" };
  return { ...base, "README.md": readme(run), "package.json": pkg(slug), "index.js": `/** The first goal starts here. */\nexport function hello() {\n  return "Hello";\n}\n`,
    "test/index.test.js": `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { hello } from "../index.js";\n\ntest("says hello", () => {\n  assert.equal(hello(), "Hello");\n});\n` };
}

export function writeFiles(folder: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
}
