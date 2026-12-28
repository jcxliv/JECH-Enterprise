import { useState, type FormEvent } from "react";
import { post, type Mission, type Mode, type OpenState, type QueuedRow } from "../api.ts";
import { Emblem, Icon } from "../game/Art.tsx";
import { jobsOf } from "../building/kind.tsx";
import { settingsAt } from "../place.ts";
import { visit } from "../project/ProjectRoom.tsx";
import { TEXTS } from "../project/Read.tsx";
import { atTime, count, firstLine } from "../project/words.ts";
import { valueOf } from "../settings/value.ts";
import { crewOf, link } from "../team/who.ts";
import { useAction } from "../ui/useAction.tsx";
import { forget, useDraft } from "../ui/useDraft.ts";
import { modes } from "./modes.ts";
import { Bedtime, moment, StartField, timeProblem } from "./Tonight.tsx";

const goalStatus: Record<string, string> = {
  planning: "Planning", awaiting_plan: "Plan needs your approval", running: "Team at work", awaiting_merge: "Finished, needs your approval",
  banked: "Finished, waiting to merge", complete: "Merged", stopped: "Stopped",
};
export const isActive = (s: OpenState) => !!s.mission || (!!s.goal && !["complete", "stopped", "banked"].includes(s.goal.status));

const planned = (q: QueuedRow) => (q.start_at ?? 0) > Date.now();
/** Why nobody can be left alone with this project yet, or nothing. */
export function noAutopilot({ floor: f }: OpenState): string {
  if (f.checks === "review") return "Not here: there are no tests on this floor, so nobody would notice a mistake while you are away.";
  return f.checks === "tests" && !f.test_command ? "Not yet: this project has no tests. Merge a first goal that sets them up, and Autopilot is ready." : "";
}

export function GoalPanel({ s }: { s: OpenState }) {
  // Work planned for tonight does not keep the floor from doing something now.
  if (!isActive(s) && s.queue.every(planned)) return <><NewWork s={s} busy={false} />{s.queue.length > 0 && <Line s={s} idle />}</>;
  return (
    <>
      {s.mission ? <MissionPanel s={s} m={s.mission} /> : isActive(s) && s.goal && (
        <section className="goal">
          <div><h2>{s.goal.status === "running" && s.approvals.some((a) => a.kind === "more") ? "Needs your answer to go on" : goalStatus[s.goal.status]}{s.floor.paused ? " (paused)" : ""}</h2><p>{s.goal.text}</p></div>
          <Stop s={s} label="Stop goal" ask="Stop and discard unfinished tasks?" />
        </section>
      )}
      <Line s={s} />
    </>
  );
}

function Stop({ s, label, ask }: { s: OpenState; label: string; ask: string }) {
  const [sure, setSure] = useState(false);
  const { busy, run, problem } = useAction();
  return <>
    {sure ? <span className="confirm">{ask} <button className="danger" disabled={busy} onClick={async () => { if (await run(() => post("goal/stop", {}, s.floor.id))) setSure(false); }}>{busy ? "Stopping…" : label}</button><button onClick={() => setSure(false)}>Keep going</button></span>
      : <button className="quiet" onClick={() => setSure(true)}>{label}</button>}
    {problem}
  </>;
}

