import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { CHIEF } from "../../../server/core/names.ts";
import { post, type DeskRow, type LobbyState } from "../api.ts";
import { projectsOf } from "../building/kind.tsx";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { useAction } from "../ui/useAction.tsx";
import { useDraft } from "../ui/useDraft.ts";
import { Suggestions } from "./Suggestion.tsx";

const BOX = "ask-valerie";
/** Go to the chat, ready to type. */
export function talk(): void { const box = document.getElementById(BOX); box?.scrollIntoView({ block: "center" }); box?.focus({ preventScroll: true }); }

/** Things to say for someone who has never talked to her. */
function examples(s: LobbyState): string[] {
  const [first, second] = s.building, idea = "I want something to plan our meals";
  if (!first) return [idea, "Find out which heat pump fits an old house", "How does this work?"];
  const main = projectsOf(s.building)[0]!;
  return ["What is everyone working on?", idea, `Add a dark mode to ${(second ?? first).name}`, "I will be away tonight. What could the team finish?",
    ...(s.building.some((f) => f.repo === main.repo && f.kind === "testing") ? [] : [`Start a testing team for ${main.name}`]), ...(s.past[0] ? [`Open ${s.past[0].name} again`] : [])];
}

export function Valerie({ s }: { s: LobbyState }) {
  const { desk, chiefBusy } = s, [text, setText] = useDraft("valerie", ""), [all, setAll] = useState(false), [clearing, setClearing] = useState(false);
  const { busy, run, problem } = useAction(), wipe = useAction(), end = useRef<HTMLDivElement>(null), seen = useRef(desk.at(-1)?.id ?? 0);
  const send = async (words: string) => { if (await run(() => post("desk", { text: words }))) setText(""); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (text.trim() && !busy && !chiefBusy) void send(text); };
  const enter = (e: KeyboardEvent) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); };
  // A new answer comes into view, but reading up on an old one is not interrupted.
  useEffect(() => { const last = desk.at(-1)?.id ?? 0; if (last > seen.current) end.current?.scrollIntoView({ block: "nearest" }); seen.current = last; }, [desk]);
  // The last exchange, and anything older that still waits for an answer.
  const from = desk.findLastIndex((d) => d.who === "You"), recent = desk.filter((d, i) => all || i >= from || d.offers.some((o) => o.status === "open")), hidden = desk.length - recent.length;
  return (
    <section className="frame lb-valerie" aria-labelledby="valerie">
      <header>
        <Portrait name={CHIEF} />
        <div><h2 id="valerie">{CHIEF}</h2><p>Chief of staff. She knows every floor.</p></div>
        {desk.length > 0 && !chiefBusy && !clearing && <button className="quiet" onClick={() => setClearing(true)}>Start over</button>}
      </header>
      {clearing && <div className="lb-close"><p>Clear this conversation? Work you already gave to a floor goes on.</p><div className="buttons"><button className="danger" disabled={wipe.busy} onClick={async () => { if (await wipe.run(() => post("desk/clear"))) { setClearing(false); setAll(false); } }}>Clear it</button><button autoFocus onClick={() => setClearing(false)}>Keep it</button></div>{wipe.problem}</div>}
      {hidden > 0 && <button className="quiet lb-older" onClick={() => setAll(true)}>Show {hidden} earlier {hidden === 1 ? "message" : "messages"}</button>}
      <ol className="lb-talk" aria-live="polite">
        {desk.length === 0 && !chiefBusy && <li className="from-Valerie"><p>{s.building.length ? "Welcome! Tell me what you want to get done, and I suggest which floor should do it. Have an idea for something new? I can prepare a floor for it. I can also open and close floors, or add a team to a project. You decide, and nothing happens before you say so." : "Welcome to JECH Enterprise! What would you like to make? Tell me your idea in your own words, even if it is only half an idea. I prepare a floor and a team for it, and you say yes or no."}</p></li>}
        {recent.map((d) => <Line key={d.id} s={s} d={d} />)}
        {chiefBusy && <li className="from-Valerie is-busy"><p><Icon kind="thinking" color="#66506d" /> {CHIEF} is thinking…</p></li>}
      </ol>
      <div ref={end} />
      {desk.length === 0 && !chiefBusy && <div className="lb-try"><span>For example</span>{examples(s).map((x) => <button key={x} disabled={busy} onClick={() => send(x)}>{x}</button>)}</div>}
      <form onSubmit={submit}>
        <label htmlFor={BOX}>What do you need?</label>
        <textarea id={BOX} rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={enter} placeholder={s.building.length ? "People should be able to share a recipe" : "All our family recipes in one place"} />
        {problem}
        <div className="buttons"><button className="main" disabled={busy || chiefBusy || !text.trim()}>Ask {CHIEF}</button><small>Each question uses a little of your Claude plan.</small></div>
      </form>
    </section>
  );
}

function Line({ s, d }: { s: LobbyState; d: DeskRow }) {
  return (
    <li className={`from-${d.who}`}>
      <span className="pr-hidden">{d.who} said:</span>
      <p>{d.text}</p>
      {d.offers.length > 0 && <Suggestions s={s} deskId={d.id} offers={d.offers} />}
    </li>
  );
}
