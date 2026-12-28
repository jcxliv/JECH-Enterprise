import type { AgentState, TaskRow } from "../api.ts";
import { Portrait } from "../game/Portrait.tsx";
import { XpBar } from "../game/XpBar.tsx";
import type { Someone } from "../team/who.ts";

const doing: Record<AgentState["activity"], string> = { idle: "Free", thinking: "Thinking", reading: "Reading", writing: "Writing", running: "Running", meeting: "In a meeting", reviewing: "Reviewing", waiting: "Waiting" };
export const nowDoing = (a: AgentState, task?: TaskRow) => `${doing[a.activity]}${a.detail ? `: ${a.detail}` : task ? `: ${task.title}` : ""}`;

/** Hired people get a smaller card, so the core team stays easy to find. */
export function Agent({ p, on, pick, task }: { p: Someone; on: boolean; pick: () => void; task?: TaskRow }) {
  const a = p.now!;
  return (
    <li className={p.staff ? "hired" : ""}><button className={`agent ${a.activity}`} aria-pressed={on} onClick={pick} title="Show only this agent in the log">
      <Portrait name={a.name} />
      <span className="name"><strong>{a.name}</strong><span className="lv">Lv {p.level}</span></span>
      <span className="role">{p.staff?.kind === "contract" ? `Contractor, ${p.title}` : p.title}</span>
      <XpBar level={p} label={`${a.name}'s XP`} />
      <span className="now">{nowDoing(a, task)}</span>
    </button></li>
  );
}
