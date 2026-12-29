import { useEffect, useRef, useState } from "react";
import type { State } from "../api.ts";
import { play } from "../game/sound.ts";
import { at } from "../place.ts";

interface Note { title: string; text: string; to?: { href: string; label: string } }
interface Before { event: number; asks: number; xp: number; level: number }

/**
 * Sounds and small notes, for whichever floor they belong to. This stays on
 * the page while the owner moves around, so nothing is told twice.
 */
export function Alerts({ s }: { s: State }) {
  const here = s.floor?.id ?? 0, [note, setNote] = useState<Note | null>(null);
  const floor = useRef<{ id: number; was: Before | null }>({ id: -1, was: null }), needs = useRef<Map<number, number> | null>(null);
  useEffect(() => {
    // Other floors: only that something new waits there.
    const before = needs.current;
    needs.current = new Map(s.building.map((f) => [f.id, f.needs]));
    const more = before ? s.building.filter((f) => f.id !== here && f.needs > (before.get(f.id) ?? 0)) : [];
    if (more.length) {
      play("needs you");
      // In the lobby everything that waits is already on the page.
      if (here) setNote({ title: `${more[0]!.name} needs you`, text: more.length > 1 ? `So do ${more.length - 1} more floors.` : "Something there waits for your answer.", to: { href: at(more[0]!.id).home, label: "Go there" } });
    }
    if (!s.floor) { floor.current = { id: here, was: null }; return; }
    // This floor: what happened since the last look, but nothing from before the owner arrived.
    const { floor: level, rewards } = s.progress, was = floor.current.id === here ? floor.current.was : null;
    const next: Before = { event: s.events.at(-1)?.id ?? 0, asks: Math.max(0, was?.asks ?? 0, ...s.approvals.map((a) => a.id)), xp: level.xp, level: level.level };
    floor.current = { id: here, was: next };
    if (!was) return;
    const fresh = new Set(s.events.filter((e) => e.id > was.event).map((e) => e.type));
    if (fresh.has("merged")) play("merged"); else if (next.asks > was.asks) play("needs you"); else if (fresh.has("finished") || fresh.has("fixed")) play("finished");
    if (fresh.has("merged") && next.xp > was.xp) {
      const learned = s.lessons.filter((l) => l.kind === "lesson" && l.status === "kept").length, opened = rewards.filter((r) => r.level > was.level && r.level <= next.level).map((r) => `${r.name}. ${r.about}`);
      setNote({ title: next.level > was.level ? `${s.floor.name} is now level ${next.level}` : `Merged into ${s.floor.main_branch}`, text: [`The team earned ${next.xp - was.xp} XP.`, opened.length ? `New on the floor: ${opened.join(" ")}` : "", next.level > was.level && learned ? `Its handbook holds ${learned} ${learned === 1 ? "lesson" : "lessons"} by now.` : ""].filter(Boolean).join(" ") });
    }
  }, [s]);
  // A note about one floor makes no sense on arrival at another.
  useEffect(() => setNote(null), [here]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 10_000); return () => clearTimeout(t); }, [note]);
  return <div className="notes" role="status">{note && <div className="note"><h2>{note.title}</h2><p>{note.text}</p><div className="does">{note.to && <a className="button main" href={note.to.href}>{note.to.label}</a>}<button className="quiet" onClick={() => setNote(null)}>Close</button></div></div>}</div>;
}
