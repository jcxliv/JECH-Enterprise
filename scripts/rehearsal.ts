// A rehearsal for the night, with real agents on a copy of a project. It takes
// up to 40 minutes and uses some of your Claude plan. Half way it kills the app
// without warning and pretends the plan is used up, because both can happen at
// night. "node scripts/rehearsal.ts ~/jech-samples/notes-web"
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentEngine, AgentEvent } from "../server/agents/engine.ts";

const MISSION = {
  mode: "autopilot", maxHours: 0.5, maxTasks: 5, maxContractors: 1,
  text: "Give notes tags and colours. People type tags when they add a note and can show only the notes with one tag. Each note can have one of a few calm colours. Notes saved before this must still open.",
  finish: "Tags can be added and used to filter, colours can be chosen, both survive a reload, notes from the old version still open, each part has its own tests, and the page works on a phone.",
};
const port = Number(process.env.JECH_PORT ?? 4760), WAIT_S = 100;

if (process.argv[2] === "--serve") await serve(process.argv[3]!);
else await rehearse();

/** The real app, except that a file called "limit" makes the Claude plan look used up. */
async function serve(dir: string): Promise<void> {
  process.env.JECH_HOME = join(dir, "home"); process.env.JECH_PORT = String(port);
  const { claudeEngine } = await import("../server/agents/claude.ts"), start = claudeEngine.start.bind(claudeEngine), flag = join(dir, "limit");
  (claudeEngine as AgentEngine).start = (options) => {
    const session = start(options), listeners = new Set<(e: AgentEvent) => void>();
    let over = false;
    session.onEvent((e) => { if (!over) for (const l of listeners) l(e); });
    const timer = setInterval(() => {
      if (over || !existsSync(flag)) return;
      over = true; clearInterval(timer);
      rmSync(flag, { force: true });
      const say = (e: AgentEvent) => { for (const l of listeners) l(e); };
      say({ type: "usage_limit", status: "rejected", window: "five_hour", resetsAt: Date.now() / 1000 + WAIT_S - 60 });
      say({ type: "turn_done", ok: false, result: "Claude usage limit reached", turns: 1 });
      void session.stop(1000);
    }, 500);
    timer.unref();
    return { ...session, sessionId: session.sessionId, send: session.send.bind(session), stop: (ms) => { clearInterval(timer); return session.stop(ms); }, onEvent: (l) => { listeners.add(l); return () => listeners.delete(l); } };
  };
  await import("../server/main.ts");
}

