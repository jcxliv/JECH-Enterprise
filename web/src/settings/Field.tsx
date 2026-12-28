import { useEffect, useRef, useState, type ReactNode } from "react";
import { post, type State } from "../api.ts";
import { Icon } from "../game/Art.tsx";
import { settingsAt } from "../place.ts";
import { sentence } from "../ui/useAction.tsx";
import { companyValue, inWords, unitFor, valueOf, type Setting, type Value } from "./value.ts";

/** Saves a change at once, says so for a moment, and keeps any problem next to the control. */
export function useSaver(send: (value: Value | null) => Promise<unknown>) {
  const [state, setState] = useState<{ saved: boolean; error: string }>({ saved: false, error: "" }), timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const save = async (value: Value | null): Promise<boolean> => {
    clearTimeout(timer.current);
    try { await send(value); } catch (err) { setState({ saved: false, error: err instanceof Error ? err.message : String(err) }); return false; }
    setState({ saved: true, error: "" });
    timer.current = window.setTimeout(() => setState({ saved: false, error: "" }), 2500);
    return true;
  };
  const clear = () => setState({ saved: false, error: "" });
  return { ...state, save, clear };
}
export const Told = ({ saved, error, still }: { saved: boolean; error: string; /** What counts for now. */ still?: string }) => (
  <span className="told" role="status">{error ? <span className="error">{sentence(error)}. Nothing was changed{still ? `, so it is still ${still}` : ""}.</span> : saved && <span className="saved"><Icon kind="done" color="#7fe0a8" zoom={1.5} /> Saved</span>}</span>
);

export interface Here { s: State; /** 0 is the whole company. */ floor: number; /** Floors with a choice of their own, and what they chose. */ others?: Map<number, Record<string, Value>> }
/** One setting's value here, how to change it, and how to go back. */
export function useSetting({ s, floor }: Here, x: Setting) {
  const own = (floor ? s.settings.floor : s.settings.company)[x.key], value = floor ? valueOf(s, x.key) : companyValue(s, x.key), base = floor ? companyValue(s, x.key) : x.default;
  const saver = useSaver((v) => post("settings", { key: x.key, value: v, floor }));
  // Choosing what would count anyway means following it again, so nothing looks changed that is not.
  const set = (v: Value) => saver.save((x.kind === "number" && v !== "" ? Number(v) : v) === base ? null : v);
  return { value, base, changed: own !== undefined, set, reset: () => saver.save(null), ...saver };
}
type Bound = ReturnType<typeof useSetting>;

/** Where the value comes from, and the way back. */
function Origin({ h, x, b }: { h: Here; x: Setting; b: Bound }) {
  const name = h.s.floor?.name ?? "this floor", differ = h.floor ? [] : h.s.building.flatMap((f) => { const v = h.others?.get(f.id)?.[x.key]; return v === undefined ? [] : [{ f, v }]; });
  return (
    <p className="origin">
      {h.floor ? b.changed ? <><b className="mark">Only on {name}</b> The company uses: <b>{inWords(x, b.base)}</b>. <button className="pr-link" onClick={b.reset}>Follow the company</button></> : <>Follows the company</>
        : b.changed ? <><b className="mark">Changed</b> Default: {inWords(x, x.default)}. <button className="pr-link" onClick={b.reset}>Back to the default</button></> : <>Default: {inWords(x, x.default)}</>}
      {differ.map(({ f, v }) => <span key={f.id} className="differs"> {f.name} has its own choice: <b>{inWords(x, v)}</b>. <a href={settingsAt(f.id, x.key)}>See it</a></span>)}
    </p>
  );
}

export function Field({ x, ...h }: { x: Setting } & Here) {
  const b = useSetting(h, x), id = `set-${x.key}`, cards = x.kind === "choice" && x.options!.length <= 3, still = inWords(x, b.value);
  const head = <><span className="label" id={`${id}-name`}>{x.label}</span><small id={`${id}-help`}>{x.help}</small></>;
  const names = { "aria-labelledby": `${id}-name`, "aria-describedby": `${id}-help` };
  if (h.floor && x.companyOnly) return (
    <div className="setting is-shared" id={id}><div className="what">{head}</div><div className="control"><b>{inWords(x, companyValue(h.s, x.key))}</b></div>
      <p className="origin">The same for every floor. <a href={settingsAt(0, x.key)}>Change it for the whole company</a></p></div>
  );
  return (
    <div className={`setting${b.changed ? " is-changed" : ""}${cards || x.kind === "text" ? " is-tall" : ""}`} id={id}>
      <div className="what">{head}</div>
      <div className="control">
        {x.kind === "number" ? <NumberBox x={x} b={b} names={names} />
          : x.kind === "switch" ? <label className="switch"><input type="checkbox" role="switch" {...names} checked={!!b.value} onChange={(e) => b.set(e.target.checked)} /><span>{b.value ? "On" : "Off"}</span></label>
          : x.kind === "text" ? <TextBox x={x} b={b} names={names} />
          : cards ? <div className="cards" role="radiogroup" {...names}>{x.options!.map((o) => <label key={o.value}><input type="radio" name={id} checked={b.value === o.value} onChange={() => b.set(o.value)} /><span><b>{o.label}</b><small>{o.help}</small></span></label>)}</div>
          : <Pick x={x} b={b} names={names} />}
      </div>
      <Told saved={b.saved} error={b.error} still={x.kind === "number" ? still : undefined} />
      <Origin h={h} x={x} b={b} />
    </div>
  );
}

