import { useEffect, useRef, useState } from "react";
import type { OpenState } from "../api.ts";
import { play, setSound, useSound } from "./sound.ts";
import { XpBar } from "./XpBar.tsx";

/**
 * The floor's level and the sound switch, for the header. It is on every tab,
 * so it also plays the sounds and says what a merge earned, once per event.
 */
export function Hud({ s }: { s: OpenState }) {
  const sound = useSound(), { floor, pending, rewards } = s.progress;
  const before = useRef<{ floor: number; event: number; asks: number; xp: number; level: number } | null>(null);
  const [note, setNote] = useState<{ title: string; text: string } | null>(null);
  useEffect(() => {
    const was = before.current, next = { floor: s.floor.id, event: s.events.at(-1)?.id ?? 0, asks: Math.max(0, ...s.approvals.map((a) => a.id)), xp: floor.xp, level: floor.level };
    before.current = { ...next, asks: Math.max(next.asks, was?.asks ?? 0) };
    if (!was || was.floor !== next.floor) return;
    const fresh = new Set(s.events.filter((e) => e.id > was.event).map((e) => e.type));
    if (fresh.has("merged")) play("merged"); else if (next.asks > was.asks) play("needs you"); else if (fresh.has("finished")) play("finished");
    if (fresh.has("merged") && next.xp > was.xp) {
      const opened = rewards.filter((r) => r.level > was.level && r.level <= next.level).map((r) => `${r.name}. ${r.about}`);
      setNote({ title: next.level > was.level ? `Floor level ${next.level}` : `Merged into ${s.floor.main_branch}`, text: [`The team earned ${next.xp - was.xp} XP.`, opened.length ? `New on the floor: ${opened.join(" ")}` : ""].filter(Boolean).join(" ") });
    }
  }, [s]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 10_000); return () => clearTimeout(t); }, [note]);
  return (
    <div className="hud">
      <a className="level" href="#trophies" aria-label={`Floor level ${floor.level}. Open trophies.`}><b>Lv {floor.level}</b><XpBar level={floor} pending={pending} label="Floor XP" /></a>
      <button className="sound" aria-pressed={sound} aria-label="Sound" title={sound ? "Sound is on" : "Sound is off"} onClick={() => setSound(!sound)}>
        <svg viewBox="0 0 12 9" width="24" height="18" shapeRendering="crispEdges" aria-hidden><path fill="currentColor" d="M0 3h2v3H0zM2 2h1v5H2zM3 1h1v7H3zM4 0h1v9H4z" />{sound ? <path fill="currentColor" d="M6 3h1v3H6zM8 2h1v5H8zM10 1h1v7h-1z" /> : <path fill="currentColor" d="M7 2h1v1H7zM8 3h1v1H8zM9 4h1v1H9zM10 5h1v1h-1zM11 6h1v1h-1zM11 2h1v1h-1zM10 3h1v1h-1zM8 5h1v1H8zM7 6h1v1H7z" />}</svg>
      </button>
      <div className="notes" role="status">{note && <div className="note"><h2>{note.title}</h2><p>{note.text}</p><button className="quiet" onClick={() => setNote(null)}>Close</button></div>}</div>
    </div>
  );
}
