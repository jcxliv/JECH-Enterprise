import { useState, type FormEvent } from "react";
import { post, type LobbyState } from "../api.ts";
import { Icon } from "../game/Art.tsx";
import { at, go } from "../place.ts";
import { useAction } from "../ui/useAction.tsx";

const MAX_OPEN = 8;

/** Open a new project on its own floor, or one that was closed before. */
export function OpenFloor({ s }: { s: LobbyState }) {
  const { past, building } = s, none = !building.length, full = building.length >= MAX_OPEN, [form, setForm] = useState(false);
  const { busy, run, problem } = useAction(), again = useAction();
  const open = (path: string, body: unknown = {}) => async () => { const { floor } = await post(path, body); go(at(floor).home); };
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); void run(open("floors", Object.fromEntries(new FormData(e.currentTarget)))); };
  return (
    <section className="frame lb-open" id="open" aria-labelledby="open-title">
      <h2 id="open-title">{none ? "Open your first floor" : "Open another floor"}</h2>
      <p>{none ? "A floor is one software project with its own team of four. You give the team a goal, they plan and build it, and nothing reaches your project before you approve it." : "Each project gets its own floor and its own team. A new floor starts at the bottom, and you can move it up."}</p>
      {full && <p className="tm-hint"><b>The building is full.</b> {MAX_OPEN} floors can be open at once. Close one first: choose Arrange floors at the top.</p>}
      {past.length > 0 && <div className="past">
        <h3>{none ? "Your closed projects" : "Closed projects"}</h3>
        <ul>{past.map((f) => <li key={f.id}>
          <button disabled={again.busy || busy || full} onClick={() => again.run(open(`floors/${f.id}/open`))}>
            <strong>{f.name}</strong><span>Level {f.level}, {f.merged === 1 ? "1 merged goal" : `${f.merged} merged goals`}</span><small>{f.repo}</small><em>Open again</em>
          </button>
        </li>)}</ul>
        {again.problem}
      </div>}
      {!none && !form ? <p><button className={past.length ? "" : "main"} disabled={full} onClick={() => setForm(true)}>Open a new project</button></p> : <>
        {(past.length > 0 || !none) && <h3>A new project</h3>}
        <form onSubmit={submit}>
          <label>Project folder<input name="repo" required autoFocus={form} placeholder="~/projects/my-app" spellCheck={false} /><small>A git repository with at least one commit.</small></label>
          <label>Test command<input name="testCommand" required placeholder="npm test" spellCheck={false} /><small>Runs without internet. Work only counts when this passes.</small></label>
          <label><span>Setup command <em>optional</em></span><input name="setupCommand" placeholder="npm ci" spellCheck={false} /><small>Runs once in each new work folder, with internet.</small></label>
          <label><span>Floor name <em>optional</em></span><input name="name" maxLength={40} placeholder="Same as the folder" /></label>
          <label>Model<select name="model" defaultValue="sonnet"><option value="haiku">Haiku: lightest on your plan</option><option value="sonnet">Sonnet: balanced</option><option value="opus">Opus: strongest, uses your plan fastest</option></select></label>
          {problem}
          <div className="buttons"><button className="main" disabled={busy || full}>{busy ? "Opening…" : "Open the floor"}</button>{!none && <button type="button" className="quiet" onClick={() => setForm(false)}>Not now</button>}</div>
        </form>
      </>}
    </section>
  );
}

/** For the address of a floor that is not open. */
export function ClosedFloor({ s, id }: { s: LobbyState; id: number }) {
  const was = s.past.find((f) => f.id === id), { busy, run, problem } = useAction();
  return (
    <main className="building"><section className="frame lb-closed">
      <h2>{was ? `${was.name} is closed` : "There is no such floor"}</h2>
      <p>{was ? "Its history, level and people's notes are kept. Open it again to go on where you left off." : "It may have been closed, or the address is wrong."}</p>
      {problem}
      <div className="buttons">{was && <button className="main" disabled={busy} onClick={() => run(() => post(`floors/${id}/open`))}><Icon kind="done" /> {busy ? "Opening…" : `Open ${was.name}`}</button>}<a className="button" href="#lobby">Go to the lobby</a></div>
    </section></main>
  );
}