type Names = { "aria-labelledby"?: string; "aria-describedby"?: string; "aria-label"?: string };
export function Pick({ x, b, names }: { x: Setting; b: Bound; names: Names }) {
  return <select {...names} value={String(b.value)} onChange={(e) => b.set(e.target.value)}>{x.options!.map((o) => <option key={o.value} value={o.value}>{o.label}{o.help ? `: ${o.help.toLowerCase()}` : ""}</option>)}</select>;
}

function NumberBox({ x, b, names }: { x: Setting; b: Bound; names: Names }) {
  const [draft, setDraft] = useState<string | null>(null), shown = draft ?? String(b.value), step = x.step ?? 1, n = Number(shown), latest = useRef(draft);
  latest.current = draft;
  useEffect(() => setDraft(null), [b.value]);
  const commit = async (raw: string) => {
    if (raw === String(b.value)) { setDraft(null); b.clear(); return; }
    // The saved value may be rounded, so show that once it is there. A wrong one stays, to be corrected.
    if (await b.set(raw)) setTimeout(() => { if (latest.current === raw) setDraft(null); }, 300);
  };
  const nudge = (by: number) => { const to = String(Math.min(x.max!, Math.max(x.min!, Math.round((n + by) * 100) / 100))); setDraft(to); void commit(to); };
  return (
    <div className="number">
      <button aria-label={`Less: ${x.label}`} disabled={!(n > x.min!)} onClick={() => nudge(-step)}>−</button>
      <input type="number" inputMode="decimal" {...names} min={x.min} max={x.max} step={step} value={shown} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== null) void commit(draft); }} onKeyDown={(e) => { if (e.key === "Enter") void commit(shown); if (e.key === "Escape") { setDraft(null); b.clear(); } }} />
      <button aria-label={`More: ${x.label}`} disabled={!(n < x.max!)} onClick={() => nudge(step)}>+</button>
      <span>{unitFor(x, shown)}</span>
    </div>
  );
}

function TextBox({ x, b, names }: { x: Setting; b: Bound; names: Names }) {
  const saved = String(b.value), [draft, setDraft] = useState<string | null>(null), timer = useRef(0), waiting = useRef<string | null>(null);
  useEffect(() => { if (waiting.current === null) setDraft(null); }, [saved]);
  const flush = () => { clearTimeout(timer.current); const text = waiting.current; waiting.current = null; if (text !== null && text.trim() !== saved) void b.set(text); };
  const latest = useRef(flush);
  latest.current = flush;
  // Leaving the page must not lose the last words.
  useEffect(() => () => latest.current(), []);
  const type = (text: string) => { setDraft(text); waiting.current = text; clearTimeout(timer.current); timer.current = window.setTimeout(() => latest.current(), 1200); };
  return <textarea {...names} rows={Math.min(8, Math.max(2, (draft ?? saved).split("\n").length + 1))} maxLength={x.max} value={draft ?? saved} onChange={(e) => type(e.target.value)} onBlur={flush} placeholder="Nothing yet" />;
}

/** One line of text that counts when the owner is done with it, not while they type. */
export function LineBox({ label, help, value, placeholder, send, mono, max }: { label: ReactNode; help?: ReactNode; value: string; placeholder?: string; send: (text: string) => Promise<unknown>; mono?: boolean; max?: number }) {
  const [draft, setDraft] = useState<string | null>(null), saver = useSaver((v) => send(String(v))), shown = draft ?? value, dirty = shown.trim() !== value;
  useEffect(() => setDraft(null), [value]);
  const commit = async () => { if (!dirty) { setDraft(null); saver.clear(); return; } if (await saver.save(shown.trim())) setDraft(null); };
  return (
    <div className="setting is-line">
      <label><span className="label">{label}</span>{help && <small>{help}</small>}
        <span className="line"><input value={shown} maxLength={max} className={mono ? "mono" : ""} spellCheck={false} autoComplete="off" placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") void commit(); if (e.key === "Escape") { setDraft(null); saver.clear(); } }} />{dirty && <button type="button" onClick={commit}>Save</button>}</span></label>
      <Told saved={saver.saved} error={saver.error} />
    </div>
  );
}
