import { useState, type FormEvent } from "react";
import { post, type LessonRow, type OpenState, type Reports } from "../api.ts";
import { Emblem } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { ago, count, names } from "../project/words.ts";
import { hiredHere, link } from "../team/who.ts";
import { useAction } from "../ui/useAction.tsx";
import { useDraft } from "../ui/useDraft.ts";

const LONGEST = 240;
/** What the floor learned. The team suggests, and only what the owner keeps counts. */
export function Handbook({ s, quality }: { s: OpenState; quality: Reports["quality"] | null }) {
  const ideas = s.lessons.filter((l) => l.status === "suggested"), kept = s.lessons.filter((l) => l.kind === "lesson" && l.status === "kept"), { manager, builders, reviewer } = s.floor.crew, hired = hiredHere(s);
  return (
    <>
      <section className="frame rp-part" aria-label="Suggested lessons">
        <h2>To decide {ideas.length > 0 && <b className="rp-count">{ideas.length}</b>}</h2>
        <p className="tm-soft">When something went wrong on the way to a goal, {manager} looks at why and suggests what to remember. Nothing counts until you keep it.</p>
        {ideas.length ? <ul className="rp-ideas">{ideas.map((l) => <li key={l.id}>{l.kind === "lesson" ? <Idea s={s} l={l} /> : l.kind === "remove" ? <Outdated s={s} l={l} /> : <Job s={s} l={l} />}</li>)}</ul> : <p className="empty">Nothing to decide. When everything goes well there is nothing to suggest.</p>}
      </section>
      <section className="frame rp-part" aria-label="The handbook">
        <h2><Emblem id="book" />The handbook</h2>
        <p className="tm-soft">{names([manager, ...builders, reviewer])} read this before every task, and so do contractors and interns. It can never change what they are allowed to do.</p>
        {kept.length > 0 && <ul className="rp-book">{kept.map((l) => <li key={l.id}><Kept s={s} l={l} /></li>)}</ul>}
        {!kept.length && <p className="empty">It is still empty.</p>}
        <Own s={s} />
        {hired.length > 0 && <p className="tm-soft">Specialists also keep notes of their own: {hired.map((e, i) => <span key={e.id}>{i > 0 && ", "}<a href={link(s).who(e.name)}>{e.name}</a></span>)}.</p>}
      </section>
      <Helps quality={quality} />
    </>
  );
}

const useDecide = (s: OpenState, l: LessonRow) => { const a = useAction(); return { ...a, decide: (keep: boolean, text = "") => a.run(() => post(`lessons/${l.id}`, { keep, text }, s.floor.id)) }; };
const By = ({ l }: { l: LessonRow }) => <p className="for">{l.by === "You" ? "Written by you" : `Suggested by ${l.by}`} {ago(l.created_at)}</p>;

