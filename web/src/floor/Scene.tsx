import { useEffect } from "react";
import type { Crew } from "../../../server/core/names.ts";
import type { EventRow, StaffView } from "../api.ts";
import { jobLine, type Someone } from "../team/who.ts";
import { asSeen, isScout, nowDoing, waitsForTurn } from "./doing.ts";
import { layouts } from "./layout.ts";
import { Picture, Spot, usePicture } from "./Picture.tsx";
import { createScene, type FloorScene, type SceneData } from "./scene.ts";

// Kept outside the component and apart for each floor, so going somewhere else
// and coming back neither repeats a celebration nor skips a recent one.
const seen = new Map<number, number>();
const opened = Date.now();

const KEY = "jech.welcomed";
const welcomed = new Map<number, number>();
/** Full-time hires the owner has not seen arrive on this floor yet. Each is welcomed once, even if the page was closed in between. */
function newHires(floor: number, staff: StaffView[]): string[] {
  let last = 0;
  try { const saved = JSON.parse(localStorage.getItem(KEY) ?? "0"); last = typeof saved === "number" ? saved : saved?.[floor] ?? 0; } catch { /* Then only this page's own memory counts. */ }
  last = Math.max(last, welcomed.get(floor) ?? 0) || Date.now() - 10 * 60_000;
  return staff.filter((e) => e.kind === "full" && e.goal_id === null && e.floors.includes(floor) && e.created_at > last).map((e) => e.name);
}
function welcomeDone(floor: number, staff: StaffView[]): void {
  const latest = Math.max(0, ...staff.map((e) => (e.kind === "full" && e.floors.includes(floor) ? e.created_at : 0)));
  if (latest <= (welcomed.get(floor) ?? 0)) return;
  welcomed.set(floor, latest);
  try {
    const old = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    localStorage.setItem(KEY, JSON.stringify({ ...(typeof old === "object" ? old : {}), [floor]: latest }));
  } catch { /* Remembered until the page closes. */ }
}

export function Scene({ floor, crew, data, people, staff, events = [], pick }: { floor: number; crew: Crew; data: SceneData; people: Someone[]; staff: StaffView[]; events?: EventRow[]; pick?: (name: string) => void }) {
  const show = (scene: FloorScene | undefined) => { if (!scene) return; scene.update({ ...data, hires: newHires(floor, staff) }); welcomeDone(floor, staff); };
  const { scene, kind, ready, failed, hold, box, host } = usePicture<FloorScene>((el, k, place) => createScene(el, k, place, floor, crew), show);
  useEffect(() => show(scene.current));
  useEffect(() => {
    const last = events.at(-1)?.id ?? 0;
    if (!seen.has(floor)) seen.set(floor, events.findLast((e) => e.ts <= opened)?.id ?? 0);
    if (!scene.current) return;
    for (const e of events) if (e.id > seen.get(floor)! && Date.now() - e.ts < 60_000) {
      if (e.type === "merged") scene.current.celebrate();
      if (e.type === "finished") scene.current.finished(e.actor);
    }
    seen.set(floor, Math.max(last, seen.get(floor)!));
  }, [events, ready]);

  const size = layouts[kind];
  return (
    <Picture box={box} host={host} size={size} ready={ready} failed={failed} label="Pixel-art view of the floor. The cards below say the same in words." sorry="The floor could not be drawn in this browser. Everything else still works.">
      {data.agents.map((a) => {
        const p = people.find((x) => x.name === a.name), title = a.hired === "intern" ? "Intern at the quick desk" : p && (isScout(a) ? jobLine(p) : `Level ${p.level} · ${jobLine(p)}`);
        return <Spot key={a.name} name={a.name} line={title} doing={nowDoing(a)} tone={waitsForTurn(a) ? "turn" : asSeen(a).activity} on={data.who === a.name} pick={() => pick?.(a.name)} hold={hold(a.name)} size={size} />;
      })}
    </Picture>
  );
}
