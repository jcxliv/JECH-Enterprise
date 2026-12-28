/** Which copy of the project: what is on main, or the team's work that is not merged yet. */
export type Version = "main" | "work";

export interface FileChange {
  path: string; from?: string;
  change: "added" | "changed" | "removed" | "renamed";
  added: number; removed: number; binary: boolean;
}
export interface ChangeGoal {
  id: number; text: string; summary: string;
  tasks: { title: string; summary: string; worker: string | null }[];
}
/** One entry in the timeline: a goal, or several that were merged together. */
export interface Change {
  id: number | "waiting";
  /** The commit it leads to, which moves as more work is finished. */
  commit: string;
  goals: ChangeGoal[]; builtBy: string[]; mergedAt: number | null; undone: boolean;
  /** Why the files cannot be shown: never written down, or no longer in git. */
  missing: "" | "unrecorded" | "gone";
  files: FileChange[];
  /** Only for work that is not merged yet: whether the owner can approve it now, later or not at all. */
  stage?: "ready" | "building" | "stopped";
}
export interface Overview {
  folder: string; explorer: boolean;
  /** The first paragraph of the README. */
  about: string;
  files: number; waiting: Change | null; changes: Change[];
}

/** A file before and after. Each line starts with " ", "+" or "-", as in git. */
export type Comparison =
  | { kind: "text"; lines: string[] }
  | { kind: "image"; before: string | null; after: string | null }
  | { kind: "none"; why: string };

/** Who last changed a file, and for which goal. */
export interface Mark { path: string; who: string[]; goal: string; change: number; at: number | null }
export interface FileList {
  /** The commit these files are from. */
  commit: string;
  files: { path: string; size: number }[]; total: number; readme: string | null;
  recent: Mark[];
  /** Files being written right now, including ones that are not on main yet. */
  now: { path: string; who: string; task: string; isNew: boolean }[];
}
export type FileView =
  | { kind: "text"; text: string; size: number }
  | { kind: "image"; url: string; size: number }
  | { kind: "none"; why: string; size: number };

export interface PreviewInfo {
  state: "starting" | "running" | "finished" | "failed";
  /** What is happening, or what went wrong, in plain words. */
  message: string; output: string; url: string;
  /** The project has moved on since this preview started. */
  outdated: boolean;
}
export interface TryIt {
  startCommand: string;
  /** A start command that probably works, guessed from package.json. */
  suggestion: string;
  versions: { id: Version; viewable: boolean; preview: PreviewInfo | null }[];
}
