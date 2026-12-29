import type { Checks } from "./kinds.ts";
import type { Crew } from "./names.ts";

export type Role = "manager" | "builder" | "reviewer" | "adviser";

/** Makers change files in their own work folder. Advisers only read and report. */
export type Access = "maker" | "adviser";
/** When an adviser is called without anyone asking. */
export type Runs = "asked" | "milestone" | "finish";
export interface Employee {
  id: number; name: string; title: string; brief: string; access: Access; runs: Runs;
  kind: "full" | "contract"; status: "proposed" | "active" | "resting" | "left"; preset: string | null;
  /** For contractors: why they were brought in, and for which goal. */
  why: string; goal_id: number | null; created_at: number; left_at: number | null;
}
/** A person as the owner sees them: their job, where they work, and their record. */
export interface StaffView extends Employee {
  floors: number[]; working: boolean;
  /** What they learned about the project that is open now. */
  notes: string;
  xp: number; level: number; from: number; to: number;
  /** Merged tasks for makers, merged goals they advised on for advisers. */
  count: number;
}
export interface Finding { level: "high" | "medium" | "low"; what: string; where: string }
/** "scout" is an investigator sent to look into one question. */
export type AdviceTrigger = "scout" | "start" | "milestone" | "finish" | "task" | "manager" | "owner";
export interface Advice {
  id: number; floor_id: number; goal_id: number | null; mission_id: number | null; task_id: number | null; employee_id: number;
  trigger: AdviceTrigger; question: string; status: "running" | "done" | "failed"; summary: string; findings: Finding[]; created_at: number;
}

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

export type ApprovalKind = "plan" | "task" | "hire" | "more" | "brief" | "command" | "question" | "blocked" | "merge"
  /** From the quick desk: a small change to merge, and one that turned out too big. */
  | "quick" | "handover";

export interface FloorRow {
  id: number; name: string; repo: string; main_branch: string;
  test_command: string; setup_command: string; model: string;
  /** How to run the project for a look at it. Empty means: serve its files as a web page. */
  start_command: string;
  /** What the project is for, approved by the owner. */
  brief: string;
  crew: Crew;
  /** Lower goes first when people wait for a turn. */
  position: number;
  /** What the floor is for, see kinds.ts, and the owner's own words about it. */
  kind: string; kind_note: string;
  checks: Checks;
  /** Where finished work collects. Departments of one project each have their own. */
  work_branch: string;
  /** 1 while the team still has to set up tests. The command is filled in once there are some. */
  wants_tests: number;
  paused: number; archived: number;
}
export interface GoalRow {
  id: number; floor_id: number; text: string; status: GoalStatus;
  summary: string; manager_session: string | null; created_at: number;
  mode: Mode; mission_id: number | null;
  /** The merge commit on main, once approved. Empty if nothing had to change. */
  merge_sha: string | null; merged_at: number | null;
  /** 1 when the owner took this change back out of main. */
  undone: number;
}
export interface MissionRow {
  id: number; floor_id: number; text: string; finish: string; mode: Mode; status: MissionStatus;
  max_hours: number; max_tasks: number;
  /** Time spent waiting for the Claude plan. It does not count toward max_hours. */
  waited_ms: number;
  /** Contractors the manager may bring in without asking. */
  max_contractors: number; created_at: number; ended_at: number | null; report: string;
}
export interface TaskRow {
  id: number; goal_id: number; key: string; title: string; description: string;
  done_when: string; status: TaskStatus; attempts: number; worker: string | null;
  session_id: string | null; feedback: string | null; summary: string | null;
  test_changes: string; deps: string[]; done_at: number | null;
  /** The specialist this was given to, and the advisers who look at it before the reviewer. */
  assignee: string | null; check_with: string[];
}
/** Something small brought to a floor's quick desk: a change, or a question about the project. */
export interface TicketRow {
  id: number; floor_id: number; kind: "fix" | "question"; text: string;
  /** "ready" and "too_big" wait for the owner. "handed" went to the team as a goal. */
  status: "waiting" | "working" | "checking" | "ready" | "too_big" | "done" | "handed" | "dropped";
  /** The intern who has it. */
  worker: string; session_id: string | null; attempts: number; feedback: string | null;
  /** The answer, or what was changed. */
  result: string;
  /** 1 when the owner wants to merge this one themselves. */
  hold: number;
  /** Who brought it: the owner at the desk, or Valerie for them. */
  via: "desk" | "chief";
  /** The merge commit on main. Empty when nothing had to change. */
  merge_sha: string | null; undone: number; created_at: number; ended_at: number | null;
}
/** Something the team suggests to remember. It counts only after the owner keeps it. */
export interface LessonRow {
  id: number; floor_id: number;
  /** "lesson" goes into the floor's handbook, "remove" takes one out, "job" rewrites a specialist's job description. */
  kind: "lesson" | "remove" | "job"; text: string; why: string; by: string;
  /** The lesson to remove, or the employee whose job it is. */
  ref: number | null; /** For a job: the description it replaced. */ before: string;
  status: "suggested" | "kept" | "dropped"; created_at: number; decided_at: number | null;
}
/** Work waiting for a floor to be free. */
export interface QueuedRow {
  id: number; floor_id: number; kind: "goal" | "mission"; text: string; finish: string; mode: Mode;
  max_hours: number; max_tasks: number; max_contractors: number; created_at: number;
  /** Not before this time. */
  start_at: number | null;
}
export type NewWork = Omit<QueuedRow, "id" | "floor_id" | "created_at" | "start_at"> & { start_at?: number | null };

