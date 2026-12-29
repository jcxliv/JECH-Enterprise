import { useEffect, useRef, useState, type ReactNode } from "react";
import { post, type LobbyState, type Mode, type Offer } from "../api.ts";
import { KindTag } from "../building/kind.tsx";
import { paperOf } from "../floor/rooms.ts";
import { Emblem, Icon } from "../game/Art.tsx";
import { Bedtime, moment, StartField, timeProblem, toField } from "../mission/Tonight.tsx";
import { AsksField, chosen, Hires, type Picked } from "../open/fields.tsx";
import { at } from "../place.ts";
import { atTime, count, firstLine } from "../project/words.ts";
import { useAction } from "../ui/useAction.tsx";
import { leave, useForm } from "../ui/useDraft.ts";
import { OpenCard } from "./OpenCard.tsx";

/** What a card tells the message it belongs to, so one button can say yes to all of them. */
export interface Ready { /** Says yes with what is on the card now. False if that did not work. */ yes: () => Promise<boolean>; /** Works while the owner sleeps. */ night: { autopilot: boolean; later: boolean } | null }
export interface CardProps { s: LobbyState; o: Offer; /** Sends an answer. True if it arrived. */ answer: (body: object) => Promise<boolean>; /** Answers yes. With something still missing it says so on the card instead. */ agree: (lacks: string, body: object) => Promise<boolean>; /** The owner said yes to a card that lacks something. */ asked: boolean;
  busy: boolean; problem: ReactNode; tell: (r: Ready) => void; /** With more cards, the bedtime list is shown once for all of them. */ alone: boolean; /** Free names that earlier cards already use. */ skip: number }

let answeredAt = 0;
/** Something Valerie suggests. The owner can change it, and nothing happens before they agree. */
function Suggestion({ s, deskId, o, tell, alone, skip }: Pick<CardProps, "s" | "o" | "alone" | "skip"> & { deskId: number; tell: (id: number, r: Ready | null) => void }) {
  const { busy, run, problem } = useAction(), [asked, setAsked] = useState(false), open = o.status === "open";
  useEffect(() => { if (!open) tell(o.id, null); }, [open]);
  const answer = (body: object) => run(async () => { answeredAt = Date.now(); const r = await post(`desk/${deskId}/offers/${o.id}`, body); if (r.note && r.floor) leave(`note:${r.floor}`, r.note); answeredAt = Date.now(); });
  const agree = async (lacks: string, body: object) => { setAsked(!!lacks); return !lacks && await answer({ ok: true, ...body }); };
  const card: CardProps = { s, o, answer, agree, asked, busy, problem, alone, skip, tell: (r) => tell(o.id, r) };
  return !open ? <Answered s={s} o={o} /> : o.action === "work" ? <WorkCard {...card} /> : o.action === "open" ? <OpenCard {...card} /> : o.action === "fix" ? <FixCard {...card} /> : <MoveCard {...card} />;
}

export const No = ({ busy, answer, children = "No, thanks" }: Pick<CardProps, "busy" | "answer"> & { children?: string }) => <button type="button" disabled={busy} onClick={() => answer({ ok: false })}>{children}</button>;
export const Lacks = ({ text }: { text: string }) => <p className="error" role="alert">{text}</p>;
export const paper = (floorId: number) => ({ ["--paper" as string]: paperOf(floorId || 6).wall });

function Answered({ s, o }: { s: LobbyState; o: Offer }) {
  const ref = useRef<HTMLElement>(null);
  // The button that was pressed went away with its card, so the keyboard goes on from the answer.
  useEffect(() => { if (Date.now() - answeredAt < 3000 && document.activeElement === document.body) ref.current?.focus({ preventScroll: true }); }, []);
  const f = s.building.find((x) => x.id === o.floorId), name = f?.name ?? o.floor, line = f?.queue ?? 0, planned = (o.work?.start_at ?? 0) > Date.now() ? o.work!.start_at! : 0;
  const what = o.action === "fix" ? firstLine(o.text ?? "", 90) : o.action === "work" ? firstLine(o.work!.text, 90) : o.action === "open" ? `Open ${o.open!.name}` : o.action === "reopen" ? "Open it again" : "Close it";
  const said = {
    started: o.action === "fix" ? <><b>At the quick desk.</b> An intern takes it. You hear from Valerie when it is done.</> : <><b>Started.</b> {f?.crew.manager ?? "The team"} makes a plan first. It appears under Needs you if you want to see plans.</>,
    queued: planned ? <><b>Planned.</b> It starts {atTime(planned)}.</> : <><b>Waiting in line.</b> It starts by itself when {name} is done with the work before it{line > 1 ? `, after ${count(line - 1, "other thing")}` : ""}.</>,
    opened: o.action === "reopen" ? <><b>{name} is open again,</b> with its history and its people.</> : <><b>{name} is open.</b> {o.work?.text ? "The team is planning its first goal." : "It is ready for its first goal."}</>,
    closed: <><b>{name} is closed.</b> The project and its history are kept. You find it under Closed projects.</>,
  };
  return (
    <article ref={ref} tabIndex={-1} className={`lb-offer is-${o.status}`} style={paper(o.floorId)}>
      <header><span className="on">{name}</span><strong>{what}</strong></header>
      {o.status === "declined" ? <p>You said no to this.</p>
        : <p role="status">{planned ? <Emblem id="moon" zoom={1.5} /> : <Icon kind={o.result === "queued" ? "turn" : "done"} color={o.result === "queued" ? "#ffcb5c" : "#7fe0a8"} />} <span>{o.result ? said[o.result] : <>You gave this to {name}.</>} {f && <a href={at(f.id).home}>Go to {f.name}</a>}</span></p>}
    </article>
  );
}

