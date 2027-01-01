import { useEffect, useRef, useState, type ReactNode } from "react";
import { hasPages } from "../building/kind.tsx";
import { post, type ApprovalRow, type OpenState, type TaskRow } from "../api.ts";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { count, names } from "../project/words.ts";
import { visit } from "../project/ProjectRoom.tsx";
import { TEXTS } from "../project/Read.tsx";
import { valueOf } from "../settings/value.ts";
import { AdviceNotes } from "../team/Advice.tsx";
import { BriefDraft } from "../team/Brief.tsx";
import { aJob, crewOf, withJob } from "../team/who.ts";
import { QuickCard } from "../quick/Cards.tsx";
import { useAction } from "../ui/useAction.tsx";
import { SeePages } from "../ui/SeePages.tsx";
import { useDraft } from "../ui/useDraft.ts";
import { InUse, Pictures } from "./Pictures.tsx";

interface Contractor { name: string; title: string; brief: string; why: string }
/** Where a card can send the owner for a closer look. */
export interface Looks { showDiff: () => void; showTask?: (t: TaskRow) => void }

/** Requests that are being answered from this page. */
const mine = new Set<number>();
/** Tells when a request goes away by itself, because whoever asked did not need the answer any more. */
export function useGone<T extends ApprovalRow>(list: T[], tell: (a: T) => void): void {
  const before = useRef(list);
  useEffect(() => {
    const gone = before.current.find((a) => (a.kind === "question" || a.kind === "command") && !mine.has(a.id) && !list.some((x) => x.id === a.id));
    before.current = list;
    if (gone) tell(gone);
  }, [list]);
}
export const movedOn = (a: ApprovalRow) => `${a.actor} does not need an answer any more, and went on without it.`;

/** Everything on this floor that waits for the owner. `showTask` opens one task's changes. */
export function Inbox({ s, ...looks }: { s: OpenState } & Looks) {
  // An answer can lead to more work first. The card is gone by then, so it is said here.
  const [said, setSaid] = useState("");
  useGone(s.approvals, (a) => setSaid(movedOn(a)));
  return (
    <section className={`frame desk${s.approvals.length ? " busy" : ""}`} aria-label="Needs you">
      <h2>Needs you {s.approvals.length > 0 && <b>{s.approvals.length}</b>}</h2>
      {said && <div className="lb-said is-news" role="status"><Icon kind="turn" color="#ffcb5c" /><p>{said}</p><button className="quiet" onClick={() => setSaid("")}>Close</button></div>}
      {s.approvals.length === 0 && <p className="empty">Nothing right now. Approvals and questions appear here.</p>}
      {s.approvals.map((a) => <ApprovalCard key={a.id} a={a} s={s} done={(_ok, _text, note = "") => setSaid(note)} {...looks} />)}
    </section>
  );
}

/** What a request is, in a few words. */
export function headline(a: ApprovalRow): string {
  const p = a.payload;
  switch (a.kind) {
    case "plan": return `${a.actor}'s plan`;
    case "more": return `${a.actor} wants to add ${count(p.count, "task")}`;
    case "hire": return `Bring in ${aJob(p.title)}?`;
    case "brief": return `${a.actor}'s draft of the project brief`;
    case "command": return p.packages ? `${a.actor} needs ${p.packages.length === 1 ? "a package" : `${p.packages.length} packages`} from the internet` : `${a.actor} wants to ${p.tool === "Bash" ? "run a command" : `use ${p.tool}`}`;
    case "question": return `${a.actor} asks`;
    case "blocked": return p.planning ? "Planning got stuck" : `${a.actor} is stuck${p.attempts ? ` after ${p.attempts} tries` : ""}`;
    case "task": return "Finished task to check";
    case "quick": return "Quick fix ready to merge";
    case "handover": return "Bigger than a quick fix";
    case "merge": return p.mission ? "Mission report" : "Ready to merge";
  }
}