/** Something Valerie suggests. Nothing happens until the owner agrees. */
export interface Offer {
  id: number; status: "open" | "accepted" | "declined"; /** What happened when the owner agreed. */ result?: "started" | "queued" | "opened" | "closed";
  /** Work for a floor, a new floor, or opening and closing one that exists. */
  action: "work" | "open" | "reopen" | "close" | "fix"; /** For a quick fix: what should change. */ text?: string;
  /** 0 while the floor does not exist yet. */
  floorId: number; floor: string; why: string;
  /** For a new floor this is its first goal, if there is one. */
  work: NewWork | null; hires: { preset: string | null; title: string; brief: string; access: Access }[];
  open?: OpenPlan;
}
export interface OpenPlan {
  /** A new folder, a folder the owner has, or another team for a project that has a floor. */
  mode: "new" | "existing" | "department";
  name: string; kind: string; note: string; idea: string;
  /** Where a new folder goes, the folder that exists (empty until the owner picks it), or the floor whose project it joins. */
  parent: string; path: string; of: number;
}
export interface DeskRow { id: number; ts: number; who: "You" | "Valerie" | "Platform"; text: string; offers: Offer[] }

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
  /** For hired people. */
  title?: string; hired?: "full" | "contract" | "intern";
}
export interface UsageState {
  status: string; window?: string; usedPercent?: number; resetsAt?: number; pausedUntil?: number;
}
export interface PlannedTask {
  key: string; title: string; description: string; done_when: string; depends_on: string[];
  assign_to?: string; check_with?: string[];
}

/** One floor as seen from the lobby or the elevator. */
export interface FloorCard {
  id: number; name: string; repo: string; /** The folder as the owner knows it. */ shown: string; level: number; crew: Crew; paused: boolean; problem: string;
  kind: string; checks: Checks; /** Whether tests check its work already. */ tested: boolean;
  /** What it is doing, in a few words, and the goal or mission itself. */
  state: "free" | "planning" | "working" | "waiting" | "paused" | "problem"; doing: string; /** Which milestone a mission is at, or 0. */ milestone: number;
  tasks: { done: number; total: number }; people: { name: string; role: Role; activity: Activity; detail: string }[];
  needs: number; queue: number;
  /** The quick desk: what is open now, and how many fixes were merged today. */
  quick: { open: number; today: number };
  /** When the next planned work starts. */
  startsAt: number | null;
}
