import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { post, type Advice, type OpenState, type StaffView } from "../api.ts";
import type { Runs } from "../../../server/core/types.ts";
import { isScout, nowDoing } from "../floor/doing.ts";
import { Portrait } from "../game/Portrait.tsx";
import { dress } from "../game/Wardrobe.tsx";
import { XpBar } from "../game/XpBar.tsx";
import { ago, names } from "../project/words.ts";
import { useAction } from "../ui/useAction.tsx";
import { Findings } from "./Advice.tsx";
import { Full, When } from "./Hire.tsx";
import { go } from "../place.ts";
import { accessWords, coreTeam, crewOf, hiredOne, isFull, link, record, triggerWords, worksHere, type Someone } from "./who.ts";

const coreJobs: Record<string, (name: string) => string> = {
  manager: (name) => `Plans every goal, answers the builders' questions, and decides who gets which task. ${name} can read the project but not change it.`,
  builder: () => "Takes any task that is not given to a specialist. Works in a separate folder, and every change is checked and reviewed.",
  reviewer: (name) => `Checks every change before it counts, and sends it back if something is wrong. ${name} can read the project but not change it.`,
};

export function PersonPage({ s, name, say }: { s: OpenState; name: string; say: (text: string) => void }) {
  const core = coreTeam(s).find((p) => p.name === name), e = s.staff.find((x) => x.name === name);
  if (core) return <Page p={core} s={s}><section className="frame"><h2>What {name} does</h2><p>{coreJobs[core.role]!(name)}</p><p className="tm-soft">{name} is part of the core team that every floor has, so this job cannot be changed.</p></section><Learned s={s} name={name} /></Page>;
  if (!e) return <section className="frame tm-top"><a className="tm-back" href={link(s).team}>Back to the team</a><h2 tabIndex={-1}>{name} does not work here</h2><p>They may have left. Their past work is still in the history, under their name.</p></section>;
  return e.kind === "contract" ? <Contractor s={s} e={e} say={say} /> : <Employee s={s} e={e} say={say} />;
}