/** Work that waits for this floor, and room to add more while the team is busy. */
function Line({ s, idle }: { s: OpenState; /** Nothing goes on now, and everything in line has its time. */ idle?: boolean }) {
  const [adding, setAdding] = useDraft(`adding:${s.floor.id}`, false), [added, setAdded] = useState(false);
  const n = s.queue.length;
  return (
    <section className={`goal mi-line${n || adding ? "" : " is-empty"}`} aria-label="Waiting in line">
      <header>
        <div><h2>{idle ? "Planned for later" : "Next in line"} {n > 0 && <b>{n}</b>}</h2><p>{s.floor.paused ? "The floor is paused. Nothing new starts until you resume it." : idle ? "It starts by itself at its time. Until then the team can do something else." : n ? "Each one starts by itself when the work before it is done." : "The team is busy, but you can already give them what comes next."}</p></div>
        {!adding && !idle && <button onClick={() => { setAdding(true); setAdded(false); }}>Add something</button>}
      </header>
      {n > 0 && <ol className="mi-queue">{s.queue.map((q) => <Queued key={q.id} s={s} q={q} />)}</ol>}
      {added && !adding && <p className="mi-added" role="status"><Icon kind="done" color="#7fe0a8" /> Added to the line. You can go on with something else.</p>}
      {adding && <NewWork s={s} busy close={(ok) => { setAdding(false); setAdded(ok); }} />}
    </section>
  );
}
function Queued({ s, q }: { s: OpenState; q: QueuedRow }) {
  const [sure, setSure] = useState(false), { busy, run, problem } = useAction();
  const later = planned(q), facts = [q.kind === "goal" ? "Goal" : "Mission", modes.find((m) => m.id === q.mode)!.name, ...(q.kind === "mission" ? [`up to ${count(q.max_hours, "hour")}`, `up to ${count(q.max_tasks, "task")}`] : [])];
  return (
    <li className={later ? "is-later" : ""}>
      <div>{later && <span className="when"><Emblem id="moon" zoom={1.5} /> Starts {atTime(q.start_at!)}</span>}<b title={q.text}>{firstLine(q.text, 160)}</b>{q.finish && <p>Finished when: {q.finish}</p>}<small>{facts.join(", ")}</small></div>
      {sure ? <span className="confirm">Take it out? <button className="danger" autoFocus disabled={busy} onClick={() => run(() => post(`queue/${q.id}/remove`, {}, s.floor.id))}>Take it out</button><button onClick={() => setSure(false)}>Keep it</button></span>
        : <button className="quiet" aria-label={`Take out of the line: ${firstLine(q.text, 60)}`} onClick={() => setSure(true)}>Take out</button>}
      {problem}
    </li>
  );
}

