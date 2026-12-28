import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { FloorCard, Shared } from "../api.ts";
import { at, go, LOBBY, type Place } from "../place.ts";
import { useWide } from "../project/data.ts";
import { paperOf } from "../floor/rooms.ts";
import { Emblem } from "../game/Art.tsx";
import { atTime } from "../project/words.ts";
import { family, kindOf } from "./kind.tsx";
import { lampOf, needsWords, stateWords, threadOf } from "./words.ts";

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

const Car = () => <svg className="car" viewBox="0 0 13 13" width="26" height="26" shapeRendering="crispEdges" aria-hidden><path fill="currentColor" d="M1 0h11v1H1zM1 12h11v1H1zM0 1h1v11H0zM12 1h1v11h-1zM6 3h1v1H6zM5 4h3v1H5zM4 5h5v1H4zM4 7h5v1H4zM5 8h3v1H5zM6 9h1v1H6z" /></svg>;

/** The page width at which every floor's button fits with its whole name, and with room for what waits there. */
const roomFor = (building: FloorCard[]) => Math.round(640 + building.reduce((n, f) => n + 106 + Math.min(f.name.length, 20) * 8, 0));

/**
 * Takes the owner to any floor from anywhere. With enough room every floor has
 * its own button. Otherwise one button opens the list, top floor first.
 */
export function Elevator({ building, office, place }: { building: FloorCard[]; office: Shared["office"]; place: Place }) {
  const wide = useWide(`(min-width: ${roomFor(building)}px)`), [open, setOpen] = useState(false), box = useRef<HTMLElement>(null), button = useRef<HTMLButtonElement>(null);
  const here = place.page === "settings" ? -1 : place.floor, now = building.find((f) => f.id === place.floor), elsewhere = building.reduce((n, f) => n + (f.id === here ? 0 : f.needs), 0);
  useEffect(() => setOpen(false), [place, wide]);
  useEffect(() => {
    // Alt and an arrow go one floor up or down. The lobby is at the bottom.
    const move = (e: globalThis.KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || typing(e.target)) return;
      e.preventDefault();
      const stops = [...building.map((f) => f.id), 0], i = stops.indexOf(place.floor), next = stops[i + (e.key === "ArrowUp" ? -1 : 1)];
      if (next !== undefined) go(next ? at(next).home : LOBBY);
    };
    addEventListener("keydown", move);
    return () => removeEventListener("keydown", move);
  }, [building, place]);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>(".stops [aria-current], .stops a")?.focus();
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener("pointerdown", away);
    return () => removeEventListener("pointerdown", away);
  }, [open]);
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) return leave();
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step || e.altKey) return;
    const list = [...box.current!.querySelectorAll<HTMLElement>(".stops a")], i = list.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    e.preventDefault(); list[(i + step + list.length) % list.length]!.focus();
  };
  // The list closes behind the owner, and the keyboard goes back to its button.
  const leave = () => { setOpen(false); button.current?.focus(); };
  const lobby = <li key="lobby"><a href={LOBBY} aria-current={here === 0 ? "page" : undefined} onClick={leave}><i className="lamp is-lobby" /><span className="label">Lobby</span>{!wide && <small>Valerie, and everything that needs you</small>}</a></li>;
  const says = (f: FloorCard) => (f.startsAt && f.state === "free" ? `Starts ${atTime(f.startsAt)}` : stateWords(f, office)), kind = (f: FloorCard) => { const [first] = family(building, f.repo); return first === f ? kindOf(f.kind).name : `${kindOf(f.kind).name} for ${first!.name}`; };
  const floors = building.map((f) => (
    <li key={f.id} className={threadOf(building, f) && "is-kin"} style={threadOf(building, f)}><a href={at(f.id).home} aria-current={here === f.id ? "page" : undefined} title={`${f.name}, ${kind(f)}. ${says(f)}${f.needs ? `. ${needsWords(f.needs)}` : ""}`} onClick={leave} style={{ ["--paper" as string]: paperOf(f.id).wall }}>
      <i className={`lamp is-${lampOf(f, office)}`} /><Emblem id={f.kind} zoom={wide ? 1.5 : 2} /><span className="label">{f.name}</span>
      {wide ? <span className="pr-hidden">, {kind(f)}, {says(f)}</span> : <small>{kind(f)}. {says(f)}</small>}
      {f.needs > 0 && <b>{f.needs}<span className="pr-hidden"> waiting for you</span></b>}
    </a></li>
  ));
  return (
    <nav className={`lift ${wide ? "is-wide" : "is-narrow"}`} aria-label="Elevator" ref={box} onKeyDown={keys}>
      {wide ? <Car /> : <button ref={button} className="call" aria-expanded={open} onClick={() => setOpen(!open)}><Car /><span className="label">{place.page === "settings" && !now ? "Go to a floor" : now?.name ?? "Lobby"}</span><i className="caret" aria-hidden />{elsewhere > 0 && <b>{elsewhere}<span className="pr-hidden"> waiting for you elsewhere</span></b>}</button>}
      {(wide || open) && <ul className="stops">{wide ? [lobby, ...floors] : [...floors, lobby]}</ul>}
    </nav>
  );
}