export function ApprovalCard({ a, s, showDiff, showTask, done }: { a: ApprovalRow; s: OpenState; /** Told once the answer has arrived. */ done?: (ok: boolean, text: string, /** Something the platform wants to add. */ note?: string) => void } & Looks) {
  const { tasks } = s, main = s.floor.main_branch, goalText = s.goal?.text ?? "", staff = s.agents.map((x) => x.name), { reviewer, builders } = crewOf(s);
  const [text, setText] = useDraft(`answer:${a.id}`, "");
  const { busy, run, problem } = useAction();
  const answer = async (ok: boolean, words = text) => {
    let note = "";
    mine.add(a.id);
    const sent = await run(async () => {
      // Someone may have moved on just before the answer came. That is no error, only news.
      try { note = (await post(`approvals/${a.id}`, { ok, text: words })).note ?? ""; } catch (err) { if (!/already answered|no such approval/.test(String(err))) throw err; note = movedOn(a); }
    });
    if (sent) done?.(ok, words, note); else mine.delete(a.id);
  };
  const p = a.payload, texts = TEXTS[s.floor.kind], task = tasks.find((t) => t.id === a.task_id);
  const note = (label: string, placeholder: string) => <label>{label}<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} /></label>;
  const card = (body: ReactNode, buttons: ReactNode) => (
    <article className={`card ${a.kind}`}>
      <header>{staff.includes(a.actor) ? <Portrait name={a.actor} /> : <Icon kind="waiting" zoom={3} />}<div><h3>{headline(a)}</h3>{task && a.kind !== "more" && <p className="for">For: {task.title}</p>}</div></header>
      {body}{problem}<div className="buttons">{buttons}</div>
    </article>
  );
  const proposed = tasks.filter((t) => t.status === "proposed"), contractors: Contractor[] = p.contractors ?? [];
  const steps = <>
    <ol>{proposed.map((t) => <li key={t.id}><b>{t.title}</b><br />{t.done_when}
      {(t.assignee || t.check_with.length > 0) && <ul className="tm-with">
        {t.assignee && <li><Portrait name={t.assignee} badge={contractors.some((c) => c.name === t.assignee)} /><span>Built by <b>{withJob(s, t.assignee)}</b></span></li>}
        {t.check_with.map((n) => <li key={n}><Portrait name={n} /><span><b>{withJob(s, n)}</b> looks at it before {reviewer}'s review</span></li>)}
      </ul>}
    </li>)}</ol>
    {proposed.some((t) => !t.assignee) && proposed.some((t) => t.assignee) && <p className="for">{builders} build the rest.</p>}
  </>;
  const visitors = (title: string, without?: ReactNode) => contractors.length > 0 && <section className="tm-contract" aria-label="Contractors">
    <h4>{title}</h4>
    <ul>{contractors.map((c) => <li key={c.name}><Portrait name={c.name} badge /><div>
      <b>{c.name}, {c.title}</b>
      {c.why && <p>{c.why}</p>}
      <p className="for">Works on: {names(proposed.filter((t) => t.assignee === c.name).map((t) => t.title))}</p>
      <details><summary>Job description</summary><p>{c.brief}</p></details>
    </div></li>)}</ul>
    <p className="for">Nobody starts before you approve. They leave when their tasks are done, and use your Claude plan like any builder.</p>
    {without}
  </section>;
  const one = contractors.length === 1;

  if (a.kind === "quick" || a.kind === "handover") return <QuickCard a={a} s={s} busy={busy} problem={problem} answer={answer} />;
  if (a.kind === "plan") return card(<>
    <p>{p.summary}</p>
    {p.staffing && <p className="staffing"><b>Who does it:</b> {p.staffing}</p>}
    {steps}
    {visitors(one ? "This plan brings in a contractor" : `This plan brings in ${contractors.length} contractors`,
      <button disabled={busy} onClick={() => answer(false, "Plan this without contractors. Use the people who already work here.")}>Ask for a plan without {one ? "one" : "them"}</button>)}
    {note("Want something different?", `Tell ${a.actor} what to change`)}
  </>, <><button className="main" disabled={busy || !!text.trim()} onClick={() => answer(true)}>Approve plan</button><button disabled={busy || !text.trim()} onClick={() => answer(false)}>Send back</button></>);

  if (a.kind === "more") return card(<>
    <div className="found"><Portrait name={p.by} /><p><b>{p.by} found something while working:</b> {p.found}</p></div>
    {p.staffing && <p className="staffing"><b>Who does it:</b> {p.staffing}</p>}
    {steps}
    {visitors(one ? "This brings in a contractor" : `This brings in ${contractors.length} contractors`)}
    <p className="for">The goal waits for your answer. If you say no, the team finishes what you already approved and leaves this out.</p>
  </>, <><button className="main" disabled={busy} onClick={() => answer(true)}>Add to the plan</button><button disabled={busy} onClick={() => answer(false)}>Finish as planned</button></>);

  if (a.kind === "hire") {
    const now = task?.worker ?? "the same builder", tries = (task?.attempts ?? 1) + 1, left = valueOf<number>(s, "tasks.tries") - tries;
    return card(<>
      <p>{now} tried this {tries === 1 ? "once" : tries === 2 ? "twice" : `${tries} times`} and it still has a problem. {a.actor} thinks a contractor should take over{left === 1 ? " for the last try" : ""}.</p>
      {p.why && <p><b>Why:</b> {p.why}</p>}
      <details><summary>What they will focus on</summary><p>{p.brief}</p></details>
      <p className="for">A contractor leaves when the task is done, and uses your Claude plan like any builder.</p>
    </>, <><button className="main" disabled={busy} onClick={() => answer(true)}>Bring them in</button><button disabled={busy} onClick={() => answer(false)}>Let {now} {left === 1 ? "try once more" : "keep trying"}</button></>);
  }
  if (a.kind === "brief") return <article className="card brief">
    <header><Portrait name={a.actor} /><div><h3>{headline(a)}</h3><p className="for">What {s.floor.name} is for</p></div></header>
    <BriefDraft a={a} now={s.floor.brief} done={done} />
  </article>;
  if (a.kind === "command" && p.packages) return card(<>
    {p.why && <p>{p.why}</p>}
    <ul className="packages">{p.packages.map((n: string) => <li key={n}><code>{n}</code></li>)}</ul>
    <p className="for">A package is code other people wrote. If you agree, JECH Enterprise downloads it into this task's folder. Its own install scripts don't run, and you see the change before you merge.</p>
    {note("If you say no, say why (optional)", "Use what the project already has")}
  </>, <><button className="main" disabled={busy} onClick={() => answer(true)}>Add {p.packages.length === 1 ? "it" : "them"}</button><button disabled={busy} onClick={() => answer(false)}>No, do without</button></>);
  if (a.kind === "command") return card(<>
    <pre>{p.tool === "Bash" ? p.input.command : JSON.stringify(p.input, null, 2)}</pre>
    {note("If you refuse, say why (optional)", "Use the existing helper instead")}
  </>, <><button className="main" disabled={busy} onClick={() => answer(true)}>Allow once</button><button disabled={busy} onClick={() => answer(false)}>Refuse</button></>);
  if (a.kind === "question") return card(<><p>{p.question}</p>{note("Your answer", "")}</>,
    <><button className="main" disabled={busy || !text.trim()} onClick={() => answer(true)}>Send answer</button><button disabled={busy} onClick={() => answer(false, "")}>Let {a.actor} decide</button></>);
  if (a.kind === "blocked") return card(<>
    <pre>{p.reason}</pre>{note("Advice for the next try (optional)", "")}
  </>, <><button className="main" disabled={busy} onClick={() => answer(true, p.planning && text ? `${goalText}\n\nAdvice from the owner: ${text}\n\nPlan it, then call propose_plan.` : text)}>Try again</button><button disabled={busy} onClick={() => answer(false)}>{p.planning ? "Stop goal" : "Drop this task"}</button></>);
  if (a.kind === "task") return card(<>
    <p>{s.floor.checks === "sources" ? `Every claim has a source, and ${reviewer} opened them all.` : s.floor.test_command ? `It passed its tests and ${reviewer}'s review.` : `${reviewer} reviewed it. There are no tests here, so look a little closer yourself.`} If you accept it, it stays part of this goal. Nothing reaches {main} until you merge the goal.</p>
    {p.summary && <p><b>Result:</b> {p.summary}</p>}
    {p.testChanges && <p className="warn">Existing tests were changed: {p.testChanges}. Check these before you accept.</p>}
    {task && showTask && <button onClick={() => showTask(task)}>View changes</button>}
    {note("Want something different?", `Tell ${task?.worker ?? "the builder"} what to change`)}
  </>, <><button className="main" disabled={busy || !!text.trim()} onClick={() => answer(true)}>Accept</button><button disabled={busy || !text.trim()} onClick={() => answer(false)}>Send back</button></>);
  return card(<>
    {p.mission && p.report && <p className="report">{p.report}</p>}
    {p.mission && p.milestones?.length > 0 && <div><b>Milestones in this merge</b><ul>{p.milestones.map((m: string, i: number) => <li key={i}>{m}</li>)}</ul></div>}
    {p.mission && p.finished === false && <p className="warn">The mission ended before its finish condition was met.</p>}
    <Checked by={p.checked ?? "tests"} reviewer={reviewer} />
    {p.pictures?.length > 0 ? <Pictures floor={a.floor_id} card={a.id} list={p.pictures} /> : hasPages(s.floor.kind) && <SeePages s={s} short />}
    {p.tried?.length > 0 && <InUse floor={a.floor_id} card={a.id} who={reviewer} list={p.tried} />}
    {p.skipped?.length > 0 && <p className="warn">Not included: {p.skipped.join(", ")}</p>}
    {p.mission && p.refused > 0 && <p>Requests refused while you were away: {p.refused}</p>}
    {p.testChanges && <p className="warn">Existing tests were changed: {p.testChanges}. Check these before you approve.</p>}
    <AdviceNotes list={p.advice ?? []} />
    {!texts && <pre>{p.stat}</pre>}<div className="buttons">{texts ? <button onClick={() => visit(a.floor_id, { view: "read" })}>{texts.read}</button> : <button onClick={() => visit(a.floor_id, { view: "try", version: "work" })}>Try it first</button>}<button onClick={showDiff}>View all changes</button></div>
    {note("Want changes first?", "Tell the team what to fix")}
  </>, <><button className="main" disabled={busy || !!text.trim()} onClick={() => answer(true)}>{busy ? "Merging…" : texts?.approve ?? `Merge into ${main}`}</button><button disabled={busy || !text.trim()} onClick={() => answer(false)}>Ask for changes</button></>);
}

/** How the work was checked, without promising more than happened. */
function Checked({ by, reviewer }: { by: "tests" | "review" | "sources"; reviewer: string }) {
  const says = {
    tests: ["Tested and reviewed", `Every task passed its tests and ${reviewer}'s review.`],
    review: ["Reviewed, not tested", `${reviewer} read every change, but there are no tests here. Look a little closer yourself.`],
    sources: ["Every source was opened by the fact checker", `${reviewer} compared them with what the report says.`],
  }[by];
  return <p className={`checked is-${by}`}><Icon kind={by === "review" ? "reviewing" : "done"} color={by === "review" ? "#8a4300" : "#1d6b45"} /><span><b>{says[0]}.</b> {says[1]}</span></p>;
}
