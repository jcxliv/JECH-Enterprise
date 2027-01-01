// The quick desk with real Claude agents: ten small requests on a copy of a
// project, while the team builds something bigger. Uses some of your plan.
//   node scripts/desk.ts [folder of a project with "npm test"]
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claudeEngine } from "../server/agents/claude.ts";
import { Floor } from "../server/core/floor.ts";
import { Office } from "../server/core/office.ts";
import { reports } from "../server/core/reports.ts";
import { runSandboxed } from "../server/core/sandbox.ts";
import { Store } from "../server/core/store.ts";
import type { TicketRow } from "../server/core/types.ts";
import { PlatformMcp } from "../server/mcp/server.ts";
import { canTakePictures, takePictures } from "../server/project/pictures.ts";
import { tryPage } from "../server/project/trying.ts";
import { createSample } from "./sample.ts";

const base = join(homedir(), ".jech", "trial"); mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, "desk-")), repo = join(dir, "notes-web"), from = process.argv[2];
const sh = (cmd: string, cwd = repo) => { const r = spawnSync("bash", ["-c", cmd], { cwd, encoding: "utf8" }); return { ok: r.status === 0, out: (r.stdout + r.stderr).trim() }; };
if (from) { if (!sh(`git clone -q -b main '${from}' '${repo}'`, dir).ok) throw new Error("could not copy that project"); } else createSample(repo);
const store = new Store(join(dir, "db.sqlite")), mcp = new PlatformMcp<any>(Floor.tools()); await mcp.listen(); mkdirSync(join(dir, "work"));
const row = store.addFloor({ name: "notes-web", repo, main_branch: "main", test_command: "npm test", setup_command: "", model: process.env.JECH_MODEL ?? "sonnet", kind: "webapp" });
const office = new Office(store), floor = await Floor.open(row, { store, office, engine: claudeEngine, mcp, runCommand: runSandboxed, workRoot: join(dir, "work"), sandboxed: true, pictures: { take: takePictures, try: tryPage, ready: canTakePictures, keep: join(dir, "pictures") } });
canTakePictures(true);
const asks: [TicketRow["kind"], string, TicketRow["status"][]][] = [
  ["fix", "The page title should say \"My notes\" instead of \"Notes\", in Spanish too", ["done"]],
  ["question", "Where are my notes saved, and what happens to them if I clear my browser?", ["done"]],
  ["fix", "Ask me before a note is really deleted", ["done"]],
  ["fix", "Let my family log in, so we all see the same notes on our own computers", ["too_big"]],
  ["question", "Is there a limit to how many notes I can have?", ["done"]],
  ["fix", "The text on the cards is a bit small on my phone", ["done"]],
  ["fix", "Show today's date under the title", ["done"]],
  ["fix", "Rebuild the page with React and make it work offline", ["too_big"]],
  ["fix", "In the README, say \"writing down notes\" instead of \"jotting down notes\"", ["done"]],
  ["question", "Why does searching for n not find ñ?", ["done"]],
];
const t0 = Date.now(), at = () => `${String(Math.floor((Date.now() - t0) / 60_000)).padStart(2)}:${String(Math.floor((Date.now() - t0) / 1000) % 60).padStart(2, "0")}`, say = (s: string) => console.log(`[${at()}] ${s}`);
await floor.startGoal("Let me mark a note as important with a star. Notes with a star come first on the board.");
for (const [kind, text] of asks) floor.quick.add(kind, text);
const seen = new Map<number, string>(); let last = 0, plans = 0, goalMerged = false;
for (;;) {
  await new Promise((r) => setTimeout(r, 1000));
  for (const t of store.tickets(row.id)) if (seen.get(t.id) !== t.status) { seen.set(t.id, t.status); if (!["working", "checking", "waiting"].includes(t.status)) say(`${t.kind} ${t.status} by ${t.worker}, ${t.attempts + 1} tries, ${Math.round(((t.ended_at ?? Date.now()) - t.created_at) / 1000)}s since asked: ${t.text}\n        ${t.result.replace(/\n+/g, "\n        ").slice(0, 900)}${t.merge_sha ? `\n        main: ${sh("npm test 2>&1 | grep -E '^ℹ (pass|fail)' | tr '\\n' ' '").out} | ${sh(`git diff --stat ${t.merge_sha}^1 ${t.merge_sha} | tail -1`).out}` : ""}`); }
  for (const e of store.eventsAfter(row.id, last)) { last = e.id; if (["sent back", "problem", "refused", "note", "plan", "too big", "looked back", "ready", "merged"].includes(e.type)) say(`  ${e.actor} ${e.type}: ${e.text.replace(/\s+/g, " ").slice(0, 400)}`); }
  for (const a of store.pending(row.id)) {
    if (a.kind === "plan" && plans++ < 2) await floor.answer(a.id, true, "");
    // The team's own work goes in last, on top of everything the interns changed.
    else if (a.kind === "merge" && floor.quick.open === 0) { const note = await floor.answer(a.id, true, ""); say(`GOAL ${note ? `not yet: ${note}` : "merged"}`); goalMerged = !note; }
    else if (a.kind === "question") await floor.answer(a.id, false, "");
    else if (a.kind === "blocked") { say(`BLOCKED ${JSON.stringify(a.payload).slice(0, 500)}`); await floor.answer(a.id, false, ""); }
  }
  if (floor.quick.open === 0 && (goalMerged || !store.activeGoal(row.id))) break;
  if (Date.now() - t0 > 60 * 60_000) { say("Out of time"); break; }
}
await new Promise((r) => setTimeout(r, 3000));
const good = store.tickets(row.id).filter((t, i) => asks[i]![2].includes(t.status)).length;
say(`As expected: ${good} of ${asks.length}. Tests on main: ${sh("npm test 2>&1 | grep -E '^ℹ (tests|pass|fail)' | tr '\\n' ' '").out}. Cards for the owner: ${store.pending(row.id).map((a) => a.kind).join(", ") || "none"}`);
console.log(JSON.stringify(reports(store, row.id).work.map((w) => [w.status, w.firstTry, w.tasks.length])), sh("git log --oneline | head -30").out, `\n${sh("git status --short; git branch").out}\nKept in ${dir}`);
await floor.close(); await mcp.close(); office.close(); store.close(); process.exit(0);
