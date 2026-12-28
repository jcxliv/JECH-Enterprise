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
interface Jobs { builder: string; reviewer: string; building: string; /** Examples of what to ask for. */ goal?: string; mission?: string; finish?: string }
const jobs: Partial<Record<string, Jobs>> = {
  research: { builder: "researcher", reviewer: "fact checker", building: "Looking up", goal: "Is a heat pump worth it for a house from 1970, and what should I ask an installer?", mission: "Everything I should know before I buy a heat pump: the kinds, the costs, the grants and the usual mistakes.", finish: "One report answers it in plain words, with a source for every claim." },
  writing: { builder: "writer", reviewer: "editor", building: "Writing", goal: "Write the first chapter, about where the story begins. Keep it under two pages.", mission: "A short guide to our garden, one chapter for each season.", finish: "Every season has a chapter, and someone who never gardened can follow it." },
};
const usual: Jobs = { builder: "builder", reviewer: "reviewer", building: "Building" };
export const jobsOf = (kind: string): Jobs => jobs[kind] ?? usual;
/** "Skilled builder" becomes "Skilled researcher" on a research floor. */
export function titleHere(kind: string, title: string): string {
  const { builder, reviewer } = jobsOf(kind), cap = (from: string, to: string) => (from[0] === from[0]!.toUpperCase() ? to[0]!.toUpperCase() + to.slice(1) : to);
  return title.replace(/builder/i, (m) => cap(m, builder)).replace(/reviewer/i, (m) => cap(m, reviewer));
}
