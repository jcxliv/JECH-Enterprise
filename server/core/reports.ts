import type { Store } from "./store.ts";
import type { EventRow, GoalRow, TaskRow } from "./types.ts";

export interface WorkReport {
  id: string; kind: "goal" | "mission"; text: string;
  /** Any of its goals, to undo the whole thing. */
  goalId: number;
  status: "planning" | "working" | "waiting" | "merged" | "undone" | "stopped" | "nothing";
  started: number; ended: number | null; mode: string;
  tasks: { title: string; who: string; done: boolean; tries: number; summary: string; why: string }[];
  milestones: { text: string; done: number; total: number }[];
  /** For a mission: how it ended, and what the manager gave as proof. */
  report: string; evidence: string;
  joined: string[]; refused: number; /** Minutes spent waiting for the Claude plan. */ waited: number;
  firstTry: number;
}
export interface Quality { /** Finished tasks, oldest first. */ tasks: { title: string; first: boolean; at: number }[]; /** When lessons were kept. */ lessons: number[] }
export interface Reports { work: WorkReport[]; quality: Quality }

/** Everything a floor has done, for its Reports page. Worked out from the history, so it needs no upkeep. */
export function reports(store: Store, floorId: number): Reports {
  const goals = store.goals(floorId), missions = store.missions(floorId), blocked = new Set(store.blockedTasks(floorId));
  const events = store.eventsSince(floorId, 0), first = (t: TaskRow) => t.attempts === 0 && !blocked.has(t.id);
  const skipped = new Map(events.filter((e) => e.type === "skipped" && e.task_id !== null).map((e) => [e.task_id!, e.text.split(": ").slice(1).join(": ")]));
  const taskReport = (t: TaskRow) => ({ title: t.title, who: t.worker ?? "", done: t.status === "done", tries: t.attempts + 1, summary: t.summary ?? "", why: t.status === "cancelled" ? (skipped.get(t.id) ?? t.feedback ?? "").replace(/\s+/g, " ").slice(0, 400) : "" });
  const real = (g: GoalRow) => store.tasks(g.id).filter((t) => t.status !== "proposed");
  const statusOf = (g: GoalRow): WorkReport["status"] => g.undone ? "undone" : g.status === "complete" ? (g.merge_sha ? "merged" : "nothing") : g.status === "stopped" ? "stopped" : g.status === "awaiting_merge" || g.status === "awaiting_plan" ? "waiting" : g.status === "planning" ? "planning" : "working";
  const during = (from: number, to: number | null) => (e: EventRow) => e.ts >= from && e.ts <= (to ?? Infinity);

  const work: WorkReport[] = goals.filter((g) => g.mission_id === null).map((g) => {
    const tasks = real(g), mine = new Set(tasks.map((t) => t.id)), ended = g.merged_at ?? (["complete", "stopped"].includes(g.status) ? Math.max(g.created_at, ...tasks.map((t) => t.done_at ?? 0)) : null);
    const own = events.filter((e) => e.task_id !== null && mine.has(e.task_id) || during(g.created_at, ended ?? null)(e) && e.type === "joined");
    return { id: `g${g.id}`, kind: "goal", text: g.text, goalId: g.id, status: statusOf(g), started: g.created_at, ended, mode: g.mode, tasks: tasks.map(taskReport), milestones: [], report: "", evidence: "",
      joined: own.filter((e) => e.type === "joined").map((e) => `${e.actor}, ${e.text.split(/[,.]/)[0]}`), refused: 0, waited: 0, firstTry: tasks.filter((t) => t.status === "done" && first(t)).length };
  });
  missions.forEach((m, i) => {
    const parts = goals.filter((g) => g.mission_id === m.id), tasks = parts.flatMap(real), until = missions[i + 1]?.created_at ?? null, own = events.filter(during(m.created_at, until));
    // Whatever was stopped along the way does not matter once the rest is in main.
    const kept = parts.filter((g) => g.status === "complete"), status: WorkReport["status"] = m.status === "complete" ? (kept.length && kept.every((g) => g.undone) ? "undone" : kept.some((g) => g.merge_sha) ? "merged" : "nothing")
      : m.status === "stopped" ? (kept.length ? "merged" : "stopped") : m.status === "awaiting_merge" ? "waiting" : parts.at(-1) && ["awaiting_plan", "awaiting_merge"].includes(parts.at(-1)!.status) ? "waiting" : "working";
    work.push({ id: `m${m.id}`, kind: "mission", text: m.text, goalId: kept.at(-1)?.id ?? parts.at(-1)?.id ?? 0, status, started: m.created_at, ended: m.ended_at, mode: m.mode, tasks: tasks.map(taskReport),
      milestones: parts.map((g) => { const all = real(g); return { text: g.text, done: all.filter((t) => t.status === "done").length, total: all.length }; }),
      report: m.report, evidence: own.findLast((e) => e.type === "says finished")?.text ?? "",
      joined: own.filter((e) => e.type === "joined").map((e) => `${e.actor}, ${e.text.split(/[,.]/)[0]}`), refused: own.filter((e) => e.type === "refused" && e.actor === "Platform").length,
      waited: Math.round(m.waited_ms / 60_000), firstTry: tasks.filter((t) => t.status === "done" && first(t)).length });
  });
  work.sort((a, b) => b.started - a.started);
  const done = goals.flatMap(real).filter((t) => t.status === "done" && t.done_at).sort((a, b) => a.done_at! - b.done_at!);
  return { work, quality: { tasks: done.map((t) => ({ title: t.title, first: first(t), at: t.done_at! })), lessons: store.lessons(floorId).filter((l) => l.kind === "lesson" && l.status === "kept" && l.decided_at).map((l) => l.decided_at!) } };
}
