import type { Store } from "./store.ts";

export interface FloorDigest {
  floorId: number; floor: string;
  missions: { text: string; status: string; report: string; finished: boolean }[];
  done: { title: string; who: string }[]; skipped: { title: string; why: string }[];
  refused: number; joined: string[]; needs: number;
}
export interface Digest { since: number; until: number; floors: FloorDigest[]; /** Minutes spent waiting for the Claude plan. */ waited: number }

/** What happened since the owner last looked, in the shape of a morning summary. Null when nothing ended. */
export function digest(store: Store, since: number): Digest | null {
  let waited = 0;
  const floors = store.openFloors().map((f): FloorDigest => {
    const events = store.eventsSince(f.id, since), all = store.missions(f.id);
    // A mission ends when its report is written. Merging it later is not news.
    const reports = events.filter((e) => e.type === "mission report"), missions = all.filter((m, i) => m.report && reports.some((e) => e.ts >= m.created_at && e.ts < (all[i + 1]?.created_at ?? Infinity)));
    for (const m of missions) waited = Math.max(waited, Math.round(m.waited_ms / 60_000));
    const titles = new Set(events.filter((e) => e.type === "finished").map((e) => e.task_id));
    return {
      floorId: f.id, floor: f.name, missions: missions.map((m) => ({ text: m.text, status: m.status, report: m.report, finished: /finish condition is met/i.test(m.report) })),
      done: events.filter((e) => e.type === "finished" && titles.delete(e.task_id)).map((e) => ({ title: e.text, who: e.actor })),
      skipped: events.filter((e) => e.type === "skipped").map((e) => { const [title, ...why] = e.text.split(": "); return { title: title!, why: why.join(": ").replace(/\s+/g, " ").slice(0, 300) }; }),
      refused: events.filter((e) => e.type === "refused" && e.actor === "Platform").length,
      joined: events.filter((e) => e.type === "joined").map((e) => `${e.actor}, ${e.text.split(/[,.]/)[0]}`), needs: store.pending(f.id).length,
    };
  }).filter((d) => d.missions.length);
  return floors.length ? { since, until: Date.now(), floors, waited } : null;
}
