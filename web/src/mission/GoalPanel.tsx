import { useState, type FormEvent } from "react";
import { post, type Mission, type Mode, type OpenState } from "../api.ts";
import { visit } from "../project/ProjectRoom.tsx";
import { link } from "../team/who.ts";
import { useAction } from "../ui/useAction.tsx";

const goalStatus: Record<string, string> = {
  planning: "Planning", awaiting_plan: "Plan needs your approval", running: "Team at work", awaiting_merge: "Finished, needs your approval",
  banked: "Finished, waiting to merge", complete: "Merged", stopped: "Stopped",
};
const modes: { id: Mode; name: string; says: string }[] = [
  { id: "supervised", name: "Supervised", says: "You approve the plan, every finished task, and the merge." },
  { id: "milestone", name: "Milestone", says: "You approve each plan and each merge." },
  { id: "autopilot", name: "Autopilot", says: "Nobody waits for you. Work is tested and reviewed, then collected in one report. Main never changes until you approve it." },
];

export function GoalPanel({ s, active }: { s: OpenState; active: boolean }) {
  if (s.mission) return <MissionPanel s={s} m={s.mission} />;
  if (active && s.goal) return (
    <section className="goal">
      <div><h2>{goalStatus[s.goal.status]}{s.floor.paused ? " (paused)" : ""}</h2><p>{s.goal.text}</p></div>
      <Stop label="Stop goal" ask="Stop and discard unfinished tasks?" />
    </section>
  );
  return <NewWork s={s} />;
}

function Stop({ label, ask }: { label: string; ask: string }) {
  const [sure, setSure] = useState(false);
  const { busy, run, problem } = useAction();
  return <>
    {sure ? <span className="confirm">{ask} <button className="danger" disabled={busy} onClick={async () => { if (await run(() => post("goal/stop"))) setSure(false); }}>{busy ? "Stopping…" : label}</button><button onClick={() => setSure(false)}>Keep going</button></span>
      : <button className="quiet" onClick={() => setSure(true)}>{label}</button>}
    {problem}
  </>;
}

