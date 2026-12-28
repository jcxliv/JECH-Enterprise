import type { AgentState, FloorCard, OpenState, TaskRow } from "../api.ts";
import { names } from "../project/words.ts";
import { waitsForTurn } from "./doing.ts";

const working = (a: Pick<AgentState, "activity">) => a.activity !== "idle" && a.activity !== "waiting";
/** The floors where someone is at work right now. */
export const atWork = (building: FloorCard[]): string => names(building.filter((f) => f.people.some(working)).map((f) => f.name));

/** Titles of what a task still waits for. */
export const after = (t: TaskRow, tasks: TaskRow[]) => t.deps.flatMap((d) => { const x = tasks.find((y) => y.key === d); return x?.status === "done" ? [] : [x?.title ?? d]; });

/** Why a task that could go on is not moving, in a few words. */
export function holdup(s: OpenState, t: TaskRow): string {
  if (s.agents.some((a) => a.taskId === t.id && waitsForTurn(a))) return "waiting for a turn";
  if (t.status !== "ready" || s.goal?.status !== "running" || s.floor.paused || after(t, s.tasks).length) return "";
  const mine = t.assignee && s.agents.find((a) => a.name === t.assignee);
  if (mine && (mine.activity !== "idle" || mine.taskId !== null)) return `when ${mine.name} is free`;
  return s.office.busy >= s.office.limit ? "waiting for a turn" : "";
}
/** People and tasks here that wait only because of the shared limit. */
export const inLine = (s: OpenState) => ({ people: s.agents.filter(waitsForTurn).map((a) => a.name), tasks: s.tasks.filter((t) => t.status === "ready" && holdup(s, t) === "waiting for a turn") });
