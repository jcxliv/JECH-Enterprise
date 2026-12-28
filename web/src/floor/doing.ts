import type { AgentState, TaskRow } from "../api.ts";

// What someone is doing, in words and for the picture.

const words: Record<AgentState["activity"], string> = { idle: "Free", thinking: "Thinking", reading: "Reading", writing: "Writing", running: "Running", meeting: "In a meeting", reviewing: "Reviewing", waiting: "Waiting" };

/** They have work, but as many people as the owner allows are already busy somewhere in the building. */
export const waitsForTurn = (a: Pick<AgentState, "activity" | "detail">) => a.activity === "idle" && a.detail === "Waiting for a turn";
/** An investigator was sent to answer one question, and only reads. */
export const isScout = (e: { access?: string; role?: string; kind?: string; hired?: string }) => (e.kind ?? e.hired) === "contract" && (e.access ?? e.role) === "adviser";
/** The platform calls everything an adviser does reviewing. Investigators read, so that is what the picture shows. */
export const asSeen = (a: AgentState): AgentState => (isScout(a) && a.activity === "reviewing" ? { ...a, activity: "reading" } : a);

export function nowDoing(a: AgentState, task?: Pick<TaskRow, "title">): string {
  const { activity, detail } = asSeen(a);
  if (activity === "idle" && detail) return detail;
  return `${words[activity]}${detail ? `: ${detail}` : task ? `: ${task.title}` : ""}`;
}
/** One word for the short lists of the building. */
export const inAWord = (a: Pick<AgentState, "activity" | "detail">) => (waitsForTurn(a) ? "waiting for a turn" : words[a.activity].toLowerCase());