/** The form for new work. With `busy`, what is entered waits in line. */
function NewWork({ s, busy: later, close }: { s: OpenState; busy: boolean; close?: (added: boolean) => void }) {
  const id = s.floor.id, key = (part: string) => `new:${id}:${part}`, { manager, reviewer } = crewOf(s);
  const [kind, setKind] = useDraft<"goal" | "mission">(key("kind"), "goal");
  const [text, setText] = useDraft(key("text"), "");
  const [finish, setFinish] = useDraft(key("finish"), "");
  // Until the owner touches one of these, it follows the settings.
  const [picked, setPicked] = useDraft<{ mode?: Mode; hours?: string; tasks?: string; contractors?: string; at?: string | null }>(key("picked"), {});
  const { busy, run, problem } = useAction(), [told, setTold] = useState("");
  const mission = kind === "mission", start = (k: string) => String(valueOf(s, k));
  const alone = noAutopilot(s), wanted = picked.mode ?? valueOf<string>(s, "goals.mode") as Mode, mode = wanted === "autopilot" && alone ? "milestone" : wanted, at = mission ? picked.at ?? null : null, wrong = timeProblem(at), hours = picked.hours ?? start("missions.hours"), tasks = picked.tasks ?? start("missions.tasks"), contractors = picked.contractors ?? start("missions.contractors");
  const pick = (change: typeof picked) => setPicked({ ...picked, ...change });
  const pickKind = (k: typeof kind) => { setKind(k); if (k === "goal" && mode === "autopilot") pick({ mode: "milestone" }); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(() => mission ? post("mission", { text, finish, mode, maxHours: Number(hours), maxTasks: Number(tasks), maxContractors: mode === "autopilot" ? Number(contractors) : 0, startAt: moment(at) }, id) : post("goal", { text, mode }, id));
    if (ok) { setTold(at && !later ? `Planned. The mission starts ${atTime(moment(at)!)}.` : ""); setText(""); setFinish(""); setPicked({}); forget(key("text"), key("finish"), key("picked")); close?.(true); }
  };
  const last = s.lastMission && s.lastMission.ended_at && (!s.goal || s.goal.mission_id === s.lastMission.id) ? s.lastMission : null;
  // Advice from the very end of a mission has no merge card to appear on.
  const final = last && last.mode !== "autopilot" ? s.advice.filter((a) => a.mission_id === last.id && a.trigger === "finish" && a.status === "done") : [];
  const texts = TEXTS[s.floor.kind], see = (change?: number) => <a href={link(s).project} onClick={() => visit(id, texts ? { view: "read" } : { view: "changes", change })}>{texts?.read ?? "See what changed"}</a>;
  return (
    <form className={later ? "mi-form" : "goal new"} onSubmit={submit}>
      {told && <p className="mi-added" role="status"><Emblem id="moon" /> {told}</p>}
      {!later && (last ? <p className="mi-last"><b>Last mission: {last.status === "complete" ? "finished" : "stopped"}.</b> {last.report} {last.status === "complete" && see()}{final.map((a) => { const who = s.staff.find((e) => e.id === a.employee_id); return who && <span key={a.id} className="mi-final"><b>{who.name}, {who.title}, looked it over at the end:</b> {a.summary} <a href={link(s).who(who.name)}>Read the advice</a></span>; })}</p>
        : s.goal && <p className="mi-last">{s.goal.status === "complete" && s.goal.merge_sha === "" ? <><b>Last goal: finished.</b> Nothing had to change, so there was nothing to merge. {lastWords(s)}</> : <><b>Last goal: {goalStatus[s.goal.status]!.toLowerCase()}.</b> {s.goal.status === "complete" && !s.goal.undone && see(s.goal.id)}</>}</p>)}
      <fieldset className="mi-kind"><legend>{later ? "What should come next?" : "What's next for this floor?"}</legend>
        <label><input type="radio" name="kind" checked={!mission} onChange={() => pickKind("goal")} /><span><b>One goal</b><small>A single feature or fix</small></span></label>
        <label><input type="radio" name="kind" checked={mission} onChange={() => pickKind("mission")} /><span><b>A mission</b><small>Something bigger, built milestone by milestone</small></span></label>
      </fieldset>
      <label>{mission ? "Mission" : jobsOf(s.floor.kind).goal ? "Question or goal" : "Goal"}
        <textarea rows={3} required autoFocus={later} value={text} onChange={(e) => setText(e.target.value)} placeholder={mission ? jobsOf(s.floor.kind).mission ?? "Turn this into a notes app I would use every day: tags, search, and saving between visits." : jobsOf(s.floor.kind).goal ?? "Add a search box to the notes list. It should filter as I type and ignore upper and lower case."} />
      </label>
      {mission && <label>Finished when
        <textarea rows={2} required value={finish} onChange={(e) => setFinish(e.target.value)} placeholder={jobsOf(s.floor.kind).finish ?? "I can tag, search and reload without losing notes, and each has tests."} />
        <small>Make it something that can be checked. {reviewer} checks it before the team may stop.</small>
      </label>}
      <fieldset className="mi-modes"><legend>How much should the team ask you?</legend>
        {modes.filter((m) => mission || m.id !== "autopilot").map((m) => { const no = m.id === "autopilot" ? alone : ""; return <label key={m.id} className={no ? "is-off" : ""}><input type="radio" name="mode" disabled={!!no} checked={mode === m.id} onChange={() => pick({ mode: m.id })} /><span><b>{m.name}</b><small>{no || m.says}</small></span></label>; })}
      </fieldset>
      {mission && alone && s.floor.checks !== "sources" && <p className="mi-why"><a href={settingsAt(id)}>Change how work gets checked here</a></p>}
      {mission && <StartField name={`start-${later}`} at={at} set={(x) => pick({ at: x })} now={later ? "When it is their turn" : "Now"} says={later ? "After the work before it" : "As soon as you send it"} />}
      {mission && <div className="mi-limits">
        <label>Stop after (hours)<input type="number" min="0.5" max="48" step="0.5" required value={hours} onChange={(e) => pick({ hours: e.target.value })} /></label>
        <label>Most tasks<input type="number" min="1" max="60" required value={tasks} onChange={(e) => pick({ tasks: e.target.value })} /></label>
        {mode === "autopilot" && <label className="wide">Contractors {manager} may bring in without asking<input type="number" min="0" max="10" step="1" required value={contractors} onChange={(e) => pick({ contractors: e.target.value })} /></label>}
        <small>{mode === "autopilot" ? "A contractor is a temporary specialist for a skill nobody here has. With 0, the team works with the people who are here." : contractorWords(s, manager)}</small>
        <small>Every task uses some of your Claude plan. <a href={settingsAt(id, "missions.hours")}>Change what is filled in here</a></small>
      </div>}
      {mission && (mode === "autopilot" || at) && <Bedtime autopilot={mode === "autopilot"} later={!!at} />}
      {problem}
      <div className="buttons">
        <button className="main" disabled={busy || !text.trim() || (mission && !finish.trim()) || !!wrong || !!s.problem}>{busy ? (later ? "Adding…" : at ? "Planning…" : "Starting…") : at && !wrong ? `Plan it for ${atTime(moment(at)!).replace(/^at /, "")}` : later ? "Add to the line" : mission ? "Start mission" : `Give to ${manager}`}</button>
        {close && <button type="button" className="quiet" onClick={() => close(false)}>Not now</button>}
      </div>
    </form>
  );
}
/** What the team found when nothing had to change. */
const lastWords = (s: OpenState) => s.tasks.filter((t) => t.status === "done").map((t) => t.summary).join(" ");
function contractorWords(s: OpenState, manager: string): string {
  const policy = valueOf<string>(s, "contractors.policy");
  if (policy === "off") return "Your settings do not allow contractors, so the team works with the people who are here.";
  return policy === "auto" ? `${manager} may bring in a contractor, a temporary specialist, without a separate request. You still see them in every plan.` : `If ${manager} wants to bring in a contractor, a temporary specialist, you will be asked each time.`;
}