/** A small change for a floor's quick desk. */
function FixCard({ s, o, answer, agree, asked, busy, problem, tell }: CardProps) {
  const f = s.building.find((x) => x.id === o.floorId), [d, set] = useForm(`offer:${o.id}`, { text: o.text ?? "" }), lacks = !f ? `${o.floor} is closed. Open it again to use this suggestion.` : !d.text.trim() ? "Say what should change." : "";
  const yes = () => agree(lacks, { text: d.text });
  useEffect(() => tell({ yes, night: null }));
  return (
    <article className="card lb-offer" style={paper(o.floorId)}>
      <header><Emblem id="bell" /><div><span className="on">{f?.name ?? o.floor}</span><h3>A quick fix</h3></div></header>
      {o.why && <p>{o.why}</p>}
      <label>What should change<textarea rows={3} maxLength={2000} value={d.text} onChange={(e) => set({ text: e.target.value })} /></label>
      <p className="for">An intern makes it and it is tested and reviewed, next to whatever the team is doing. {s.settings.company["quick.merge"] === "ask" ? "Then you decide whether it goes in." : "Then it goes into the project by itself, and you can undo it."}</p>
      {asked && lacks && <Lacks text={lacks} />}{problem}
      <div className="buttons"><button className="main" disabled={busy} onClick={yes}>Yes, fix it</button><No busy={busy} answer={answer} /></div>
    </article>
  );
}

/** Work for a floor that is open. */
function WorkCard({ s, o, answer, agree, asked, busy, problem, tell, alone, skip }: CardProps) {
  const work = o.work!, f = s.building.find((x) => x.id === o.floorId), mission = work.kind === "mission";
  const [d, set] = useForm(`offer:${o.id}`, { text: work.text, finish: work.finish, mode: work.mode, at: work.start_at && work.start_at > Date.now() ? toField(work.start_at) : null, names: {}, without: [] } as Picked & { text: string; finish: string; mode: Mode; at: string | null });
  const later = mission && d.at !== null, wrong = later ? timeProblem(d.at) : "", busyFloor = !!f && (f.state !== "free" || f.queue > 0) && !f.problem, autopilot = d.mode === "autopilot";
  const lacks = !f ? `${o.floor} is closed. Open it again to use this suggestion.` : !d.text.trim() ? "Say what the team should do." : mission && !d.finish.trim() ? "Say when it is finished." : wrong;
  // A time in the past means right away, also where a later one was suggested.
  const yes = () => agree(lacks, { text: d.text, mode: d.mode, ...(mission ? { finish: d.finish, startAt: later ? moment(d.at) : Date.now() } : {}), hires: chosen(s, o.hires, d, skip) });
  const night = mission && (autopilot || later) ? { autopilot, later } : null;
  useEffect(() => tell({ yes, night }));
  const { max_hours, max_tasks, max_contractors } = work;
  return (
    <article className="lb-offer card" style={paper(o.floorId)} aria-label={`Suggestion for ${o.floor}`}>
      <header><span className="on">{f?.name ?? o.floor}</span><h3>{mission ? "A mission" : "A goal"}</h3></header>
      {o.why && <p>{o.why}</p>}
      <label>What the team will do<textarea rows={Math.min(7, 2 + Math.floor(d.text.length / 46))} maxLength={4000} value={d.text} onChange={(e) => set({ text: e.target.value })} /></label>
      {mission && <label>Finished when<textarea rows={Math.min(5, 2 + Math.floor(d.finish.length / 46))} maxLength={2000} value={d.finish} onChange={(e) => set({ finish: e.target.value })} /></label>}
      <AsksField mode={d.mode} set={(mode) => set({ mode })} autopilot={mission && (work.mode === "autopilot" || !!f?.tested || f?.checks === "sources")} />
      {mission && <StartField name={`start-${o.id}`} at={d.at} set={(at) => set({ at })} now={busyFloor ? "When it is their turn" : "Now"} says={busyFloor ? "After the work that is there already" : "As soon as you say yes"} />}
      {mission && <p className="for">Stops after {count(max_hours, "hour")} or {count(max_tasks, "task")}, whichever comes first.{autopilot && ` May bring in ${max_contractors ? `up to ${count(max_contractors, "contractor")}` : "no contractors"} without asking.`}</p>}
      <Hires s={s} jobs={o.hires} picked={d} set={set} skip={skip} title="She would also hire" foot={`They stay for good and work on ${o.floor}. Hiring costs nothing by itself.`} />
      {alone && night && <Bedtime {...night} />}
      {!f && <p className="warn">{o.floor} is closed. Open it again to use this suggestion.</p>}
      {busyFloor && !later && <p className="lb-later"><Icon kind="turn" color="#7a5a12" /> {f.name} is busy, so this will wait in line and start by itself.</p>}
      {asked && f && lacks ? <Lacks text={lacks} /> : problem}
      <div className="buttons"><button type="button" className="main" disabled={busy || !!lacks} onClick={yes}>{busy ? "One moment…" : later && !wrong ? `Plan it for ${atTime(moment(d.at)!).replace(/^at /, "")}` : busyFloor ? `Add to ${o.floor}'s line` : `Give it to ${o.floor}`}</button><No busy={busy} answer={answer} /></div>
    </article>
  );
}

