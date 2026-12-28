import { useEffect, useRef, useState } from "react";
import type { AgentState, EventRow, StaffView } from "../api.ts";
import "../game/pixelFont.ts";
import { layouts } from "./layout.ts";
import type { Someone } from "../team/who.ts";
import { createScene, type FloorScene, type SceneData } from "./scene.ts";
import { nowDoing } from "./Team.tsx";

/** Below this width the floor is drawn tall, so people stay big enough to read. */
const NARROW = 560;
// Kept outside the component, so leaving the floor and coming back neither
// repeats a celebration nor skips one that happened a moment ago.
let seen: number | null = null;

const KEY = "jech.welcomed";
let welcomed = 0;
/** Full-time hires the owner has not seen arrive yet. Each is welcomed once, even if the page was closed in between. */
function newHires(staff: StaffView[]): string[] {
  let last = 0;
  try { last = Number(localStorage.getItem(KEY)); } catch { /* Then only this page's own memory counts. */ }
  last = Math.max(last, welcomed) || Date.now() - 10 * 60_000;
  return staff.filter((e) => e.kind === "full" && e.goal_id === null && e.created_at > last).map((e) => e.name);
}
function welcomeDone(staff: StaffView[]): void {
  const latest = Math.max(0, ...staff.map((e) => (e.kind === "full" ? e.created_at : 0)));
  if (latest <= welcomed) return;
  welcomed = latest;
  try { localStorage.setItem(KEY, String(latest)); } catch { /* Remembered until the page closes. */ }
}

export function Scene({ data, people, staff, events = [], pick }: { data: SceneData; people: Someone[]; staff: StaffView[]; events?: EventRow[]; pick?: (name: string) => void }) {
  const box = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null);
  const scene = useRef<FloorScene>(undefined), spots = useRef(new Map<string, HTMLElement>());
  const latest = useRef(data);
  const [kind, setKind] = useState<keyof typeof layouts | null>(null);
  const [ready, setReady] = useState(0);
  const [failed, setFailed] = useState(false);
  latest.current = data;
  const show = () => { scene.current?.update({ ...latest.current, hires: newHires(staff) }); if (scene.current) welcomeDone(staff); };
  const showNow = useRef(show);
  showNow.current = show;

  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setKind(e!.contentRect.width < NARROW ? "tall" : "wide"));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!kind) return;
    let gone = false;
    const place = (name: string, x: number, y: number) => {
      const el = spots.current.get(name);
      if (!el) return;
      el.style.left = `${x}%`; el.style.top = `${y}%`;
      el.dataset.side = x < 24 ? "left" : x > 76 ? "right" : "";
      el.dataset.low = String(y < 45);
    };
    createScene(host.current!, kind, place)
      .then((s) => { if (gone) s.destroy(); else { scene.current = s; showNow.current(); setReady((n) => n + 1); } })
      .catch((err) => { console.error(err); setFailed(true); });
    return () => { gone = true; scene.current?.destroy(); scene.current = undefined; };
  }, [kind]);
  useEffect(show);
  useEffect(() => {
    const last = events.at(-1)?.id ?? 0;
    if (seen === null || last < seen) { seen = last; return; }
    if (!scene.current) return;
    for (const e of events) if (e.id > seen && Date.now() - e.ts < 60_000) {
      if (e.type === "merged") scene.current.celebrate();
      if (e.type === "finished") scene.current.finished(e.actor);
    }
    seen = last;
  }, [events, ready]);

  const size = layouts[kind ?? "wide"];
  return (
    <div className="scene" ref={box}>
      <div ref={host} role="img" aria-label="Pixel-art view of the floor. The cards below say the same in words." style={{ minHeight: 40, aspectRatio: ready ? undefined : `${size.w} / ${size.h}` }}>
        {failed && <p className="empty">The floor could not be drawn in this browser. Everything else still works.</p>}
      </div>
      {!failed && data.agents.map((a) => <Spot key={a.name} a={a} p={people.find((x) => x.name === a.name)} on={data.who === a.name} pick={pick} hold={(el) => { if (el) spots.current.set(a.name, el); else spots.current.delete(a.name); }} width={(26 / size.w) * 100} height={(36 / size.h) * 100} />)}
    </div>
  );
}

/** An invisible button over a character, with a card that says who it is. */
function Spot({ a, p, on, pick, hold, width, height }: { a: AgentState; p?: Someone; on: boolean; pick?: (name: string) => void; hold: (el: HTMLElement | null) => void; width: number; height: number }) {
  return (
    <button ref={hold} className="spot" style={{ width: `${width}%`, height: `${height}%` }} aria-pressed={on} onClick={() => pick?.(a.name)}>
      <span className="who">
        <strong>{a.name}</strong>
        {p && <span>Level {p.level} · {p.staff?.kind === "contract" ? `Contractor, ${p.title}` : p.title}</span>}
        <span className={`doing ${a.activity}`}>{nowDoing(a)}</span>
      </span>
    </button>
  );
}
