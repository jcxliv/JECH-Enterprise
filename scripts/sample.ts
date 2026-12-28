// Creates a small practice project. Usage: npm run sample [-- folder]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export function createSample(dir: string): string {
  if (existsSync(dir)) throw new Error(`${dir} already exists`);
  mkdirSync(join(dir, "test"), { recursive: true });
  const files: Record<string, string> = {
    "package.json": JSON.stringify({ name: "notes-app", private: true, type: "module", scripts: { test: "node --test" } }, null, 2) + "\n",
    "README.md": "# Notes\n\nA tiny in-memory notes library, used to try out JECH Enterprise.\n",
    "notes.js": "/** Create an empty notebook. */\nexport function createNotebook() {\n  const notes = [];\n  let nextId = 1;\n  return {\n    add(text) {\n      if (typeof text !== \"string\" || !text.trim()) throw new Error(\"a note needs text\");\n      const note = { id: nextId++, text: text.trim() };\n      notes.push(note);\n      return note;\n    },\n    list() {\n      return notes.map((note) => ({ ...note }));\n    },\n  };\n}\n",
    "test/notes.test.js": "import assert from \"node:assert/strict\";\nimport { test } from \"node:test\";\nimport { createNotebook } from \"../notes.js\";\n\ntest(\"adds and lists notes\", () => {\n  const book = createNotebook();\n  book.add(\" milk \");\n  assert.deepEqual(book.list(), [{ id: 1, text: \"milk\" }]);\n});\n\ntest(\"refuses empty notes\", () => {\n  assert.throws(() => createNotebook().add(\"  \"), /needs text/);\n});\n",
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=JECH Sample", "-c", "user.email=sample@localhost", ...a], { cwd: dir });
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "A tiny notes library");
  return dir;
}
if (import.meta.main) {
  const dir = createSample(resolve(process.argv[2] ?? join(homedir(), "jech-samples", "notes-app")));
  console.log(`Practice project ready.\n\n  Project folder: ${dir}\n  Test command:   npm test`);
}