function NewWork({ s }: { s: OpenState }) {
  const [kind, setKind] = useState<"goal" | "mission">("goal");
  const [text, setText] = useState("");
  const [finish, setFinish] = useState("");
  const [mode, setMode] = useState<Mode>("milestone");
  const [hours, setHours] = useState("4");
  const [tasks, setTasks] = useState("12");
  const [contractors, setContractors] = useState("0");
  const { busy, run, problem } = useAction();
  const mission = kind === "mission";
  const pickKind = (k: typeof kind) => { setKind(k); if (k === "goal" && mode === "autopilot") setMode("milestone"); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(() => mission ? post("mission", { text, finish, mode, maxHours: Number(hours), maxTasks: Number(tasks), maxContractors: mode === "autopilot" ? Number(contractors) : 0 }) : post("goal", { text, mode }));
    if (ok) { setText(""); setFinish(""); }
  };
  const last = s.lastMission && s.lastMission.ended_at && (!s.goal || s.goal.mission_id === s.lastMission.id) ? s.lastMission : null;
  // Advice from the very end of a mission has no merge card to appear on.
  const final = last && last.mode !== "autopilot" ? s.advice.filter((a) => a.mission_id === last.id && a.trigger === "finish" && a.status === "done") : [];
  const see = (change?: number) => <a href="#project" onClick={() => visit(s.floor.id, { view: "changes", change })}>See what changed</a>;
  return (
    <form className="goal new" onSubmit={submit}>
      {last ? <p className="mi-last"><b>Last mission: {last.status === "complete" ? "finished" : "stopped"}.</b> {last.report} {last.status === "complete" && see()}{final.map((a) => { const who = s.staff.find((e) => e.id === a.employee_id); return who && <span key={a.id} className="mi-final"><b>{who.name}, {who.title}, looked it over at the end:</b> {a.summary} <a href={link.who(who.name)}>Read the advice</a></span>; })}</p>
        : s.goal && <p className="mi-last"><b>Last goal: {goalStatus[s.goal.status]!.toLowerCase()}.</b> {s.goal.status === "complete" && !s.goal.undone && see(s.goal.id)}</p>}
      <fieldset className="mi-kind"><legend>What's next for this floor?</legend>
        <label><input type="radio" name="kind" checked={!mission} onChange={() => pickKind("goal")} /><span><b>One goal</b><small>A single feature or fix</small></span></label>
        <label><input type="radio" name="kind" checked={mission} onChange={() => pickKind("mission")} /><span><b>A mission</b><small>Something bigger, built milestone by milestone</small></span></label>
      </fieldset>
      <label>{mission ? "Mission" : "Goal"}
        <textarea rows={3} required value={text} onChange={(e) => setText(e.target.value)} placeholder={mission ? "Turn this into a notes app I would use every day: tags, search, and saving between visits." : "Add a search box to the notes list. It should filter as I type and ignore upper and lower case."} />
      </label>
      {mission && <label>Finished when
        <textarea rows={2} required value={finish} onChange={(e) => setFinish(e.target.value)} placeholder="I can tag, search and reload without losing notes, and each has tests." />
        <small>Make it something that can be checked. Quinn checks it before the team may stop.</small>
      </label>}
      <fieldset className="mi-modes"><legend>How much should the team ask you?</legend>
        {modes.filter((m) => mission || m.id !== "autopilot").map((m) => <label key={m.id}><input type="radio" name="mode" checked={mode === m.id} onChange={() => setMode(m.id)} /><span><b>{m.name}</b><small>{m.says}</small></span></label>)}
      </fieldset>
      {mission && <div className="mi-limits">
        <label>Stop after (hours)<input type="number" min="0.5" max="48" step="0.5" required value={hours} onChange={(e) => setHours(e.target.value)} /></label>
        <label>Most tasks<input type="number" min="1" max="60" required value={tasks} onChange={(e) => setTasks(e.target.value)} /></label>
        {mode === "autopilot" && <label className="wide">Contractors Morgan may bring in without asking<input type="number" min="0" max="10" step="1" required value={contractors} onChange={(e) => setContractors(e.target.value)} /></label>}
        <small>{mode === "autopilot" ? "A contractor is a temporary specialist for a skill nobody here has. With 0, the team works with the people who are here." : "If Morgan wants to bring in a contractor, a temporary specialist, you will be asked each time."}</small>
        <small>{mode === "autopilot" ? "Keep this computer awake and JECH Enterprise open. Every task uses some of your Claude plan; when it runs out, the team waits for it to reset." : "Every task uses some of your Claude plan."}</small>
      </div>}
      {problem}
      <button className="main" disabled={busy || !text.trim() || (mission && !finish.trim()) || !!s.problem}>{busy ? "Starting…" : mission ? "Start mission" : "Give to Morgan"}</button>
    </form>
  );
}

function MissionPanel({ s, m }: { s: OpenState; m: Mission }) {
  const used = m.milestones.reduce((n, g) => n + (g.status === "planning" || g.status === "awaiting_plan" ? 0 : g.total), 0);
  const hours = (Date.now() - m.created_at) / 3_600_000;
  const brought = s.staff.filter((e) => e.goal_id !== null && m.milestones.some((g) => g.id === e.goal_id)).length;
  const modeName = modes.find((x) => x.id === m.mode)!.name;
  const title = m.status === "awaiting_merge" ? "Mission report ready" : m.status === "wrapping" ? "Mission: finishing up" : `Mission on ${modeName}`;
  return (
    <section className="goal mi-panel">
      <div>
        <h2>{title}{s.floor.paused ? " (paused)" : ""}</h2>
        <p>{m.text}</p>
        <p className="mi-finish"><b>Finished when:</b> {m.finish}</p>
      </div>
      {m.status === "awaiting_merge" ? <Stop label="Close without merging" ask="Close the mission and leave main as it is? The work stays on the jech/work branch." />
        : <Stop label="Stop mission" ask={m.mode === "autopilot" ? "Stop now? Finished work will be offered for merging." : "Stop and discard unfinished tasks?"} />}
      <ol className="mi-stones">{m.milestones.map((g) => (
        <li key={g.id} className={`is-${g.status}`}><b>{g.text}</b><small>{g.status === "planning" ? "Planning" : `${g.done} of ${g.total} done${g.skipped ? `, ${g.skipped} skipped` : ""}`}{["awaiting_plan", "awaiting_merge"].includes(g.status) ? ", needs you" : ""}</small></li>
      ))}</ol>
      <p className="mi-used">{used} of {m.max_tasks} tasks, {hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : `${hours.toFixed(1)} h`} of {m.max_hours} h{m.mode === "autopilot" && m.max_contractors > 0 && `, ${brought} of ${m.max_contractors} contractor${m.max_contractors === 1 ? "" : "s"}`}</p>
    </section>
  );
}
