import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import "../game/pixelFont.ts";
import type { Placer } from "./stage.ts";

/** Below this width pictures are drawn tall, so people stay big enough to read. */
const NARROW = 560;
export type Kind = "wide" | "tall";
interface Live { destroy(): void }

/**
 * Keeps one living picture on the page, wide or tall as it fits. `make` is
 * called again when the shape changes, and `ready` counts the pictures made.
 */
export function usePicture<T extends Live>(make: (host: HTMLElement, kind: Kind, place: Placer) => Promise<T>, onReady: (scene: T) => void) {
  const box = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null), scene = useRef<T>(undefined), spots = useRef(new Map<string, HTMLElement>());
  const [kind, setKind] = useState<Kind | null>(null), [ready, setReady] = useState(0), [failed, setFailed] = useState(false);
  const latest = useRef({ make, onReady });
  latest.current = { make, onReady };
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setKind(e!.contentRect.width < NARROW ? "tall" : "wide"));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!kind) return;
    let gone = false;
    const place: Placer = (name, x, y) => {
      const el = spots.current.get(name);
      if (!el) return;
      el.style.left = `${x}%`; el.style.top = `${y}%`;
      el.dataset.side = x < 24 ? "left" : x > 76 ? "right" : "";
      el.dataset.low = String(y < 45);
    };
    latest.current.make(host.current!, kind, place)
      // The old picture stays until the new one is drawn, so changing shape does not flash.
      .then((s) => { if (gone) return s.destroy(); const old = scene.current; scene.current = s; old?.destroy(); latest.current.onReady(s); setReady((n) => n + 1); })
      .catch((err) => { console.error(err); setFailed(true); });
    return () => { gone = true; };
  }, [kind]);
  useEffect(() => () => { scene.current?.destroy(); scene.current = undefined; }, []);
  const hold = (name: string) => (el: HTMLElement | null) => { if (el) spots.current.set(name, el); else spots.current.delete(name); };
  return { box, host, scene, kind: kind ?? "wide", ready, failed, hold };
}

export function Picture({ box, host, size, ready, failed, label, sorry, children }: { box: RefObject<HTMLDivElement | null>; host: RefObject<HTMLDivElement | null>; size: { w: number; h: number }; ready: number; failed: boolean; label: string; sorry: string; children?: ReactNode }) {
  return (
    <div className="scene" ref={box}>
      <div ref={host} role="img" aria-label={label} style={{ minHeight: 40, aspectRatio: ready ? undefined : `${size.w} / ${size.h}` }}>{failed && <p className="empty">{sorry}</p>}</div>
      {!failed && children}
    </div>
  );
}

/** An invisible button over a character, with a card that says who it is. */
export function Spot({ name, line, doing, tone, on, pick, hold, size }: { name: string; line?: string; doing: string; tone: string; on?: boolean; pick?: () => void; hold: (el: HTMLElement | null) => void; size: { w: number; h: number } }) {
  const style: CSSProperties = { width: `${(26 / size.w) * 100}%`, height: `${(36 / size.h) * 100}%` };
  return (
    <button ref={hold} className="spot" style={style} aria-pressed={on} onClick={pick}>
      <span className="who"><strong>{name}</strong>{line && <span>{line}</span>}<span className={`doing ${tone}`}>{doing}</span></span>
    </button>
  );
}
