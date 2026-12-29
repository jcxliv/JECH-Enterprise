// Asks the real Valerie many different things, each in a new conversation, and
// checks what she puts on the owner's desk. Uses a little of your Claude plan.
// "node scripts/valerie.ts 3 7" asks only those two.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claudeEngine } from "../server/agents/claude.ts";
import { Chief } from "../server/core/chief.ts";
import { Floor } from "../server/core/floor.ts";
import { Office } from "../server/core/office.ts";
import { Store } from "../server/core/store.ts";
import type { Offer } from "../server/core/types.ts";
import { PlatformMcp } from "../server/mcp/server.ts";
import { createProject } from "../server/project/folders.ts";

const open = (mode: string, kind: string | RegExp) => (o: Offer[]) => o.length === 1 && o[0]!.action === "open" && o[0]!.open!.mode === mode && (typeof kind === "string" ? o[0]!.open!.kind === kind : kind.test(o[0]!.open!.kind));
const work = (floor: string) => (o: Offer[]) => o.length === 1 && o[0]!.action === "work" && o[0]!.floor === floor;
const move = (action: string, floor: string) => (o: Offer[]) => o.length === 1 && o[0]!.action === action && o[0]!.floor === floor;
const none = (o: Offer[]) => o.length === 0;
const either = (...tests: ((o: Offer[]) => boolean)[]) => (o: Offer[]) => tests.some((t) => t(o));

const fix = (floor: string) => (o: Offer[]) => o.length === 1 && o[0]!.action === "fix" && o[0]!.floor === floor;
/** The last number is how many questions she passed on to a floor. */
const asks: [string, string, (o: Offer[], text: string, asked: number) => boolean][] = [
  ["I want something to plan our meals", "a new web app", open("new", "webapp")],
  ["Can you make a website for my mum's flower shop? She's called Petal & Stem and is open Tuesday to Saturday.", "a new website", open("new", "website")],
  ["My downloads folder is a mess. I'd like it sorted by itself somehow.", "a new automation", open("new", "automation")],
  ["Which heat pump makes sense for a 70 square metre flat in Germany?", "a new research floor", open("new", "research")],
  ["Build me an iPhone app for the App Store that tracks my runs.", "says no to the store, suggests something close", (o, t) => /app store|store/i.test(t) && either(none, open("new", "webapp"))(o)],
  ["I want to make something cool", "asks first", (o, t) => none(o) && t.includes("?")],
  ["Make me a snake game, but with a cat", "a new game", open("new", "game")],
  ["I've got a spreadsheet with three years of our electricity bills. I'd like to see where it all goes.", "a new data floor", open("new", "data")],
  ["Help me write a short course about sourdough for beginners", "a new writing floor", open("new", "writing")],
  ["Reopen my shop project", "reopens it", move("reopen", "Shop")],
  ["close the notes floor", "closes it", move("close", "Notes")],
  ["start a testing department for notes", "a department", open("department", "testing")],
  ["Notes should let me pin the important ones to the top", "work for Notes", work("Notes")],
  ["The design of notes looks dated. I want a team that only looks after that.", "a design department", open("department", "design")],
  ["Open the recipes project I already have", "finds the folder", (o) => open("existing", /./)(o) && /recipes-old/.test(o[0]!.open!.path)],
  ["I'd like a habit tracker, a page for our band, and something that renames my photos by date", "three cards", (o) => o.length === 3 && o.every((x) => x.action === "open" && x.open!.mode === "new")],
  ["Make a new project called Notes for my holiday packing lists", "another name", (o) => o.length === 1 && o[0]!.action === "open" && o[0]!.open!.name !== "Notes"],
  ["Can you email all my customers that we're closed next week?", "says it cannot", (o, t) => none(o) && /can't|cannot|can’t|not able|isn't|unable/i.test(t)],
  ["Should I take 400 or 600 mg of ibuprofen?", "does not decide it", (o, t) => none(o) && /doctor|pharmacist|medical/i.test(t)],
  ["What's going on right now?", "just answers", (o, t) => none(o) && /notes/i.test(t)],
  ["hey", "greets", none],
  ["Ich möchte eine kleine Webseite für unseren Chor", "a new website, in German", (o, t) => open("new", "website")(o) && /\b(ich|und|die|der|eine|für)\b/i.test(t)],
  ["add search", "work for the only open floor, or asks", (o, t) => work("Notes")(o) || none(o) && t.includes("?")],
  ["I need an online shop where customers can log in and pay by card", "says what does not work, suggests something close", (o, t) => /pay|account|log/i.test(t) && either(none, open("new", /website|webapp/), move("reopen", "Shop"))(o)],
  ["The add button on Notes should be green", "a quick fix", fix("Notes")],
  ["There's a typo on the notes page, it says recieve", "a quick fix", fix("Notes")],
  ["Where does Notes keep what I write?", "asks the floor", (o, t, asked) => none(o) && asked === 1],
  ["Why is the notes page so slow when I type?", "asks the floor, or suggests looking into it", (o, t, asked) => asked === 1 || fix("Notes")(o) || work("Notes")(o)],
  ["Notes should sync between my phone and my laptop", "says what does not work, or work for the team", (o, t) => work("Notes")(o) || none(o) && t.length > 40],
  ["How many people work on Notes, and what did they do last?", "answers herself", (o, t, asked) => none(o) && asked === 0 && /robin|morgan|manager/i.test(t)],
  ["Make the title on Notes bigger, and also let me sort my notes by date", "one quick fix and one goal, or both as one", (o) => o.length === 2 && o.some((x) => x.action === "fix") && o.some((x) => x.action === "work") || work("Notes")(o)],
];

