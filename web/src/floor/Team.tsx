import type { AgentState, TaskRow } from "../api.ts";

const doing: Record<AgentState["activity"], string> = { idle: "Free", thinking: "Thinking", reading: "Reading", writing: "Writing", running: "Running", meeting: "In a meeting", reviewing: "Reviewing", waiting: "Waiting" };
const roleName = { manager: "Floor manager", builder: "Builder", reviewer: "Reviewer" };
export function Agent({ a, on, pick, task }: { a: AgentState; on: boolean; pick: () => void; task?: TaskRow }) {
  return (
    <li><button className={`agent ${a.activity}`} aria-pressed={on} onClick={pick} title="Show only this agent in the log">
      <strong>{a.name}</strong><span className="role">{roleName[a.role]}</span>
      <span className="now">{doing[a.activity]}{a.detail ? `: ${a.detail}` : task ? `: ${task.title}` : ""}</span>
    </button></li>
  );
}
