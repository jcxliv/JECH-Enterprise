import type { Crew } from "../core/names.ts";
import type { Store } from "../core/store.ts";
import type { GoalRow, Role, TaskRow } from "../core/types.ts";
import type { Level, Person, Progress, Reward, Trophy } from "./types.ts";

export const XP = { task: 20, firstTry: 5, review: 10, goal: 30, advice: 10, quick: 5 } as const;
/** Level 2 takes this much, and each level after takes one step more than the last. */
export const STEP = { floor: 100, agent: 40 } as const;

const titles: Record<Exclude<Role, "adviser">, string[]> = {
  manager: ["New manager", "Floor manager", "Steady manager", "Senior manager", "Master planner", "Legendary planner"],
  builder: ["Apprentice builder", "Builder", "Skilled builder", "Senior builder", "Master builder", "Legendary builder"],
  reviewer: ["New reviewer", "Reviewer", "Sharp reviewer", "Senior reviewer", "Master reviewer", "Legendary reviewer"],
};

/** Ids are drawn by web/src/floor. */
export const rewards: Reward[] = [
  { id: "case", level: 2, name: "Trophy case", about: "Shows the trophies this floor has earned." },
  { id: "tank", level: 3, name: "Aquarium", about: "Gains a fish for every goal you merge, up to eight." },
  { id: "arcade", level: 4, name: "Arcade room", about: "The boarded-up room opens as a place to play." },
  { id: "cat", level: 5, name: "Office cat", about: "Naps by the sofa. Does no work at all." },
  { id: "garden", level: 6, name: "Indoor garden", about: "Tall plants and flowers all over the floor." },
  { id: "lights", level: 7, name: "String lights", about: "Little bulbs along the walls that glow after dark." },
  { id: "gold", level: 8, name: "Golden sign", about: "The floor's name in gold." },
];

interface Merged { crew: Crew; goal: GoalRow; tasks: TaskRow[]; /** Who advised on it, once each. */ advisers: string[]; clean: boolean[]; dropped: number; missionDone: boolean; at: number }
const count = (m: Merged[]) => m.reduce((n, g) => n + g.tasks.length, 0);
function bestStreak(m: Merged[]): number {
  let best = 0, now = 0;
  for (const g of m) for (const first of g.clean) { now = first ? now + 1 : 0; best = Math.max(best, now); }
  return best;
}
const trophies: { id: string; name: string; about: string; need: number; have: (m: Merged[]) => number }[] = [
  { id: "open", name: "Open for business", about: "Merge your first goal.", need: 1, have: (m) => m.length },
  { id: "together", name: "Better together", about: "Merge a goal that two builders worked on.", need: 1, have: (m) => m.filter((g) => new Set(g.tasks.map((t) => t.worker)).size > 1).length },
  { id: "wind", name: "Second wind", about: "Merge a task that needed another try.", need: 1, have: (m) => m.filter((g) => g.clean.includes(false)).length },
  { id: "sweep", name: "Clean sweep", about: "Merge a goal of three or more tasks that all passed on the first try.", need: 1, have: (m) => m.filter((g) => g.tasks.length >= 3 && !g.dropped && g.clean.every(Boolean)).length },
  { id: "ten", name: "Ten of the best", about: "Merge 10 tasks.", need: 10, have: count },
  { id: "roll", name: "On a roll", about: "Merge 8 tasks in a row that passed on the first try.", need: 8, have: bestStreak },
  { id: "pace", name: "Steady pace", about: "Merge work on 5 different days.", need: 5, have: (m) => new Set(m.map((g) => new Date(g.at).toDateString())).size },
  { id: "mission", name: "Mission complete", about: "Complete a mission and merge its work.", need: 1, have: (m) => new Set(m.filter((g) => g.missionDone).map((g) => g.goal.mission_id)).size },
  { id: "deliveries", name: "Regular deliveries", about: "Merge 10 goals.", need: 10, have: (m) => m.length },
  { id: "shelves", name: "Full shelves", about: "Merge 40 tasks, enough to fill the archive.", need: 40, have: count },
];

export function levelFor(xp: number, step: number): Level {
  let level = 1, from = 0, to = step;
  while (xp >= to) { level++; from = to; to += step * level; }
  return { xp, level, from, to };
}

const memory = new WeakMap<Store, { revision: number; known: Map<unknown, unknown> }>();
/** Several pages and floors need the same sums many times a second. Do them once per change. */
function remember<T>(store: Store, key: unknown, work: () => T): T {
  let m = memory.get(store);
  if (m?.revision !== store.revision) memory.set(store, (m = { revision: store.revision, known: new Map() }));
  if (!m.known.has(key)) m.known.set(key, work());
  return m.known.get(key) as T;
}

