// Puts two suggestions for a night of work on Valerie's desk, for the practice
// projects notes-web and notes-app. Nothing starts until you agree in the lobby.
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { NewWork, Offer } from "../server/core/types.ts";

const night = (text: string, finish: string): NewWork => ({ kind: "mission", mode: "autopilot", text, finish, max_hours: 8, max_tasks: 12, max_contractors: 2 });
const plans: Record<string, { why: string; work: NewWork }> = {
  "notes-web": { why: "Three features that build on each other, big enough for a night.", work: night(
    "Make the notes page more useful, one milestone at a time. First tags: people type tags when they add a note and can show only the notes with one tag. Then colours: each note can have one of a few calm colours that stay readable. Then a backup: a button that saves all notes to a file, and one that loads such a file again without losing the notes that are already there. Notes saved by the version before this must still open.",
    "Tags, colours, and saving and loading a backup all work on the page and survive a reload. Loading a damaged or foreign file changes nothing and says so. Notes from the earlier version still open. Each part has its own tests, and everything works on a phone.") },
  "notes-app": { why: "Its library is ready for this, and each part can be tested by itself.", work: night(
    "Make the notes library more useful, one milestone at a time. First tags: notes can have tags, and notes with a tag can be found. Then search: find notes by any part of their text, ignoring upper and lower case. Then saving and loading: all notes, with their tags and pins, can be saved as text and loaded again. If the project has a page by now, make each part usable there too.",
    "Tags, search, and saving and loading work and are explained in the README with an example. Saving and loading gives back exactly the same notes, including unusual characters, and a damaged file loses nothing. Each part has its own tests, including unusual cases.") },
};

const db = new DatabaseSync(join(process.env.JECH_HOME ?? join(homedir(), ".jech"), "private", "jech.db"));
db.exec("PRAGMA busy_timeout = 3000");
const floors = db.prepare("SELECT id, name FROM floors WHERE archived = 0").all() as { id: number; name: string }[];
const offers = floors.filter((f) => plans[f.name]).map((f, i): Offer => ({ id: Date.now() * 10 + i, status: "open", action: "work", floorId: f.id, floor: f.name, hires: [], ...plans[f.name]! }));
if (!offers.length) { console.error("Open the floors notes-web and notes-app first. npm run sample makes notes-web."); process.exit(1); }
db.prepare("INSERT INTO desk (ts, who, text, offers) VALUES (?, 'Valerie', ?, ?)").run(Date.now(),
  `Here is ${offers.length === 2 ? "the night we planned, one mission for each floor" : "a mission for tonight"}. Choose when to start, and go through the checklist before bed. Your main branch does not change, and in the morning you find a summary here.`, JSON.stringify(offers));
db.close();
console.log(`Valerie has ${offers.length} suggestion${offers.length === 1 ? "" : "s"} for tonight on her desk in the lobby.`);
