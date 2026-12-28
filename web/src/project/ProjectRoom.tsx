import { useState } from "react";
import { post, type OpenState } from "../api.ts";
import type { Overview, Version } from "../../../server/project/types.ts";
import { Emblem } from "../game/Art.tsx";
import { at, go as goTo } from "../place.ts";
import { BriefLine } from "../team/Brief.tsx";
import { useAction } from "../ui/useAction.tsx";
import { Changes } from "./Changes.tsx";
import { useFresh } from "./data.ts";
import { Files } from "./Files.tsx";
import { Publish } from "./Publish.tsx";
import { Read, TEXTS } from "./Read.tsx";
import { TryIt } from "./TryIt.tsx";
import { count } from "./words.ts";

const views = { read: "Read", changes: "What changed", try: "Try it", files: "Files" } as const;
type View = keyof typeof views;
/** Where to go in the room: a view, and the change, file or version to show there. */
export type Go = (view: View, to?: { change?: number | "waiting"; file?: string; version?: Version }) => void;
type Place = { view: View; change?: number | "waiting"; file?: string; version?: Version };

// Kept while the owner looks at another tab of the floor.
let lastPlace: (Place & { floor: number }) | null = null;
/** Open the Project tab at an exact place, from anywhere on the floor. */
export function visit(floor: number, place: Place): void { lastPlace = { ...place, floor }; goTo(at(floor).project); }

export function ProjectRoom({ s }: { s: OpenState }) {
  const { data, error, load } = useFresh<Overview>("project/overview", s.floor.id, s);
  const [chosen, setChosen] = useState<Place | null>(lastPlace?.floor === s.floor.id ? lastPlace : null);
  const go: Go = (view, to = {}) => { const place = { view, ...to }; lastPlace = { ...place, floor: s.floor.id }; setChosen(place); };
  if (!data) return <main className="room pr-room">{error ? <p className="error" role="alert">{error}</p> : <p className="empty">Opening the project…</p>}</main>;
  const merged = data.changes.filter((c) => !c.undone).length;
  // A new project has no changes yet, so its front page says more.
  const texts = TEXTS[s.floor.kind], place: Place = chosen && (chosen.view !== "read" || texts) ? chosen : { view: texts ? "read" : data.changes.length || data.waiting ? "changes" : "files" };
  return (
    <main className="room pr-room">
      <section className="pr-head" aria-label="About this project">
        <div className="pr-about">
          <h2>{s.floor.name}</h2>
          <p>{data.about || "This project has no description yet. A README file would show here."}</p>
          <p className="pr-soft">{count(data.files, "file")}, {merged ? `${count(merged, "change")} from your team` : "no changes from your team yet"}</p>
          <BriefLine s={s} />
        </div>
        <Folder s={s} path={/^[A-Z]:/.test(s.floor.shown) ? s.floor.shown : data.folder} explorer={data.explorer} />
        <nav className="pr-tabs" aria-label="Project views">{(Object.keys(views) as View[]).filter((v) => (texts ? v !== "try" : v !== "read")).map((v) => (
          <button key={v} aria-current={place.view === v ? "true" : undefined} onClick={() => go(v)}>{v === "read" ? texts!.name : views[v]}{v === (texts ? "read" : "changes") && data.waiting?.stage === "ready" && <span className="pr-dot">1 waiting</span>}</button>
        ))}</nav>
      </section>
      {error && <p className="error" role="alert">{error}</p>}
      {place.view === "read" && <Read s={s} data={data} path={place.file ?? null} go={go} />}
      {place.view === "changes" && <Changes s={s} data={data} open={place.change ?? null} go={go} reload={load} />}
      {place.view === "try" && <TryIt s={s} want={place.version ?? "main"} go={go} />}
      {place.view === "files" && <Files s={s} path={place.file ?? null} go={go} />}
    </main>
  );
}

function Folder({ s, path, explorer }: { s: OpenState; path: string; explorer: boolean }) {
  const [copied, setCopied] = useState(false), [sending, setSending] = useState(false);
  const { busy, run, problem } = useAction();
  const copy = () => run(async () => { await navigator.clipboard.writeText(path); setCopied(true); setTimeout(() => setCopied(false), 2000); });
  return (
    <div className="pr-folder">
      <span className="pr-soft" id="pr-folder">Where it lives on this computer</span>
      <code aria-labelledby="pr-folder">{path}</code>
      <div className="buttons">
        <button disabled={busy} onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        {explorer && <button disabled={busy} onClick={() => run(() => post("project/open", {}, s.floor.id))}>Open in Windows Explorer</button>}
        <button className="pr-publish" onClick={() => setSending(true)}><Emblem id="plane" zoom={1.5} />Publish to GitHub</button>
      </div>
      {sending && <Publish s={s} close={() => setSending(false)} />}
      <span className="pr-hidden" role="status">{copied ? "Folder path copied" : ""}</span>
      {problem}
    </div>
  );
}
