import { useState } from "react";
import type { Finding } from "../../../server/core/types.ts";
import { Portrait } from "../game/Portrait.tsx";
import { count } from "../project/words.ts";

// Importance is said in words and drawn as a shape, so it never depends on color.
export const levels = { high: "Important", medium: "Worth fixing", low: "Minor" } as const;
const order = ["high", "medium", "low"] as const;
const shapes = { high: "M4 0h1v1h1v2h1v2h1v2h1v2H0V7h1V5h1V3h1V1h1zM4 3v3h1V3zM4 7v1h1V7z", medium: "M4 0h1v1h1v1h1v1h1v1h1v1H8v1H7v1H6v1H5v1H4V8H3V7H2V6H1V5H0V4h1V3h1V2h1V1h1z", low: "M3 3h3v3H3z" };

export const byImportance = (list: Finding[]) => [...list].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
export function Findings({ list }: { list: Finding[] }) {
  return (
    <ul className="tm-findings">{byImportance(list).map((f, i) => (
      <li key={i} className={`is-${f.level}`}>
        <span className="rank"><svg viewBox="0 0 9 9" width="18" height="18" shapeRendering="crispEdges" aria-hidden><path fill="currentColor" fillRule="evenodd" d={shapes[f.level]} /></svg>{levels[f.level]}</span>
        <p>{f.what}{f.where && <> <code>{f.where}</code></>}</p>
      </li>
    ))}</ul>
  );
}

interface Note { who: string; title: string; summary: string; findings: Finding[]; later?: number }
/** What advisers said about work that waits for the owner. It informs the decision and never makes it. */
export function AdviceNotes({ list }: { list: Note[] }) {
  if (!list.length) return null;
  return (
    <section className="tm-advice" aria-label="Advice">
      <h4>{list.length === 1 ? `${list[0]!.who} has advice` : "Your advisers have advice"}</h4>
      <p className="for">This is only advice. You decide, and you can merge either way.</p>
      <ul>{list.map((n) => <OneNote key={n.who} n={n} />)}</ul>
    </section>
  );
}
function OneNote({ n }: { n: Note }) {
  const [all, setAll] = useState(false), sorted = byImportance(n.findings), important = sorted.filter((f) => f.level === "high"), shown = all || sorted.length < 3 ? sorted : important.length ? important : sorted.slice(0, 1);
  return (
    <li>
      <Portrait name={n.who} />
      <div>
        <b>{n.who}, {n.title}</b>
        <p>{n.summary}</p>
        {sorted.length > 0 ? <Findings list={shown} /> : <p className="for">Nothing to point out.</p>}
        {shown.length < sorted.length && <button onClick={() => setAll(true)}>Show {count(sorted.length - shown.length, "more point")}</button>}
        {!!n.later && <p className="tm-later">{n.later === 1 ? "One task was" : `${n.later} tasks were`} finished after this advice, so some of it may be settled already.</p>}
      </div>
    </li>
  );
}
