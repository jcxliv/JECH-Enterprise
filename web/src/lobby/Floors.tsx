import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CHIEF, everyone } from "../../../server/core/names.ts";
import { post, type FloorCard, type LobbyState } from "../api.ts";
import { checkWords, family, isDepartment, KindTag } from "../building/kind.tsx";
import { lampOf, needsWords, stateWords, threadOf } from "../building/words.ts";
import { inAWord, waitsForTurn } from "../floor/doing.ts";
import { Emblem } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { useLooks } from "../game/looks.ts";
import { at, settingsAt } from "../place.ts";
import { useWide } from "../project/data.ts";
import { atTime, count, firstLine, names } from "../project/words.ts";
import { quickToday } from "../quick/QuickDesk.tsx";
import { useAction } from "../ui/useAction.tsx";
import { cutaway, SLICE, type Slice } from "./cutaway.ts";
import { talk } from "./Valerie.tsx";

function Picture({ f, w, hour }: { f: Slice; w: number; hour: number }) {
  const ref = useRef<HTMLCanvasElement>(null), looks = useLooks();
  const key = JSON.stringify([f.people.map((p) => [p.name, p.activity, waitsForTurn(p)]), f.paused, f.problem, f.id, f.kind]);
  const pix = useMemo(() => cutaway(f, w, hour), [key, w, hour, looks]);
  useEffect(() => { ref.current!.getContext("2d")!.drawImage(pix.canvas, 0, 0); }, [pix]);
  return <canvas ref={ref} className="slice" width={w} height={SLICE} aria-hidden />;
}
/** Whoever is neither on the core team nor employed is a visitor. Visiting advisers are investigators, who only read. */
function withVisitors(s: LobbyState, f: FloorCard): Slice {
  const known = new Set([...everyone(f.crew), ...s.staff.map((e) => e.name)]);
  return { ...f, people: f.people.map((p) => { const visitor = !known.has(p.name); return { ...p, visitor, activity: visitor && p.role === "adviser" && p.activity === "reviewing" ? "reading" : p.activity }; }) };
}
/** The end of a long path, which is the part that tells folders apart. */
const tail = (path: string) => { const parts = path.split(/[\\/]/), mark = path.includes("\\") ? "\\" : "/"; return path.length > 36 && parts.length > 3 ? `…${mark}${parts.slice(-2).join(mark)}` : path; };
/** Who does what right now, in words. */
function peopleWords(f: Slice): string {
  const busy = f.people.filter((p) => p.activity !== "idle" || waitsForTurn(p));
  return names(busy.slice(0, 4).map((p) => `${p.name} is ${inAWord(p)}`)) + (busy.length > 4 ? `, and ${busy.length - 4} more are busy` : "");
}

/** The building as a stack of floors, in the owner's order, with the lobby below. Each floor is a way up. */
export function Floors({ s, children }: { s: LobbyState; children: ReactNode }) {
  const [arranging, setArranging] = useState(false), wide = useWide("(min-width: 700px)"), [hour, setHour] = useState(new Date().getHours());
  useEffect(() => { const t = setInterval(() => setHour(new Date().getHours()), 60_000); return () => clearInterval(t); }, []);
  const many = s.building.length > 1, { limit, busy, inLine } = s.office;
  if (!s.building.length) return <div className="lb-house">{children}</div>;
  return (
    <>
      <header className="lb-head">
        <h2>Your floors</h2>
        <p>{busy ? `${busy} of ${count(limit, "person", "people")} at work` : "Nobody is at work right now"}{inLine > 0 && `, ${inLine} waiting for a turn`}</p>
        <button className="lb-ask" onClick={talk}><Portrait name={CHIEF} />Talk to {CHIEF}</button>
        <button className={arranging ? "main" : ""} aria-pressed={arranging} onClick={() => setArranging(!arranging)}>{arranging ? "Done" : "Arrange floors"}</button>
      </header>
      {arranging && <p className="lb-why">{many ? <><b>Higher floors go first.</b> At most {count(limit, "person", "people")} can work at once in the whole building. When there is not enough room for everyone, floors at the top get the next free turn. <a href={settingsAt(0, "people.atOnce")}>Change how many can work at once</a></> : "With more floors, you can choose here which one goes first when people wait for a turn."}</p>}
      <div className="lb-house">
        <ol>{s.building.map((f, i) => <Storey key={f.id} s={s} f={withVisitors(s, f)} at={i} arranging={arranging} w={wide ? 226 : 172} hour={hour} />)}</ol>
        {children}
      </div>
    </>
  );
}

