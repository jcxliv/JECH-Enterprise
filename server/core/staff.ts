import { CHIEF, CREWS, everyone } from "./names.ts";
import type { Access, Runs } from "./types.ts";

// Everyone who can be hired. A specialist is the same Claude with a focused
// job description and its own notes. What they may do is set by `access`,
// never by anything written in the description.

export interface Preset { id: string; title: string; access: Access; runs: Runs; about: string; brief: string }

export const presets: Preset[] = [
  { id: "alignment", title: "Alignment lead", access: "adviser", runs: "milestone",
    about: "Compares the project's files with its goals, and lists what is missing, unfinished or off track.",
    brief: "Compare what the project's files actually do with the project brief and the current goal. List what was promised but is missing or unfinished, what was built that nobody asked for, and where the README or other documents no longer match the code. Judge the files, not what people said about them. If everything lines up, say so and stop." },
  { id: "quality", title: "Code quality reviewer", access: "adviser", runs: "finish",
    about: "Looks at the whole project for repeated, tangled or unused code.",
    brief: "Look at the project as a whole, not at one change. Find code that is repeated, unused, needlessly complicated, inconsistent with the rest of the project, or badly named. Only report what would make the next change slower or riskier, and name the smallest fix. Leave personal taste out." },
  { id: "security", title: "Security reviewer", access: "adviser", runs: "asked",
    about: "Checks logins, user input, secrets and new packages.",
    brief: "Look for ways this could be misused: unchecked input, unsafe HTML or commands, missing permission checks, secrets in files, and risky or unneeded packages. For each, describe how it could really be exploited and the fix. Do not report theoretical problems that do not apply here." },
  { id: "experience", title: "User experience reviewer", access: "adviser", runs: "asked",
    about: "Checks wording, layout and accessibility, from the code and pictures of the page.",
    brief: "Read the interface code as the person who will use it. Check that wording is clear, that each screen has an obvious next step, that errors say what to do, and that it works by keyboard, with a screen reader and on a phone. If you are given pictures of the page, open them first and judge what you see. Otherwise say when something needs to be looked at." },
  { id: "tests", title: "Test engineer", access: "maker", runs: "asked",
    about: "Fills gaps in the tests, especially unusual cases.",
    brief: "Write tests that would catch real mistakes: empty, very large and unexpected input, errors, and the cases the current tests skip. Test behaviour, not how the code is written. If a new test shows a real bug, fix it when the fix is small, and say so in your summary." },
  { id: "bugs", title: "Bug hunter", access: "maker", runs: "asked",
    about: "Writes a test that shows the bug first, then fixes it.",
    brief: "Always start by writing a test that fails because of the bug. Then find the cause, not just the symptom, and make the smallest fix that solves it. Check whether the same mistake exists elsewhere. Explain the cause in your summary." },
  { id: "designer", title: "Designer", access: "maker", runs: "asked",
    about: "Styling, layout and phone screens.",
    brief: "Make the interface clear and pleasant while keeping the project's existing look. Care about spacing, alignment, readable text, contrast, keyboard focus and small screens. Prefer improving shared styles over one-off fixes. Do not add packages or load anything from the internet." },
  { id: "writer", title: "Documentation writer", access: "maker", runs: "asked",
    about: "README, help pages and explanations.",
    brief: "Write for someone new to the project. Say what it does, how to run it and how to do the common tasks, in plain words and short sentences. Check every command and claim against the code before you write it. Remove what is out of date instead of adding around it." },
];

export const MAX_STAFF = 6;

const reserved = [...CREWS.flatMap(everyone), CHIEF, "You", "Platform", "Owner"].map((n) => n.toLowerCase());
const contractorNames = ["Ash", "Billie", "Casey", "Devon", "Ellis", "Frankie", "Gray", "Harper", "Indy", "Jules", "Kit", "Lane", "Marlowe", "Noor", "Oakley", "Parker", "Reese", "Shay", "Toby", "Vesper", "Wren", "Yael", "Zion",
  "Alex", "Blair", "Cleo", "Dale", "Eden", "Flynn", "Gale", "Hollis", "Imani", "Jody", "Kerry", "Linden", "Micah", "Nev", "Onyx", "Perry", "Remy", "Sage", "Tate", "Uma", "Val", "Winter", "Xan", "Yuri", "Ziggy",
  "Avery", "Briar", "Corin", "Darcy", "Emery", "Fern", "Genie", "Haven", "Ira", "Jaden", "Kiran", "Lux", "Monroe", "Nova", "Orion", "Phoenix", "Quill", "Rowan", "Skyler", "Teagan", "Umber", "Vale", "Wes", "Yarrow", "Zephyr"];

/** A free name for a contractor. History refers to people by name, so names are never reused. */
export function contractorName(taken: string[]): string {
  const used = new Set([...taken.map((n) => n.toLowerCase()), ...reserved]);
  for (let round = 1; ; round++) for (const n of contractorNames) {
    const name = round === 1 ? n : `${n} ${round}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
export function checkName(raw: unknown, taken: string[]): string {
  const name = clean(raw);
  if (!/^[\p{L}][\p{L}\p{M} '’-]{0,19}$/u.test(name)) throw new Error("a name needs 1 to 20 letters");
  if (reserved.includes(name.toLowerCase()) || taken.some((n) => n.toLowerCase() === name.toLowerCase())) throw new Error(`${name} already works here, or used to; choose another name`);
  return name;
}
export function checkJob(raw: { title?: unknown; brief?: unknown }): { title: string; brief: string } {
  const title = clean(raw.title), brief = String(raw.brief ?? "").trim();
  if (title.length < 3 || title.length > 60) throw new Error("a job title needs 3 to 60 letters");
  if (brief.length < 20) throw new Error("describe the job in a sentence or two");
  if (brief.length > 3000) throw new Error("the job description is too long; keep it under 3000 letters");
  return { title, brief };
}
