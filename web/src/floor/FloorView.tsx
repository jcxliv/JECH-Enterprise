import { useState } from "react";
import { post, type OpenState } from "../api.ts";
import { planWait } from "../building/Bar.tsx";
import { checksOf, KindTag } from "../building/kind.tsx";
import { GameRoom } from "../game/GameRoom.tsx";
import { Hud } from "../game/Hud.tsx";
import { Emblem, Icon } from "../game/Art.tsx";
import { GoalPanel, isActive } from "../mission/GoalPanel.tsx";
import { at, settingsAt, tabs, type Tab } from "../place.ts";
import { ProjectRoom } from "../project/ProjectRoom.tsx";
import { QuickDesk } from "../quick/QuickDesk.tsx";
import { ReportsRoom } from "../reports/ReportsRoom.tsx";
import { count, names } from "../project/words.ts";
import { TeamRoom } from "../team/TeamRoom.tsx";
import { hiredHere, link, present } from "../team/who.ts";
import { Diff } from "../ui/Diff.tsx";
import { useAction } from "../ui/useAction.tsx";
import { useDraft } from "../ui/useDraft.ts";
import { Board } from "./Board.tsx";
import { Inbox } from "./Inbox.tsx";
import { Log } from "./Log.tsx";
import { Lookups } from "./Lookups.tsx";
import { Scene } from "./Scene.tsx";
import { Agent } from "./Team.tsx";
import { atWork, inLine } from "./turns.ts";

