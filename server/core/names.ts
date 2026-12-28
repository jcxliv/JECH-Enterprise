export interface Crew { manager: string; builders: string[]; reviewer: string }

/** The core team of each floor. Every floor has its own people, so nobody is in two places. */
export const CREWS: Crew[] = [
  { manager: "Morgan", builders: ["Robin", "Sam"], reviewer: "Quinn" },
  { manager: "Harriet", builders: ["Nico", "Bea"], reviewer: "Silas" },
  { manager: "Desmond", builders: ["Lupe", "Finn"], reviewer: "Wanda" },
  { manager: "Celeste", builders: ["Arlo", "Mei"], reviewer: "Bruno" },
  { manager: "Raj", builders: ["Tilda", "Gus"], reviewer: "Odette" },
  { manager: "Ingrid", builders: ["Pablo", "June"], reviewer: "Cyrus" },
  { manager: "Winston", builders: ["Sofia", "Ezra"], reviewer: "Dagny" },
  { manager: "Paloma", builders: ["Hank", "Aiko"], reviewer: "Percy" },
];
export const CHIEF = "Valerie";
export const everyone = (c: Crew): string[] => [c.manager, ...c.builders, c.reviewer];

/** The first crew nobody has met yet. After that, the same people's namesakes. */
export function newCrew(taken: string[]): Crew {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  for (let round = 1; ; round++) for (const c of CREWS) {
    const name = (n: string) => (round === 1 ? n : `${n} ${round}`);
    const crew = { manager: name(c.manager), builders: c.builders.map(name), reviewer: name(c.reviewer) };
    if (!everyone(crew).some((n) => used.has(n.toLowerCase()))) return crew;
  }
}
