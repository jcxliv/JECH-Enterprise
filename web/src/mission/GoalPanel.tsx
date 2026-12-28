import { useState } from "react";
import { post, type OpenState } from "../api.ts";
import { useAction } from "../ui/useAction.tsx";

export const goalStatus: Record<string, string> = { planning: "Planning", awaiting_plan: "Plan needs your approval", running: "Team at work", awaiting_merge: "Finished, needs your approval", banked: "Finished, waiting to merge", complete: "Merged", stopped: "Stopped" };

export function GoalPanel({ s, active }: { s: OpenState; active: boolean }) {
  const [text, setText] = useState("");
  const [sure, setSure] = useState(false);
  const { busy, run, problem } = useAction();
  if (active && s.goal) return (
    <section className="goal">
      <div><h2>{goalStatus[s.goal.status]}{s.floor.paused ? " (paused)" : ""}</h2><p>{s.goal.text}</p></div>
      {sure ? <span className="confirm">Stop and discard unfinished tasks? <button className="danger" disabled={busy} onClick={async () => { if (await run(() => post("goal/stop"))) setSure(false); }}>Stop goal</button><button onClick={() => setSure(false)}>Keep going</button></span>
        : <button className="quiet" onClick={() => setSure(true)}>Stop goal</button>}
      {problem}
    </section>
  );
  return (
    <form className="goal new" onSubmit={async (e) => { e.preventDefault(); if (await run(() => post("goal", { text }))) setText(""); }}>
      <label htmlFor="goal">{s.goal ? `Last goal: ${goalStatus[s.goal.status]}. What's next?` : "What should this floor build?"}</label>
      <textarea id="goal" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a search box to the notes list. It should filter as I type and ignore upper and lower case." />
      {problem}
      <button className="main" disabled={busy || !text.trim() || !!s.problem}>{busy ? "Starting…" : "Give to Morgan"}</button>
    </form>
  );
}
