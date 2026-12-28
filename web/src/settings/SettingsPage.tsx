import { useEffect, useMemo, useState } from "react";
import { listen, post, type OpenState, type State } from "../api.ts";
import { paperOf } from "../floor/rooms.ts";
import { Icon } from "../game/Art.tsx";
import { CloseFloor } from "../lobby/Floors.tsx";
import { go, LOBBY, settingsAt } from "../place.ts";
import { count } from "../project/words.ts";
import { useAction } from "../ui/useAction.tsx";
import { useDraft } from "../ui/useDraft.ts";
import { Field, LineBox, Told, useSaver, type Here } from "./Field.tsx";
import { inTable, Models, TABLE } from "./Models.tsx";
import { settings, type Setting, type Value } from "./value.ts";

const sectionOf = (x: Setting) => (inTable(x) ? TABLE : x.section);
const slug = (name: string) => `part-${name.toLowerCase().replace(/\W+/g, "-")}`;
const matches = (x: Setting, words: string[]) => { const all = [x.label, x.help, sectionOf(x), ...(x.options ?? []).flatMap((o) => [o.label, o.help ?? ""])].join(" ").toLowerCase(); return words.every((w) => all.includes(w)); };

/** What each open floor chose for itself. The company's page shows it, so nobody wonders why a change did not reach a floor. */
function useOthers(s: State, floor: number): Map<number, Record<string, Value>> {
  const [others, setOthers] = useState(new Map<number, Record<string, Value>>()), ids = floor ? "" : s.building.map((f) => f.id).join();
  useEffect(() => {
    let stop = () => {}, over = false;
    const all = new Map<number, Record<string, Value>>();
    // One after the other, because a browser only keeps a few connections open.
    const next = ([id, ...rest]: string[]) => {
      if (over) return;
      if (!id) return setOthers(all);
      stop = listen(Number(id), (x) => { stop(); all.set(Number(id), x.settings.floor); next(rest); }, (up) => { if (!up) { stop(); next(rest); } });
    };
    if (ids) next(ids.split(","));
    return () => { over = true; stop(); };
  }, [ids]);
  return others;
}

export function SettingsPage({ s, floor, find }: { s: State; floor: number; /** A setting to bring into view. */ find: string }) {
  const target = settings.find((x) => x.key === find), gone = !!floor && !s.floor;
  const [query, setQuery] = useState(""), [only, setOnly] = useState(false), [more, setMore] = useDraft("settings:advanced", false);
  const others = useOthers(s, floor), h: Here = { s, floor, others };
  const changed = Object.keys(floor ? s.settings.floor : s.settings.company), words = query.toLowerCase().split(/\s+/).filter(Boolean), filtered = words.length > 0 || only;
  const shown = settings.filter((x) => matches(x, words) && (!only || changed.includes(x.key)));
  const parts = useMemo(() => [...new Set(settings.map(sectionOf))].map((name) => ({ name, advanced: settings.filter((x) => sectionOf(x) === name).every((x) => x.advanced) })), []);
  useEffect(() => {
    if (!target) return;
    if (target.advanced) setMore(true);
    // After the advanced part has opened.
    const t = setTimeout(() => { const el = document.getElementById(`set-${target.key}`); el?.scrollIntoView({ block: "center" }); el?.classList.add("is-found"); el?.querySelector<HTMLElement>("input, select, textarea")?.focus({ preventScroll: true }); }, 60);
    return () => clearTimeout(t);
  }, [target]);
  const section = ({ name }: (typeof parts)[number]) => {
    const list = shown.filter((x) => sectionOf(x) === name);
    return list.length > 0 && <section key={name} className="frame st-part" id={slug(name)} aria-labelledby={`${slug(name)}-title`}>
      <h3 id={`${slug(name)}-title`}>{name}</h3>
      {name === TABLE ? <Models list={list} {...h} /> : list.map((x) => <Field key={x.key} x={x} {...h} />)}
    </section>;
  };
  const basic = parts.filter((p) => !p.advanced), advanced = parts.filter((p) => p.advanced), open = more || filtered;
  return (
    <main className="building settings">
      <div className="st-side">
        <section className="frame st-scope" aria-labelledby="scope">
          <h2 id="scope">Settings</h2>
          <p>Who should these count for?</p>
          <ul>
            <li><a href={settingsAt()} aria-current={!floor ? "true" : undefined}><i className="lamp is-lobby" /><span><b>Whole company</b><small>Every floor, unless it has its own choice</small></span></a></li>
            {s.building.map((f) => <li key={f.id}><a href={settingsAt(f.id)} aria-current={floor === f.id ? "true" : undefined} style={{ ["--paper" as string]: paperOf(f.id).wall }}><i className="lamp is-floor" /><span><b>{f.name}</b><small>Only this floor</small></span></a></li>)}
          </ul>
        </section>
        {!gone && <section className="frame st-find" aria-label="Find a setting">
          <label>Find a setting<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="model, limit, questions" /></label>
          <label className="check"><input type="checkbox" checked={only} disabled={!changed.length && !only} onChange={(e) => setOnly(e.target.checked)} /><span>Only what I changed ({changed.length})</span></label>
          {changed.length > 0 && <ResetAll floor={floor} keys={changed} />}
        </section>}
      </div>
      <div className="st-main">
        {gone ? <section className="frame st-part"><h3>This floor is not open</h3><p>Open it again from the lobby to change its settings. <a href={LOBBY}>Go to the lobby</a></p></section> : <>
          <p className="st-lead">{s.floor ? <>You are changing <b>{s.floor.name}</b> only. Whatever you leave alone follows the company.</> : <>These count for <b>every floor</b>. Each change is saved at once, and counts from the next piece of work.</>}</p>
          {s.floor && !filtered && <Project s={s} />}
          {basic.map(section)}
          {!filtered && <section className="frame st-more">
            <button aria-expanded={more} onClick={() => setMore(!more)}><i className="caret" aria-hidden /><span><b>Advanced settings</b><small>Models, how work is split, who talks to whom, and your own standing instructions</small></span></button>
            {more && <nav aria-label="Advanced settings">{advanced.map((p) => <button key={p.name} className="quiet" onClick={() => document.getElementById(slug(p.name))?.scrollIntoView({ block: "start" })}>{p.name}</button>)}</nav>}
          </section>}
          {open && advanced.map(section)}
          {filtered && !shown.length && <section className="frame st-part"><p>{only && !changed.length ? "Nothing is changed here." : <>No setting matches {query && <b>{query}</b>}. Try another word.</>}</p></section>}
          {!filtered && <Fixed sealed={s.sandboxed} />}
        </>}
      </div>
    </main>
  );
}

