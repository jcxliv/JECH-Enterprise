// Whether a kept lesson changes what the team does, with real Claude agents.
// The owner corrects a finished goal, the manager suggests a lesson, and then
// the same new goal is built on two fresh copies: with the lesson and without.
//   node scripts/lessons.ts <folder of notes-web>
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claudeEngine } from "../server/agents/claude.ts";
import { Floor } from "../server/core/floor.ts";
import { Office } from "../server/core/office.ts";
import { runSandboxed } from "../server/core/sandbox.ts";
import { Store } from "../server/core/store.ts";
import { PlatformMcp } from "../server/mcp/server.ts";

const from = process.argv[2]!, base = join(homedir(), ".jech", "trial"); mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, "lessons-")), store = new Store(join(dir, "db.sqlite")), mcp = new PlatformMcp<any>(Floor.tools()), office = new Office(store);
await mcp.listen(); mkdirSync(join(dir, "work"));
const sh = (cmd: string, cwd = dir) => spawnSync("bash", ["-c", cmd], { cwd, encoding: "utf8" }).stdout.trim(), t0 = Date.now(), say = (s: string) => console.log(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const open = async (name: string) => { sh(`git clone -q -b main '${from}' '${name}'`); return Floor.open(store.addFloor({ name, repo: join(dir, name), main_branch: "main", test_command: "npm test", setup_command: "", model: process.env.JECH_MODEL ?? "sonnet", kind: "webapp" }), { store, office, engine: claudeEngine, mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed: true }); };
/** Run a goal to its merge. `correct` is said once, instead of merging. */
async function goal(f: Floor, text: string, correct = ""): Promise<void> {
  await f.startGoal(text);
  for (;;) {
    await new Promise((r) => setTimeout(r, 500));
    for (const a of store.pending(f.id)) {
      if (a.kind === "plan") await f.answer(a.id, true, "");
      else if (a.kind === "question") { say(`asked: ${a.payload.question}`); await f.answer(a.id, false, ""); }
      else if (a.kind === "merge" && correct) { const words = correct; correct = ""; say("The owner corrects it"); await f.answer(a.id, false, words); }
      else if (a.kind === "merge") { await f.answer(a.id, true, ""); return; }
    }
  }
}
const RULE = "Every button on this page must explain itself in one short sentence when I hold the mouse over it, in both languages. The new button does not.";
const first = await open("first");
await goal(first, "Add a button that sorts the notes from A to Z", RULE);
say("Merged. Waiting for the look back");
while (!store.events(first.id).some((e) => e.type === "looked back")) await new Promise((r) => setTimeout(r, 500));
const ideas = store.lessons(first.id);
for (const l of ideas) say(`${l.kind}: ${l.text}\n      why: ${l.why}`);
const NEXT = "Add a button that copies all notes to the clipboard as text", withIt = await open("with"), without = await open("without");
for (const l of ideas.filter((x) => x.kind === "lesson")) withIt.addLesson(l.text);
await Promise.all([goal(withIt, NEXT), goal(without, NEXT)]);
for (const n of ["with", "without"]) say(`${n.toUpperCase()}: lines about hover text in the new work:\n${sh("git diff HEAD^1 HEAD -- . ':!test' | grep -E '^\\+' | grep -i -E 'title|tooltip|hint|aria-desc' | cut -c1-220", join(dir, n)) || "(none)"}`);
for (const f of [first, withIt, without]) await f.close();
await mcp.close(); office.close(); store.close(); console.log(`Kept in ${dir}`); process.exit(0);