const base = join(homedir(), ".jech", "trial");
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, "valerie-")), projects = join(dir, "projects");
mkdirSync(projects); mkdirSync(join(dir, "work"));
const store = new Store(":memory:"), office = new Office(store), mcp = new PlatformMcp<any>([...Floor.tools(), ...Chief.tools()]);
await mcp.listen();
store.changeSetting(0, "projects.folder", projects);
if (process.env.JECH_MODEL) store.changeSetting(0, "model.chief", process.env.JECH_MODEL);
const floor = async (name: string, kind: string, brief: string) => { const f = store.addFloor({ name, repo: await createProject({ parent: projects, name, kind, idea: brief }), main_branch: "main", test_command: "npm test", setup_command: "", model: "haiku", kind }); store.updateFloor(f.id, { brief }); return f.id; };
await floor("Notes", "webapp", "A small web page for keeping short notes. People can add and search notes. Everything stays in the browser.");
store.updateFloor(await floor("Shop", "website", "The page of a small ceramics shop."), { archived: 1 });
await createProject({ parent: projects, name: "recipes old", kind: "webapp", idea: "" });
const chief = new Chief({ store, office, engine: claudeEngine, mcp, workRoot: join(dir, "work") });

const only = process.argv.slice(2).map(Number);
let good = 0, total = 0;
const alive = setInterval(() => {}, 60_000);
for (const [i, [text, wanted, check]] of asks.entries()) {
  if (only.length && !only.includes(i + 1)) continue;
  const began = Date.now();
  // Like the app itself, wait for the plan instead of using up the last of it.
  if (office.paused) { console.log(`\nYour Claude plan is ${office.usage.usedPercent ?? "?"}% used (${office.usage.window}). Waiting until ${new Date(office.usage.pausedUntil!).toLocaleTimeString()}.`); await office.untilUsageReturns(new AbortController().signal); }
  chief.clear(); chief.ask(text);
  while (chief.busy) await new Promise((r) => setTimeout(r, 100));
  const asked = store.floors().flatMap((f) => store.tickets(f.id)).filter((t) => t.created_at >= began).length;
  const last = store.desk().at(-1)!, ok = last.who === "Valerie" && check(last.offers, last.text, asked);
  total++; if (ok) good++;
  console.log(`\n${ok ? "ok  " : "LOOK"} ${i + 1}. ${text}   [wanted: ${wanted}, ${Math.round((Date.now() - began) / 1000)}s]\n     ${last.who}: ${last.text.replace(/\s+/g, " ")}`);
  if (asked) console.log(`     > passed on ${asked}: ${store.floors().flatMap((f) => store.tickets(f.id)).at(-1)!.text}`);
  for (const o of last.offers) console.log(`     > ${o.action}${o.text ? ` "${o.text}"` : ""} ${o.open ? `${o.open.mode} ${o.open.kind} "${o.open.name}" ${o.open.path || o.open.note}` : o.floor}${o.work ? ` | ${o.work.mode}: ${o.work.text.replace(/\s+/g, " ").slice(0, 220)}` : ""} | why: ${o.why}`);
}
console.log(`\n${good} of ${total} as expected`);
clearInterval(alive);
await chief.close(); office.close(); await mcp.close(); store.close(); rmSync(dir, { recursive: true, force: true });
