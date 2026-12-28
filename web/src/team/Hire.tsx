import { useState, type FormEvent } from "react";
import { post, type OpenState } from "../api.ts";
import type { Access, Runs } from "../../../server/core/types.ts";
import { Portrait } from "../game/Portrait.tsx";
import { useAction } from "../ui/useAction.tsx";
import { MAX_STAFF } from "./presets.ts";
import { go } from "../place.ts";
import { accessWords, aJob, crewOf, firstHires, freeName, gallery, isFull, link, nameTaken, runWords, whenWords } from "./who.ts";

export const Full = ({ s }: { s: OpenState }) => <p className="tm-hint"><b>All {MAX_STAFF} desks for specialists are taken.</b> Move someone to another floor or let someone go first. Open them on the <a href={link(s).team}>Team page</a> to do that.</p>;

/** What a maker or an adviser is, in two small signs. */
export const Signs = ({ e }: { e: { access: Access; runs: Runs } }) => <span className="tm-signs"><i className={`is-${e.access}`}>{accessWords[e.access].name}: {accessWords[e.access].short.toLowerCase()}</i><i>{whenWords(e)}</i></span>;

export function Gallery({ s }: { s: OpenState }) {
  return (
    <>
      <section className="frame tm-top">
        <a className="tm-back" href={link(s).team}>Back to the team</a>
        <h2 tabIndex={-1}>Who do you need?</h2>
        <p><b>Makers</b> change files, and their work is checked and reviewed like everyone's. <b>Advisers</b> only read the project and give an opinion.</p>
        <p className="tm-soft">Hiring by itself costs nothing. People use your Claude plan only while they work, and they work only when needed.</p>
        {isFull(s) && <Full s={s} />}
      </section>
      <ul className="tm-gallery">
        {gallery.map((p, i) => <li key={p.id} className={firstHires.includes(p.id) ? "first" : ""}>
          <a className="tm-offer" href={link(s).hire(p.id)}>
            {firstHires.includes(p.id) && <em>Good first hire</em>}
            <Portrait name={freeName(s, i)} full />
            <span className="about"><strong>{p.title}</strong><span>{p.about}</span><Signs e={p} /></span>
          </a>
        </li>)}
        <li><a className="tm-offer own" href={link(s).hire("own")}><span className="plus" aria-hidden>+</span><span className="about"><strong>Describe your own</strong><span>Any skill you can describe in a few sentences, such as translations, game rules or maps.</span></span></a></li>
      </ul>
    </>
  );
}

const good = ["Say what to look at or build, and what matters most.", "Say what good looks like, so they know when to stop.", "Say what to leave alone.", "Skip general advice such as \"write good code\". Everyone here is told that already."];
const sample = "Check every sentence people see on the page. Use short, friendly words a ten year old would understand, and keep names of buttons the same everywhere. Point out anything that sounds like an error code. Leave the code and the layout alone.";

