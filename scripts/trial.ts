// One real goal with real Claude agents, start to finish. Uses some of your plan.
// "npm run trial -- --mission" runs a small Autopilot mission that nobody helps.
// "npm run trial -- --building" runs two floors at once under the shared limit.
// "npm run trial -- --staff" does the same with hired specialists and room for one contractor.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claudeEngine } from "../server/agents/claude.ts";
import { Company } from "../server/core/company.ts";
import { Floor, type Caller } from "../server/core/floor.ts";
import { Office } from "../server/core/office.ts";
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
const sandboxed = sandboxTools().socat, office = new Office(store);
console.log(`sandboxed shell: ${sandboxed}`);
const floor = await Floor.open(row, { store, office, engine: claudeEngine, mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed });

let seen = 0;
const asked: string[] = [];
const began = Date.now();
const main = () => execFileSync("git", ["rev-parse", "main"], { cwd: repo, encoding: "utf8" }).trim();
if (process.argv[2] === "--building") {
  const other = createSample(join(dir, "second-app"));
  const two = await Floor.open(store.addFloor({ name: "second-app", repo: other, main_branch: "main", test_command: "npm test", setup_command: "", model: row.model }), { store, office, engine: claudeEngine, mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed });
  let peak = 0, waited = 0;
  store.onChange = () => { peak = Math.max(peak, office.busy); waited = Math.max(waited, office.inLine); };
  await floor.startGoal("Add count() to the notebook, which returns how many notes there are, and first() for the oldest note. Two separate tasks.");
  await two.startGoal("Let people delete a note on the page. Two tasks: remove(id) in the notebook, then the button.");
  const t0 = Date.now(), done = () => [1, 2].every((id) => store.goals(id)[0]?.status === "complete");
  while (!done() && Date.now() - t0 < 9 * 60_000) {
    for (const f of [floor, two]) for (const a of store.pending(f.id)) { console.log(`${Math.round((Date.now() - t0) / 1000)}s ${store.floor(f.id).name}: ${a.kind} from ${a.actor}`); await f.answer(a.id, ["plan", "merge", "more", "hire", "task"].includes(a.kind), a.kind === "question" ? "Use your best judgment." : ""); }
    await new Promise((r) => setTimeout(r, 300));
  }
  for (const [f, path] of [[floor, repo], [two, other]] as const) console.log(`${store.floor(f.id).name}: ${store.goals(f.id)[0]!.status}, built by ${[...new Set(store.tasks(store.goals(f.id)[0]!.id).map((t) => t.worker))].join(" and ")}; files on main:${execFileSync("git", ["log", "--first-parent", "--name-only", "--format=", "-m", "-1"], { cwd: path, encoding: "utf8" }).replaceAll("\n", " ")}`);
  console.log(`at most ${peak} working at once (limit ${office.limit}), at most ${waited} waiting for a turn, ${Math.round((Date.now() - t0) / 1000)}s`);
  await two.close(); await floor.close(); office.close(); await mcp.close(); const ok = done(); store.close(); rmSync(dir, { recursive: true, force: true }); process.exit(ok ? 0 : 1);
}
const staffed = process.argv[2] === "--staff", before = main(), mission = staffed || process.argv[2] === "--mission";
const company = new Company(store);
if (staffed) {
  for (const [preset, name] of [["alignment", "Ali"], ["quality", "Quill"], ["tests", "Tess"]]) company.hire(row, { preset, name });
  floor.staffMoved();
  floor.draftBrief();
  while (!store.pending(1).some((a) => a.kind === "brief")) await new Promise((r) => setTimeout(r, 200));
  const draft = store.pending(1).find((a) => a.kind === "brief")!;
  console.log(`Morgan's draft brief:\n${draft.payload.text}\n`);
  await floor.answer(draft.id, true, "");
}
if (staffed) await floor.startMission({ mode: "autopilot", maxHours: 0.5, maxTasks: 6, maxContractors: 1,
  text: "Let people delete a note on the page, and make the page available in Spanish with a language switch. The Spanish must read as if a native speaker wrote it, which nobody on the team can judge, so bring in a contractor for it.",
  finish: "Each note has a working Delete button. A switch changes every visible text between English and Spanish. The unusual cases have tests." });
else if (mission) await floor.startMission({ mode: "autopilot", maxHours: 0.5, maxTasks: 6,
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
if (staffed) {
  for (const e of company.view(store.floor(1), [floor])) console.log(`${e.name}, ${e.title} [${e.kind}, ${e.status}] ${e.count} done, ${e.xp} XP${e.why ? `\n   why: ${e.why}` : ""}${e.notes ? `\n   notes: ${e.notes}` : ""}`);
  for (const a of store.advice(1).reverse()) console.log(`advice (${a.trigger}) from ${store.employee(a.employee_id).name}: ${a.status}. ${a.summary}\n${a.findings.map((f) => `   [${f.level}] ${f.what} (${f.where})`).join("\n")}`);
}
console.log(execFileSync("git", ["log", "--graph", "--format=%h %an: %s", "main"], { cwd: repo, encoding: "utf8" }));
console.log(execFileSync("git", ["diff", "main~1", "main", "--", "notes.js"], { cwd: repo, encoding: "utf8" }));
console.log("tests on main:", (await runSandboxed("npm test", { cwd: repo, gitDir: join(repo, ".git") })).output.split("\n").filter((l) => /^ℹ (tests|pass|fail)/.test(l)).join(", "));
const ok = (mission ? store.mission(1) : store.goal(1)).status === "complete";
store.close();
if (ok) rmSync(dir, { recursive: true, force: true }); else console.log("kept for inspection:", dir);
process.exit(ok ? 0 : 1);