/** A floor's merged goals, oldest first, and the XP that is waiting for a merge. */
function history(store: Store, floorId: number): { merged: Merged[]; pending: number } {
  const { crew } = store.floor(floorId);
  const retried = new Set(store.blockedTasks(floorId));
  const names = new Map(store.employees().map((e) => [e.id, e.name])), advice = store.advice(floorId).filter((a) => a.status === "done");
  const merged: Merged[] = [];
  let pending = 0;
  for (const goal of store.goals(floorId)) {
    const kept = goal.status === "complete" && !goal.undone;
    const waiting = !goal.undone && ["running", "awaiting_merge", "banked"].includes(goal.status);
    if (!kept && !waiting) continue;
    const all = store.tasks(goal.id), tasks = all.filter((t) => t.status === "done").sort((a, b) => (a.done_at ?? 0) - (b.done_at ?? 0));
    // Trying again after a task got stuck resets its count, so that alone would look like a first try.
    const m: Merged = { crew, goal, tasks, advisers: [...new Set(advice.filter((a) => a.goal_id === goal.id && a.trigger !== "scout").map((a) => names.get(a.employee_id) ?? ""))].filter(Boolean), clean: tasks.map((t) => t.attempts === 0 && !retried.has(t.id)), dropped: all.length - tasks.length, missionDone: goal.mission_id !== null && store.mission(goal.mission_id).status === "complete", at: goal.merged_at ?? goal.created_at };
    if (!tasks.length) continue;
    if (kept) merged.push(m);
    else pending += earned(m).reduce((n, [, xp]) => n + xp, 0) - (goal.status === "running" ? XP.goal : 0);
  }
  merged.sort((a, b) => a.at - b.at);
  return { merged, pending };
}
/** Hired people work on several floors, so their record adds up across the company. */
export const people = (store: Store): Record<string, Person> => remember(store, "people", () => allPeople(store));
function allPeople(store: Store): Record<string, Person> {
  const all = store.floors().flatMap((f) => history(store, f.id).merged), pay = all.flatMap(earned);
  return Object.fromEntries(store.employees().map((e) => [e.name, {
    ...levelFor(pay.reduce((n, [who, xp]) => n + (who === e.name ? xp : 0), 0), STEP.agent),
    count: all.reduce((n, m) => n + (e.access === "maker" ? m.tasks.filter((t) => t.worker === e.name).length : m.advisers.includes(e.name) ? 1 : 0), 0),
  }]));
}

/**
 * Worked out from the history every time, never stored, so it cannot drift
 * and undone work stops counting. Only finished tasks in a merged goal earn
 * anything; how busy an agent was, or how much of the plan it used, never does.
 */
export const progress = (store: Store, floorId: number): Progress => remember(store, floorId, () => floorProgress(store, floorId));
function floorProgress(store: Store, floorId: number): Progress {
  const { merged, pending } = history(store, floorId);
  const { crew } = store.floor(floorId);
  const agents = [[crew.manager, "manager"], ...crew.builders.map((b) => [b, "builder"]), [crew.reviewer, "reviewer"]] as [string, Exclude<Role, "adviser">][];
  const all = merged.flatMap(earned), tasks = count(merged);
  // Interns come and go, so what a quick fix earns goes to the floor.
  for (const t of store.tickets(floorId)) if (t.kind === "fix" && t.status === "done" && t.merge_sha && !t.undone) all.push([null, XP.quick]);
  return {
    people: people(store),
    floor: levelFor(all.reduce((n, [, xp]) => n + xp, 0), STEP.floor), pending, rewards, merged: { goals: merged.length, tasks },
    agents: agents.map(([name, role]) => {
      const level = levelFor(all.reduce((n, [who, xp]) => n + (who === name ? xp : 0), 0), STEP.agent);
      const did = role === "manager" ? merged.length : role === "reviewer" ? tasks : merged.reduce((n, m) => n + m.tasks.filter((t) => t.worker === name).length, 0);
      return { ...level, name, role, title: titles[role][Math.min(level.level, titles[role].length) - 1]!, count: did };
    }),
    trophies: trophies.map(({ have, ...t }): Trophy => {
      const got = have(merged);
      if (got < t.need) return { ...t, have: got, earnedAt: null };
      const first = merged.findIndex((_, i) => have(merged.slice(0, i + 1)) >= t.need);
      return { ...t, have: t.need, earnedAt: merged[first]!.at };
    }),
  };
}

function earned(m: Merged): [who: string | null, xp: number][] {
  return [[m.crew.manager, XP.goal], ...m.tasks.flatMap((t, i): [string | null, number][] => [[t.worker, XP.task + (m.clean[i] ? XP.firstTry : 0)], [m.crew.reviewer, XP.review]]), ...m.advisers.map((a): [string, number] => [a, XP.advice])];
}