export function HireForm({ s, id, hired }: { s: OpenState; id: string; hired: (name: string) => void }) {
  const at = gallery.findIndex((p) => p.id === id), preset = gallery[at];
  const [turn, setTurn] = useState(Math.max(at, 0));
  const [refused, setRefused] = useState<string[]>([]);
  const [typed, setTyped] = useState<string | null>(null);
  const [title, setTitle] = useState(preset?.title ?? "");
  const [brief, setBrief] = useState(preset?.brief ?? "");
  const [access, setAccess] = useState<Access>(preset?.access ?? "adviser");
  const [runs, setRuns] = useState<Runs>(preset?.runs ?? "asked");
  const { busy, run, problem } = useAction();
  const name = typed ?? freeName(s, turn, refused), full = isFull(s), taken = nameTaken(s, name) || refused.includes(name.trim());
  if (!preset && id !== "own") return <section className="frame tm-top"><a className="tm-back" href={link(s).hire()}>Back to all jobs</a><p>There is no such job. Choose one from the list.</p></section>;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(() => post("staff", { ...(preset ? { preset: preset.id } : { access }), name: name.trim(), title, brief, runs }, s.floor.id).catch((err: Error) => {
      // Someone who left long ago may have had this name. The page cannot know, so offer another.
      if (/already works here/.test(err.message)) setRefused((r) => [...r, name.trim()]);
      throw err;
    }));
    if (ok) hired(name.trim().replace(/\s+/g, " "));
  };
  return (
    <form className="frame tm-form" onSubmit={submit}>
      <div className="tm-mirror"><Portrait name={name.trim() || "?"} full /><strong>{name.trim() || "New hire"}</strong><small>Looks come from the name. You can change them later in the wardrobe.</small></div>
      <div className="tm-fields">
        <a className="tm-back" href={link(s).hire()}>Back to all jobs</a>
        <h2 tabIndex={-1}>{preset ? `Hire ${aJob(preset.title)}` : "Describe your own specialist"}</h2>
        {preset && <p>{preset.about}</p>}
        <div className="tm-name"><label>Name<input required maxLength={20} value={name} onChange={(e) => setTyped(e.target.value)} spellCheck={false} autoComplete="off" aria-describedby="name-note" /></label><button type="button" onClick={() => { setTurn(turn + 1); setTyped(null); }}>Another name</button></div>
        {taken && <p id="name-note" className="warn">Someone called {name.trim()} works here or used to. Past work keeps its names, so choose another.</p>}
        {!preset && <label>Job title<input required minLength={3} maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Plain language editor" /></label>}
        {!preset && <div className="tm-describe">
          <BriefField value={brief} set={setBrief} rows={11} />
          <div className="tm-help"><b>What makes a good one</b><ul>{good.map((g) => <li key={g}>{g}</li>)}</ul><button type="button" onClick={() => setBrief(sample)} disabled={!!brief.trim()}>Start from an example</button></div>
        </div>}
        {preset ? <p className="tm-fact"><b>{accessWords[access].name}.</b> {accessWords[access].long}</p>
          : <fieldset className="tm-choice"><legend>May they change files?</legend>
            {(["adviser", "maker"] as const).map((a) => <label key={a}><input type="radio" name="access" checked={access === a} onChange={() => setAccess(a)} /><span><b>{a === "maker" ? "Yes, a maker" : "No, an adviser"}</b><small>{accessWords[a].long}</small></span></label>)}
            <small>This stays the same for as long as they work here.</small>
          </fieldset>}
        {access === "adviser" ? <When manager={crewOf(s).manager} runs={runs} set={setRuns} /> : <p className="tm-fact"><b>When they work.</b> When {crewOf(s).manager} gives them a task that fits their job. You see that in the plan before it starts.</p>}
        {preset && <details open={brief.trim().length < 20 || undefined}><summary>Read or change the job description</summary><BriefField value={brief} set={setBrief} /></details>}
        {full && <Full s={s} />}
        {problem}
        <div className="buttons"><button className="main" disabled={busy || full || taken || !name.trim()}>{busy ? "Hiring…" : `Hire ${name.trim() || "them"}`}</button><button type="button" className="quiet" onClick={() => go(link(s).hire())}>Cancel</button></div>
      </div>
    </form>
  );
}

const BriefField = ({ value, set, rows = 6 }: { value: string; set: (v: string) => void; rows?: number }) => <label>Job description<textarea required minLength={20} maxLength={3000} rows={rows} value={value} onChange={(e) => set(e.target.value)} placeholder="What should they focus on, and what should they leave alone?" /></label>;

/** When an adviser is called without anyone asking. */
export function When({ manager, runs, set }: { manager: string; runs: Runs; set: (r: Runs) => void }) {
  return (
    <fieldset className="tm-choice"><legend>When should they give advice?</legend>
      {(Object.keys(runWords) as Runs[]).map((r) => <label key={r}><input type="radio" name="runs" checked={runs === r} onChange={() => set(r)} /><span><b>{runWords[r].short}</b><small>{runWords[r].long}</small></span></label>)}
      <small>You and {manager} can always ask them as well. Each time uses some of your Claude plan.</small>
    </fieldset>
  );
}