function Idea({ s, l }: { s: OpenState; l: LessonRow }) {
  const { busy, decide, problem } = useDecide(s, l), [text, setText] = useDraft(`lesson:${l.id}`, l.text);
  return (
    <article className="card rp-idea"><header><Portrait name={l.by} /><div><h3>Remember this?</h3><By l={l} /></div></header>
      <label>The lesson<textarea rows={2} maxLength={LONGEST} value={text} onChange={(e) => setText(e.target.value)} /></label>
      {l.why && <p><b>Why:</b> {l.why}</p>}{problem}
      <div className="buttons"><button className="main" disabled={busy || text.trim().length < 10} onClick={() => decide(true, text)}>Keep it</button><button disabled={busy} onClick={() => decide(false)}>Drop it</button></div>
    </article>
  );
}
function Outdated({ s, l }: { s: OpenState; l: LessonRow }) {
  const { busy, decide, problem } = useDecide(s, l);
  return (
    <article className="card rp-idea"><header><Portrait name={l.by} /><div><h3>Take this out of the handbook?</h3><By l={l} /></div></header>
      <blockquote>{l.text}</blockquote>{l.why && <p><b>Why:</b> {l.why}</p>}{problem}
      <div className="buttons"><button className="main" disabled={busy} onClick={() => decide(true)}>Take it out</button><button disabled={busy} onClick={() => decide(false)}>Leave it in</button></div>
    </article>
  );
}
function Job({ s, l }: { s: OpenState; l: LessonRow }) {
  const { busy, decide, problem } = useDecide(s, l), [text, setText] = useDraft(`lesson:${l.id}`, l.text), e = s.staff.find((x) => x.id === l.ref);
  return (
    <article className="card rp-idea"><header><Portrait name={e?.name ?? l.by} /><div><h3>A better job description for {e?.name ?? "someone who left"}?</h3><By l={l} /></div></header>
      {l.why && <p><b>Why:</b> {l.why}</p>}
      <div className="rp-both"><div><h4>Now</h4><blockquote>{e?.brief}</blockquote></div><label>New<textarea rows={6} maxLength={3000} value={text} onChange={(ev) => setText(ev.target.value)} /></label></div>{problem}
      <div className="buttons"><button className="main" disabled={busy || !e || text.trim().length < 20} onClick={() => decide(true, text)}>Use the new one</button><button disabled={busy} onClick={() => decide(false)}>Keep the old one</button></div>
    </article>
  );
}
function Kept({ s, l }: { s: OpenState; l: LessonRow }) {
  const { busy, decide, problem } = useDecide(s, l), [text, setText] = useState<string | null>(null);
  if (text !== null) return <form className="rp-edit" onSubmit={async (e) => { e.preventDefault(); if (await decide(true, text)) setText(null); }}><label><span className="pr-hidden">The lesson</span><textarea autoFocus rows={2} maxLength={LONGEST} value={text} onChange={(e) => setText(e.target.value)} /></label>{problem}<div className="buttons"><button className="main" disabled={busy || text.trim().length < 10}>Save</button><button type="button" onClick={() => setText(null)}>Cancel</button></div></form>;
  return <><p>{l.text}</p><div className="rp-does"><button className="quiet" aria-label={`Edit: ${l.text}`} onClick={() => setText(l.text)}>Edit</button><button className="quiet" disabled={busy} aria-label={`Take out: ${l.text}`} onClick={() => decide(false)}>Take out</button></div>{problem}</>;
}
function Own({ s }: { s: OpenState }) {
  const [text, setText] = useDraft(`own-lesson:${s.floor.id}`, ""), { busy, run, problem } = useAction();
  const add = async (e: FormEvent) => { e.preventDefault(); if (await run(() => post("lessons", { text }, s.floor.id))) setText(""); };
  return <form className="rp-edit" onSubmit={add}><label>Add something yourself<textarea rows={2} maxLength={LONGEST} value={text} onChange={(e) => setText(e.target.value)} placeholder="Prices are always shown with two decimals." /></label>{problem}<div><button disabled={busy || text.trim().length < 10}>Add to the handbook</button></div></form>;
}

/** Whether it helps: every finished task as a small square, with a mark where a lesson was kept. */
function Helps({ quality }: { quality: Reports["quality"] | null }) {
  if (!quality?.tasks.length) return null;
  const { tasks, lessons } = quality, share = (list: typeof tasks) => `${list.filter((t) => t.first).length} of ${count(list.length, "task")}`, start = Math.min(...lessons), before = tasks.filter((t) => t.at < start), since = tasks.filter((t) => t.at >= start);
  const marks = new Set(lessons.map((at) => tasks.findIndex((t) => t.at >= at)).filter((i) => i >= 0)), shown = tasks.slice(-80), off = tasks.length - shown.length;
  return (
    <section className="frame rp-part" aria-label="Does it help?">
      <h2>Does it help?</h2>
      <p>{!lessons.length || !before.length || !since.length ? <><b>{share(tasks)}</b> passed the tests and the review at the first try.{!lessons.length && " Once you keep a lesson, you can compare before and after here."}</> : <>At the first try: <b>{share(before)}</b> before your first lesson, and <b>{share(since)}</b> since then.{(before.length < 10 || since.length < 10) && " That is still too few tasks to be sure."}</>}</p>
      <ol className="rp-pips" aria-hidden>{shown.map((t, i) => <li key={i} className={`${t.first ? "is-first" : ""}${marks.has(i + off) ? " is-mark" : ""}`} title={`${t.title}: ${t.first ? "first try" : "needed another try"}`} />)}</ol>
      <p className="rp-key"><span><i className="is-first" /> First try</span><span><i /> Needed another try</span>{marks.size > 0 && <span><i className="is-mark" /> A lesson was kept before this task</span>}</p>
    </section>
  );
}