function ResetAll({ floor, keys }: { floor: number; keys: string[] }) {
  const [sure, setSure] = useState(false), { busy, run, problem } = useAction(), what = count(keys.length, "setting");
  if (!sure) return <button className="quiet" onClick={() => setSure(true)}>{floor ? "Follow the company again" : "Put everything back"}</button>;
  return (
    <div className="lb-close"><p>{floor ? `Let ${what} on this floor follow the company again?` : `Put ${what} back to the default? Floors with their own choice keep it.`}</p>
      <div className="buttons"><button className="danger" disabled={busy} onClick={async () => { if (await run(async () => { for (const key of keys) await post("settings", { key, value: null, floor }); })) setSure(false); }}>{busy ? "One moment…" : floor ? "Follow the company" : "Put them back"}</button><button autoFocus onClick={() => setSure(false)}>Keep them</button></div>{problem}</div>
  );
}

const models = [["haiku", "Haiku", "Lightest on your plan"], ["sonnet", "Sonnet", "Balanced"], ["opus", "Opus", "Strongest, uses your plan fastest"]] as const;
/** What belongs to this floor's own project. */
function Project({ s }: { s: OpenState }) {
  const { floor } = s, send = (change: Record<string, string>) => post("floor/settings", change, floor.id), model = useSaver((v) => send({ model: String(v) }));
  return (
    <section className="frame st-part" aria-labelledby="this-project">
      <h3 id="this-project">This floor's project</h3>
      <p className="st-repo">Folder: <code>{floor.repo}</code></p>
      <LineBox label="Floor name" value={floor.name} max={40} send={(name) => send({ name })} />
      <LineBox label="Test command" help="Runs without internet. Work only counts when this passes." mono value={floor.test_command} placeholder="npm test" send={(testCommand) => send({ testCommand })} />
      <LineBox label="Setup command" help="Runs once in each new work folder, with internet. Leave it empty if nothing needs to be installed." mono value={floor.setup_command} placeholder="npm ci" send={(setupCommand) => send({ setupCommand })} />
      <LineBox label="How to run it" help={<>Used by Try it on the Project tab. Leave it empty to show the files as a web page. A command must listen on the port in <code>$PORT</code>.</>} mono value={floor.start_command} placeholder="npm start" send={(startCommand) => send({ startCommand })} />
      <div className="setting is-tall" id="set-floor-model">
        <div className="what"><span className="label" id="floor-model">Model for this floor</span><small>Everyone here uses it, unless you choose otherwise under Models and effort.</small></div>
        <div className="control"><div className="cards" role="radiogroup" aria-labelledby="floor-model">{models.map(([id, name, says]) => <label key={id}><input type="radio" name="floor-model" checked={floor.model === id} onChange={() => model.save(id)} /><span><b>{name}</b><small>{says}</small></span></label>)}</div></div>
        <Told {...model} />
      </div>
      <div className="setting is-tall st-leave"><div className="what"><span className="label">Done with this project for now?</span><small>Closing a floor keeps its history, level and people's notes. It makes room for another project.</small></div><CloseFloor id={floor.id} name={floor.name} closed={() => go(LOBBY)} /></div>
    </section>
  );
}

const fixed = (sealed: boolean) => ["Every change is tested and reviewed before it counts.", "Nothing reaches your main branch unless you approve it.", `Everyone works in their own folder. ${sealed ? "Their commands run sealed off from the rest of your computer." : "Until socat is installed, every command asks you first."}`, "People who are hired cannot hire others, approve work or get more access."];
const Fixed = ({ sealed }: { sealed: boolean }) => (
  <section className="frame st-part st-fixed" aria-labelledby="fixed"><h3 id="fixed">What never changes</h3><p>These keep your projects safe. No setting can turn them off.</p><ul>{fixed(sealed).map((x) => <li key={x}><Icon kind="done" color="#7fe0a8" /> {x}</li>)}</ul></section>
);
