import type { AgentState, OpenState, StaffView, State } from "../api.ts";
import { titleHere } from "../building/kind.tsx";
import { isScout } from "../floor/doing.ts";
import { at } from "../place.ts";
import type { Access, AdviceTrigger, Role, Runs } from "../../../server/core/types.ts";
import type { Level } from "../../../server/game/types.ts";
import { count, names as list } from "../project/words.ts";
import { MAX_STAFF, presets, type Preset } from "./presets.ts";

/** Anyone on this floor, core team and hired people alike. */
export interface Someone extends Level {
  name: string; title: string; role: Role; count: number;
  /** What they are doing now. Missing while they rest, or after they left. */
  now?: AgentState;
  /** Only for hired people. */
  staff?: StaffView;
}
/** This floor's own team, ready for a sentence. */
export function crewOf(s: OpenState) {
  const { manager, builders, reviewer } = s.floor.crew;
  return { manager, reviewer, builders: list(builders), either: list(builders, "disjunction") };
}
export function coreTeam(s: OpenState): Someone[] {
  return s.progress.agents.map((p) => ({ ...p, title: titleHere(s.floor.kind, p.title), now: s.agents.find((a) => a.name === p.name) }));
}
export const hiredOne = (s: OpenState, e: StaffView): Someone =>
  ({ name: e.name, title: e.title, role: e.access === "maker" ? "builder" : "adviser", count: e.count, xp: e.xp, level: e.level, from: e.from, to: e.to, now: s.agents.find((a) => a.name === e.name), staff: e });
/** Everyone who is on the floor right now, in the order the platform lists them. */
export function present(s: OpenState): Someone[] {
  const all = [...coreTeam(s), ...s.staff.map((e) => hiredOne(s, e))];
  return s.agents.flatMap((a) => all.find((x) => x.name === a.name) ?? []);
}
export const worksHere = (s: OpenState, e: StaffView) => e.floors.includes(s.floor.id);
/** Specialists who have a desk here, resting ones included. */
export const hiredHere = (s: OpenState) => s.staff.filter((e) => e.kind === "full" && worksHere(s, e));
export const isFull = (s: OpenState) => hiredHere(s).length >= MAX_STAFF;
/** "Tess, Test engineer" for a hired person, and just the name for the core team. */
export function withJob(s: OpenState, name: string): string {
  const offered: { name: string; title: string }[] = s.approvals.flatMap((a) => (a.kind === "plan" || a.kind === "more" ? a.payload.contractors ?? [] : []));
  const title = [...s.staff, ...offered].find((e) => e.name === name)?.title;
  return title ? `${name}, ${title}` : name;
}

/** "a test engineer" or "an SQL expert", for use inside a sentence. */
export function aJob(title: string): string {
  const word = /^[A-Z][a-z]/.test(title) ? title[0]!.toLowerCase() + title.slice(1) : title;
  return `${/^[aeiou]/i.test(word) && !/^(us|uni|eu)/i.test(word) ? "an" : "a"} ${word}`;
}

export const record: Record<Role, (n: number) => string> = {
  manager: (n) => `${count(n, "goal")} merged`, builder: (n) => `${count(n, "task")} built and merged`,
  reviewer: (n) => `${count(n, "merged task")} reviewed`, adviser: (n) => `${count(n, "merged goal")} advised on`,
};
export const accessWords: Record<Access, { name: string; short: string; long: string }> = {
  maker: { name: "Maker", short: "Changes files", long: "Builds things. Works in a separate folder, and every change is checked and reviewed, just like everyone's." },
  adviser: { name: "Adviser", short: "Only reads", long: "Reads the project and gives an opinion. Can't change any file, and never holds up a merge." },
};
export const runWords: Record<Runs, { short: string; long: string }> = {
  asked: { short: "When asked", long: "Only when the manager or you ask." },
  milestone: { short: "After each goal", long: "At the start of a mission, and after every finished goal." },
  finish: { short: "End of a mission", long: "Once, just before a mission ends. After single goals, you can ask them yourself." },
};
export const whenWords = (e: { access: Access; runs: Runs }) => (e.access === "maker" ? "When given a task" : runWords[e.runs].short);
export const triggerWords: Record<Exclude<AdviceTrigger, "owner" | "manager">, string> = {
  start: "Before a mission started", milestone: "After a finished goal", finish: "Before a mission ended", task: "While checking a task", scout: "Sent to find something out",
};

/** Good people to start with, in this order. */
export const firstHires = ["alignment", "quality", "tests"];
export const gallery: Preset[] = [...firstHires.flatMap((id) => presets.find((p) => p.id === id) ?? []), ...presets.filter((p) => !firstHires.includes(p.id))];

// In an order that gives a floor of new people a good mix of looks.
const names = ["Ines", "Rosa", "Nia", "Jonas", "Yuki", "Hugo", "Kofi", "Luca", "Mika", "Amara", "Diego", "Maya", "Emil", "Freya", "Theo", "Elsa", "Ada", "Tariq", "Kai", "Signe", "Zara", "Felix", "Omar", "Priya", "Otto", "Leila", "Bram", "Chloe", "Ivo", "Greta", "Milo", "Hana", "Lena", "Dario", "Pilar", "Anton"];
const used = (s: State) => new Set([...s.usedNames, ...s.building.flatMap((f) => f.people.map((p) => p.name)), ...(s.floor ? s.agents.map((a) => a.name) : [])].map((n) => n.toLowerCase()));
const unused = (s: State, refused: string[] = []) => { const taken = used(s); return names.filter((n) => !taken.has(n.toLowerCase()) && !refused.includes(n)); };
/** The nth free name. Each job in the gallery starts from a different one. */
export function freeName(s: State, nth: number, refused: string[] = []): string { const list = unused(s, refused); return list.length ? list[nth % list.length]! : ""; }
export const freeNames = (s: State, n: number) => unused(s).slice(0, n);
export const nameTaken = (s: State, name: string) => used(s).has(name.trim().toLowerCase());

/** What someone does here, for a card under their name. */
export function jobLine(p: Someone): string {
  if (p.staff?.kind !== "contract") return p.title;
  return isScout(p.staff) ? (/investigator/i.test(p.title) ? p.title : `Investigator, ${p.title}`) : `Contractor, ${p.title}`;
}

/** Pages on this floor. */
export const link = (s: OpenState) => at(s.floor.id);
/** Contractors who took on tasks, and those who were only sent to answer a question. */
export const temporary = (s: OpenState) => { const all = s.staff.filter((e) => e.kind === "contract"); return { builders: all.filter((e) => !isScout(e)), scouts: all.filter(isScout) }; };
