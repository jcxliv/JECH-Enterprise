import type { Mode } from "../api.ts";

export const modes: { id: Mode; name: string; says: string }[] = [
  { id: "supervised", name: "Supervised", says: "You approve the plan, every finished task, and the merge." },
  { id: "milestone", name: "Milestone", says: "You approve each plan and each merge." },
  { id: "autopilot", name: "Autopilot", says: "Nobody waits for you. Work is checked and reviewed, then collected in one report. It stays out of main until you approve it." },
];
