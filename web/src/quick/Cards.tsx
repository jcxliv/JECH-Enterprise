import { useState } from "react";
import type { ApprovalRow, OpenState } from "../api.ts";
import { Portrait } from "../game/Portrait.tsx";
import { count, names } from "../project/words.ts";
import { Diff } from "../ui/Diff.tsx";
import { useDraft } from "../ui/useDraft.ts";

interface Props { a: ApprovalRow; s: OpenState; busy: boolean; problem: React.ReactNode; answer: (ok: boolean, words?: string) => Promise<void> }
/** Cards from the quick desk. */
export function QuickCard(p: Props) { return p.a.kind === "quick" ? <Ready {...p} /> : <TooBig {...p} />; }

function Ready({ a, s, busy, problem, answer }: Props) {
  const p = a.payload, [text, setText] = useDraft(`answer:${a.id}`, ""), [diff, setDiff] = useState(false), main = s.floor.main_branch;
  return (
    <article className="card quick">
      <header><Portrait name={a.actor} badge /><div><h3>Quick fix ready to merge</h3><p className="for">By {a.actor}, an intern</p></div></header>
      <p><b>You asked:</b> {p.text}</p>
      {p.summary && <p><b>What is different now:</b> {p.summary}</p>}
      {p.trouble && <p className="warn">It could not go into {main} yet: {p.trouble}</p>}
      <p className="for">{s.floor.test_command ? `It passed the tests and ${s.floor.crew.reviewer}'s review.` : `${s.floor.crew.reviewer} reviewed it, but there are no tests here.`} It changes {p.files.length <= 3 ? names(p.files) : count(p.files.length, "file")}.</p>
      <button className="qd-look" onClick={() => setDiff(true)}>View changes</button>
      <label>Want something different?<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Tell the intern what to change" /></label>
      {problem}
      <div className="buttons"><button className="main" disabled={busy || !!text.trim()} onClick={() => answer(true, "")}>{busy ? "Merging…" : `Merge into ${main}`}</button><button disabled={busy || !text.trim()} onClick={() => answer(false, text)}>Send back</button><button disabled={busy || !!text.trim()} onClick={() => answer(false, "")}>Drop it</button></div>
      {diff && <Diff title={p.text} path={`tickets/${p.ticket}/diff`} floor={a.floor_id} close={() => setDiff(false)} />}
    </article>
  );
}

function TooBig({ a, s, busy, problem, answer }: Props) {
  const p = a.payload, [goal, setGoal] = useDraft(`answer:${a.id}`, p.goal as string);
  return (
    <article className="card quick">
      <header><Portrait name={a.actor} badge /><div><h3>Bigger than a quick fix</h3><p className="for">{a.actor}, an intern, hands it over</p></div></header>
      <p><b>You asked:</b> {p.text}</p>
      <p style={{ whiteSpace: "pre-wrap" }}><b>Why:</b> {p.why}</p>
      <label>As a goal for {s.floor.crew.manager}'s team<textarea rows={5} maxLength={4000} value={goal} onChange={(e) => setGoal(e.target.value)} /></label>
      <p className="for">Nothing has changed in the project. If the team is busy, the goal waits in line.</p>
      {problem}
      <div className="buttons"><button className="main" disabled={busy || !goal.trim()} onClick={() => answer(true, goal)}>Give it to the team</button><button disabled={busy} onClick={() => answer(false, "")}>Leave it</button></div>
    </article>
  );
}
