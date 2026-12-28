// What a floor is for. A kind sets the starting files, the first specialists,
// how work is checked and what each role should care about. Plain data, so the
// page and the platform always offer the same list.

/** How finished work is checked: the project's tests, the reviewer alone, or a check of every source. */
export type Checks = "tests" | "review" | "sources";
export interface Kind {
  id: string; group: "project" | "department"; name: string; about: string; examples: string; checks: Checks; how: string;
  /** Ready-made specialists suggested for it, by preset id. */
  hires: string[];
  /** What the manager, the builders and the reviewer should know about this kind of work. */
  manager: string; builder: string; reviewer: string;
}

const page = "Every page works on a phone and by keyboard, has a clear title and headings, and text that is easy to read.";
export const kinds: Kind[] = [
  { id: "website", group: "project", name: "Website", about: "Pages people visit to learn something or get in touch.", examples: "Portfolio, small business, club, event", checks: "tests", how: "Tests, plus pictures on desktop and phone", hires: ["designer", "experience"],
    manager: `This is a website. Plan around what a visitor wants to find out or do. ${page} Content the owner has not given, such as prices, names or opening hours, is marked clearly as a placeholder and listed in the summary, never made up.`,
    builder: `This is a website of plain HTML and CSS unless the project says otherwise. ${page} Never invent facts about the owner or their business: use a clear placeholder and say so.`,
    reviewer: "Look at it as a first-time visitor. Send it back when a page is confusing, breaks on a phone, or states something the owner never said as if it were true." },
  { id: "webapp", group: "project", name: "Web app", about: "Something people use in the browser.", examples: "Recipe box, habit tracker, budget planner", checks: "tests", how: "Tests, plus pictures on desktop and phone", hires: ["tests"],
    manager: `This is a web app. Keep the rules of the app in modules without page code, so they can be tested, and the page thin. ${page} What people enter must survive a reload.`,
    builder: `This is a web app. Put logic in modules without page code and test those. ${page} Never lose what someone typed or saved, including data saved by an earlier version.`,
    reviewer: "Think of someone using this every day: what happens with no data, a lot of data, a double click, a reload in the middle, and data from an earlier version." },
  { id: "game", group: "project", name: "Game", about: "A small game that runs in the browser.", examples: "Puzzle, card game, arcade, quiz", checks: "tests", how: "Tests of the rules, plus pictures", hires: ["designer"],
    manager: "This is a browser game. Get one small playable round first, then add to it. Keep the rules in modules without drawing or timing, so they can be tested, and pass time and chance in.",
    builder: "This is a browser game. Rules live in modules without drawing, and time and chance are passed in, so tests can replay a round exactly. It must be playable by keyboard and touch, and must always show how to start again. Draw everything in code: do not copy art, names or levels from existing games.",
    reviewer: "Follow a whole round through the rules, including how it ends and starts again. Look for states a player can get stuck in." },
  { id: "automation", group: "project", name: "Automation", about: "Scripts that save someone time.", examples: "Sorting files, a weekly report, renaming photos", checks: "tests", how: "Tests on copies, never on your real files", hires: ["bugs"],
    manager: "This is automation for the owner's own files or chores. The first version always only shows what it would do. Doing it for real needs an explicit option. Plan examples to test with inside the project; never plan work on the owner's real files.",
    builder: "This is automation. By default a script only prints what it would do; an option such as --apply makes it act. Never delete or overwrite: move aside or write a new file. Test only with made-up examples inside the project folder. Say plainly what happened and what was skipped.",
    reviewer: "Imagine this runs on someone's only copy of their files. Send it back if anything could be lost, if it acts without being told to, or if a half-finished run leaves a mess." },
  { id: "data", group: "project", name: "Data and charts", about: "Turns a spreadsheet into answers and charts.", examples: "Household budget, survey results, sales", checks: "tests", how: "Numbers worked out a second way", hires: ["tests"],
    manager: "This is data work. Original files stay untouched in data/. Plan reading and cleaning, then the sums, then the charts. For every figure the owner will rely on, plan a test that works it out in a second, independent way.",
    builder: "This is data work. Never change files in data/. Say how many rows were read, skipped and why. Every total gets a test that works it out a second way. Charts name their units, start bars at zero, and say where the numbers come from.",
    reviewer: "Pick a few figures and work them out yourself from the data. Send it back if rows are dropped silently, dates or decimals are misread, or a chart could mislead." },
  { id: "software", group: "project", name: "Other software", about: "Any other program or library.", examples: "Command line tool, library, service", checks: "tests", how: "Your project's tests", hires: ["tests"], manager: "", builder: "", reviewer: "" },
  { id: "writing", group: "project", name: "Writing", about: "Texts in good shape, kept in one place.", examples: "Guide, course, story, newsletter", checks: "review", how: "An editor, for clarity, consistency and facts", hires: ["writer"],
    manager: "This is a writing project in Markdown files. Agree on the reader, the tone and an outline before chapters. One task is one text or chapter that can be read on its own. done_when names what the reader must understand or feel afterwards.",
    builder: "This is a writing project. Write in the owner's voice as set in the brief and the existing texts: plain, concrete and without filler. Never invent facts, quotes or sources; mark what still needs checking. Keep names, terms and timeline the same as in the other texts.",
    reviewer: "You are the editor. There are no tests, so read every changed line. Check that it says something, is clear to its reader, sounds like the rest, and does not contradict other texts. Send back facts that look invented, and point to the sentence." },
  { id: "research", group: "project", name: "Research", about: "Answers a question, with a source for every claim.", examples: "Which heat pump, a travel plan, a topic explained", checks: "sources", how: "A fact checker opens every source", hires: [],
    manager: "This is a research floor. It answers the owner's questions with reports in reports/, in plain words, with a source for every claim. Most questions are one task with one short report. Only split a question whose parts a person would really look up separately, and then plan the final summary last, depending on them. done_when names the question the report must answer.",
    builder: "", reviewer: "" },
  { id: "other", group: "project", name: "Something else", about: "Describe it in your own words.", examples: "", checks: "tests", how: "Your project's tests, or the reviewer", hires: [], manager: "", builder: "", reviewer: "" },

  { id: "features", group: "department", name: "New features", about: "Adds things people can do.", examples: "", checks: "tests", how: "The project's tests", hires: [], manager: "This department adds new features. Other departments work on the same project, so keep changes to what a feature needs.", builder: "", reviewer: "" },
  { id: "testing", group: "department", name: "Testing and quality", about: "Finds bugs and gaps before people do.", examples: "", checks: "tests", how: "The project's tests", hires: ["tests", "bugs"],
    manager: "This department looks for bugs and gaps in the tests. Start from what would hurt people most if it broke. Plan each bug as a failing test first, then the fix. Do not add features or restyle code: other departments work on the same project.",
    builder: "This department works on quality. Show a bug with a failing test before fixing it, and keep fixes small. Do not add features.", reviewer: "Check that each new test fails without its fix, and that it tests behaviour people notice." },
  { id: "design", group: "department", name: "Design", about: "How it looks, reads and feels.", examples: "", checks: "tests", how: "The project's tests, plus pictures", hires: ["designer", "experience"],
    manager: `This department improves how the project looks, reads and feels. ${page} Do not change what the project does: other departments work on it too.`, builder: `This department works on design. ${page} Improve shared styles before single screens, and do not change behaviour.`, reviewer: "Look at the pictures first. Send it back if something is harder to read or use than before, on a phone too." },
  { id: "upkeep", group: "department", name: "Upkeep and security", about: "Updates, cleanup and safety.", examples: "", checks: "tests", how: "The project's tests", hires: ["security", "quality"],
    manager: "This department keeps the project healthy: updates, cleanup, speed and security. Prefer many small, safe tasks. Behaviour people see must stay the same. Do not add features.", builder: "This department does upkeep. Behaviour people see must stay the same, and tests must prove it. One kind of change at a time.", reviewer: "Send it back if behaviour changes, or if cleanup is mixed with anything else." },
  { id: "docs", group: "department", name: "Documentation", about: "Guides, help pages and the README.", examples: "", checks: "tests", how: "The project's tests, and an editor's eye", hires: ["writer"],
    manager: "This department writes documentation for the project: README, guides and help pages. Check every statement against the code. Do not change code.", builder: "This department writes documentation. Try every command and check every claim against the code. Do not change code.", reviewer: "Read it as someone new. Send back anything the code does not back up." },
];
const byId = new Map(kinds.map((k) => [k.id, k]));
export function kindOf(id: string): Kind {
  const k = byId.get(id);
  if (!k) throw new Error("choose what this floor is for");
  return k;
}

