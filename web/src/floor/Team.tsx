import type { AgentState, Progress, TaskRow } from "../api.ts";
import { Portrait } from "../game/Portrait.tsx";
import { XpBar } from "../game/XpBar.tsx";

const doing: Record<AgentState["activity"], string> = { idle: "Free", thinking: "Thinking", reading: "Reading", writing: "Writing", running: "Running", meeting: "In a meeting", reviewing: "Reviewing", waiting: "Waiting" };
const roleName = { manager: "Floor manager", builder: "Builder", reviewer: "Reviewer", adviser: "Adviser" };
export const nowDoing = (a: AgentState, task?: TaskRow) => `${doing[a.activity]}${a.detail ? `: ${a.detail}` : task ? `: ${task.title}` : ""}`;

export function Agent({ a, on, pick, task, progress }: { a: AgentState; on: boolean; pick: () => void; task?: TaskRow; progress?: Progress }) {
  const p = progress?.agents.find((x) => x.name === a.name);
  return (
    <li><button className={`agent ${a.activity}`} aria-pressed={on} onClick={pick} title="Show only this agent in the log">
      <Portrait name={a.name} />
      <span className="name"><strong>{a.name}</strong>{p && <span className="lv">Lv {p.level}</span>}</span>
      <span className="role">{p?.title ?? roleName[a.role]}</span>
      {p && <XpBar level={p} label={`${a.name}'s XP`} />}
      <span className="now">{nowDoing(a, task)}</span>
    </button></li>
  );
}
