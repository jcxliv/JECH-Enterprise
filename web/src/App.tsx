import { useEffect, useState } from "react";
import { listen, post, type OpenState, type State } from "./api.ts";
import { Board } from "./floor/Board.tsx";
import { Inbox } from "./floor/Inbox.tsx";
import { Log } from "./floor/Log.tsx";
import { Scene } from "./floor/Scene.tsx";
import { Agent } from "./floor/Team.tsx";
import { GameRoom } from "./game/GameRoom.tsx";
import { Hud } from "./game/Hud.tsx";
import { GoalPanel } from "./mission/GoalPanel.tsx";
import { ProjectRoom } from "./project/ProjectRoom.tsx";
import { TeamRoom } from "./team/TeamRoom.tsx";
import { hiredHere, link, present } from "./team/who.ts";
import { Diff } from "./ui/Diff.tsx";
import { Setup } from "./ui/Setup.tsx";
import { useAction } from "./ui/useAction.tsx";

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [up, setUp] = useState(true);
  useEffect(() => listen(setState, setUp), []);
  const waiting = state?.floor ? state.approvals.length : 0;
  useEffect(() => { document.title = waiting ? `(${waiting}) JECH Enterprise` : "JECH Enterprise"; }, [waiting]);
  if (!state) return <p className="loading">{up ? "Opening the building…" : "Can't reach JECH Enterprise. Is it still running in your terminal?"}</p>;
  return (
    <>
      {!up && <p className="banner bad" role="status">Connection lost. Restart JECH Enterprise in your terminal; your work is saved.</p>}
      {!state.sandboxed && <p className="banner">Agents will ask you before every shell command, because <code>socat</code> is missing. Run <code>sudo apt-get install socat</code>, then restart.</p>}
      {state.problem && <p className="banner bad">{state.problem}</p>}
      {state.floor ? <FloorView s={state} /> : <Setup past={state.past} />}
    </>
  );
}

const tabs = { floor: "Floor", team: "Team", project: "Project", trophies: "Trophies" } as const;
type Tab = keyof typeof tabs;
/** The address after the #: a tab, and for the team also the page inside it. */
function placeFromUrl(): { tab: Tab; path: string[] } {
  const [tab, ...path] = location.hash.slice(1).split("/").map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  return Object.hasOwn(tabs, tab!) ? { tab: tab as Tab, path } : { tab: "floor", path: [] };
}

function FloorView({ s }: { s: OpenState }) {
  const [{ tab, path }, setPlace] = useState(placeFromUrl);
  const [who, setWho] = useState<string | null>(null);
  const [diff, setDiff] = useState<{ title: string; path: string } | null>(null);
  const { run, problem, busy } = useAction();
  useEffect(() => { const go = () => setPlace(placeFromUrl()); addEventListener("hashchange", go); return () => removeEventListener("hashchange", go); }, []);
  const active = !!s.mission || (!!s.goal && !["complete", "stopped", "banked"].includes(s.goal.status));
  const people = present(s);
  const until = s.usage.pausedUntil && s.usage.pausedUntil > Date.now() ? new Date(s.usage.pausedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;
  return (
    <div className="building">
      <header>
        <h1>JECH Enterprise</h1>
        <div className="where"><strong>{s.floor.name}</strong><span title={s.floor.repo}>{s.floor.main_branch} branch, {s.floor.model}</span></div>
        <nav aria-label="Rooms">{Object.entries(tabs).map(([id, name]) => <a key={id} href={`#${id}`} aria-current={tab === id ? "page" : undefined}>{name}{id === "floor" && tab !== "floor" && s.approvals.length > 0 && <b>{s.approvals.length}<span className="pr-hidden"> waiting for you</span></b>}</a>)}</nav>
        <Hud s={s} />
        <div className="power">{until ? `Plan limit reached. Resumes ${until}` : s.usage.usedPercent !== undefined ? `Plan ${s.usage.usedPercent}% used` : s.usage.status === "unknown" ? "Plan usage not known yet" : "Plan usage within limits"}</div>
        <button disabled={busy} onClick={() => run(() => post("floor/pause", { paused: !s.floor.paused }))}>{s.floor.paused ? "Resume floor" : "Pause floor"}</button>
        {!active && <button className="quiet" disabled={busy} onClick={() => run(() => post("floor/leave"))}>Change project</button>}
      </header>
      {problem}
      {tab === "team" && <TeamRoom s={s} path={path} />}
      {tab === "project" && <ProjectRoom s={s} />}
      {tab === "trophies" && <GameRoom s={s} />}
      {tab === "floor" && <>
        <section className="stage" aria-label="The floor">
          <Scene people={people} staff={s.staff} data={{ agents: s.agents, power: s.usage.usedPercent ?? null, paused: !!s.floor.paused || !!until, finished: s.finishedTasks, waiting: s.approvals.length, name: s.floor.name, who, progress: s.progress }} events={s.events} pick={(name) => setWho(who === name ? null : name)} />
          <GoalPanel s={s} active={active} />
          <ul className="team">{people.map((p) => <Agent key={p.name} p={p} on={who === p.name} pick={() => setWho(who === p.name ? null : p.name)} task={s.tasks.find((t) => t.id === p.now?.taskId)} />)}</ul>
          {hiredHere(s).length === 0 && <p className="tm-hirehint"><span><b>Need a special skill?</b> Hire someone to check the project against its goals, find gaps in the tests, or do a job you describe.</span> <a className="button" href={link.hire()}>Hire a specialist</a></p>}
          {s.tasks.length > 0 && <Board tasks={s.tasks} asking={s.approvals.filter((a) => a.kind === "task").map((a) => a.task_id)} showDiff={(t) => setDiff({ title: t.title, path: `tasks/${t.id}/diff` })} s={s} />}
        </section>
        <aside>
          <Inbox s={s} showDiff={() => setDiff({ title: "Everything waiting to merge", path: "goal/diff" })} showTask={(t) => setDiff({ title: t.title, path: `tasks/${t.id}/diff` })} />
          <Log events={s.events} who={who} clear={() => setWho(null)} />
        </aside>
      </>}
      {diff && <Diff {...diff} close={() => setDiff(null)} />}
    </div>
  );
}