/** The core team shares what it learned: everyone reads the floor's handbook before every task. */
function Learned({ s, name }: { s: OpenState; name: string }) {
  const kept = s.lessons.filter((l) => l.kind === "lesson" && l.status === "kept"), ideas = s.lessons.filter((l) => l.status === "suggested").length, to = link(s).reports("lessons");
  return (
    <section className="frame"><h2>What {name} has learned</h2>
      {kept.length ? <><p>{name} reads this floor's handbook before every task, like the rest of the team:</p><ul className="rp-kept">{kept.map((l) => <li key={l.id}>{l.text}</li>)}</ul></> : <p>Nothing yet. After a goal where something went wrong, {s.floor.crew.manager} suggests what to remember, and you decide what counts.</p>}
      <p><a href={to}>{ideas ? `Decide about ${ideas === 1 ? "one suggestion" : `${ideas} suggestions`}` : "Open the handbook"}</a></p>
      <p className="tm-soft">The level is for fun. It shows how much merged work {name} was part of, and does not make anyone better at the job.</p></section>
  );
}

function Page({ p, s, side, children }: { p: Someone; s: OpenState; side?: ReactNode; children: ReactNode }) {
  const e = p.staff, task = s.tasks.find((t) => t.id === p.now?.taskId);
  const kind = !e ? "Core team" : e.kind === "full" ? "Full-time" : isScout(e) ? "Investigator" : "Contractor";
  return (
    <div className="tm-person">
      <section className="frame tm-id" aria-label={p.name}>
        <a className="tm-back" href={link(s).team}>Back to the team</a>
        <Portrait name={p.name} full />
        <h2 tabIndex={-1}>{p.name}</h2>
        <p>{p.title}</p>
        <span className="tm-signs"><i>{kind}</i>{e && <i className={`is-${e.access}`}>{accessWords[e.access].name}: {accessWords[e.access].short.toLowerCase()}</i>}</span>
        {!(e && isScout(e)) && <div className="tm-level"><span className="lv">Lv {p.level}</span><XpBar level={p} label={`${p.name}'s XP`} /><small>{record[p.role](p.count)}</small></div>}
        <p className={`tm-now ${p.now?.activity ?? "away"}`}>{status(s, p, task?.title)}</p>
        {p.now && <button className="quiet" onClick={() => dress(s.floor.id, p.name)}>Change how {p.name} looks</button>}
        {side}
      </section>
      <div className="tm-main">{children}</div>
    </div>
  );
}
const isOpen = (s: OpenState, floor: number) => s.building.some((f) => f.id === floor);
/** What someone is doing, also when they are not on the floor. */
export function status(s: OpenState, p: Someone, task?: string): string {
  const e = p.staff;
  if (p.now) return p.now.activity === "idle" && !p.now.detail ? "Free. Uses none of your Claude plan now" : nowDoing(p.now, task ? { title: task } : undefined);
  if (e?.status === "resting") return "Resting. Gets no work";
  if (e?.status === "left") return `Left ${ago(e.left_at ?? e.created_at)}`;
  const others = e ? s.floors.filter((f) => e.floors.includes(f.id)).map((f) => (isOpen(s, f.id) ? f.name : `${f.name}, which is closed`)) : [];
  return others.length ? `Works on ${names(others)}` : "Not on any floor";
}

function Employee({ s, e, say }: { s: OpenState; e: StaffView; say: (text: string) => void }) {
  const here = worksHere(s, e), resting = e.status === "resting";
  return (
    <Page p={hiredOne(s, e)} s={s} side={<Staying s={s} e={e} say={say} />}>
      <NextStep s={s} e={e} />
      {e.access === "adviser" && here && !resting && <Ask s={s} e={e} />}
      {e.access === "adviser" && <section className="frame"><h2>When {e.name} is called</h2><Runs s={s} e={e} /></section>}
      <Job key={`${e.title}${e.brief}`} s={s} e={e} />
      <Notes key={s.floor.id} s={s} e={e} />
      <Floors s={s} e={e} />
    </Page>
  );
}

/** Says what happens now, so nobody is left wondering after hiring someone. */
function NextStep({ s, e }: { s: OpenState; e: StaffView }) {
  if (e.count > 0 || s.advice.some((a) => a.employee_id === e.id)) return null;
  if (e.status === "resting" || !worksHere(s, e)) return null;
  return (
    <section className="frame tm-next">
      <h2>What happens next</h2>
      <p>{e.access === "maker" ? `Nothing to set up. When you give the floor a goal, ${crewOf(s).manager} can give ${e.name} the tasks that fit. The plan shows who gets what before anything starts.`
        : e.runs === "milestone" ? `Nothing to set up. ${e.name} looks at the project after every finished goal, and you see the advice before you merge. You can also ask something now.`
        : e.runs === "finish" ? `Nothing to set up. ${e.name} looks over the project just before a mission ends. You can also ask for advice now.`
        : `Nothing to set up. ${crewOf(s).manager} asks ${e.name} when a plan needs it. You can also ask something now.`}</p>
      {e.preset === "alignment" && !s.floor.brief && <p><b>One thing helps a lot:</b> {e.name} compares the project with its brief, and there is none yet. <a href={link(s).brief}>Write the brief</a></p>}
      <p><a href={link(s).home}>See {e.name} on the floor</a>{!isFull(s) && <> or <a href={link(s).hire()}>hire someone else</a></>}</p>
    </section>
  );
}

const askFor: Record<string, string> = {
  alignment: "What did we plan that is still missing?", quality: "Which part of the code would you tidy up first?", security: "Can someone misuse the form on the first page?",
  experience: "Would someone new know what to do on the first page?",
};
function Ask({ s, e }: { s: OpenState; e: StaffView }) {
  const [question, setQuestion] = useState("");
  const { busy, run, problem } = useAction();
  const answers = s.advice.filter((a) => a.employee_id === e.id), waiting = answers.some((a) => a.status === "running" && a.trigger === "owner");
  const submit = async (ev: FormEvent) => { ev.preventDefault(); if (await run(() => post(`staff/${e.id}/ask`, { question }, s.floor.id))) setQuestion(""); };
  return (
    <section className="frame tm-ask">
      <h2>Ask {e.name}</h2>
      <form onSubmit={submit}>
        <label>Your question<textarea rows={2} maxLength={2000} value={question} onChange={(ev) => setQuestion(ev.target.value)} placeholder={askFor[e.preset ?? ""] ?? "What should we look at first?"} /><small>{e.name} looks at what is merged into {s.floor.main_branch}. Leave it empty for a general look.</small></label>
        {problem}
        <div className="buttons"><button className="main" disabled={busy || waiting}>{question.trim() ? "Ask" : "Ask for a general look"}</button><small>Uses some of your Claude plan.</small></div>
      </form>
      <h3>Latest advice</h3>
      {answers.length === 0 && <p className="empty">None yet. Answers appear here in a minute or two.</p>}
      <ol className="tm-answers">{answers.map((a) => <Answer key={a.id} a={a} s={s} e={e} />)}</ol>
    </section>
  );
}
function Answer({ a, s, e }: { a: Advice; s: OpenState; e: StaffView }) {
  const [all, setAll] = useState(false), task = s.tasks.find((t) => t.id === a.task_id)?.title;
  const about = a.trigger === "owner" ? (a.question ? `You asked: ${a.question}` : "You asked for a general look") : a.trigger === "manager" ? `${crewOf(s).manager} asked: ${a.question}` : a.trigger === "task" && task ? `While checking "${task}"` : triggerWords[a.trigger];
  const active = s.agents.find((x) => x.name === e.name)?.activity !== "idle";
  return (
    <li className={`is-${a.status}`}>
      <p className="tm-soft">{about} <time>{ago(a.created_at)}</time></p>
      {a.status === "running" ? <p className="tm-hint" role="status">{active ? `${e.name} is reading the project now.` : `Waiting for a turn. Advisers work one at a time.`}</p>
        : <><p>{a.summary}</p>{a.findings.length > 0 && (all || a.findings.length < 3 ? <Findings list={a.findings} /> : <button className="quiet" onClick={() => setAll(true)}>Show {a.findings.length} points</button>)}</>}
    </li>
  );
}

function Runs({ s, e }: { s: OpenState; e: StaffView }) {
  const [runs, setRuns] = useState<Runs>(e.runs);
  const { run, problem } = useAction();
  useEffect(() => setRuns(e.runs), [e.runs]);
  return <><When manager={crewOf(s).manager} runs={runs} set={async (r) => { setRuns(r); if (!(await run(() => post(`staff/${e.id}`, { runs: r }, s.floor.id)))) setRuns(e.runs); }} />{problem}</>;
}

function Job({ s, e }: { s: OpenState; e: StaffView }) {
  const [edit, setEdit] = useState(false), [title, setTitle] = useState(e.title), [brief, setBrief] = useState(e.brief);
  const { busy, run, problem } = useAction();
  const submit = async (ev: FormEvent) => { ev.preventDefault(); if (await run(() => post(`staff/${e.id}`, { title, brief }, s.floor.id))) setEdit(false); };
  return (
    <section className="frame">
      <h2>Job description</h2>
      {!edit ? <><p className="tm-text">{e.brief}</p><div className="buttons"><button onClick={() => setEdit(true)}>Edit</button></div></>
        : <form onSubmit={submit}>
          <label>Job title<input required minLength={3} maxLength={60} value={title} onChange={(ev) => setTitle(ev.target.value)} /></label>
          <label>What to focus on, and what to leave alone<textarea required autoFocus minLength={20} maxLength={3000} rows={7} value={brief} onChange={(ev) => setBrief(ev.target.value)} /></label>
          {problem}
          <div className="buttons"><button className="main" disabled={busy}>Save</button><button type="button" className="quiet" onClick={() => { setEdit(false); setTitle(e.title); setBrief(e.brief); }}>Cancel</button><small>Counts from their next piece of work.</small></div>
        </form>}
      <p className="tm-soft">{accessWords[e.access].name}: {accessWords[e.access].long} This was fixed when {e.name} was hired.</p>
    </section>
  );
}

function Notes({ s, e }: { s: OpenState; e: StaffView }) {
  const [text, setText] = useState<string | null>(null), [from, setFrom] = useState("");
  const { busy, run, problem } = useAction();
  const save = async () => { if (await run(() => post(`staff/${e.id}/notes`, { text }, s.floor.id))) setText(null); };
  if (!worksHere(s, e) && !e.notes) return null;
  return (
    <section className="frame">
      <h2>Notes about {s.floor.name}</h2>
      <p className="tm-soft">What {e.name} has learned about this project. {e.name} reads these notes before every job here, so correct what is wrong and add what they should know.</p>
      {text === null ? <>
        {e.notes ? <p className="tm-text tm-paper">{e.notes}</p> : <p className="empty">Nothing yet. {e.name} adds a line after learning something useful.</p>}
        <div className="buttons"><button onClick={() => { setText(e.notes); setFrom(e.notes); }}>{e.notes ? "Edit notes" : "Add a note"}</button></div>
      </> : <>
        <label>Notes<textarea autoFocus rows={7} maxLength={4000} value={text} onChange={(ev) => setText(ev.target.value)} placeholder="- The shop opens on Tuesdays only" /></label>
        {e.notes !== from && <p className="warn" role="status">{e.name} added something while you were writing. Saving replaces it. <button className="quiet" onClick={() => { setText(`${text.trimEnd()}\n${e.notes.split("\n").filter((l) => !text.includes(l)).join("\n")}`.trim()); setFrom(e.notes); }}>Add it to mine</button></p>}
        {problem}
        <div className="buttons"><button className="main" disabled={busy} onClick={save}>Save notes</button><button className="quiet" onClick={() => setText(null)}>Cancel</button></div>
      </>}
    </section>
  );
}

function Floors({ s, e }: { s: OpenState; e: StaffView }) {
  const { run, problem } = useAction();
  return (
    <section className="frame">
      <h2>Floors {e.name} works on</h2>
      <p className="tm-soft">Each floor is one project. {e.name} can work on several, with separate notes for each.</p>
      <ul className="tm-floors">{s.floors.map((f) => {
        const on = e.floors.includes(f.id);
        return <li key={f.id}><label><input type="checkbox" checked={on} disabled={e.working} onChange={() => run(() => post(`staff/${e.id}/floor`, { floorId: f.id, on: !on }, s.floor.id))} /><span>{f.name}{f.id === s.floor.id ? <small> (this floor)</small> : !isOpen(s, f.id) && <small> (closed)</small>}</span></label></li>;
      })}</ul>
      {e.working && <p className="tm-soft">{e.name} is working right now. You can change this when they are done.</p>}
      {s.floors.length === 1 && <p className="tm-soft">Your other projects will show here once you open them.</p>}
      {problem}
    </section>
  );
}

function Staying({ s, e, say }: { s: OpenState; e: StaffView; say: (text: string) => void }) {
  const [sure, setSure] = useState(false);
  const { busy, run, problem } = useAction();
  const resting = e.status === "resting";
  const letGo = async () => { if (await run(() => post(`staff/${e.id}/leave`, {}, s.floor.id))) { say(`${e.name} has left the company. Past work stays in the history.`); go(link(s).team); } };
  return (
    <div className="tm-stay">
      {sure ? <>
        <p><b>Let {e.name} go?</b> Past work and the log keep the name {e.name}, so nobody else can use it. {e.name}'s notes and level go too. This cannot be undone.</p>
        {!resting && <p className="tm-soft">For a break instead, let {e.name} rest.</p>}
        <div className="buttons"><button className="danger" disabled={busy} onClick={letGo}>Let {e.name} go</button><button autoFocus onClick={() => setSure(false)}>Keep {e.name}</button></div>
      </> : <>
        <div className="buttons">
          <button disabled={busy} onClick={() => run(() => post(`staff/${e.id}/rest`, { resting: !resting }, s.floor.id))}>{resting ? `Bring ${e.name} back` : `Let ${e.name} rest`}</button>
          <button className="quiet" onClick={() => setSure(true)}>Let go</button>
        </div>
        <small>{resting ? `${e.name} is still employed, but gets no work and is not on the floor.` : "Resting means no work until you bring them back. They stay employed."}</small>
      </>}
      {problem}
    </div>
  );
}

function Contractor({ s, e, say }: { s: OpenState; e: StaffView; say: (text: string) => void }) {
  const gone = e.status === "left", { manager } = crewOf(s);
  if (isScout(e)) return <Investigator s={s} e={e} say={say} />;
  return (
    <Page p={hiredOne(s, e)} s={s}>
      <section className="frame tm-next">
        <h2>{gone ? "Contract over" : "Here on a contract"}</h2>
        <p>{gone ? `${e.name} left when the tasks were done. If you liked the work, you can offer a full-time job.` : `${e.name} works on the tasks in this goal and leaves when they are done. To have ${e.name} here for later goals too, offer a full-time job.`}</p>
        <Offer s={s} e={e} say={say} />
      </section>
      <section className="frame"><h2>Why {manager} asked for {e.name}</h2><p>{e.why || "No reason was given."}</p></section>
      <section className="frame"><h2>Job description</h2><p className="tm-text">{e.brief}</p></section>
    </Page>
  );
}
/** Someone who came to answer one question. */
function Investigator({ s, e, say }: { s: OpenState; e: StaffView; say: (text: string) => void }) {
  const answer = s.advice.find((a) => a.employee_id === e.id), gone = e.status === "left";
  return (
    <Page p={hiredOne(s, e)} s={s}>
      <section className="frame">
        <h2>The question</h2>
        <p className="tm-text">{answer?.question || e.why}</p>
        <h2>The answer</h2>
        {!answer || answer.status === "running" ? <p className="tm-hint" role="status">{gone ? "This answer is too old to show here. It is still in the log." : `${e.name} is reading the project now.`}</p> : <><p>{answer.summary}</p>{answer.findings.length > 0 && <Findings list={answer.findings} />}</>}
      </section>
      <section className="frame">
        <h2>Investigators</h2>
        <p className="tm-soft">They are sent to look into one question, so the person who asked can keep going. They can only read, and leave as soon as they have answered.{gone && " If you want this kind of advice more often, offer a full-time job as an adviser."}</p>
        {gone && <Offer s={s} e={e} say={say} />}
      </section>
    </Page>
  );
}
/** Someone employed on another floor can work on this one too. */
export function JoinHere({ s, e }: { s: OpenState; e: StaffView }) {
  const { busy, run, problem } = useAction();
  return <div className="tm-offerjob"><button disabled={busy} onClick={() => run(() => post(`staff/${e.id}/floor`, { floorId: s.floor.id, on: true }, s.floor.id))}>Add to this floor</button>{problem}</div>;
}
/** A contractor can stay for good, during the contract or after it. */
export function Offer({ s, e, say }: { s: OpenState; e: StaffView; say: (text: string) => void }) {
  const { busy, run, problem } = useAction(), full = isFull(s);
  const offer = async () => { if (await run(() => post(`staff/${e.id}/keep`, {}, s.floor.id))) { say(`${e.name} now works here full-time.`); go(link(s).who(e.name)); } };
  return <div className="tm-offerjob">{full ? <Full s={s} /> : <button className="main" disabled={busy} onClick={offer}>Offer a full-time job</button>}{problem}</div>;
}
