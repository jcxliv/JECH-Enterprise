import { useEffect, useRef, useState, type ReactNode } from "react";
import type { OpenState, StaffView } from "../api.ts";
import { Portrait } from "../game/Portrait.tsx";
import { XpBar } from "../game/XpBar.tsx";
import { count, firstLine } from "../project/words.ts";
import { Brief } from "./Brief.tsx";
import { Gallery, HireForm, Signs } from "./Hire.tsx";
import { JoinHere, Offer, PersonPage, status } from "./PersonPage.tsx";
import { MAX_STAFF } from "./presets.ts";
import { go } from "../place.ts";
import { coreTeam, crewOf, firstHires, freeName, gallery, hiredHere, hiredOne, isFull, link, temporary, worksHere, type Someone } from "./who.ts";

/** Everyone who works here. `path` is what follows #team in the address, so Back works as expected. */
export function TeamRoom({ s, path }: { s: OpenState; path: string[] }) {
  const [page, id] = path, box = useRef<HTMLElement>(null), opened = useRef(false);
  const [note, setNote] = useState<{ text: string; at: string } | null>(null);
  const here = path.join("/");
  useEffect(() => {
    // Start each page at its top, and tell screen readers which page it is.
    if (opened.current || page) { if (page !== "brief") scrollTo(0, 0); box.current?.querySelector<HTMLElement>("h2[tabindex]")?.focus({ preventScroll: true }); }
    opened.current = true;
    setNote((n) => (n && n.at !== here && n.at !== "next" ? null : n && { ...n, at: here }));
  }, [here]);
  // "next" keeps a message through the one move that follows it.
  const say = (text: string) => setNote({ text, at: "next" });
  return (
    <main className="room tm-room" ref={box}>
      {note && <p className="tm-note" role="status">{note.text} <button className="quiet" onClick={() => setNote(null)}>Close</button></p>}
      {page === "hire" && id ? <HireForm key={id} s={s} id={id} hired={(name) => { say(`${name} is hired. Welcome aboard!`); go(link(s).who(name)); }} />
        : page === "hire" ? <Gallery s={s} />
        : page === "who" && id ? <PersonPage key={id} s={s} name={id} say={say} />
        : <Roster s={s} say={say} brief={page === "brief"} />}
    </main>
  );
}

function Card({ s, p }: { s: OpenState; p: Someone }) {
  const e = p.staff, task = s.tasks.find((t) => t.id === p.now?.taskId)?.title;
  return (
    <a className="tm-card" href={link(s).who(p.name)}>
      <Portrait name={p.name} />
      <span className="name"><strong>{p.name}</strong><span className="lv">Lv {p.level}</span></span>
      <span className="role">{p.title}</span>
      <XpBar level={p} label={`${p.name}'s XP`} />
      {e && <Signs e={e} />}
      <span className={`tm-now ${p.now?.activity ?? "away"}`}>{status(s, p, task).replace(/\. Uses.*/, "")}</span>
    </a>
  );
}

function Roster({ s, say, brief }: { s: OpenState; say: (text: string) => void; brief: boolean }) {
  const hired = hiredHere(s), { builders, scouts } = temporary(s), crew = crewOf(s);
  const visiting = [...builders, ...scouts].filter((e) => e.status !== "left"), past = builders.filter((e) => e.status === "left"), asked = scouts.filter((e) => e.status === "left");
  const away = s.staff.filter((e) => e.kind === "full" && !worksHere(s, e));
  const cards = (list: Someone[], kind = "") => <ul className={`tm-cards ${kind}`}>{list.map((p) => <li key={p.name}><Card s={s} p={p} /></li>)}</ul>;
  const row = (e: StaffView, says: string, action: ReactNode) => <li key={e.id}><Portrait name={e.name} /><div><a href={link(s).who(e.name)}><strong>{e.name}</strong></a><small>{says}</small></div>{!isFull(s) && action}</li>;
  return (
    <div className="tm-roster">
      <section className="frame" aria-labelledby="hired">
        <h2 id="hired">Hired specialists <b>{hired.length} of {MAX_STAFF}</b>{hired.length > 0 && !isFull(s) && <a className="button main" href={link(s).hire()}>Hire someone</a>}</h2>
        {hired.length === 0 ? <NobodyYet s={s} /> : <>
          <p className="tm-soft">They work only when needed. Someone who is free uses none of your Claude plan.</p>
          {cards(hired.map((e) => hiredOne(s, e)))}
          {isFull(s) && <p className="tm-soft">Every desk is taken. To hire someone else, open a person above and move them to another floor or let them go.</p>}
        </>}
      </section>
      <Brief s={s} open={brief} />
      {visiting.length > 0 && <section className="frame" aria-labelledby="visiting"><h2 id="visiting">Contractors here now</h2><p className="tm-soft">They came for the current goal, and leave when their part is done.</p>{cards(visiting.map((e) => hiredOne(s, e)))}</section>}
      <section className="frame" aria-labelledby="core"><h2 id="core">Core team</h2><p className="tm-soft">The four people who came with this floor. {crew.manager} plans, {crew.builders} build, and {crew.reviewer} reviews.</p>{cards(coreTeam(s), "core")}</section>
      {away.length > 0 && <section className="frame" aria-labelledby="away"><h2 id="away">Not on this floor</h2><p className="tm-soft">They work for the company, but not on {s.floor.name}.</p>
        <ul className="tm-past">{away.map((e) => row(e, `${e.title}. ${status(s, hiredOne(s, e))}.`, <JoinHere s={s} e={e} />))}</ul></section>}
      {past.length > 0 && <section className="frame" aria-labelledby="past"><h2 id="past">Past contractors</h2><p className="tm-soft">Liked someone's work? They can come back for good.</p>
        <ul className="tm-past">{past.map((e) => row(e, `${e.title}. ${e.count ? `${count(e.count, "merged task")}.` : "Nothing merged yet."}`, <Offer s={s} e={e} say={say} />))}</ul></section>}
      {asked.length > 0 && <details className="frame tm-asked"><summary>{count(asked.length, "investigator")} came to answer a question, and left again</summary>
        <ul className="tm-past">{asked.map((e) => row(e, `${e.title}. Asked: ${firstLine(e.why)}`, null))}</ul></details>}
    </div>
  );
}

function NobodyYet({ s }: { s: OpenState }) {
  return (
    <>
      <p>A specialist is an extra team member with one job, such as checking the project against its goals or finding what the tests miss. They step in only when there is work for them, and cost nothing while they wait.</p>
      <h3>Good first hires</h3>
      <ul className="tm-first">{firstHires.map((id, i) => { const p = gallery.find((x) => x.id === id)!; return <li key={id}><a className="tm-offer" href={link(s).hire(id)}><Portrait name={freeName(s, i)} full /><span className="about"><strong>{p.title}</strong><span>{p.about}</span></span></a></li>; })}</ul>
      <p><a className="button main" href={link(s).hire()}>See everyone you can hire</a></p>
    </>
  );
}