function MissionPanel({ s, m }: { s: OpenState; m: Mission }) {
  const used = m.milestones.reduce((n, g) => n + (g.status === "planning" || g.status === "awaiting_plan" ? 0 : g.total), 0);
  const hours = (Date.now() - m.created_at - m.waited_ms) / 3_600_000;
  const brought = s.staff.filter((e) => e.goal_id !== null && e.access === "maker" && m.milestones.some((g) => g.id === e.goal_id)).length;
  const modeName = modes.find((x) => x.id === m.mode)!.name;
  const title = m.status === "awaiting_merge" ? "Mission report ready" : m.status === "wrapping" ? "Mission: finishing up" : `Mission on ${modeName}`;
  return (
    <section className="goal mi-panel">
      <div>
        <h2>{title}{s.floor.paused ? " (paused)" : ""}</h2>
        <p>{m.text}</p>
        <p className="mi-finish"><b>Finished when:</b> {m.finish}</p>
      </div>
      {m.status === "awaiting_merge" ? <Stop s={s} label="Close without merging" ask="Close the mission and leave main as it is? The work stays on the jech/work branch." />
        : <Stop s={s} label="Stop mission" ask={m.mode === "autopilot" ? "Stop now? Finished work will be offered for merging." : "Stop and discard unfinished tasks?"} />}
      <ol className="mi-stones">{m.milestones.map((g) => (
        <li key={g.id} className={`is-${g.status}`}><b>{g.text}</b><small>{g.status === "planning" ? "Planning" : `${g.done} of ${g.total} done${g.skipped ? `, ${g.skipped} skipped` : ""}`}{["awaiting_plan", "awaiting_merge"].includes(g.status) ? ", needs you" : ""}</small></li>
      ))}</ol>
      <p className="mi-used">{used} of {m.max_tasks} tasks, {hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : `${hours.toFixed(1)} h`} of {m.max_hours} h{m.mode === "autopilot" && m.max_contractors > 0 && `, ${brought} of ${m.max_contractors} contractor${m.max_contractors === 1 ? "" : "s"}`}</p>
    </section>
  );
}
