import type { Role } from "../core/types.ts";

export interface Level { xp: number; level: number; /** XP at the start of this level. */ from: number; /** XP needed for the next level. */ to: number }
export interface AgentProgress extends Level {
  name: string; role: Role; title: string;
  /** Merged work behind the XP: tasks built, tasks reviewed, or goals planned. */
  count: number;
}
export interface Trophy {
  id: string; name: string; about: string;
  have: number; need: number;
  /** When the merge that earned it happened. Null while it is still to earn. */
  earnedAt: number | null;
}
/** Something that appears on the floor from this level on. Cosmetic only. */
export interface Reward { id: string; level: number; name: string; about: string }
/** One person's record across the company. */
export type Person = Level & { count: number };
export interface Progress {
  /** Hired people by name, contractors included. */
  people: Record<string, Person>;
  floor: Level;
  /** XP waiting for the owner to merge the work that earned it. */
  pending: number;
  agents: AgentProgress[];
  trophies: Trophy[];
  rewards: Reward[];
  /** What the owner has merged and kept. */
  merged: { goals: number; tasks: number };
}
