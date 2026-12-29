import type { ReactNode } from "react";
import type { OpenState, Reports, WorkReport } from "../api.ts";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { at } from "../place.ts";
import { useFresh } from "../project/data.ts";
import { Markdown } from "../project/Markdown.tsx";
import { visit } from "../project/ProjectRoom.tsx";
import { ago, clockTime, count, firstLine, names } from "../project/words.ts";
import { Ticket } from "../quick/QuickDesk.tsx";
import { Findings } from "../team/Advice.tsx";
import { triggerWords } from "../team/who.ts";
import { Handbook } from "./Handbook.tsx";

const parts = { work: "Main work", small: "Small changes", questions: "Questions", lessons: "Lessons", advice: "Advice" } as const;
type Part = keyof typeof parts;

/** Everything a floor has done and learned: the big things, the small things, the answers. */
export function ReportsRoom({ s, part: raw }: { s: OpenState; part: string }) {
  const part: Part = Object.hasOwn(parts, raw) ? (raw as Part) : "work", here = at(s.floor.id);
  const { data, error } = useFresh<Reports>("reports", s.floor.id, s), fixes = s.tickets.filter((t) => t.kind === "fix").reverse(), questions = s.tickets.filter((t) => t.kind === "question").reverse();
  const advice = s.advice.filter((a) => a.status === "done" && a.trigger !== "scout"), ideas = s.lessons.filter((l) => l.status === "suggested").length;
  const n: Record<Part, number> = { work: data?.work.length ?? 0, small: fixes.length, questions: questions.length, lessons: ideas, advice: advice.length };
  return (
    <main className="room rp-room">
      <nav className="pr-tabs rp-tabs" aria-label="Reports">{(Object.keys(parts) as Part[]).map((p) => <a key={p} className="button" href={here.reports(p === "work" ? "" : p)} aria-current={p === part ? "true" : undefined}>{parts[p]}{n[p] > 0 && <span className={`rp-n${p === "lessons" ? " is-new" : ""}`}>{n[p]}{p === "lessons" && " new"}</span>}</a>)}</nav>
      {error && <p className="error" role="alert">{error}</p>}
      {part === "work" && <Section title="Main work" says={<>Goals and missions of {s.floor.crew.manager}'s team, newest first.</>}>
        {!data ? !error && <p className="empty">Getting the reports…</p> : data.work.length ? <ul className="rp-list">{data.work.map((w, i) => <li key={w.id}><Work s={s} w={w} open={i === 0} /></li>)}</ul> : <p className="empty">Nothing yet. <a href={here.home}>Give the team its first goal</a>, and its report appears here.</p>}
      </Section>}
      {part === "small" && <Section title="Small changes" says={<>What interns did at the quick desk. A change that was merged can be undone here.</>}>
        {fixes.length ? <ul className="rp-tickets">{fixes.map((t) => <li key={t.id}><Ticket s={s} t={t} /></li>)}</ul> : <p className="empty">Nothing yet. Ask for a small change at the <a href={here.home}>quick desk</a>.</p>}
      </Section>}
      {part === "questions" && <Section title="Questions" says={<>What you asked about this project. An answer describes the project as it was that day.</>}>
        {questions.length ? <ul className="rp-tickets">{questions.map((t) => <li key={t.id}><Ticket s={s} t={t} open /></li>)}</ul> : <p className="empty">Nothing yet. Ask something at the <a href={here.home}>quick desk</a>.</p>}
      </Section>}
      {part === "lessons" && <Handbook s={s} quality={data?.quality ?? null} />}
      {part === "advice" && <Section title="Advice" says={<>What your advisers said about this project, newest first. Some of it may be settled by now.</>}>
        {advice.length ? <ul className="rp-list">{advice.map((a) => { const e = s.staff.find((x) => x.id === a.employee_id); return (
          <li key={a.id}><details className="rp-item"><summary><span className="rp-top"><Portrait name={e?.name ?? "?"} /><strong>{e ? `${e.name}, ${e.title}` : "An adviser"}</strong><time>{ago(a.created_at)}</time></span><span className="rp-sum">{firstLine(a.summary, 170)}</span></summary>
            <div className="rp-body"><p className="tm-soft">{a.trigger === "owner" ? (a.question ? `You asked: ${a.question}` : "You asked for a general look") : a.trigger === "manager" ? `${s.floor.crew.manager} asked: ${a.question}` : triggerWords[a.trigger]}</p><p>{a.summary}</p>{a.findings.length > 0 ? <Findings list={a.findings} /> : <p className="tm-soft">Nothing to point out.</p>}</div></details></li>); })}</ul>
          : <p className="empty">Nobody has given advice yet. <a href={here.hire()}>Hire an adviser</a>, for example someone who compares the project with its goals.</p>}
      </Section>}
    </main>
  );
}

const Section = ({ title, says, children }: { title: string; says: ReactNode; children: ReactNode }) => <section className="frame rp-part" aria-label={title}><h2>{title}</h2><p className="tm-soft">{says}</p>{children}</section>;

const states: Record<WorkReport["status"], [text: string, icon: "done" | "writing" | "waiting" | "asleep", tone: string]> = {
  planning: ["Making a plan", "writing", "busy"], working: ["At work", "writing", "busy"], waiting: ["Waiting for you", "waiting", "needs"], merged: ["Merged", "done", "done"],
  undone: ["Merged, then undone", "asleep", "off"], stopped: ["Stopped", "asleep", "off"], nothing: ["Nothing had to change", "done", "off"],
};
/** How long something took, in the largest unit that makes sense. */
function took(from: number, to: number): string { const m = Math.round((to - from) / 60_000); return m < 1 ? "under a minute" : m < 90 ? count(m, "minute") : `${(m / 60).toFixed(1).replace(".0", "")} hours`; }
const day = (ts: number) => `${new Date(ts).toLocaleDateString("en", { day: "numeric", month: "long" })} at ${clockTime(ts)}`;

function Work({ s, w, open }: { s: OpenState; w: WorkReport; open: boolean }) {
  const [text, icon, tone] = states[w.status], done = w.tasks.filter((t) => t.done), left = w.tasks.filter((t) => !t.done), live = w.status === "working" || w.status === "planning";
  const people = [...new Set(done.map((t) => t.who).filter(Boolean))], last = w.kind === "mission" ? w.milestones.length : 0;
  return (
    <details className={`rp-item is-${tone}`} open={open}>
      <summary>
        <span className="rp-top"><span className={`rp-state is-${tone}`}><Icon kind={icon} zoom={1.5} color="currentColor" />{text}</span><i>{w.kind === "mission" ? "Mission" : "Goal"}</i><time dateTime={new Date(w.ended ?? w.started).toISOString()} title={day(w.ended ?? w.started)}>{ago(w.ended ?? w.started)}</time></span>
        <strong>{firstLine(w.text, 160)}</strong>
        <span className="rp-sum">{w.tasks.length ? `${done.length} of ${count(w.tasks.length, "task")} done${live ? "" : done.length ? `, ${w.firstTry === done.length ? "all" : w.firstTry || "none"} at the first try` : ""}` : "No tasks yet"}{last > 0 && `, ${count(last, "milestone")}`}</span>
      </summary>
      <div className="rp-body">
        {w.text.trim() !== firstLine(w.text, 160) && <p>{w.text}</p>}
        {w.report && <p className="rp-report"><b>How it ended:</b> {w.report}</p>}
        {w.evidence && <details className="rp-more"><summary>Why the team says it is finished</summary><Markdown text={w.evidence} /></details>}
        {w.milestones.length > 0 && <div><h3>Milestones</h3><ol className="rp-steps">{w.milestones.map((m, i) => <li key={i}><b>{m.text}</b> <small>{m.done} of {count(m.total, "task")} done</small></li>)}</ol></div>}
        {done.length > 0 && <div><h3>What was done</h3><ul className="rp-tasks">{done.map((t, i) => <li key={i}><Portrait name={t.who} /><div><details><summary><b>{t.title}</b> <small>{t.who}{t.tries > 1 ? `, ${t.tries} tries` : ""}</small></summary><p>{t.summary}</p></details></div></li>)}</ul></div>}
        {left.length > 0 && <div><h3>{live ? "Still to do" : "Not done"}</h3><ul className="rp-tasks">{left.map((t, i) => <li key={i}><Icon kind={live ? "turn" : "asleep"} color="#c6bbdf" /><div><b>{t.title}</b>{t.why && <p className="tm-soft">{t.why}</p>}</div></li>)}</ul></div>}
        <p className="tm-soft">{[`Started ${day(w.started)}`, w.ended && !live ? `${w.status === "merged" ? "merged" : "ended"} ${took(w.started, w.ended)} later` : "", people.length ? `built by ${names(people)}` : ""].filter(Boolean).join(", ")}.
          {w.joined.length > 0 && ` Brought in: ${names(w.joined)}.`}{w.waited > 0 && ` Waited ${count(w.waited, "minute")} for your Claude plan.`}{w.refused > 0 && ` ${count(w.refused, "request")} refused while you were away.`}</p>
        {["waiting", "merged", "undone"].includes(w.status) && <div className="buttons">{w.status === "waiting" ? <a className="button main" href={at(s.floor.id).home}>Go to the decision</a> : null}<button onClick={() => visit(s.floor.id, { view: "changes" })}>See what changed</button></div>}
      </div>
    </details>
  );
}
