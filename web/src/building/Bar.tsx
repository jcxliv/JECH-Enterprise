import type { State } from "../api.ts";
import { LOBBY, settingsAt, type Place } from "../place.ts";
import { setSound, useSound } from "../game/sound.ts";
import { atTime } from "../project/words.ts";
import { Elevator } from "./Elevator.tsx";

/** While work waits for the Claude plan: which limit it is, and when work goes on. A weekly limit can be days away, so it always names the day. */
export function planWait({ usage: { pausedUntil: until, status, window = "", usedPercent } }: State): { why: string; when: string } | null {
  if (!until || until <= Date.now()) return null;
  const weekly = /week|seven/i.test(window), day = new Date(until).toLocaleDateString("en", { weekday: "long" }), when = atTime(until);
  return { why: `${weekly ? "Weekly Claude plan" : "Claude plan"} ${status === "rejected" || usedPercent === undefined ? "used up" : `${usedPercent}% used`}`, when: weekly && !when.includes(day) ? when.replace(/^(tomorrow )?at/, `on ${day} at`) : when };
}

/** The top of every page: home, the elevator, the owner's Claude plan, sound and settings. */
export function Bar({ s, place }: { s: State; place: Place }) {
  const sound = useSound(), wait = planWait(s), { status, usedPercent } = s.usage;
  return (
    <header className="bar">
      <h1><a href={LOBBY}>JECH <span>Enterprise</span></a></h1>
      <Elevator building={s.building} office={s.office} place={place} />
      <div className={`power${wait ? " is-out" : ""}`}>{wait ? `${wait.why}. Work continues ${wait.when}` : usedPercent !== undefined ? `Plan ${usedPercent}% used` : status === "unknown" ? "Plan usage not known yet" : "Plan usage within limits"}</div>
      <button className="square" aria-pressed={sound} aria-label="Sound" title={sound ? "Sound is on" : "Sound is off"} onClick={() => setSound(!sound)}>
        <svg viewBox="0 0 12 9" width="24" height="18" shapeRendering="crispEdges" aria-hidden><path fill="currentColor" d="M0 3h2v3H0zM2 2h1v5H2zM3 1h1v7H3zM4 0h1v9H4z" />{sound ? <path fill="currentColor" d="M6 3h1v3H6zM8 2h1v5H8zM10 1h1v7h-1z" /> : <path fill="currentColor" d="M7 2h1v1H7zM8 3h1v1H8zM9 4h1v1H9zM10 5h1v1h-1zM11 6h1v1h-1zM11 2h1v1h-1zM10 3h1v1h-1zM8 5h1v1H8zM7 6h1v1H7z" />}</svg>
      </button>
      <a className="button square" href={settingsAt(place.floor)} aria-current={place.page === "settings" ? "page" : undefined} aria-label="Settings" title="Settings">
        <svg viewBox="0 0 11 11" width="22" height="22" shapeRendering="crispEdges" aria-hidden><path fill="currentColor" fillRule="evenodd" d="M4 0h3v2h1V1h2v2H9v1h2v3H9v1h1v2H8V9H7v2H4V9H3v1H1V8h1V7H0V4h2V3H1V1h2v1h1zM4 4v3h3V4z" /></svg>
      </a>
    </header>
  );
}
