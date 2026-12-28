import { useState } from "react";
import type { EventRow } from "../api.ts";

const quiet = new Set(["thinking", "reading"]);
export function Log({ events, who, clear }: { events: EventRow[]; who: string | null; clear: () => void }) {
  const [all, setAll] = useState(false);
  const list = events.filter((e) => (!who || e.actor === who) && (all || who || !quiet.has(e.type))).slice(-120).reverse();
  return (
    <section className="log frame" aria-label="Log">
      <h2>{who ? `${who}'s log` : "Log"} {who ? <button className="quiet" onClick={clear}>Show everyone</button> : <label><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> every step</label>}</h2>
      {list.length === 0 && <p className="empty">Quiet so far.</p>}
      <ol>{list.map((e) => <li key={e.id} className={`ev-${e.type.replace(/ /g, "-")}`}><time>{new Date(e.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time><div><b>{e.actor}</b> <i>{e.type}</i><p>{e.text}</p></div></li>)}</ol>
    </section>
  );
}
