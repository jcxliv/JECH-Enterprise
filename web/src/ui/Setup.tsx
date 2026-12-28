import type { FormEvent } from "react";
import { post, type PastFloor } from "../api.ts";
import { useAction } from "./useAction.tsx";

export function Setup({ past }: { past: PastFloor[] }) {
  const { busy, run, problem } = useAction(), again = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)); void run(() => post("floors", f)); };
  return (
    <main className="setup">
      <h1>JECH Enterprise</h1>
      {past.length > 0 ? <section className="past" aria-label="Your projects">
        <h2>Your projects</h2>
        <ul>{past.map((f) => <li key={f.id}>
          <button disabled={again.busy || busy} onClick={() => again.run(() => post(`floors/${f.id}/open`))}>
            <strong>{f.name}</strong><span>Level {f.level}, {f.merged === 1 ? "1 merged goal" : `${f.merged} merged goals`}</span><small>{f.repo}</small>
          </button>
        </li>)}</ul>
        {again.problem}
      </section> : <p>Open your first floor. A floor is one software project with its own team.</p>}
      {past.length > 0 && <h2>Open another project</h2>}
      <form onSubmit={submit}>
        <label>Project folder<input name="repo" required placeholder="~/projects/my-app" spellCheck={false} /><small>A git repository with at least one commit.</small></label>
        <label>Test command<input name="testCommand" required placeholder="npm test" spellCheck={false} /><small>Runs without internet. Work only counts when this passes.</small></label>
        <label>Setup command <em>optional</em><input name="setupCommand" placeholder="npm ci" spellCheck={false} /><small>Runs once in each new work folder, with internet.</small></label>
        <label>Floor name <em>optional</em><input name="name" placeholder="Same as the folder" /></label>
        <label>Model<select name="model" defaultValue="sonnet"><option value="haiku">Haiku: lightest on your plan</option><option value="sonnet">Sonnet: balanced</option><option value="opus">Opus: strongest, uses your plan fastest</option></select></label>
        {problem}
        <button className="main" disabled={busy}>{busy ? "Opening…" : "Open the floor"}</button>
      </form>
    </main>
  );
}
