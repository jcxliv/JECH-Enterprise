import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { getDiff, listen, post, type AgentState, type ApprovalRow, type EventRow, type OpenState, type State, type TaskRow } from "./api.ts";
import { createScene, type SceneData } from "./scene.ts";

/** Runs an action, keeping its busy state and any error next to the button. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await work(); return true; } catch (err) { setError(err instanceof Error ? err.message : String(err)); return false; } finally { setBusy(false); }
  }, []);
  return { busy, run, problem: error ? <p className="error" role="alert">{error}</p> : null };
}

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [up, setUp] = useState(true);
  useEffect(() => listen(setState, setUp), []);
  const waiting = state?.floor ? state.approvals.length : 0;
  useEffect(() => { document.title = waiting ? `(${waiting}) JECH Enterprise` : "JECH Enterprise"; }, [waiting]);
  if (!state) return <p className="loading">{up ? "Opening the building…" : "Can't reach JECH Enterprise. Is it still running in your terminal?"}</p>;
  return (
    <>
      {!up && <p className="banner bad" role="status">Connection lost. Restart JECH Enterprise in your terminal; your work is saved.</p>}
      {!state.sandboxed && <p className="banner">Agents will ask you before every shell command, because <code>socat</code> is missing. Run <code>sudo apt-get install socat</code>, then restart.</p>}
      {state.problem && <p className="banner bad">{state.problem}</p>}
      {state.floor ? <FloorView s={state} /> : <Setup />}
    </>
  );
}

function Setup() {
  const { busy, run, problem } = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)); void run(() => post("floors", f)); };
  return (
    <main className="setup">
      <h1>JECH Enterprise</h1>
      <p>Open your first floor. A floor is one software project with its own team.</p>
      <form onSubmit={submit}>
        <label>Project folder<input name="repo" required placeholder="~/projects/my-app" spellCheck={false} /><small>A git repository with at least one commit.</small></label>
        <label>Test command<input name="testCommand" required placeholder="npm test" spellCheck={false} /><small>Runs without internet. Work only counts when this passes.</small></label>
        <label>Setup command <em>optional</em><input name="setupCommand" placeholder="npm ci" spellCheck={false} /><small>Runs once in each new work folder, with internet.</small></label>
        <label>Floor name <em>optional</em><input name="name" placeholder="Same as the folder" /></label>
        <label>Model<select name="model" defaultValue="sonnet"><option value="haiku">Haiku: lightest on your plan</option><option value="sonnet">Sonnet: balanced</option><option value="opus">Opus: strongest, uses your plan fastest</option></select></label>
        {problem}
        <button className="main" disabled={busy}>{busy ? "Opening…" : "Open the floor"}</button>
      </form>
    </main>
  );
}

const goalStatus: Record<string, string> = { planning: "Planning", awaiting_plan: "Plan needs your approval", running: "Team at work", awaiting_merge: "Finished, needs your approval", complete: "Merged", stopped: "Stopped" };

function FloorView({ s }: { s: OpenState }) {
  const [who, setWho] = useState<string | null>(null);
  const [diff, setDiff] = useState<{ title: string; path: string } | null>(null);
  const { run, problem, busy } = useAction();
  const active = s.goal && !["complete", "stopped"].includes(s.goal.status);
  const until = s.usage.pausedUntil && s.usage.pausedUntil > Date.now() ? new Date(s.usage.pausedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;
  return (
    <div className="building">
      <header>
        <h1>JECH Enterprise</h1>
        <div className="where"><strong>{s.floor.name}</strong><span title={s.floor.repo}>{s.floor.main_branch} branch, {s.floor.model}</span></div>
        <div className="power">{until ? `Plan limit reached. Resumes ${until}` : s.usage.usedPercent !== undefined ? `Plan ${s.usage.usedPercent}% used` : s.usage.status === "unknown" ? "Plan usage: not reported yet" : "Plan usage: within limits"}</div>
        <button disabled={busy} onClick={() => run(() => post("floor/pause", { paused: !s.floor.paused }))}>{s.floor.paused ? "Resume floor" : "Pause floor"}</button>
        {!active && <button className="quiet" disabled={busy} onClick={() => run(() => post("floor/leave"))}>Change project</button>}
      </header>
      {problem}
      <section className="stage" aria-label="The floor">
        <Scene data={{ agents: s.agents, power: s.usage.usedPercent ?? null, paused: !!s.floor.paused || !!until, finished: s.finishedTasks, waiting: s.approvals.length }} />
        <ul className="team">{s.agents.map((a) => <Agent key={a.name} a={a} on={who === a.name} pick={() => setWho(who === a.name ? null : a.name)} task={s.tasks.find((t) => t.id === a.taskId)} />)}</ul>
        <Goal s={s} active={!!active} />
        {s.tasks.length > 0 && <Board tasks={s.tasks} showDiff={(t) => setDiff({ title: t.title, path: `tasks/${t.id}/diff` })} />}
      </section>
      <aside>
        <section aria-label="Needs you">
          <h2>Needs you {s.approvals.length > 0 && <b>{s.approvals.length}</b>}</h2>
          {s.approvals.length === 0 && <p className="empty">Nothing right now. Approvals and questions appear here.</p>}
          {s.approvals.map((a) => <Card key={a.id} a={a} tasks={s.tasks} goalText={s.goal?.text ?? ""} main={s.floor.main_branch} showDiff={() => setDiff({ title: "Everything in this goal", path: "goal/diff" })} />)}
        </section>
        <Log events={s.events} who={who} clear={() => setWho(null)} />
      </aside>
      {diff && <Diff {...diff} close={() => setDiff(null)} />}
    </div>
  );
}

function Scene({ data }: { data: SceneData }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<Awaited<ReturnType<typeof createScene>>>(undefined);
  const latest = useRef(data);
  const [failed, setFailed] = useState(false);
  latest.current = data;
  useEffect(() => {
    let gone = false;
    createScene(host.current!).then((x) => { if (gone) x.destroy(); else { scene.current = x; x.update(latest.current); } }).catch((err) => { console.error(err); setFailed(true); });
    return () => { gone = true; scene.current?.destroy(); scene.current = undefined; };
  }, []);
  useEffect(() => scene.current?.update(data));
  return <div className="scene" ref={host} role="img" aria-label="Pixel-art view of the team. The list below says the same in words.">{failed && <p className="empty">The floor could not be drawn in this browser. Everything else still works.</p>}</div>;
}

const doing: Record<AgentState["activity"], string> = { idle: "Free", thinking: "Thinking", reading: "Reading", writing: "Writing", running: "Running", meeting: "In a meeting", reviewing: "Reviewing", waiting: "Waiting" };
const roleName = { manager: "Floor manager", builder: "Builder", reviewer: "Reviewer" };
function Agent({ a, on, pick, task }: { a: AgentState; on: boolean; pick: () => void; task?: TaskRow }) {
  return (
    <li><button className={`agent ${a.activity}`} aria-pressed={on} onClick={pick} title="Show only this agent in the log">
      <strong>{a.name}</strong><span className="role">{roleName[a.role]}</span>
      <span className="now">{doing[a.activity]}{a.detail ? `: ${a.detail}` : task ? `: ${task.title}` : ""}</span>
    </button></li>
  );
}

function Goal({ s, active }: { s: OpenState; active: boolean }) {
  const [text, setText] = useState("");
  const [sure, setSure] = useState(false);
  const { busy, run, problem } = useAction();
  if (active && s.goal) return (
    <section className="goal">
      <div><h2>{goalStatus[s.goal.status]}{s.floor.paused ? " (paused)" : ""}</h2><p>{s.goal.text}</p></div>
      {sure ? <span className="confirm">Stop and discard unfinished tasks? <button className="danger" disabled={busy} onClick={async () => { if (await run(() => post("goal/stop"))) setSure(false); }}>Stop goal</button><button onClick={() => setSure(false)}>Keep going</button></span>
        : <button className="quiet" onClick={() => setSure(true)}>Stop goal</button>}
      {problem}
    </section>
  );
  return (
    <form className="goal new" onSubmit={async (e) => { e.preventDefault(); if (await run(() => post("goal", { text }))) setText(""); }}>
      <label htmlFor="goal">{s.goal ? `Last goal: ${goalStatus[s.goal.status]}. What's next?` : "What should this floor build?"}</label>
      <textarea id="goal" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a search box to the notes list. It should filter as I type and ignore upper and lower case." />
      {problem}
      <button className="main" disabled={busy || !text.trim() || !!s.problem}>{busy ? "Starting…" : "Give to Morgan"}</button>
    </form>
  );
}

const columns: { title: string; has: TaskRow["status"][] }[] = [
  { title: "To do", has: ["proposed", "ready"] }, { title: "Building", has: ["building"] }, { title: "Checking", has: ["testing", "reviewing", "merging"] },
  { title: "Needs you", has: ["blocked"] }, { title: "Done", has: ["done", "cancelled"] },
];
const stage: Partial<Record<TaskRow["status"], string>> = { proposed: "Not approved yet", testing: "Running tests", reviewing: "In review", merging: "Combining", cancelled: "Dropped" };
function Board({ tasks, showDiff }: { tasks: TaskRow[]; showDiff: (t: TaskRow) => void }) {
  const title = (key: string) => tasks.find((t) => t.key === key)?.title ?? key;
  const open = (t: TaskRow) => t.deps.filter((d) => tasks.find((x) => x.key === d)?.status !== "done");
  return (
    <section className="board" aria-label="Task board">{columns.map((c) => {
      const list = tasks.filter((t) => c.has.includes(t.status));
      return <div key={c.title}><h3>{c.title} <span>{list.length}</span></h3>{list.map((t) => (
        <details key={t.id} className={`task is-${t.status}`}>
          <summary>{t.title}<small>{[stage[t.status], t.worker, t.attempts ? `try ${t.attempts + 1}` : "", t.status === "ready" && open(t).length ? `after ${open(t).map(title).join(", ")}` : ""].filter(Boolean).join(" · ")}</small></summary>
          <p>{t.description}</p><p><b>Done when:</b> {t.done_when}</p>
          {t.summary && <p><b>Result:</b> {t.summary}</p>}
          {t.test_changes && <p className="warn"><b>Existing tests changed:</b> {t.test_changes}</p>}
          {["building", "testing", "reviewing", "merging", "blocked"].includes(t.status) && <button onClick={() => showDiff(t)}>View committed changes</button>}
        </details>
      ))}</div>;
    })}</section>
  );
}

function Card({ a, tasks, goalText, main, showDiff }: { a: ApprovalRow; tasks: TaskRow[]; goalText: string; main: string; showDiff: () => void }) {
  const [text, setText] = useState("");
  const { busy, run, problem } = useAction();
  const answer = (ok: boolean, words = text) => run(() => post(`approvals/${a.id}`, { ok, text: words }));
  const p = a.payload, task = tasks.find((t) => t.id === a.task_id);
  const note = (label: string, placeholder: string) => <label>{label}<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} /></label>;
  const card = (title: string, body: ReactNode, buttons: ReactNode) => (
    <article className={`card ${a.kind}`}><h3>{title}</h3>{task && <p className="for">For: {task.title}</p>}{body}{problem}<div className="buttons">{buttons}</div></article>
  );
  if (a.kind === "plan") return card(`${a.actor}'s plan`, <>
    <p>{p.summary}</p>
    <ol>{tasks.filter((t) => t.status === "proposed").map((t) => <li key={t.id}><b>{t.title}</b><br />{t.done_when}</li>)}</ol>
    {note("Want something different?", "Tell Morgan what to change")}
  </>, <><button className="main" disabled={busy || !!text.trim()} onClick={() => answer(true)}>Approve plan</button><button disabled={busy || !text.trim()} onClick={() => answer(false)}>Send back</button></>);
  if (a.kind === "command") return card(`${a.actor} wants to ${p.tool === "Bash" ? "run a command" : `use ${p.tool}`}`, <>
    <pre>{p.tool === "Bash" ? p.input.command : JSON.stringify(p.input, null, 2)}</pre>
    {note("If you refuse, say why (optional)", "Use the existing helper instead")}
  </>, <><button className="main" disabled={busy} onClick={() => answer(true)}>Allow once</button><button disabled={busy} onClick={() => answer(false)}>Refuse</button></>);
  if (a.kind === "question") return card(`${a.actor} asks`, <><p>{p.question}</p>{note("Your answer", "")}</>,
    <><button className="main" disabled={busy || !text.trim()} onClick={() => answer(true)}>Send answer</button><button disabled={busy} onClick={() => answer(false, "")}>Let {a.actor} decide</button></>);
  if (a.kind === "blocked") return card(p.planning ? "Planning got stuck" : `${a.actor} is stuck${p.attempts ? ` after ${p.attempts} tries` : ""}`, <>
    <pre>{p.reason}</pre>{note("Advice for the next try (optional)", "")}
  </>, <><button className="main" disabled={busy} onClick={() => answer(true, p.planning && text ? `${goalText}\n\nAdvice from the owner: ${text}\n\nPlan it, then call propose_plan.` : text)}>Try again</button><button disabled={busy} onClick={() => answer(false)}>{p.planning ? "Stop goal" : "Drop this task"}</button></>);
  return card("Ready to merge", <>
    <p>Every task passed its tests and Quinn's review.</p>
    {p.skipped?.length > 0 && <p className="warn">Not included: {p.skipped.join(", ")}</p>}
    {p.testChanges && <p className="warn">Existing tests were changed: {p.testChanges}. Check these before you approve.</p>}
    <pre>{p.stat}</pre><button onClick={showDiff}>View all changes</button>
    {note("Want changes first?", "Tell the team what to fix")}
  </>, <><button className="main" disabled={busy || !!text.trim()} onClick={() => answer(true)}>{busy ? "Merging…" : `Merge into ${main}`}</button><button disabled={busy || !text.trim()} onClick={() => answer(false)}>Ask for changes</button></>);
}

const quiet = new Set(["thinking", "reading"]);
function Log({ events, who, clear }: { events: EventRow[]; who: string | null; clear: () => void }) {
  const [all, setAll] = useState(false);
  const list = events.filter((e) => (!who || e.actor === who) && (all || who || !quiet.has(e.type))).slice(-120).reverse();
  return (
    <section className="log" aria-label="Log">
      <h2>{who ? `${who}'s log` : "Log"} {who ? <button className="quiet" onClick={clear}>Show everyone</button> : <label><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> every step</label>}</h2>
      {list.length === 0 && <p className="empty">Quiet so far.</p>}
      <ol>{list.map((e) => <li key={e.id} className={`ev-${e.type.replace(/ /g, "-")}`}><time>{new Date(e.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time><div><b>{e.actor}</b> <i>{e.type}</i><p>{e.text}</p></div></li>)}</ol>
    </section>
  );
}

function Diff({ title, path, close }: { title: string; path: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState<string | null>(null);
  useEffect(() => { ref.current?.showModal(); getDiff(path).then(setText, (e) => setText(String(e.message))); }, [path]);
  const kind = (l: string) => l.startsWith("diff ") ? "file" : l.startsWith("@@") ? "at" : /^(\+\+\+|---|index |new file|deleted file)/.test(l) ? "meta" : l[0] === "+" ? "add" : l[0] === "-" ? "del" : "";
  return (
    <dialog ref={ref} onClose={close}>
      <header><h2>{title}</h2><button onClick={() => ref.current?.close()}>Close</button></header>
      <pre className="diff">{text === null ? "Loading…" : text === "" ? "No committed changes yet." : text.split("\n").slice(0, 5000).map((l, i) => <span key={i} className={kind(l)}>{l + "\n"}</span>)}</pre>
    </dialog>
  );
}
