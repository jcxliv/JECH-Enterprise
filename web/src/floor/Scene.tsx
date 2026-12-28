import { useEffect, useRef, useState } from "react";
import type { AgentState, EventRow } from "../api.ts";
import "../game/pixelFont.ts";
import { layouts } from "./layout.ts";
import { createScene, type FloorScene, type SceneData } from "./scene.ts";
import { nowDoing } from "./Team.tsx";

/** Below this width the floor is drawn tall, so people stay big enough to read. */
const NARROW = 560;
// Kept outside the component, so leaving the floor and coming back neither
// repeats a celebration nor skips one that happened a moment ago.
let seen: number | null = null;

export function Scene({ data, events = [], pick }: { data: SceneData; events?: EventRow[]; pick?: (name: string) => void }) {
  const box = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null);
  const scene = useRef<FloorScene>(undefined), spots = useRef(new Map<string, HTMLElement>());
  const latest = useRef(data);
  const [kind, setKind] = useState<keyof typeof layouts | null>(null);
  const [ready, setReady] = useState(0);
  const [failed, setFailed] = useState(false);
  latest.current = data;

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
      .then((s) => { if (gone) s.destroy(); else { scene.current = s; s.update(latest.current); setReady((n) => n + 1); } })
      .catch((err) => { console.error(err); setFailed(true); });
    return () => { gone = true; scene.current?.destroy(); scene.current = undefined; };
  }, [kind]);
  useEffect(() => scene.current?.update(data));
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
      {!failed && data.agents.map((a) => <Spot key={a.name} a={a} on={data.who === a.name} pick={pick} data={data} hold={(el) => { if (el) spots.current.set(a.name, el); else spots.current.delete(a.name); }} width={(26 / size.w) * 100} height={(36 / size.h) * 100} />)}
    </div>
  );
}

/** An invisible button over a character, with a card that says who it is. */
function Spot({ a, on, pick, data, hold, width, height }: { a: AgentState; on: boolean; pick?: (name: string) => void; data: SceneData; hold: (el: HTMLElement | null) => void; width: number; height: number }) {
  const p = data.progress?.agents.find((x) => x.name === a.name);
  return (
    <button ref={hold} className="spot" style={{ width: `${width}%`, height: `${height}%` }} aria-pressed={on} onClick={() => pick?.(a.name)}>
      <span className="who">
        <strong>{a.name}</strong>
        {p && <span>Level {p.level} · {p.title}</span>}
        <span className={`doing ${a.activity}`}>{nowDoing(a)}</span>
      </span>
    </button>
  );
}
