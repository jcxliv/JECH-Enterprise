// One real goal with real Claude agents, start to finish. Uses some of your plan.
// "npm run trial -- --mission" runs a small Autopilot mission that nobody helps.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claudeEngine } from "../server/agents/claude.ts";
import { Floor, type Caller } from "../server/core/floor.ts";
import { runSandboxed, sandboxTools } from "../server/core/sandbox.ts";
import { Store } from "../server/core/store.ts";
import { PlatformMcp } from "../server/mcp/server.ts";
import { createSample } from "./sample.ts";

const base = join(homedir(), ".jech", "trial");
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, "run-"));
const repo = createSample(join(dir, "notes-app"));
const store = new Store(join(dir, "db.sqlite"));
const row = store.addFloor({ name: "notes-app", repo, main_branch: "main", test_command: "npm test", setup_command: "", model: process.env.JECH_MODEL ?? "haiku" });
const mcp = new PlatformMcp<Caller>(Floor.tools());
await mcp.listen();
mkdirSync(join(dir, "work"));
const sandboxed = sandboxTools().socat;
console.log(`sandboxed shell: ${sandboxed}`);
const floor = await Floor.open(row, { store, engine: claudeEngine, mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed });

let seen = 0;
const asked: string[] = [];
const began = Date.now();
const main = () => execFileSync("git", ["rev-parse", "main"], { cwd: repo, encoding: "utf8" }).trim();
const before = main(), mission = process.argv[2] === "--mission";
if (mission) await floor.startMission({ mode: "autopilot", maxHours: 0.5, maxTasks: 6,
  text: "Make the notebook more useful, in exactly two milestones: first add search(text), ignoring upper and lower case; then, as a second milestone, add tags: add(text, tags) stores them and withTag(tag) finds notes by tag.",
  finish: "search(text) and withTag(tag) both work and each has its own tests." });
else await floor.startGoal(process.argv[2] ?? "Add search(text) to the notebook, ignoring upper and lower case, and remove(id), which returns true if a note was removed and false if not. Keep them as two separate tasks.");
const deadline = began + 12 * 60_000;
for (;;) {
  for (const e of store.events(1, 100000).filter((e) => e.id > seen)) { seen = e.id; console.log(`${String(Math.round((e.ts - began) / 1000)).padStart(4)}s ${e.actor.padEnd(8)} ${e.type.padEnd(13)} ${e.text.replace(/\s+/g, " ").slice(0, 170)}`); }
  for (const a of store.pending(1)) {
    if (mission && a.kind === "merge") console.log("\nmain untouched until now:", main() === before, "\nreport:", a.payload);
    asked.push(`${a.kind}${a.kind === "command" ? `: ${a.payload.tool} ${JSON.stringify(a.payload.input).slice(0, 200)}` : a.kind === "question" ? `: ${a.payload.question}` : ""}`);
    if (a.kind === "plan" || a.kind === "merge") await floor.answer(a.id, true, "");
    else if (a.kind === "question") await floor.answer(a.id, true, "Use your best judgment and keep it simple.");
    else if (a.kind === "command") await floor.answer(a.id, false, "Not needed for this trial. Use your file tools.");
    else { console.log("BLOCKED", a.payload.reason); await floor.stopGoal(); }
  }
  const goal = mission ? store.mission(1) : store.goal(1);
  if (["complete", "stopped"].includes(goal.status) || Date.now() > deadline) {
    console.log(`\nresult: ${goal.status} in ${Math.round((Date.now() - began) / 1000)}s`);
    break;
  }
  await new Promise((r) => setTimeout(r, 300));
}
await floor.close(); await mcp.close();
console.log("owner was asked:", asked);
console.log("usage:", floor.usage);
console.log(execFileSync("git", ["log", "--graph", "--format=%h %an: %s", "main"], { cwd: repo, encoding: "utf8" }));
console.log(execFileSync("git", ["diff", "main~1", "main", "--", "notes.js"], { cwd: repo, encoding: "utf8" }));
console.log("tests on main:", (await runSandboxed("npm test", { cwd: repo, gitDir: join(repo, ".git") })).output.split("\n").filter((l) => /^ℹ (tests|pass|fail)/.test(l)).join(", "));
const ok = (mission ? store.mission(1) : store.goal(1)).status === "complete";
store.close();
if (ok) rmSync(dir, { recursive: true, force: true }); else console.log("kept for inspection:", dir);
process.exit(ok ? 0 : 1);