/** Opening a floor that was closed, or closing one. */
function MoveCard({ s, o, answer, busy, problem, tell }: CardProps) {
  const again = o.action === "reopen", was = again ? s.past.find((x) => x.id === o.floorId) : s.building.find((x) => x.id === o.floorId), yes = () => answer({ ok: true });
  useEffect(() => tell({ yes, night: null }));
  return (
    <article className="lb-offer card" style={paper(o.floorId)} aria-label={`Suggestion for ${o.floor}`}>
      <header><span className="on">{o.floor}</span><h3>{again ? "Open it again" : "Close this floor"}</h3></header>
      {o.why && <p>{o.why}</p>}
      {was && <p className="lb-which"><KindTag kind={was.kind} /> <code>{was.shown}</code></p>}
      <p className="for">{again ? "Its history, level, people and notes come back as they were." : "The project and its history are kept, and so are the people's notes. You can open it again whenever you like."}</p>
      {problem}
      <div className="buttons"><button type="button" className="main" disabled={busy} onClick={yes}>{busy ? "One moment…" : again ? `Open ${o.floor} again` : `Close ${o.floor}`}</button><No busy={busy} answer={answer} /></div>
    </article>
  );
}

/** All suggestions of one message, and one button for an owner who likes every one of them. */
export function Suggestions({ s, deskId, offers }: { s: LobbyState; deskId: number; offers: Offer[] }) {
  const cards = useRef(new Map<number, Ready>()), [nights, setNights] = useState<NonNullable<Ready["night"]>[]>([]), [state, setState] = useState<"" | "busy" | "partly">("");
  const open = offers.filter((o) => o.status === "open"), many = open.length > 1, all = many ? open.length === 2 ? "Yes to both" : `Yes to all ${open.length}` : "";
  const tell = (id: number, r: Ready | null) => {
    if (r) cards.current.set(id, r); else cards.current.delete(id);
    const next = [...cards.current.values()].flatMap((c) => c.night ?? []);
    setNights((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  };
  // One after the other, so each answer counts what the one before it changed.
  const yes = async () => {
    setState("busy");
    let failed = 0;
    for (const o of open) if (!(await cards.current.get(o.id)?.yes())) failed++;
    setState(failed ? "partly" : "");
  };
  let hired = 0;
  return (
    <>
      <div className="lb-offers">{offers.map((o) => { const skip = hired; if (o.status === "open") hired += o.hires.length; return <Suggestion key={o.id} s={s} deskId={deskId} o={o} tell={tell} alone={!many} skip={skip} />; })}</div>
      {many && <div className="lb-all">
        {nights.length > 0 && <Bedtime autopilot={nights.every((n) => n.autopilot)} later={nights.some((n) => n.later)} />}
        <button type="button" className="main" disabled={state === "busy"} onClick={yes}>{state === "busy" ? "One moment…" : all}</button><small>As they are on the cards now, with everything you changed.</small>
      </div>}
      {state === "partly" && open.length > 0 && <p className="lb-later is-partly" role="status"><Icon kind="waiting" color="#b5480f" /> {open.length === 1 ? "One card needs" : `${open.length} cards need`} another look. It says why.</p>}
    </>
  );
}
