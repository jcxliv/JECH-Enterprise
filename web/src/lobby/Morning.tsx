import { post, type FloorDigest, type LobbyState } from "../api.ts";
import { stamp } from "../floor/emblems.ts";
import { dark, light, Pix } from "../floor/pix.ts";
import { paperOf, phaseOf, sky } from "../floor/rooms.ts";
import { Icon, Picture } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { at } from "../place.ts";
import { visit } from "../project/ProjectRoom.tsx";
import { TEXTS } from "../project/Read.tsx";
import { ago, count, firstLine, names } from "../project/words.ts";
import { useAction } from "../ui/useAction.tsx";

/** The view from the owner's own desk, with something warm to drink. */
function view(hour: number): Pix {
  const p = new Pix(104, 60), wall = "#7f5f94", frame = "#f4e6cc";
  p.box(0, 0, 104, 60, wall);
  for (let x = 3; x < 104; x += 8) p.box(x, 0, 3, 46, light(wall, 0.12));
  p.box(14, 4, 76, 40, dark(frame, 0.45)).box(15, 5, 74, 38, frame);
  sky(p, 18, 8, 68, 32, phaseOf(hour), 4);
  p.box(51, 8, 2, 32, frame).box(18, 20, 68, 1, frame);
  for (const x of [10, 85]) p.box(x, 3, 9, 38, "#d8604f").box(x + 2, 3, 1, 38, "#a8413f").box(x + 5, 3, 1, 38, "#e9826a");
  p.box(6, 1, 92, 3, "#7d4a34").slab(0, 46, 104, 6, 8, "#d39a5c");
  stamp(p.shadow(33, 51, 7, 2), 27, 38, "cup");
  // Last night's papers, ready to read.
  for (let i = 0; i < 3; i++) p.box(58 + i, 47 - i * 2, 20, 2, i % 2 ? "#e2d6c2" : "#fffaf0");
  return p.box(62, 42, 12, 1, "#b9a9c4");
}
const views = new Map<string, Pix>();
const viewNow = (hour: number) => { const phase = phaseOf(hour); if (!views.has(phase)) views.set(phase, view(hour)); return views.get(phase)!; };

/** What happened while the owner was away. It stays until they say that they have seen it. */
export function Morning({ s }: { s: LobbyState }) {
  const { busy, run, problem } = useAction(), d = s.digest!, hour = new Date().getHours(), done = d.floors.reduce((n, f) => n + f.done.length, 0), met = d.floors.flatMap((f) => f.missions).filter((m) => m.finished).length;
  return (
    <section className="frame lb-morning" aria-labelledby="morning">
      <header>
        <Picture className="view-now" zoom={2} pix={viewNow(hour)} />
        <div><h2 id="morning">Good {hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}!</h2>
          <p className="lead">{done ? <>Your {d.floors.length === 1 ? "team" : "teams"} finished <b>{count(done, "task")}</b> while you were away{met > 0 && <>, and {met === 1 ? "a mission is" : `${met} missions are`} complete</>}.</> : <>Your {d.floors.length === 1 ? "team" : "teams"} stopped before anything was finished. Here is why.</>}</p>
          <small>Since you last looked, {ago(d.since)}.{d.waited > 0 && ` ${count(d.waited, "minute")} went into waiting for your Claude plan. That cost the missions no time.`}</small></div>
      </header>
      <div className="news">{d.floors.map((f) => <News key={f.floorId} s={s} f={f} />)}</div>
      {problem}
      <div className="buttons"><button className="main" disabled={busy} onClick={() => run(() => post("digest/seen"))}>Got it</button><small>This summary goes away. Everything stays in each floor's log.</small></div>
    </section>
  );
}

const FEW = 4;
function News({ s, f }: { s: LobbyState; f: FloorDigest }) {
  const last = f.missions.at(-1)!, finished = last.finished, task = (t: FloorDigest["done"][number], i: number) => <li key={i}><Portrait name={t.who} /><span>{t.title}<small>{t.who}</small></span></li>;
  return (
    <article className="card" style={{ ["--paper" as string]: paperOf(f.floorId).wall }} aria-label={f.floor}>
      <header><span className="on">{f.floor}</span><h3>{firstLine(last.text, 130)}</h3></header>
      <p className={`verdict${finished ? " is-met" : ""}`}><Icon kind={finished ? "star" : "turn"} color={finished ? "#a86a00" : "#66506d"} /><b>{finished ? "Finished: it does what you asked for" : f.done.length ? "Partly done" : "Not finished"}</b></p>
      {last.report && <p className="report">{last.report}</p>}
      {f.done.length > 0 && <div><h4>Done</h4><ul className="did">{f.done.slice(0, FEW).map(task)}</ul>{f.done.length > FEW && <details><summary>And {f.done.length - FEW} more</summary><ul className="did">{f.done.slice(FEW).map(task)}</ul></details>}</div>}
      {f.skipped.length > 0 && <div><h4>Skipped</h4><ul>{f.skipped.map((t, i) => <li key={i}>{t.title}{t.why && <small>{t.why}</small>}</li>)}</ul></div>}
      {(f.joined.length > 0 || f.refused > 0) && <p className="for">{f.joined.length > 0 && `Came to help: ${names(f.joined.map((x) => x.replace(/^(.+?), (.+)$/, "$1 ($2)")))}. `}{f.refused > 0 && `${count(f.refused, "request")} ${f.refused === 1 ? "was" : "were"} refused, because you were not there to decide.`}</p>}
      <Next s={s} f={f} />
    </article>
  );
}
/** One clear thing to do about it. */
function Next({ s, f }: { s: LobbyState; f: FloorDigest }) {
  const id = f.floorId, home = at(id).home, card = s.building.find((x) => x.id === id), texts = card && TEXTS[card.kind], merge = s.needs.some((n) => n.floor_id === id && n.kind === "merge"), complete = f.missions.at(-1)!.status === "complete" && f.done.length > 0;
  return <div className="buttons">{merge ? <><a className="button main" href={home}>Look at the work and merge it</a><button onClick={() => visit(id, texts ? { view: "read" } : { view: "try", version: "work" })}>{texts?.read ?? "Try it first"}</button></>
    : f.needs > 0 ? <a className="button main" href={home}>Answer what the team asks</a>
    : complete ? <button className="main" onClick={() => visit(id, texts ? { view: "read" } : { view: "try" })}>{texts?.read ?? "Try it"}</button>
    : <a className="button main" href={home}>Decide what comes next</a>}</div>;
}
