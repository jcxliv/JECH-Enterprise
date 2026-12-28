import { type ReactNode } from "react";
import type { Mode, Offer, Shared, State } from "../api.ts";
import { Emblem } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { kindOf, kinds, type Kind } from "../building/kind.tsx";
import { modes } from "../mission/modes.ts";
import { firstLine } from "../project/words.ts";
import { valueOf } from "../settings/value.ts";
import { presets } from "../team/presets.ts";
import { accessWords, aJob, freeNames } from "../team/who.ts";

// The questions that come with opening a floor. The forms in the lobby,
// Valerie's cards and a floor's settings all ask them the same way.

/** What a floor is for. With `kind` empty the owner still has to choose. */
export function KindField({ group, kind, note, set, label }: { group: Kind["group"]; kind: string; note: string; set: (change: { kind?: string; note?: string }) => void; label?: string }) {
  const k = kind ? kindOf(kind) : null;
  return (
    <div className="op-field">
      <label>{label ?? (group === "project" ? "What are you making?" : "What should this team do?")}
        <select required value={kind} onChange={(e) => set({ kind: e.target.value })}>
          {!k && <option value="" disabled>Choose one</option>}
          {kinds.filter((x) => x.group === group).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      {k && <p className="op-kind"><Emblem id={k.id} zoom={3} /><span>{k.id === "other" ? "Anything that is not in the list." : k.about}{k.examples && <> <em>{k.examples}.</em></>}<small>How work is checked: {k.how[0]!.toLowerCase()}{k.how.slice(1)}.</small></span></p>}
      {kind === "other" && <label>In a few words, what is it?<input maxLength={500} value={note} onChange={(e) => set({ note: e.target.value })} placeholder="A schedule for our football club" /></label>}
    </div>
  );
}

type Job = Offer["hires"][number];
export const jobKey = (h: Job) => h.preset ?? h.title;
/** The specialists a kind of floor usually starts with. */
export const jobsFor = (kind: string): Job[] => (kind ? kindOf(kind).hires : []).flatMap((id) => { const p = presets.find((x) => x.id === id); return p ? [{ preset: p.id, title: p.title, brief: p.brief, access: p.access }] : []; });
/** What the owner changed about the suggested people. */
export interface Picked { names: Record<string, string>; without: string[] }
/** Who is wanted, with the names they will have and their place in the list. */
export function chosen(s: State, jobs: Job[], { names, without }: Picked, /** Free names that are taken elsewhere on the page. */ skip = 0) {
  const free = freeNames(s, jobs.length + skip).slice(skip);
  return jobs.flatMap((h, index) => (without.includes(jobKey(h)) ? [] : [{ index, preset: h.preset, name: (names[jobKey(h)] ?? free[index] ?? "").trim() }]));
}
export function Hires({ s, jobs, picked, set, title, foot, skip = 0 }: { s: State; jobs: Job[]; picked: Picked; set: (p: Partial<Picked>) => void; title: string; foot: ReactNode; skip?: number }) {
  const { names, without } = picked, free = freeNames(s, jobs.length + skip).slice(skip);
  if (!jobs.length) return null;
  return (
    <section className="lb-hires" aria-label="People to hire"><h4>{title}</h4>
      <ul>{jobs.map((h, i) => {
        const key = jobKey(h), on = !without.includes(key), name = names[key] ?? free[i] ?? "", preset = presets.find((p) => p.id === h.preset);
        return <li key={key} className={on ? "" : "is-off"}>
          <Portrait name={name || "?"} />
          <div><label className="pick"><input type="checkbox" checked={on} onChange={() => set({ without: on ? [...without, key] : without.filter((k) => k !== key) })} /><span>Hire {aJob(h.title)}</span></label>
            <small>{accessWords[h.access].name}. {preset?.about ?? firstLine(h.brief, 200)}</small>
            {on && <label>Name<input value={name} maxLength={20} spellCheck={false} autoComplete="off" onChange={(e) => set({ names: { ...names, [key]: e.target.value } })} /></label>}</div>
        </li>;
      })}</ul>
      <p className="for">{foot}</p></section>
  );
}

export function AsksField({ mode, set, autopilot }: { mode: Mode; set: (mode: Mode) => void; autopilot?: boolean }) {
  return <label>How much they ask you<select value={mode} onChange={(e) => set(e.target.value as Mode)}>{modes.filter((m) => autopilot || m.id !== "autopilot").map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select><small>{modes.find((m) => m.id === mode)!.says}</small></label>;
}
/** How much the owner likes to be asked, for something that has no floor of its own yet. */
export const usualMode = (s: Shared) => valueOf<string>({ settings: { ...s.settings, floor: {} } }, "goals.mode") as Mode;

export const ModelField = ({ model, set }: { model: string; set: (model: string) => void }) => (
  <label>Model<select value={model} onChange={(e) => set(e.target.value)}><option value="haiku">Haiku: lightest on your plan</option><option value="sonnet">Sonnet: balanced</option><option value="opus">Opus: strongest, uses your plan fastest</option></select></label>
);

export type Check = "command" | "setup" | "none";
/** How finished work is checked. Research has no choice here, because its sources are always opened. */
export function CheckField({ kind, check, command, found, set, name }: { kind: string; check: Check; command: string; /** The command the app found by itself. */ found?: string; set: (change: { check?: Check; testCommand?: string }) => void; name: string }) {
  if (kind && kindOf(kind).checks === "sources") return <p className="op-fact"><b>How work gets checked.</b> A fact checker opens every source and compares it with the report. There is nothing to set up.</p>;
  const choice = (id: Check, title: string, says: string) => <label><input type="radio" name={name} checked={check === id} onChange={() => set({ check: id })} /><span><b>{title}</b><small>{says}</small></span></label>;
  return (
    <fieldset className="tm-choice op-check"><legend>How work gets checked</legend>
      <small>A test command is a line that starts the project's own checks and says whether everything still works.</small>
      {choice("command", "Use this test command", "Work only counts when it passes. It runs without internet.")}
      {check === "command" && <label className="op-command">Test command{found && command === found && <i>Found for you</i>}<input className="mono" value={command} onChange={(e) => set({ testCommand: e.target.value })} placeholder="npm test" spellCheck={false} autoComplete="off" /></label>}
      {choice("setup", "Set it up for me", "Adding tests becomes the team's first task.")}
      {choice("none", "No tests", "Only the reviewer checks. Cards say \"reviewed, not tested\", and Autopilot is off.")}
    </fieldset>
  );
}
