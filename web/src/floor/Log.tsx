import { useState } from "react";
import type { EventRow } from "../api.ts";
import type { Finding } from "../../../server/core/types.ts";
import { clockTime } from "../project/words.ts";
import { levels } from "../team/Advice.tsx";

const quiet = new Set(["thinking", "reading"]);
/** Advice is logged with its importance in brackets. Say it the way the page does everywhere else. */
const words = (e: EventRow) => (e.type === "advised" || e.type === "found" ? e.text.replace(/^- \[(high|medium|low)\] /gm, (_, l: Finding["level"]) => `- ${levels[l]}: `) : e.text);
/** Some events need a few more words to make sense beside a name. */
const types: Record<string, string> = {
  pictures: "took pictures", "no pictures": "could not take pictures", "tried the page": "tried the page", "sources listed": "checked the source list", "sources missing": "found a gap in the sources", offline: "cannot reach Claude", asleep: "was asleep",
  published: "published to GitHub", updated: "got a newer version", usage: "on your Claude plan", complete: "finished the goal", "tests passed": "ran the tests: passed", "tests failed": "ran the tests: failed",
  "quick fix": "asked for a quick fix", question: "asked", fixed: "finished a quick fix", "too big": "handed over a ticket", "looked back": "looked back at the work", job: "changed a job", learned: "added a lesson",
};
export function Log({ events, who, clear }: { events: EventRow[]; who: string | null; clear: () => void }) {
  const [all, setAll] = useState(false);
  const list = events.filter((e) => (!who || e.actor === who) && (all || who || !quiet.has(e.type))).slice(-120).reverse();
  return (
    <section className="log frame" aria-label="Log">
      <h2>{who ? `${who}'s log` : "Log"} {who ? <button className="quiet" onClick={clear}>Show everyone</button> : <label><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> every step</label>}</h2>
      {list.length === 0 && <p className="empty">Quiet so far.</p>}
      <ol>{list.map((e) => <li key={e.id} className={`ev-${e.type.replace(/ /g, "-")}`}><time>{clockTime(e.ts)}</time><div><b>{e.actor}</b> <i>{types[e.type] ?? e.type}</i><p>{words(e)}</p></div></li>)}</ol>
    </section>
  );
}
