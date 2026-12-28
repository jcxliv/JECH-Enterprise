import { useState, type ReactNode } from "react";
import { post, type ApprovalRow, type OpenState, type TaskRow } from "../api.ts";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { visit } from "../project/ProjectRoom.tsx";
import { useAction } from "../ui/useAction.tsx";

/** Everything that waits for the owner. `showTask` opens one task's changes. */
export function Inbox({ s, showDiff, showTask }: { s: OpenState; showDiff: () => void; showTask?: (t: TaskRow) => void }) {
  return (
    <section className={`frame desk${s.approvals.length ? " busy" : ""}`} aria-label="Needs you">
      <h2>Needs you {s.approvals.length > 0 && <b>{s.approvals.length}</b>}</h2>
      {s.approvals.length === 0 && <p className="empty">Nothing right now. Approvals and questions appear here.</p>}
      {s.approvals.map((a) => <Card key={a.id} a={a} tasks={s.tasks} goalText={s.goal?.text ?? ""} main={s.floor.main_branch} staff={s.agents.map((x) => x.name)} showDiff={showDiff} showTask={showTask} />)}
    </section>
  );
}

function Card({ a, tasks, goalText, main, staff, showDiff, showTask }: { a: ApprovalRow; tasks: TaskRow[]; goalText: string; main: string; staff: string[]; showDiff: () => void; showTask?: (t: TaskRow) => void }) {
  const [text, setText] = useState("");
  const { busy, run, problem } = useAction();
  const answer = (ok: boolean, words = text) => run(() => post(`approvals/${a.id}`, { ok, text: words }));
  const p = a.payload, task = tasks.find((t) => t.id === a.task_id);
  const note = (label: string, placeholder: string) => <label>{label}<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} /></label>;
  const card = (title: string, body: ReactNode, buttons: ReactNode) => (
    <article className={`card ${a.kind}`}>
      <header>{staff.includes(a.actor) ? <Portrait name={a.actor} /> : <Icon kind="waiting" zoom={3} />}<div><h3>{title}</h3>{task && <p className="for">For: {task.title}</p>}</div></header>
      {body}{problem}<div className="buttons">{buttons}</div>
    </article>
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
  if (a.kind === "task") return card("Finished task to check", <>
    <p>It passed its tests and Quinn's review. If you accept it, it stays part of this goal. Nothing reaches {main} until you merge the goal.</p>
    {p.summary && <p><b>Result:</b> {p.summary}</p>}
    {p.testChanges && <p className="warn">Existing tests were changed: {p.testChanges}. Check these before you accept.</p>}
    {task && showTask && <button onClick={() => showTask(task)}>View changes</button>}
    {note("Want something different?", `Tell ${task?.worker ?? "the builder"} what to change`)}
  </>, <><button className="main" disabled={busy || !!text.trim()} onClick={() => answer(true)}>Accept</button><button disabled={busy || !text.trim()} onClick={() => answer(false)}>Send back</button></>);
  return card(p.mission ? "Mission report" : "Ready to merge", <>
    {p.mission && p.report && <p className="report">{p.report}</p>}
    {p.mission && p.milestones?.length > 0 && <div><b>Milestones in this merge</b><ul>{p.milestones.map((m: string, i: number) => <li key={i}>{m}</li>)}</ul></div>}
    {p.mission && p.finished === false && <p className="warn">The mission ended before its finish condition was met.</p>}
    <p>Every task {p.mission ? "in this merge " : ""}passed its tests and Quinn's review.</p>
    {p.skipped?.length > 0 && <p className="warn">Not included: {p.skipped.join(", ")}</p>}
    {p.mission && p.refused > 0 && <p>Requests refused while you were away: {p.refused}</p>}
    {p.testChanges && <p className="warn">Existing tests were changed: {p.testChanges}. Check these before you approve.</p>}
    <pre>{p.stat}</pre><div className="buttons"><button onClick={showDiff}>View all changes</button><button onClick={() => visit(a.floor_id, { view: "try", version: "work" })}>Try it first</button></div>
    {note("Want changes first?", "Tell the team what to fix")}
  </>, <><button className="main" disabled={busy || !!text.trim()} onClick={() => answer(true)}>{busy ? "Merging…" : `Merge into ${main}`}</button><button disabled={busy || !text.trim()} onClick={() => answer(false)}>Ask for changes</button></>);
}
