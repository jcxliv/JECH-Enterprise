import { useEffect, useState } from "react";
import { post, type ApprovalRow, type OpenState } from "../api.ts";
import { useAction } from "../ui/useAction.tsx";
import { hiredHere, link } from "./who.ts";

const MAX = 4000;
const example = "What is it for, and who uses it?\nWhat must it do?\nWhat is deliberately left out?";

// Morgan's draft takes a minute or two. This remembers that the owner asked,
// while they look at another tab. The number is the newest event at that time.
let asked: { floor: number; event: number; at: number } | null = null;
/** If nothing came by then, the request was lost, for example because the app was restarted. */
const GIVE_UP_MS = 10 * 60_000;

/** What the project is for, in the owner's words. Everyone works from it. */
export function Brief({ s, open }: { s: OpenState; open?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const save = useAction(), ask = useAction();
  const draft = s.approvals.find((a) => a.kind === "brief"), brief = s.floor.brief;
  const lead = hiredHere(s).find((e) => e.preset === "alignment");
  const waiting = asked?.floor === s.floor.id && Date.now() - asked.at < GIVE_UP_MS, after = waiting ? s.events.filter((e) => e.id > asked!.event) : [];
  const failed = after.find((e) => e.type === "problem" && /brief/i.test(e.text));
  const drafting = waiting && !draft && !failed && !after.some((e) => e.actor === "You" && /^brief\b/.test(e.text));
  useEffect(() => { if (open) document.getElementById("brief")?.scrollIntoView({ block: "center" }); }, [open]);

  const draftIt = () => ask.run(async () => { const event = s.events.at(-1)?.id ?? 0; await post("floor/brief/draft"); asked = { floor: s.floor.id, event, at: Date.now() }; redraw((n) => n + 1); });
  const keep = async () => { if (await save.run(() => post("floor/brief", { text }))) setText(null); };
  const askButton = <button disabled={ask.busy || drafting} onClick={draftIt}>Ask Morgan to draft it</button>;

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
          {drafting && <p className="tm-hint" role="status"><b>Morgan is reading the project.</b> The draft will appear here in a minute or two, and under Needs you on the Floor tab. Nothing counts until you approve it.</p>}
          {failed && !drafting && <p className="error" role="alert">{failed.text}</p>}
          {ask.problem}
          {!drafting && <div className="buttons">
            <button className={brief ? "" : "main"} onClick={() => setText(brief)}>{brief ? "Edit" : "Write it"}</button>
            {askButton}
          </div>}
          {!drafting && <small>Morgan reads the project to write a draft, which uses a little of your Claude plan. You correct and approve it.</small>}
        </>}
    </section>
  );
}

/** Morgan's draft, to correct before it counts. Shown here and on the Floor tab. */
export function BriefDraft({ a, now }: { a: ApprovalRow; now: string }) {
  const [text, setText] = useState<string>(a.payload.text);
  const { busy, run, problem } = useAction();
  const answer = (ok: boolean) => run(() => post(`approvals/${a.id}`, { ok, text: ok ? text : "" }));
  return (
    <>
      <p>Correct anything that is wrong or guessed. Everyone works from this once you approve it.</p>
      <label>Morgan's draft<textarea rows={13} maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)} /></label>
      {now && <details><summary>This replaces your current brief. Show it</summary><p className="tm-text">{now}</p></details>}
      {problem}
      <div className="buttons"><button className="main" disabled={busy || !text.trim()} onClick={() => answer(true)}>Use this brief</button><button disabled={busy} onClick={() => answer(false)}>Discard the draft</button></div>
    </>
  );
}

/** One line for the Project tab. */
export function BriefLine({ s }: { s: OpenState }) {
  const first = s.floor.brief.trim().split("\n")[0]!;
  return <p className="tm-briefline"><b>Brief:</b> {first ? <span>{first}</span> : <span>none yet. A few sentences help the whole team.</span>} <a href={link.brief}>{first ? "Read or change it" : "Write one"}</a></p>;
}