/** Research reports are checked by the platform before anyone reads them. Returns what is wrong, or null. */
export function sourceProblem(name: string, report: string): string | null {
  const at = report.search(/^#{1,3}\s*sources\s*$/im);
  if (at < 0) return `${name} has no "Sources" heading.`;
  const body = report.slice(0, at), list = report.slice(at);
  const listed = new Map([...list.matchAll(/^\s*(?:[-*]\s*)?\[(\d+)\][:.]?\s+(.*)$/gm)].map((m) => [m[1]!, m[2]!]));
  if (!listed.size) return `${name}: list the sources as "[1] Title, https://address, date you read it".`;
  const bad = [...listed].find(([, line]) => !/https?:\/\/[^\s)>\]]+\.[^\s)>\]]+/.test(line));
  if (bad) return `${name}: source [${bad[0]}] has no web address.`;
  const used = new Set([...body.matchAll(/\[(\d+)\]/g)].map((m) => m[1]!)), missing = [...used].filter((n) => !listed.has(n));
  if (missing.length) return `${name} refers to source [${missing.join("], [")}], which is not in the list.`;
  const idle = [...listed.keys()].filter((n) => !used.has(n));
  if (idle.length) return `${name} lists source [${idle.join("], [")}] but never uses it. Use it or take it out.`;
  // Long paragraphs without any source are claims nobody can check.
  const bare = body.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p.length > 220 && !/^(#|>|```|\|)/.test(p) && !/\[\d+\]/.test(p) && !/\b(my own view|in short|open question|not found|could not)\b/i.test(p));
  return bare ? `${name}: this paragraph has no source: "${bare.replace(/\s+/g, " ").slice(0, 160)}…"` : null;
}
