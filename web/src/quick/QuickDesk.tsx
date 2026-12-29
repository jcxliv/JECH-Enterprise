import { useState, type FormEvent } from "react";
import { post, type OpenState, type TicketRow } from "../api.ts";
import { nowDoing } from "../floor/doing.ts";
import { Emblem, Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { at, settingsAt } from "../place.ts";
import { Markdown } from "../project/Markdown.tsx";
import { ago, count, firstLine } from "../project/words.ts";
import { valueOf } from "../settings/value.ts";
import { Diff } from "../ui/Diff.tsx";
import { useAction } from "../ui/useAction.tsx";
import { useDraft } from "../ui/useDraft.ts";

export const isOpen = (t: TicketRow) => ["waiting", "working", "checking"].includes(t.status);
/** Whether something automatic checks work here. Without that, every fix waits for the owner. */
const checked = (s: OpenState) => s.floor.checks === "sources" || (s.floor.checks === "tests" && !!s.floor.test_command);
export const mergesItself = (s: OpenState) => checked(s) && valueOf<string>(s, "quick.merge") === "auto";
const DAY = 86_400_000;

/** Where small things go: a change or a question. The team's bigger work carries on next to it. */
export function QuickDesk({ s }: { s: OpenState }) {
  const [text, setText] = useDraft(`quick:${s.floor.id}`, ""), { busy, run, problem } = useAction(), main = s.floor.main_branch;
  const open = s.tickets.filter(isOpen), recent = s.tickets.filter((t) => !isOpen(t) && !["ready", "too_big"].includes(t.status) && (t.ended_at ?? 0) > Date.now() - DAY).slice(-3).reverse();
  const send = (kind: TicketRow["kind"]) => run(async () => { await post("tickets", { kind, text }, s.floor.id); setText(""); });
  const submit = (e: FormEvent) => { e.preventDefault(); void send("fix"); };
  return (
    <section className={`frame qd${open.length || recent.length ? " has-tickets" : ""}`} aria-label="Quick desk">
      <div className="qd-ask">
      <h2><Emblem id="bell" />Quick desk {open.length > 0 && <b>{open.length}</b>}</h2>
      <p className="qd-soft">For small changes and questions. An intern takes each one, and the team's bigger work goes on.</p>
      <form onSubmit={submit}>
        <label className="pr-hidden" htmlFor="qd-text">What should change, or what do you want to know?</label>
        <textarea id="qd-text" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Make the title bigger, or: where are notes saved?" />
        {problem}
        <div className="buttons"><button className="main" disabled={busy || !text.trim()}>Fix this</button><button type="button" disabled={busy || !text.trim()} onClick={() => send("question")}>Ask a question</button></div>
      </form>
      <p className="qd-rule">{!checked(s) ? <>There are no automatic checks here, so you merge each fix yourself.</> : mergesItself(s) ? <>Fixes go into {main} by themselves once tests and review pass.</> : <>You merge each fix yourself.</>} <a href={settingsAt(s.floor.id, "quick.merge")}>Change this</a></p>
      {!!s.floor.paused && open.length > 0 && <p className="qd-rule">This floor is paused, so tickets wait too.</p>}
      {s.tickets.length > 0 && <p className="qd-more"><a href={at(s.floor.id).reports("small")}>All small changes</a> <a href={at(s.floor.id).reports("questions")}>All answers</a></p>}
      </div>
      {(open.length > 0 || recent.length > 0) && <ul className="qd-list">{[...open, ...recent].map((t) => <li key={t.id}><Ticket s={s} t={t} reuse={setText} /></li>)}</ul>}
          </section>
  );
}

function stateOf(s: OpenState, t: TicketRow): string {
  const who = s.agents.find((a) => a.name === t.worker && a.hired === "intern");
  switch (t.status) {
    case "waiting": return t.feedback ? "Goes back to an intern" : "Waiting for an intern";
    case "working": return who ? `${t.worker}: ${nowDoing(who)}` : `${t.worker} has it`;
    case "checking": return `${t.worker} is done. Tests and review are running`;
    case "ready": return "Ready. It waits for you under Needs you";
    case "too_big": return "Too big for the desk. You decide under Needs you";
    case "handed": return "Went to the team as a goal";
    case "dropped": return "Cancelled";
    case "done": return t.kind === "question" ? `${t.worker} answered` : t.undone ? "Merged, then undone" : t.merge_sha ? `Merged into ${s.floor.main_branch}` : "Nothing had to change";
  }
}
const lamp = (t: TicketRow) => (t.status === "done" ? (t.undone ? "off" : "done") : isOpen(t) ? "busy" : t.status === "ready" || t.status === "too_big" ? "needs" : "off");

/** One ticket, at the desk or in the reports. `reuse` puts words into the desk's box. */
export function Ticket({ s, t, reuse, open: start = false }: { s: OpenState; t: TicketRow; reuse?: (text: string) => void; open?: boolean }) {
  const { busy, run, problem } = useAction(), [diff, setDiff] = useState(false), [sure, setSure] = useState(false), floor = s.floor.id;
  const live = isOpen(t), fix = t.kind === "fix", merged = fix && t.status === "done" && !!t.merge_sha, act = (what: string, body = {}) => run(() => post(`tickets/${t.id}/${what}`, body, floor));
  const buttons = <>
    {live && fix && mergesItself(s) && <button disabled={busy} aria-pressed={!!t.hold} onClick={() => act("hold", { hold: !t.hold })}>{t.hold ? "Let it merge by itself" : "I want to merge this one"}</button>}
    {live && <button disabled={busy} onClick={() => act("cancel")}>{busy ? "One moment…" : "Cancel"}</button>}
    {merged && <button onClick={() => setDiff(true)}>View changes</button>}
    {merged && !t.undone && !sure && <button onClick={() => setSure(true)}>Undo</button>}
    {!fix && t.status === "done" && reuse && <button onClick={() => { reuse(`${t.text}\n\nWhat I was told: ${firstLine(t.result, 600)}\n\nPlease change this: `); document.getElementById("qd-text")?.focus(); }}>Ask for a fix</button>}
  </>;
  return (
    <article className={`qd-ticket is-${lamp(t)}`}>
      <header>{t.worker ? <Portrait name={t.worker} badge /> : <Icon kind="turn" color="#8a5a1c" zoom={2} />}
        <div><strong>{firstLine(t.text, 140)}</strong><small role={live ? "status" : undefined}>{stateOf(s, t)}{t.ended_at ? <>, <time dateTime={new Date(t.ended_at).toISOString()}>{ago(t.ended_at)}</time></> : t.attempts > 0 && live ? `, try ${t.attempts + 1}` : ""}</small></div></header>
      {t.hold === 1 && live && <p className="qd-hold">It waits for your click when it is ready.</p>}
      {t.status === "done" && t.result && (fix || start || t.result.length < 420 ? <div className="qd-says"><Markdown text={t.result} /></div> : <details><summary>{firstLine(t.result, 130)}</summary><div className="qd-says"><Markdown text={t.result} /></div></details>)}
      {(live || merged || (!fix && t.status === "done" && reuse)) && <div className="buttons">{buttons}</div>}
      {sure && <div className="qd-sure" role="group" aria-label="Undo this fix?"><p>This takes the change back out of {s.floor.main_branch}. The tests run first, and nothing happens if they fail.</p><div className="buttons"><button className="danger" disabled={busy} onClick={async () => { if (await act("undo")) setSure(false); }}>{busy ? "Testing and undoing…" : "Undo it"}</button><button autoFocus disabled={busy} onClick={() => setSure(false)}>Keep it</button></div></div>}
      {problem}
      {diff && <Diff title={firstLine(t.text, 70)} path={`tickets/${t.id}/diff`} floor={floor} close={() => setDiff(false)} />}
    </article>
  );
}
export const quickToday = (f: { quick: { open: number; today: number } }): string => [f.quick.open ? `${count(f.quick.open, "ticket")} at the quick desk` : "", f.quick.today ? `${count(f.quick.today, "quick fix", "quick fixes")} today` : ""].filter(Boolean).join(", ");
