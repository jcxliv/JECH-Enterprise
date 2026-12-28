import { kindOf, kinds, type Checks, type Kind } from "../../../server/core/kinds.ts";
import type { FloorCard, FloorRow } from "../api.ts";
import { Emblem } from "../game/Art.tsx";
import { firstLine } from "../project/words.ts";

export { kindOf, kinds, type Checks, type Kind };

/** What a floor is for, as a picture and a name. The owner's own words win over "Something else". */
export function KindTag({ kind, note, zoom = 2 }: { kind: string; note?: string; zoom?: number }) {
  return <span className="kind"><Emblem id={kind} zoom={zoom} />{kind === "other" && note ? firstLine(note, 40) : kindOf(kind).name}</span>;
}

/** What to know about how work is checked here. Empty when tests and a reviewer check it, as people would expect. */
export const checkWords = (checks: Checks, tested: boolean): string => (checks === "sources" ? "Every source is checked" : checks === "review" ? "Reviewed, not tested" : tested ? "" : "Tests not set up yet");
export const checksOf = (f: FloorRow) => checkWords(f.checks, !!f.test_command);

export const isDepartment = (f: { kind: string }) => kindOf(f.kind).group === "department";
/** The open floors that work on the same project, with the project's own floor first. */
export const family = (building: FloorCard[], repo: string) => building.filter((f) => f.repo === repo).sort((a, b) => Number(isDepartment(a)) - Number(isDepartment(b)));
/** One floor for each open project. Departments join through it. */
export const projectsOf = (building: FloorCard[]) => building.filter((f) => family(building, f.repo)[0] === f);
/** Whether there are pages to look at. */
export const hasPages = (kind: string) => ["website", "webapp", "game", "data", "design"].includes(kind);

/** What people do here, where that is more than building and reviewing code. */
const jobs: Partial<Record<string, { builder: string; reviewer: string; building: string }>> = { research: { builder: "researcher", reviewer: "fact checker", building: "Looking up" }, writing: { builder: "writer", reviewer: "editor", building: "Writing" } };
export const jobsOf = (kind: string) => jobs[kind] ?? { builder: "builder", reviewer: "reviewer", building: "Building" };
/** "Skilled builder" becomes "Skilled researcher" on a research floor. */
export function titleHere(kind: string, title: string): string {
  const { builder, reviewer } = jobsOf(kind), cap = (from: string, to: string) => (from[0] === from[0]!.toUpperCase() ? to[0]!.toUpperCase() + to.slice(1) : to);
  return title.replace(/builder/i, (m) => cap(m, builder)).replace(/reviewer/i, (m) => cap(m, reviewer));
}
