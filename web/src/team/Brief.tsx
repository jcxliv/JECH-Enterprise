import { useEffect, useState } from "react";
import { post, type ApprovalRow, type OpenState } from "../api.ts";
import { useAction } from "../ui/useAction.tsx";
import { useDraft } from "../ui/useDraft.ts";
import { crewOf, hiredHere, link } from "./who.ts";

const MAX = 4000;
const example = "What is it for, and who uses it?\nWhat must it do?\nWhat is deliberately left out?";

/** What the project is for, in the owner's words. Everyone works from it. */
export function Brief({ s, open }: { s: OpenState; open?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const save = useAction(), ask = useAction();
  const draft = s.approvals.find((a) => a.kind === "brief"), brief = s.floor.brief;
  const lead = hiredHere(s).find((e) => e.preset === "alignment");
  const drafting = s.drafting && !draft, { manager } = crewOf(s);
  // The latest thing that happened to the brief, if it was a failed draft.
  const last = s.events.findLast((e) => e.type === "brief" || (e.type === "problem" && /brief/i.test(e.text)));
  const failed = last?.type === "problem" && Date.now() - last.ts < 15 * 60_000 ? last : null;
  useEffect(() => { if (open) document.getElementById("brief")?.scrollIntoView({ block: "center" }); }, [open]);

  const draftIt = () => ask.run(() => post("floor/brief/draft", {}, s.floor.id));
  const keep = async () => { if (await save.run(() => post("floor/brief", { text }, s.floor.id))) setText(null); };
  const askButton = <button disabled={ask.busy || drafting} onClick={draftIt}>Ask {manager} to draft it</button>;

  return (
    <section className="frame tm-brief" aria-labelledby="brief">
      <h2 id="brief">Project brief</h2>
      <p className="tm-soft">What this project is for. Everyone works from it, and an alignment lead checks the project against it.</p>
      {draft ? <BriefDraft a={draft} now={brief} />
        : text !== null ? <>
          <label>{brief ? "Change the brief" : "Write the brief"}
            <textarea autoFocus rows={10} maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder={example} />
          </label>
          {save.problem}
          <div className="buttons"><button className="main" disabled={save.busy || (!text.trim() && !brief)} onClick={keep}>{text.trim() || !brief ? "Save brief" : "Remove brief"}</button><button className="quiet" onClick={() => setText(null)}>Cancel</button></div>
        </>
        : <>
          {brief ? <p className="tm-text">{brief}</p>
            : lead ? <p className="tm-hint"><b>{lead.name} needs this.</b> An alignment lead compares the project with its brief, and there is none yet.</p>
            : <p>There is no brief yet. A few sentences are enough.</p>}
          {drafting && <p className="tm-hint" role="status"><b>{manager} is reading the project.</b> The draft will appear here in a minute or two, and under Needs you on the Floor tab. Nothing counts until you approve it.</p>}
          {failed && !drafting && <p className="error" role="alert">{failed.text}</p>}
          {ask.problem}
          {!drafting && <div className="buttons">
            <button className={brief ? "" : "main"} onClick={() => setText(brief)}>{brief ? "Edit" : "Write it"}</button>
            {askButton}
          </div>}
          {!drafting && <small>{manager} reads the project to write a draft, which uses a little of your Claude plan. You correct and approve it.</small>}
        </>}
    </section>
  );
}

/** The manager's draft, to correct before it counts. Shown here and on the Floor tab. */
export function BriefDraft({ a, now, done }: { a: ApprovalRow; now: string; done?: (ok: boolean, text: string) => void }) {
  const [text, setText] = useDraft<string>(`answer:${a.id}`, a.payload.text);
  const { busy, run, problem } = useAction();
  const answer = async (ok: boolean) => { if (await run(() => post(`approvals/${a.id}`, { ok, text: ok ? text : "" }))) done?.(ok, ""); };
  return (
    <>
      <p>Correct anything that is wrong or guessed. Everyone works from this once you approve it.</p>
      <label>{a.actor}'s draft<textarea rows={13} maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)} /></label>
      {now && <details><summary>This replaces your current brief. Show it</summary><p className="tm-text">{now}</p></details>}
      {problem}
      <div className="buttons"><button className="main" disabled={busy || !text.trim()} onClick={() => answer(true)}>Use this brief</button><button disabled={busy} onClick={() => answer(false)}>Discard the draft</button></div>
    </>
  );
}

/** One line for the Project tab. */
export function BriefLine({ s }: { s: OpenState }) {
  const first = s.floor.brief.trim().split("\n")[0]!;
  return <p className="tm-briefline"><b>Brief:</b> {first ? <span>{first}</span> : <span>none yet. A few sentences help the whole team.</span>} <a href={link(s).brief}>{first ? "Read or change it" : "Write one"}</a></p>;
}