export function FloorView({ s, tab, path }: { s: OpenState; tab: Tab; path: string[] }) {
  const { floor } = s, { busy, run, problem } = useAction(), here = at(floor.id), checks = checksOf(floor), [note, setNote] = useDraft(`note:${floor.id}`, ""), ideas = s.lessons.filter((l) => l.status === "suggested").length;
  return (
    <div className="building">
      <header className="floorhead">
        <div className="where"><h2>{floor.name}</h2><span>{floor.main_branch} branch, {floor.model}</span></div>
        <nav className="tabs" aria-label="Rooms">{(Object.entries(tabs) as [Tab, string][]).map(([id, name]) => <a key={id} href={id === "floor" ? here.home : `${here.home}/${id}`} aria-current={tab === id ? "page" : undefined}>{name}{id === "floor" && tab !== "floor" && s.approvals.length > 0 && <b>{s.approvals.length}<span className="pr-hidden"> waiting for you</span></b>}{id === "reports" && ideas > 0 && <b>{ideas}<span className="pr-hidden"> to decide about</span></b>}</a>)}</nav>
        <Hud s={s} />
        <button className="pause" disabled={busy} onClick={() => run(() => post("floor/pause", { paused: !floor.paused }, floor.id))}>{floor.paused ? "Resume floor" : "Pause floor"}</button>
        <p className="fl-about"><KindTag kind={floor.kind} note={floor.kind_note} />{checks && <i>{checks}</i>}<span className="path">{floor.shown}</span>
          {s.siblings.length > 0 && <span className="kin">Same project: {s.siblings.map((x) => <a key={x.id} href={at(x.id).home}><Emblem id={x.kind} zoom={1.5} />{x.name}</a>)}</span>}</p>
      </header>
      {note && <p className="fl-note" role="status"><Icon kind="waiting" color="#ffcb5c" /><span><b>The floor is open, but something is left to do.</b> {note.replace(/[.\s]*$/, ".")} <a href={here.hire()}>Hire someone</a></span><button className="quiet" onClick={() => setNote("")}>Close</button></p>}
      {s.problem && <p className="banner bad">{s.problem} <a href={settingsAt(floor.id)}>Check this floor's settings</a></p>}
      {problem}
      {tab === "team" && <TeamRoom s={s} path={path} />}
      {tab === "project" && <ProjectRoom s={s} />}
      {tab === "reports" && <ReportsRoom s={s} part={path[0] ?? ""} />}
      {tab === "trophies" && <GameRoom s={s} />}
      {tab === "floor" && <Work s={s} />}
    </div>
  );
}

function Work({ s }: { s: OpenState }) {
  const [who, setWho] = useState<string | null>(null);
  const [diff, setDiff] = useState<{ title: string; path: string } | null>(null);
  const { floor } = s, people = present(s), showTask = (t: { id: number; title: string }) => setDiff({ title: t.title, path: `tasks/${t.id}/diff` });
  const pick = (name: string) => setWho(who === name ? null : name);
  return (
    <>
      <section className="stage" aria-label="The floor">
        <Scene floor={floor.id} crew={floor.crew} people={people} staff={s.staff} data={{ agents: s.agents, power: s.usage.usedPercent ?? null, paused: !!floor.paused || !!planWait(s), finished: s.finishedTasks, waiting: s.approvals.length, tickets: s.tickets.filter((t) => ["waiting", "working", "checking"].includes(t.status)).length, name: floor.name, kind: floor.kind, who, progress: s.progress }} events={s.events} pick={pick} />
        <PlanNote s={s} />
        <TurnNote s={s} />
        {s.drafting && <p className="turnnote" role="status"><Icon kind="writing" color="#ffcb5c" /><span><b>{floor.crew.manager} is writing the project brief.</b> It appears under Needs you in a minute or two, for you to correct.</span></p>}
        <GoalPanel s={s} />
        <QuickDesk s={s} />
        <ul className="team">{people.map((p) => <Agent key={p.name} p={p} on={who === p.name} pick={() => pick(p.name)} task={s.tasks.find((t) => t.id === p.now?.taskId)} />)}</ul>
        {hiredHere(s).length === 0 && <p className="tm-hirehint"><span><b>Need a special skill?</b> Hire someone to check the project against its goals, find gaps in the tests, or do a job you describe.</span> <a className="button" href={link(s).hire()}>Hire a specialist</a></p>}
        {s.tasks.length > 0 && <Board tasks={s.tasks} asking={s.approvals.filter((a) => a.kind === "task").map((a) => a.task_id)} showDiff={showTask} s={s} />}
        <Lookups s={s} />
      </section>
      <aside>
        <Inbox s={s} showDiff={() => setDiff({ title: "Everything waiting to merge", path: "goal/diff" })} showTask={showTask} />
        <Log events={s.events} who={who} clear={() => setWho(null)} />
      </aside>
      {diff && <Diff {...diff} floor={floor.id} close={() => setDiff(null)} />}
    </>
  );
}

/** Says why nothing moves while the owner's Claude plan is used up, and that nobody has to do anything. */
function PlanNote({ s }: { s: OpenState }) {
  const wait = planWait(s);
  if (!wait || !isActive(s)) return null;
  return <p className="turnnote" role="status"><Icon kind="asleep" color="#ffcb5c" /><span><b>{wait.why}.</b> The team is resting and continues by itself {wait.when}. Nothing is lost{s.mission ? ", and the mission's time stands still" : ""}.</span></p>;
}

/** Says why nothing moves when only the shared limit is in the way. */
function TurnNote({ s }: { s: OpenState }) {
  const { people, tasks } = inLine(s), { limit } = s.office;
  if (!isActive(s) || planWait(s) || (!people.length && !tasks.length)) return null;
  const who = people.length ? `${names(people)} ${people.length === 1 ? "is" : "are"} waiting for a turn.` : `${count(tasks.length, "task")} ${tasks.length === 1 ? "is" : "are"} waiting for a turn.`, busy = atWork(s.building);
  return (
    <p className="turnnote"><Icon kind="turn" color="#ffcb5c" /><span><b>{who}</b> {limit === 1 ? "One person can" : `${limit} people can`} work at once in the whole building{busy ? `, and ${limit === 1 ? "that place is" : "those places are"} taken on ${busy}` : ""}. It goes on by itself. <a href={settingsAt(0, "people.atOnce")}>Change the limit</a></span></p>
  );
}
