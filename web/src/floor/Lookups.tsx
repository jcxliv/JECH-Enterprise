import { useState } from "react";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import type { Advice, OpenState } from "../api.ts";
import { firstLine } from "../project/words.ts";
import { Findings } from "../team/Advice.tsx";
import { waitsForTurn } from "./doing.ts";

/** Questions that investigators looked into for the current goal, with their answers. */
export function Lookups({ s }: { s: OpenState }) {
  const list = s.advice.filter((a) => a.trigger === "scout" && a.goal_id !== null && a.goal_id === s.goal?.id);
  if (!list.length) return null;
  return (
    <section className="frame lookups" aria-labelledby="lookups">
      <h2 id="lookups">Looked into</h2>
      <p className="empty">Investigators come for one question. They only read, and leave when they have answered.</p>
      <ul>{list.map((a) => <Lookup key={a.id} s={s} a={a} />)}</ul>
    </section>
  );
}

function Lookup({ s, a }: { s: OpenState; a: Advice }) {
  const e = s.staff.find((x) => x.id === a.employee_id), name = e?.name ?? "An investigator", now = s.agents.find((x) => x.name === name), running = a.status === "running";
  const [open, setOpen] = useState(running);
  // The log knows who sent them.
  const asker = e && /, to look into something for ([^:]+):/.exec(s.events.find((v) => v.type === "joined" && v.actor === e.name)?.text ?? "")?.[1];
  return (
    <li><details open={open} onToggle={(ev) => setOpen(ev.currentTarget.open)}>
      <summary><Portrait name={name} badge /><span><b>{firstLine(a.question, 160)}</b><small>{name}{e && `, ${e.title}`}{asker && `, sent by ${asker}`}</small></span>
        <span className={`state${running ? "" : " done"}`}>{running ? now && waitsForTurn(now) ? <><Icon kind="turn" color="#c6bbdf" zoom={1.5} />Waiting for a turn</> : <><Icon kind="reading" color="#7fe0a8" zoom={1.5} />Reading now</> : a.status === "done" ? open ? "Hide" : "See the answer" : "No answer"}</span></summary>
      {a.question.length > 160 && <p>{a.question}</p>}
      {running ? <p className="empty">The answer appears here, and goes straight to {asker ?? "whoever asked"}.</p> : <><p>{a.summary}</p>{a.findings.length > 0 && <Findings list={a.findings} />}</>}
    </details></li>
  );
}