async function rehearse(): Promise<void> {
  const base = join(homedir(), ".jech", "trial"), from = resolve((process.argv[2] ?? "~/jech-samples/notes-web").replace(/^~/, homedir()));
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, "night-")), repo = join(dir, "copy");
  execFileSync("git", ["clone", "-q", "--no-hardlinks", from, repo]);
  execFileSync("git", ["remote", "remove", "origin"], { cwd: repo });
  const main = () => execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim(), before = main();
  // The pictures need a browser. Borrow the one that is installed, if there is one.
  const browser = process.env.JECH_BROWSER ?? join(homedir(), ".jech", "browser");
  mkdirSync(join(dir, "home"));
  if (existsSync(browser)) execFileSync("cp", ["-r", browser, join(dir, "home", "browser")]);
  const began = Date.now(), at = () => `${String(Math.round((Date.now() - began) / 1000)).padStart(5)}s`, say = (text: string) => console.log(`${at()} ${text}`);
  let app: ChildProcess;
  // Whatever goes wrong here, nobody keeps working in the background.
  process.on("exit", () => app?.kill("SIGKILL"));
  const boot = async () => {
    app = spawn(process.execPath, [import.meta.filename, "--serve", dir], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, JECH_PORT: String(port) } });
    await new Promise<void>((ok, no) => { app.stdout!.on("data", (d) => { if (String(d).includes("is open")) ok(); }); app.once("exit", () => no(new Error("the app did not start"))); });
  };
  await boot();
  const key = readFileSync(join(dir, "home", "private", "key"), "utf8").trim(), headers = { cookie: `jech_key=${key}`, "content-type": "application/json" }, url = `http://localhost:${port}/api/`;
  const post = async (path: string, body: unknown = {}, floor = 1) => { const r = await fetch(`${url}${path}?floor=${floor}`, { method: "POST", headers, body: JSON.stringify(body) }), j: any = await r.json(); if (!r.ok) throw new Error(`${path}: ${j.error}`); return j; };
  const state = async (floor = 1): Promise<any> => { const r = await fetch(`${url}stream?floor=${floor}`, { headers }), rd = r.body!.getReader(), decoder = new TextDecoder(); let text = ""; while (!text.includes("\n\n")) text += decoder.decode((await rd.read()).value, { stream: true }); await rd.cancel(); return JSON.parse(text.split("\n\n")[0]!.slice(6)); };
  const problems: string[] = [], check = (ok: unknown, what: string) => { console.log(`${ok ? "  ok  " : "  LOOK"} ${what}`); if (!ok) problems.push(what); };

  const look = await (await fetch(`${url}folders/look?path=${encodeURIComponent(repo)}`, { headers })).json() as any;
  say(`found: ${look.kind}, tests with "${look.testCommand}", setup "${look.setupCommand}"`);
  await post("floors", { mode: "existing", path: repo, name: "Rehearsal", kind: "webapp", check: "command", testCommand: look.testCommand, setupCommand: look.setupCommand, model: process.env.JECH_MODEL ?? "sonnet" });
  await post("mission", { ...MISSION, startAt: Date.now() + 5000 });
  const working = () => execFileSync("bash", ["-c", `pgrep -af "claude.*${dir}" || true`], { encoding: "utf8" }).split("\n").filter((l) => l && !l.includes("pgrep"));
  let orphans = 0, seen = 0, killed = false, limited = false, last: any;
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    last = await state();
    for (const e of last.events) if (e.id > seen) { seen = e.id; if (!["said", "reading", "writing", "running", "thinking"].includes(e.type)) say(`${e.actor.padEnd(9)} ${e.type.padEnd(13)} ${e.text.replace(/\s+/g, " ").slice(0, 260)}`); }
    const building = last.tasks.some((t: any) => t.status === "building"), done = last.tasks.filter((t: any) => t.status === "done").length;
    if (!killed && building && last.agents.some((a: any) => a.activity === "writing" || a.activity === "running")) {
      killed = true; say("--- killing the app without warning");
      const gone = new Promise((r) => app.once("exit", r)); app!.kill("SIGKILL"); await gone;
      await new Promise((r) => setTimeout(r, 4000)); orphans = working().length; await boot(); say("--- the app is open again");
    } else if (killed && !limited && (done || Date.now() - began > 6 * 60_000) && last.agents.some((a: any) => a.activity !== "idle")) { limited = true; say(`--- pretending the plan is used up for ${WAIT_S} seconds`); writeFileSync(join(dir, "limit"), ""); }
    if (last.lastMission && (!last.mission || last.mission.status === "awaiting_merge")) break;
    if (Date.now() - began > 45 * 60_000) { say("--- taking too long, stopping"); break; }
  }
  const m = last.lastMission, card = last.approvals.find((a: any) => a.kind === "merge"), lobby = await state(0), folders = readdirSync(join(dir, "home", "work"));
  console.log(`\nReport: ${m.report}\nTasks: ${card ? JSON.stringify(card.payload.milestones) : "nothing to merge"}\nSkipped: ${JSON.stringify(card?.payload.skipped)}\nPictures: ${card?.payload.pictures?.length ?? 0}\nChanged:\n${card?.payload.stat ?? ""}`);
  check(killed && limited, "the app was killed once and the plan ran out once");
  check(!orphans, `nobody kept working without the app (${orphans})`);
  check(main() === before, "main did not move");
  check(["awaiting_merge", "complete", "stopped"].includes(m.status) && m.report, "the mission ended by itself with a report");
  check(m.waited_ms > (WAIT_S - 30) * 1000, `waiting did not cost the mission time (${Math.round(m.waited_ms / 1000)}s given back)`);
  check(last.events.some((e: any) => /Restarted\. Picking up|Restarted/.test(e.text)), "it picked up after the restart");
  check(last.events.filter((e: any) => e.type === "usage").length >= 2, "it said when the plan ran out and when it went on");
  check(lobby.digest?.floors.length === 1, "the morning summary is ready in the lobby");
  check(!folders.some((f) => /task-|goal-/.test(f)), `no work folders were left behind (${folders.join(", ")})`);
  if (card) {
    const merged = await post(`approvals/${card.id}`, { ok: true });
    check(!merged.note && main() !== before, "it merges");
    execFileSync("bash", ["-c", look.testCommand], { cwd: repo, stdio: "ignore" });
    check(true, "the tests pass on main");
  }
  if (process.env.KEEP) { writeFileSync(join(dir, "state.json"), JSON.stringify(last, null, 1)); console.log(`Kept in ${dir}`); }
  const closed = new Promise((r) => app!.once("exit", r)); app!.kill("SIGTERM"); await closed;
  check(!working().length, "nobody is still working after closing");
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
  console.log(problems.length ? `\n${problems.length} to look at` : "\nThe rehearsal went well.");
  process.exit(problems.length ? 1 : 0);
}
