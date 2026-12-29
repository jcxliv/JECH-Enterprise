import { useEffect, useRef, useState } from "react";
import type { Change, Overview } from "../../../server/project/types.ts";
import { post, type OpenState } from "../api.ts";
import { at } from "../place.ts";
import { useAction } from "../ui/useAction.tsx";
import { FileCompare } from "./Compare.tsx";
import { Inline } from "./Markdown.tsx";
import type { Go } from "./ProjectRoom.tsx";
import { TEXTS } from "./Read.tsx";
import { ago, byInterest, firstLine, names, tally } from "./words.ts";

const PAGE = 20;

export function Changes({ s, data, open, go, reload }: { s: OpenState; data: Overview; open: Change["id"] | null; go: Go; reload: () => Promise<void> }) {
  const [shown, setShown] = useState(PAGE);
  const all = [...(data.waiting ? [data.waiting] : []), ...data.changes];
  // Following a link to an older change must bring it onto the page.
  const need = Math.max(shown, all.findIndex((c) => c.id === open) + 1);
  if (!all.length) return (
    <section className="pr-panel pr-none">
      <h2>Nothing has changed yet</h2>
      <p>When your team finishes a goal and you approve it, it appears here with what changed, before and after. You can also undo it from here.</p>
      <div className="buttons"><a className="pr-button" href={at(s.floor.id).home}>Give the team a goal</a><button onClick={() => go("files")}>See what is in the project</button></div>
    </section>
  );
  return (
    <section aria-label="What changed">
      {s.tickets.some((t) => t.merge_sha) && <p className="pr-soft pr-quick">These are the team's goals and missions. Quick fixes are under <a href={at(s.floor.id).reports("small")}>Reports, Small changes</a>.</p>}
      <ol className="pr-line">{all.slice(0, need).map((c) => <Entry key={c.id} c={c} s={s} open={open === c.id} go={go} reload={reload} />)}</ol>
      {all.length > need && <button onClick={() => setShown(need + PAGE)}>Show older changes</button>}
    </section>
  );
}

const waitingWords = {
  ready: "The team is finished. These changes join your project when you approve them on the Floor tab.",
  building: "These parts are finished. The team is still working, and will ask for your approval at the end.",
  stopped: "You stopped this goal, so these finished parts were never added to your project. Your next goal starts without them.",
};

function Entry({ c, s, open, go, reload }: { c: Change; s: OpenState; open: boolean; go: Go; reload: () => Promise<void> }) {
  const waiting = c.id === "waiting", texts = TEXTS[s.floor.kind], ref = useRef<HTMLLIElement>(null);
  const reviewer = s.agents.find((a) => a.role === "reviewer")?.name;
  const summaries = c.goals.map((g) => g.summary).filter(Boolean), tasks = c.goals.flatMap((g) => g.tasks);
  const files = [...c.files].sort(byInterest);
  // Bring a change into view when a link elsewhere opened it, not when its own button did.
  const byHand = useRef(false);
  useEffect(() => { if (open && !byHand.current) ref.current?.scrollIntoView({ block: "start" }); byHand.current = false; }, [open]);
  const toggle = () => { byHand.current = true; go("changes", open ? {} : { change: c.id }); };
  return (
    <li ref={ref} className={`pr-entry${waiting ? " is-waiting" : ""}${c.undone ? " is-undone" : ""}`}>
      <article className="pr-panel" aria-labelledby={`pr-change-${c.id}`}>
        <header>
          <p className="pr-when">
            {waiting ? <strong>{c.stage === "ready" ? "Waiting for your approval" : c.stage === "building" ? "Not in your project yet" : "Finished but never merged"}</strong>
              : <>{c.undone && <strong className="pr-tag">Undone</strong>}{c.mergedAt ? <time dateTime={new Date(c.mergedAt).toISOString()} title={new Date(c.mergedAt).toLocaleString()}>Merged {ago(c.mergedAt)}</time> : <span>Merged earlier</span>}</>}
            {c.builtBy.length > 0 && <span>Built by {names(c.builtBy)}{reviewer ? `, reviewed by ${reviewer}` : ""}</span>}
          </p>
          {c.goals.length > 1 && <p className="pr-soft">{c.goals.length} goals that were merged together:</p>}
          <h3 id={`pr-change-${c.id}`} tabIndex={-1}>{c.goals.map((g) => <span key={g.id} title={g.text}>{firstLine(g.text, open ? 2000 : 180)}</span>)}</h3>
        </header>
        {waiting && <p>{waitingWords[c.stage ?? "ready"]}</p>}
        {c.undone && <p>This was taken back out of your project. It stays here as a record.</p>}
        {open && summaries.map((t, i) => <p key={i} className="pr-soft">The plan: <Inline text={t} /></p>)}
        {tasks.length > 0 && <ul className="pr-did">{tasks.map((t, i) => <li key={i}><b>{t.title}</b>{t.summary && <p className={open ? "" : "pr-short"}><Inline text={t.summary} /></p>}</li>)}</ul>}
        {c.missing === "gone" && <p className="pr-soft">The files can't be shown. This change is no longer in the project's git history, which happens when the history was rewritten.</p>}
        {c.missing === "unrecorded" && <p className="pr-soft">The files can't be shown. This was merged before JECH Enterprise kept track of where each change is.</p>}
        {!c.missing && <p className="pr-files"><span>{files.length ? tally(files) : "No files changed"}</span>{!open && files.slice(0, 5).map((f) => <code key={f.path}>{f.path}</code>)}{!open && files.length > 5 && <span>and {files.length - 5} more</span>}</p>}
        <div className="buttons">
          {files.length > 0 && <button aria-expanded={open} onClick={toggle}>{open ? "Hide before and after" : "See before and after"}</button>}
          {waiting && (texts ? <button onClick={() => go("read")}>{texts.read}</button> : <button onClick={() => go("try", { version: "work" })}>Try it</button>)}
          {waiting && c.stage === "ready" && <a className="pr-button main" href={at(s.floor.id).home}>Approve it on the Floor tab</a>}
          {!waiting && !c.missing && !c.undone && <Undo floor={s.floor.id} c={c} main={s.floor.main_branch} tested={!!s.floor.test_command} done={reload} />}
        </div>
        {open && files.length > 0 && <div className="pr-compare">{files.map((f, i) => <FileCompare key={f.path} floor={s.floor.id} f={f} change={c} start={i < 4} openFile={!waiting && !c.undone && f.change !== "removed" ? () => go("files", { file: f.path }) : undefined} />)}</div>}
      </article>
    </li>
  );
}

function Undo({ floor, c, main, tested, done }: { floor: number; c: Change; main: string; tested: boolean; done: () => Promise<void> }) {
  const [sure, setSure] = useState(false);
  const { busy, run, problem } = useAction();
  const keep = useRef<HTMLButtonElement>(null), ask = useRef<HTMLButtonElement>(null), asked = useRef(false);
  // The button that was pressed goes away, so keep the keyboard in the same place.
  useEffect(() => { if (sure) keep.current?.focus(); else if (asked.current) ask.current?.focus(); asked.current = sure; }, [sure]);
  if (!sure) return <button ref={ask} className="quiet" onClick={() => setSure(true)}>Undo this change</button>;
  return (
    <div className="pr-sure" role="group" aria-label="Undo this change">
      <p>{c.goals.length > 1 ? `Take all ${c.goals.length} of these goals back out of ${main}? They were merged together.` : `Take this back out of ${main}?`}{tested && " Your tests run first, and nothing changes if they fail."}</p>
      <div className="buttons">
        <button className="danger" disabled={busy} onClick={() => run(async () => { await post(`goals/${c.goals[0]!.id}/undo`, {}, floor); await done(); document.getElementById(`pr-change-${c.id}`)?.focus(); })}>{busy ? tested ? "Testing and undoing…" : "Undoing…" : "Undo it"}</button>
        <button ref={keep} disabled={busy} onClick={() => setSure(false)}>Keep it</button>
      </div>
      {problem}
    </div>
  );
}