function Storey({ s, f, at: i, arranging, w, hour }: { s: LobbyState; f: Slice; at: number; arranging: boolean; w: number; hour: number }) {
  const { busy, run, problem } = useAction(), up = useRef<HTMLButtonElement>(null), down = useRef<HTMLButtonElement>(null), moved = useRef(0), last = s.building.length - 1;
  // Moving a row takes the keyboard away from its button, so give it back.
  useEffect(() => { if (!moved.current) return; const first = moved.current < 0 ? up : down, other = moved.current < 0 ? down : up; moved.current = 0; (first.current?.disabled ? other : first).current?.focus(); }, [i]);
  const move = (by: number) => !busy && run(async () => { const ids = s.building.map((x) => x.id); ids.splice(i, 1); ids.splice(i + by, 0, f.id); moved.current = by; await post("floors/order", { ids }); });
  const { done, total } = f.tasks, people = peopleWords(f), checks = checkWords(f.checks, f.tested), kin = family(s.building, f.repo), others = kin.filter((x) => x.id !== f.id), line = f.queue - (f.startsAt ? 1 : 0);
  // A thread down the side ties departments to their project, also where other floors are in between.
  const thread = threadOf(s.building, f), below = s.building[i + 1]?.repo === f.repo;
  const body = <>
    <span className="view"><i className={`lamp is-${lampOf(f, s.office)}`} /><Picture f={f} w={w} hour={hour} /></span>
    <span className="about">
      <span className="name"><strong>{f.name}</strong><span className="lv">Lv {f.level}</span>{f.needs > 0 && <b className="needs">{needsWords(f.needs)}</b>}</span>
      <span className="kindline"><KindTag kind={f.kind} />{checks && <i>{checks}</i>}{others.length > 0 && <span className="kin">{isDepartment(f) && kin[0]!.id !== f.id ? `for ${kin[0]!.name}` : `with ${names(others.map((x) => x.name))}`}</span>}<span className="path" title={f.shown}>{tail(f.shown)}</span></span>
      <span className="state"><span>{f.problem || (f.startsAt && f.state === "free" ? "" : stateWords(f, s.office))}{line > 0 && <em>, {line} more in line</em>}{f.startsAt && !f.problem && <span className="later"><Emblem id="moon" zoom={1.5} /> {f.state === "free" ? "Starts" : "More starts"} {atTime(f.startsAt)}</span>}</span>{total > 0 && <progress max={total} value={done} aria-label={`${done} of ${count(total, "task")} done`} />}</span>
      {f.doing ? <span className="doing">{f.milestone ? <b>Milestone {f.milestone}: </b> : ""}{firstLine(f.doing, 110)}</span> : !f.problem && !f.paused && !f.startsAt && <span className="doing is-free">Ready for a goal. {f.crew.manager} runs this floor.</span>}
      {quickToday(f) && <span className="quick">{quickToday(f)}</span>}
      {people && <span className="people" title={people}>{people}</span>}
    </span>
  </>;
  return (
    <li className={`storey is-${lampOf(f, s.office)}${thread ? " is-kin" : ""}${below ? " is-tied" : ""}`} style={thread}>
      {arranging ? <div className="way">{body}</div> : <a className="way" href={at(f.id).home}>{body}</a>}
      {arranging && <div className="moves">
        {last > 0 && <><button ref={up} disabled={i === 0} aria-label={`Move ${f.name} up`} title="Move up" onClick={() => move(-1)}><Arrow up /></button>
          <button ref={down} disabled={i === last} aria-label={`Move ${f.name} down`} title="Move down" onClick={() => move(1)}><Arrow /></button></>}
        <CloseFloor id={f.id} name={f.name} />
        {problem}
      </div>}
    </li>
  );
}
const Arrow = ({ up }: { up?: boolean }) => <svg viewBox="0 0 9 6" width="18" height="12" shapeRendering="crispEdges" aria-hidden style={up ? { transform: "scaleY(-1)" } : undefined}><path fill="currentColor" d="M0 0h9v2H8v1H7v1H6v1H5v1H4V5H3V4H2V3H1V2H0z" /></svg>;

/** Closing keeps everything, so the owner can always come back to it. */
export function CloseFloor({ id, name, closed }: { id: number; name: string; closed?: () => void }) {
  const [sure, setSure] = useState(false), { busy, run, problem } = useAction();
  if (!sure) return <button className="quiet" onClick={() => setSure(true)}>Close this floor</button>;
  return (
    <div className="lb-close" role="group" aria-label={`Close ${name}`}>
      <p>Close {name}? The project, its history, level and people's notes are kept. You can open it again from the lobby.</p>
      <div className="buttons"><button className="danger" disabled={busy} onClick={async () => { if (await run(() => post("floor/leave", {}, id))) closed?.(); }}>{busy ? "Closing…" : `Close ${name}`}</button><button autoFocus onClick={() => setSure(false)}>Keep it open</button></div>
      {problem}
    </div>
  );
}
