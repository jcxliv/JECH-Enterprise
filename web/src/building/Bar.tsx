import type { State } from "../api.ts";
import { LOBBY, settingsAt, type Place } from "../place.ts";
import { setSound, useSound } from "../game/sound.ts";
import { Elevator } from "./Elevator.tsx";

export const clockTime = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
/** When the plan is used up, the moment it resets. */
export const pausedUntil = (s: State) => (s.usage.pausedUntil && s.usage.pausedUntil > Date.now() ? clockTime(s.usage.pausedUntil) : null);

/** The top of every page: home, the elevator, the owner's Claude plan, sound and settings. */
export function Bar({ s, place }: { s: State; place: Place }) {
  const sound = useSound(), until = pausedUntil(s), { status, usedPercent } = s.usage;
  return (
    <header className="bar">
      <h1><a href={LOBBY}>JECH <span>Enterprise</span></a></h1>
      <Elevator building={s.building} office={s.office} place={place} />
      <div className={`power${until ? " is-out" : ""}`}>{until ? `Plan limit reached. Resumes ${until}` : usedPercent !== undefined ? `Plan ${usedPercent}% used` : status === "unknown" ? "Plan usage not known yet" : "Plan usage within limits"}</div>
      <button className="square" aria-pressed={sound} aria-label="Sound" title={sound ? "Sound is on" : "Sound is off"} onClick={() => setSound(!sound)}>
        <svg viewBox="0 0 12 9" width="24" height="18" shapeRendering="crispEdges" aria-hidden><path fill="currentColor" d="M0 3h2v3H0zM2 2h1v5H2zM3 1h1v7H3zM4 0h1v9H4z" />{sound ? <path fill="currentColor" d="M6 3h1v3H6zM8 2h1v5H8zM10 1h1v7h-1z" /> : <path fill="currentColor" d="M7 2h1v1H7zM8 3h1v1H8zM9 4h1v1H9zM10 5h1v1h-1zM11 6h1v1h-1zM11 2h1v1h-1zM10 3h1v1h-1zM8 5h1v1H8zM7 6h1v1H7z" />}</svg>
      </button>
      <a className="button square" href={settingsAt(place.floor)} aria-current={place.page === "settings" ? "page" : undefined} aria-label="Settings" title="Settings">
        <svg viewBox="0 0 11 11" width="22" height="22" shapeRendering="crispEdges" aria-hidden><path fill="currentColor" fillRule="evenodd" d="M4 0h3v2h1V1h2v2H9v1h2v3H9v1h1v2H8V9H7v2H4V9H3v1H1V8h1V7H0V4h2V3H1V1h2v1h1zM4 4v3h3V4z" /></svg>
      </a>
    </header>
  );
}
