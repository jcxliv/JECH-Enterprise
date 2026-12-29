import { useEffect, useState, type ReactNode } from "react";
import { get, type Night } from "../api.ts";
import { Emblem, Icon } from "../game/Art.tsx";
import { settingsAt } from "../place.ts";
import { atTime, count } from "../project/words.ts";

/** A moment the way the browser's own date field writes it, in the owner's time. */
const field = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
/** Eleven at night, today or tomorrow, whichever comes next. */
export function nextNight(now = new Date()): string {
  const d = new Date(now);
  d.setHours(23, 0, 0, 0);
  if (d <= now) d.setDate(d.getDate() + 1);
  return field(d);
}
export const toField = (ts: number) => field(new Date(ts));
/** The chosen moment, or null for right away. */
export const moment = (at: string | null): number | null => (at ? new Date(at).getTime() || null : null);
/** Why a chosen time cannot be used, or nothing. */
export const timeProblem = (at: string | null): string => (at === null ? "" : !moment(at) ? "Choose a day and a time." : moment(at)! <= Date.now() ? "That time has passed. Choose a later one." : "");

export function StartField({ at, set, name, now = "Now", says = "The team starts as soon as you send it" }: { at: string | null; set: (at: string | null) => void; name: string; now?: string; says?: string }) {
  const problem = timeProblem(at);
  return (
    <fieldset className="tm-choice mi-start"><legend>When should they start?</legend>
      <label><input type="radio" name={name} checked={at === null} onChange={() => set(null)} /><span><b>{now}</b><small>{says}</small></span></label>
      <label><input type="radio" name={name} checked={at !== null} onChange={() => { if (at === null) set(nextNight()); }} /><span><b>At a time</b><small>{at !== null && !problem ? `Starts ${atTime(moment(at)!)}` : "For example tonight, while you sleep"}</small></span></label>
      {at !== null && <label className="mi-at">Day and time<input type="datetime-local" required value={at} min={toField(Date.now())} onChange={(e) => set(e.target.value)} />{problem && <span className="error" role="alert">{problem}</span>}</label>}
    </fieldset>
  );
}

/** What could stop work overnight, checked where the app can, and said plainly where it cannot. */
export function Bedtime({ autopilot, later }: { /** Whether nobody has to answer during the night. */ autopilot: boolean; later: boolean }) {
  const [night, setNight] = useState<Night | null>(null);
  useEffect(() => { let here = true; get<Night>("night").then((n) => { if (here) setNight(n); }, () => { if (here) setNight({ pluggedIn: null, battery: null, onBattery: null, awake: false }); }); return () => { here = false; }; }, []);
  const sleep = night && (night.onBattery ? night.battery : night.pluggedIn);
  const item = (state: "ok" | "do" | "know", text: ReactNode) => <li className={`is-${state}`}>{state === "know" ? <Emblem id="moon" zoom={1.5} /> : <Icon kind={state === "ok" ? "done" : "waiting"} color={state === "ok" ? "#7fe0a8" : "#ffcb5c"} />}<span><span className="pr-hidden">{state === "ok" ? "Ready: " : state === "do" ? "To do: " : ""}</span>{text}</span></li>;
  return (
    <section className="mi-bed" aria-label="Ready for bed?">
      <h3><Emblem id="moon" /> Ready for bed?</h3>
      {!night ? <p role="status">Checking this computer…</p> : <ul>
        {night.onBattery === null ? item("do", <>If this is a laptop, <b>plug it in</b>.</>) : night.onBattery ? item("do", <><b>Plug this computer in.</b> It runs on its battery right now.</>) : item("ok", "This computer is plugged in.")}
        {sleep === 0 ? item("ok", "This computer does not go to sleep by itself.")
          : sleep === null ? item("do", <>Make sure this computer <b>does not go to sleep</b> by itself. The app cannot check that here.</>)
          : night.awake ? item("ok", "This app keeps the computer awake while a team has work.")
          : item("do", <>This computer goes to sleep after {count(sleep, "minute")}, and the work would stop. <a href={settingsAt(0, "computer.awake")}>Let the app keep it awake</a></>)}
        {item("do", <><b>Leave the app's terminal window open</b>, and on a laptop the lid too.</>)}
        {autopilot ? item("ok", "The mission does not touch main. Everything it builds waits for your yes in the morning.")
          : item("do", <>The team makes a plan and then <b>waits for your approval</b>. If it should go on without you, choose Autopilot.</>)}
        {item("know", <>If your Claude plan runs out, the team waits for the reset and carries on by itself. Waiting costs a mission none of its time.</>)}
        {later && item("know", "You can still take it out of the line before it starts.")}
      </ul>}
    </section>
  );
}
