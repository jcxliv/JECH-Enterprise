export type Role = "manager" | "builder" | "reviewer";

export type TaskStatus =
  | "proposed" | "ready" | "building" | "testing" | "reviewing"
  | "merging" | "done" | "blocked" | "cancelled";

export type GoalStatus =
  | "planning" | "awaiting_plan" | "running" | "awaiting_merge"
  /** Finished and tested on the shared branch, but not merged into main yet (Autopilot). */
  | "banked"
  | "complete" | "stopped";

/** How much the owner is asked. Autopilot is only for missions. */
export type Mode = "supervised" | "milestone" | "autopilot";
export type MissionStatus = "running" | "wrapping" | "awaiting_merge" | "complete" | "stopped";

export type ApprovalKind = "plan" | "task" | "command" | "question" | "blocked" | "merge";

export interface FloorRow {
  id: number; name: string; repo: string; main_branch: string;
  test_command: string; setup_command: string; model: string;
  /** How to run the project for a look at it. Empty means: serve its files as a web page. */
  start_command: string;
  paused: number; archived: number;
}
export interface GoalRow {
  id: number; floor_id: number; text: string; status: GoalStatus;
  summary: string; manager_session: string | null; created_at: number;
  mode: Mode; mission_id: number | null;
  /** The merge commit on main, once approved. */
  merge_sha: string | null; merged_at: number | null;
  /** 1 when the owner took this change back out of main. */
  undone: number;
}
export interface MissionRow {
  id: number; floor_id: number; text: string; finish: string; mode: Mode; status: MissionStatus;
  max_hours: number; max_tasks: number; created_at: number; ended_at: number | null; report: string;
}
export interface TaskRow {
  id: number; goal_id: number; key: string; title: string; description: string;
  done_when: string; status: TaskStatus; attempts: number; worker: string | null;
  session_id: string | null; feedback: string | null; summary: string | null;
  test_changes: string; deps: string[]; done_at: number | null;
}
export interface ApprovalRow {
  id: number; floor_id: number; goal_id: number | null; task_id: number | null;
  kind: ApprovalKind; actor: string; payload: any;
  status: "pending" | "approved" | "refused" | "expired"; answer: string; created_at: number;
}
export interface EventRow {
  id: number; floor_id: number; task_id: number | null; ts: number;
  actor: string; type: string; text: string;
}
export type Activity =
  | "idle" | "thinking" | "reading" | "writing" | "running" | "meeting" | "reviewing" | "waiting";
export interface AgentState {
  name: string; role: Role; activity: Activity; detail: string; taskId: number | null;
}
export interface UsageState {
  status: string; window?: string; usedPercent?: number; resetsAt?: number; pausedUntil?: number;
}
export interface PlannedTask {
  key: string; title: string; description: string; done_when: string; depends_on: string[];
}
