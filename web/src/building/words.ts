import type { FloorCard, Shared } from "../api.ts";
import { waitsForTurn } from "../floor/doing.ts";
import { count } from "../project/words.ts";

/** There is work, but everyone who may work at once is busy on other floors. */
const inLine = (f: FloorCard, office: Shared["office"]) => (f.state === "working" || f.state === "planning") && !f.people.some((p) => p.activity !== "idle") && (f.people.some(waitsForTurn) || office.busy >= office.limit);

/** What a floor's little lamp shows. Color is never the only sign: the words are always next to it. */
export type Lamp = "needs" | "working" | "turn" | "paused" | "problem" | "free";
export const lampOf = (f: FloorCard, office: Shared["office"]): Lamp => (f.problem ? "problem" : f.needs ? "needs" : f.paused ? "paused" : f.state === "free" ? "free" : inLine(f, office) ? "turn" : "working");

/** What a floor is doing, in a few words. */
export function stateWords(f: FloorCard, office: Shared["office"]): string {
  const done = f.tasks.total ? `, ${f.tasks.done} of ${count(f.tasks.total, "task")} done` : "";
  if (f.problem) return "Could not be opened";
  if (f.paused) return "Paused";
  if (f.state === "waiting") return "Waiting for you";
  if (inLine(f, office)) return `Waiting for a turn${f.state === "working" ? done : ""}`;
  if (f.state === "planning") return "Making a plan";
  return f.state === "working" ? `At work${done}` : "Free";
}
export const needsWords = (n: number) => (n === 1 ? "1 thing needs you" : `${n} things need you`);
