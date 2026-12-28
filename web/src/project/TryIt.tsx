import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { PreviewInfo, TryIt as Info, Version } from "../../../server/project/types.ts";
import { post, type OpenState } from "../api.ts";
import { useAction } from "../ui/useAction.tsx";
import { useFresh } from "./data.ts";
import type { Go } from "./ProjectRoom.tsx";

export function TryIt({ s, want, go }: { s: OpenState; want: Version; go: Go }) {
  const { data, error, load, set } = useFresh<Info>("project/preview", s.floor.id, s);
  const { busy, run, problem } = useAction();
  const current = data?.versions.find((v) => v.id === want) ?? data?.versions[0], p = current?.preview ?? null;
  // Previews change on their own, so keep an eye on one that is running.
  useEffect(() => {
    if (!p || (p.state !== "starting" && p.state !== "running")) return;
    const t = setTimeout(load, p.state === "starting" ? 600 : 4000);
    return () => clearTimeout(t);
  }, [data, load]);
  if (!data || !current) return error ? <p className="error" role="alert">{error}</p> : <p className="empty">Looking at the project…</p>;
  const send = (what: "start" | "stop") => run(async () => set((await post(`project/preview/${what}`, { version: current.id }, s.floor.id)) as Info));
  const start = (label: string) => <button className="main" disabled={busy} onClick={() => send("start")}>{busy ? "Starting…" : label}</button>;
  const unapproved = current.id === "work";
  return (
    <div className="pr-try">
      {data.versions.length > 1 && <div className="pr-pick" role="group" aria-label="Which version to try">
        {data.versions.map((v) => <button key={v.id} aria-pressed={v.id === current.id} onClick={() => go("try", { version: v.id })}>{v.id === "main" ? "Your project now" : "With the changes waiting for you"}</button>)}
      </div>}
      {problem}
      {!current.viewable && !p ? (
        <section className="pr-panel pr-none"><h2>There is nothing to look at here</h2>
          <p>This project has no web page, and no command that starts it. It is probably code for other programs to use, so there is nothing to show on a screen.</p>
          <p>You can still see everything your team does to it.</p>
          <div className="buttons"><button onClick={() => go("changes")}>See what changed</button><button onClick={() => go("files")}>Look through the files</button></div></section>
      ) : !p ? (
        <section className="pr-panel pr-none"><h2>{unapproved ? "Try the changes before you approve them" : "Try your project"}</h2>
          <p>{unapproved ? "This opens a copy with your team's finished work in it. Your project stays as it is." : "This opens a separate copy of your project, so nothing you do here changes it."}{data.startCommand ? " The program runs sealed off from the internet and your own files." : ""}</p>
          <div className="buttons">{start("Start it")}</div></section>
      ) : p.state === "running" ? <Running key={p.url} p={p} name={s.floor.name} unapproved={unapproved} busy={busy} restart={start("Start the new version")} stop={() => send("stop")} />
      : (
        <section className="pr-panel pr-none" role="status"><h2>{p.state === "starting" ? "Getting it ready" : p.state === "finished" ? "Finished" : "It is not running"}</h2>
          <p>{p.message}</p>
          {p.output && p.state !== "starting" && <Output text={p.output} />}
          <div className="buttons">{p.state === "starting" ? <button disabled={busy} onClick={() => send("stop")}>Cancel</button> : <>{start(p.state === "finished" ? "Run it again" : "Try again")}<button disabled={busy} onClick={() => send("stop")}>Close</button></>}</div></section>
      )}
      <HowToRun floor={s.floor.id} info={data} open={!current.viewable} reload={load} />
    </div>
  );
}

function Running({ p, name, unapproved, busy, restart, stop }: { p: PreviewInfo; name: string; unapproved: boolean; busy: boolean; restart: ReactNode; stop: () => void }) {
  const [round, setRound] = useState(0);
  return (
    <section className="pr-panel pr-running" aria-label="Your project, running">
      <header>
        <p><strong>{unapproved ? "With the changes waiting for you" : "Your project now"}</strong> <code>{p.url}</code></p>
        <div className="buttons"><a className="pr-button" href={p.url} target="_blank" rel="noopener noreferrer">Open in a new tab</a><button onClick={() => setRound(round + 1)}>Reload</button><button disabled={busy} onClick={stop}>Stop</button></div>
      </header>
      {p.outdated && <div className="pr-notice pr-sure"><p>The project, or the way it starts, has changed since this copy was started.</p>{restart}</div>}
      {/* A different address from the app's own, so this page cannot read or steer the app. */}
      <iframe key={round} src={p.url} title={`${name}, running`} referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads" />
      <p className="pr-soft">If the page stays empty, open it in a new tab. Some projects do not allow being shown inside another page.</p>
      {p.output && <details><summary>What the project printed</summary><Output text={p.output} /></details>}
    </section>
  );
}

function Output({ text }: { text: string }) {
  const ref = useRef<HTMLPreElement>(null);
  // The end is where the reason usually is.
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [text]);
  return <pre ref={ref} tabIndex={0} aria-label="What the project printed">{text}</pre>;
}

function HowToRun({ floor, info, open, reload }: { floor: number; info: Info; open: boolean; reload: () => Promise<void> }) {
  const [text, setText] = useState(info.startCommand);
  const [saved, setSaved] = useState(false);
  const { busy, run, problem } = useAction();
  const save = (e: FormEvent) => { e.preventDefault(); void run(async () => { await post("floor/settings", { startCommand: text }, floor); setSaved(true); await reload(); }); };
  return (
    <details className="pr-panel pr-how" open={open || undefined}>
      <summary>How do you run this project?</summary>
      <form onSubmit={save}>
        <label>Start command<input value={text} onChange={(e) => { setText(e.target.value); setSaved(false); }} placeholder={info.suggestion || "npm start"} spellCheck={false} autoComplete="off" />
          <small>Leave this empty to show the files as a plain web page. If the project needs a command, it must listen on the port given in <code>$PORT</code>. It runs without internet.</small></label>
        {info.suggestion && text !== info.suggestion && <p>This project looks like it starts with <code>{info.suggestion}</code>. <button type="button" className="pr-link" onClick={() => { setText(info.suggestion); setSaved(false); }}>Use that</button></p>}
        {problem}
        <div className="buttons"><button className="main" disabled={busy || text.trim() === info.startCommand}>{busy ? "Saving…" : "Save"}</button>{saved && <span role="status">Saved</span>}</div>
      </form>
    </details>
  );
}
