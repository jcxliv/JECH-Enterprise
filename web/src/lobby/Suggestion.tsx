import { useState } from "react";
import { post, type LobbyState, type Mode, type Offer } from "../api.ts";
import { paperOf } from "../floor/rooms.ts";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { modes } from "../mission/GoalPanel.tsx";
import { at } from "../place.ts";
import { count, firstLine } from "../project/words.ts";
import { presets } from "../team/presets.ts";
import { accessWords, aJob, freeNames } from "../team/who.ts";
import { useAction } from "../ui/useAction.tsx";
import { useDraft } from "../ui/useDraft.ts";

// What accepting led to. The platform only remembers that it was accepted.
const results = new Map<number, "started" | "queued">();
const jobKey = (h: Offer["hires"][number]) => h.preset ?? h.title;

/** Something Valerie suggests. The owner can change it, and nothing happens before they agree. */
export function Suggestion({ s, deskId, o }: { s: LobbyState; deskId: number; o: Offer }) {
  const f = s.building.find((x) => x.id === o.floorId), mission = o.work.kind === "mission", id = `offer:${o.id}`;
  const [text, setText] = useDraft(`${id}:text`, o.work.text), [finish, setFinish] = useDraft(`${id}:finish`, o.work.finish), [mode, setMode] = useDraft<Mode>(`${id}:mode`, o.work.mode);
  const [names, setNames] = useDraft<Record<string, string>>(`${id}:names`, {}), [without, setWithout] = useDraft<string[]>(`${id}:without`, []);
  const { busy, run, problem } = useAction(), [, again] = useState(0);
  const free = freeNames(s, o.hires.length), nameOf = (h: Offer["hires"][number], i: number) => names[jobKey(h)] ?? free[i] ?? "";
  const paper = { ["--paper" as string]: paperOf(o.floorId).wall }, title = <span className="on">{f?.name ?? o.floor}</span>;
  if (o.status !== "open") {
    const how = results.get(o.id), line = f?.queue ?? 0;
    return (
      <article className={`lb-offer is-${o.status}`} style={paper}>
        <header>{title}<strong>{firstLine(o.work.text, 90)}</strong></header>
        {o.status === "declined" ? <p>You said no to this.</p>
          : <p role="status"><Icon kind={how === "queued" ? "turn" : "done"} color={how === "queued" ? "#ffcb5c" : "#7fe0a8"} /> <span>{how === "started" ? <><b>Started.</b> {f?.crew.manager ?? "The team"} is making a plan now, and shows it to you before anyone builds.</> : how === "queued" ? <><b>Waiting in line.</b> {o.floor} is busy. This starts by itself when it is done{line > 1 ? `, after ${count(line - 1, "other thing")} in the line` : ""}.</> : <>You gave this to {o.floor}. It {o.result === "queued" ? "joined the line" : "started right away"}.</>} {f && <a href={at(f.id).home}>Go to {f.name}</a>}</span></p>}
      </article>
    );
  }
  const answer = (ok: boolean) => run(async () => {
    const hires = o.hires.flatMap((h, index) => (without.includes(jobKey(h)) ? [] : [{ index, name: nameOf(h, index).trim() }]));
    const r = await post(`desk/${deskId}/offers/${o.id}`, ok ? { ok, text, mode, ...(mission ? { finish } : {}), hires } : { ok });
    if (ok) { results.set(o.id, r.started); again((n) => n + 1); }
  });
  const { max_hours, max_tasks, max_contractors } = o.work, busyFloor = !!f && (f.state !== "free" || f.queue > 0) && !f.problem, ready = text.trim() && (!mission || finish.trim());
  return (
    <article className="lb-offer card" style={paper} aria-label={`Suggestion for ${o.floor}`}>
      <header>{title}<h3>{mission ? "A mission" : "A goal"}</h3></header>
      {o.why && <p>{o.why}</p>}
      <label>What the team will do<textarea rows={Math.min(7, 2 + Math.floor(text.length / 46))} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></label>
      {mission && <label>Finished when<textarea rows={Math.min(5, 2 + Math.floor(finish.length / 46))} maxLength={2000} value={finish} onChange={(e) => setFinish(e.target.value)} /></label>}
      <label>How much they ask you<select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>{modes.filter((m) => mission || m.id !== "autopilot").map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select><small>{modes.find((m) => m.id === mode)!.says}</small></label>
      {mission && <p className="for">Stops after {count(max_hours, "hour")} or {count(max_tasks, "task")}, whichever comes first.{mode === "autopilot" && ` May bring in ${max_contractors ? `up to ${count(max_contractors, "contractor")}` : "no contractors"} without asking.`}</p>}
      {o.hires.length > 0 && <section className="lb-hires" aria-label="People to hire"><h4>She would also hire</h4>
        <ul>{o.hires.map((h, i) => {
          const key = jobKey(h), on = !without.includes(key), name = nameOf(h, i), preset = presets.find((p) => p.id === h.preset);
          return <li key={key} className={on ? "" : "is-off"}>
            <Portrait name={name || "?"} />
            <div><label className="pick"><input type="checkbox" checked={on} onChange={() => setWithout(on ? [...without, key] : without.filter((k) => k !== key))} /><span>Hire {aJob(h.title)}</span></label>
              <small>{accessWords[h.access].name}. {preset?.about ?? firstLine(h.brief, 200)}</small>
              {on && <label>Name<input value={name} maxLength={20} spellCheck={false} autoComplete="off" onChange={(e) => setNames({ ...names, [key]: e.target.value })} /></label>}</div>
          </li>;
        })}</ul>
        <p className="for">They stay for good and work on {o.floor}. Hiring costs nothing by itself.</p></section>}
      {!f && <p className="warn">{o.floor} is closed. Open it again to use this suggestion.</p>}
      {busyFloor && <p className="lb-later"><Icon kind="turn" color="#7a5a12" /> {f.name} is busy, so this will wait in line and start by itself.</p>}
      {problem}
      <div className="buttons"><button className="main" disabled={busy || !f || !ready} onClick={() => answer(true)}>{busy ? "One moment…" : busyFloor ? `Add to ${o.floor}'s line` : `Give it to ${o.floor}`}</button><button disabled={busy} onClick={() => answer(false)}>No, thanks</button></div>
    </article>
  );
}
