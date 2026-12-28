import { useEffect, useRef } from "react";
import { CHIEF } from "../../../server/core/names.ts";
import { post, type LobbyState } from "../api.ts";
import { KindTag } from "../building/kind.tsx";
import type { EmblemId } from "../floor/emblems.ts";
import { Emblem, Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { Department, ExistingProject, NewProject } from "../open/Forms.tsx";
import { at, go } from "../place.ts";
import { useAction } from "../ui/useAction.tsx";
import { useDraft } from "../ui/useDraft.ts";
import { talk } from "./Valerie.tsx";

const MAX_OPEN = 8;
type Way = { id: "new" | "existing" | "department"; of?: number } | null;
const ways: { id: NonNullable<Way>["id"]; art: EmblemId; name: string; says: string }[] = [
  { id: "new", art: "other", name: "Start something new", says: "From an idea. The app makes the folder and the first files." },
  { id: "existing", art: "folder", name: "Open a folder I have", says: "A project that is already on this computer." },
  { id: "department", art: "team", name: "Add a team to an open project", says: "A department, for example for testing or design." },
];

/** Three ways to open a floor, and the ones that were closed before. */
export function OpenFloor({ s }: { s: LobbyState }) {
  const { past, building } = s, none = !building.length, full = building.length >= MAX_OPEN, [way, setWay] = useDraft<Way>("open:way", null), box = useRef<HTMLDivElement>(null), before = useRef(way), again = useAction();
  // A form that closes gives the keyboard back to the button that opened it.
  useEffect(() => { if (before.current && !way) box.current?.querySelector<HTMLElement>(`[data-way=${before.current.id}]`)?.focus(); before.current = way; }, [way]);
  const close = () => setWay(null), shown = ways.filter((w) => w.id !== "department" || !none), now = shown.find((w) => w.id === way?.id);
  return (
    <section className="frame lb-open" id="open" aria-labelledby="open-title">
      <h2 id="open-title">{none ? "Open your first floor" : "Open another floor"}</h2>
      <p>{none ? "A floor is one project with its own team of four. You say what you want, they plan and build it, and nothing counts before you approve it." : "Each project gets its own floor and its own team. A new floor starts at the bottom, and you can move it up."}</p>
      {full ? <p className="tm-hint"><b>The building is full.</b> {MAX_OPEN} floors can be open at once. Close one first: choose Arrange floors at the top.</p>
        : <>
          <div className="op-valerie"><Portrait name={CHIEF} /><p><b>Easiest: tell {CHIEF} your idea.</b> She works out the rest, and you only say yes.</p><button type="button" onClick={talk}>Talk to {CHIEF}</button></div>
          <div className="op-ways" ref={box}>{shown.map((w) => <button key={w.id} type="button" data-way={w.id} aria-expanded={w === now} onClick={() => setWay(w === now ? null : { id: w.id })}><Emblem id={w.art} zoom={3} /><span><b>{w.name}</b><small>{w.says}</small></span></button>)}</div>
          {way && now && <div className="op-form" role="group" aria-label={now.name}>
            {way.id === "new" ? <NewProject s={s} close={close} /> : way.id === "existing" ? <ExistingProject s={s} close={close} department={(of) => setWay({ id: "department", of })} /> : <Department s={s} of={way.of} close={close} />}
          </div>}
        </>}
      {past.length > 0 && <div className="past">
        <h3>{none ? "Your closed projects" : "Closed projects"}</h3>
        <ul>{past.map((f) => <li key={f.id}>
          <button disabled={again.busy || full} onClick={() => again.run(async () => { const { floor } = await post(`floors/${f.id}/open`); go(at(floor).home); })}>
            <strong>{f.name}</strong><span>Level {f.level}, {f.merged === 1 ? "1 merged goal" : `${f.merged} merged goals`}</span><small><KindTag kind={f.kind} zoom={1} />{f.shown}</small><em>Open again</em>
          </button>
        </li>)}</ul>
        {again.problem}
      </div>}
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
