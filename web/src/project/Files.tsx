import { useEffect, useMemo, useRef, useState } from "react";
import type { FileList, FileView, Mark } from "../../../server/project/types.ts";
import { get, type OpenState } from "../api.ts";
import { useFresh, useWide } from "./data.ts";
import { Markdown } from "./Markdown.tsx";
import type { Go } from "./ProjectRoom.tsx";
import { ago, count, firstLine, kindOf, names, quote } from "./words.ts";

type Now = FileList["now"][number];
interface Folder { name: string; path: string; folders: Map<string, Folder>; files: { name: string; path: string }[]; busy: boolean }

function grow(paths: string[], marked: Set<string>): Folder {
  const root: Folder = { name: "", path: "", folders: new Map(), files: [], busy: false };
  for (const path of paths) {
    const parts = path.split("/"), name = parts.pop()!;
    let at = root;
    for (const part of parts) {
      let next = at.folders.get(part);
      if (!next) at.folders.set(part, (next = { name: part, path: at.path ? `${at.path}/${part}` : part, folders: new Map(), files: [], busy: false }));
      at = next;
      if (marked.has(path)) at.busy = true;
    }
    at.files.push({ name, path });
  }
  return root;
}

export function Files({ s, path, go }: { s: OpenState; path: string | null; go: Go }) {
  const { data, error } = useFresh<FileList>("project/files", s.floor.id, s);
  const view = useRef<HTMLDivElement>(null), wide = useWide();
  const tree = useMemo(() => {
    if (!data) return null;
    const now = new Map(data.now.map((n) => [n.path, n])), recent = new Map(data.recent.map((m) => [m.path, m]));
    const paths = [...new Set([...data.files.map((f) => f.path), ...data.now.map((n) => n.path)])].sort((a, b) => a.localeCompare(b));
    return { root: grow(paths, new Set([...now.keys(), ...recent.keys()])), now, recent, small: paths.length <= 40 };
  }, [data]);
  if (!data || !tree) return error ? <p className="error" role="alert">{error}</p> : <p className="empty">Reading the files…</p>;
  const current = path ?? data.readme;
  const pick = (p: string) => { go("files", { file: p }); if (!wide) view.current?.scrollIntoView({ block: "start" }); };
  const known = new Set(data.files.map((f) => f.path));
  /** Links in a document can open other files of the project. */
  const openFrom = (from: string) => (to: string) => {
    const parts = (to.startsWith("/") ? "" : from).split("/").slice(0, -1);
    for (const p of to.split(/[?#]/)[0]!.split("/")) if (p === "..") parts.pop(); else if (p && p !== ".") parts.push(p);
    const file = parts.join("/");
    return known.has(file) ? () => pick(file) : null;
  };
  const busy = Map.groupBy(data.now, (n) => n.who);
  return (
    <div className="pr-browse">
      {busy.size > 0 && <section className="pr-panel pr-now" aria-label="Being worked on now"><h3>Being worked on now</h3>
        <ul>{[...busy].map(([who, list]) => <li key={who}><span className="pr-badge is-now">{who}</span> {firstLine(list[0]!.task)} <span className="pr-soft">({count(list.length, "file")})</span></li>)}</ul></section>}
      <nav className="pr-panel pr-tree" aria-label="Files">
        <Branch f={tree.root} top tree={tree} current={current} pick={pick} />
        {data.total > data.files.length && <p className="pr-soft">Showing the first {data.files.length.toLocaleString()} of {data.total.toLocaleString()} files.</p>}
      </nav>
      <div ref={view} className="pr-panel pr-view">
        {current ? <Viewer key={current} floor={s.floor.id} path={current} front={current === data.readme} exists={known.has(current)} mark={tree.recent.get(current)} now={tree.now.get(current)} beat={data.commit} go={go} open={openFrom(current)} />
          : <div className="pr-none"><h2>No front page yet</h2><p>A README file is a project's front page. This project does not have one, but your team could write it. Until then, pick a file to look inside.</p></div>}
      </div>
    </div>
  );
}

type Tree = { now: Map<string, Now>; recent: Map<string, Mark>; small: boolean };
function Branch({ f, top, tree, current, pick }: { f: Folder; top?: boolean; tree: Tree; current: string | null; pick: (path: string) => void }) {
  const inside = <ul>
    {[...f.folders.values()].map((x) => <li key={x.path}><Branch f={x} tree={tree} current={current} pick={pick} /></li>)}
    {f.files.map(({ name, path }) => {
      const now = tree.now.get(path), recent = tree.recent.get(path);
      return <li key={path}><button aria-current={current === path ? "true" : undefined} className={now?.isNew ? "is-new" : ""} onClick={() => pick(path)}>
        <span className="pr-name">{name}</span>
        {now ? <span className="pr-badge is-now" title={now.task}>{now.who} {now.isNew ? "is adding this" : "is editing"}</span>
          : recent && <span className="pr-badge" title={recent.goal}>{names(recent.who) || "Your team"}{recent.at ? `, ${ago(recent.at)}` : ""}</span>}
      </button></li>;
    })}
  </ul>;
  return top ? inside : <details open={tree.small || f.busy || current?.startsWith(`${f.path}/`)}><summary>{f.name}</summary>{inside}</details>;
}

function Viewer({ floor, path, front, exists, mark, now, beat, go, open }: { floor: number; path: string; front: boolean; exists: boolean; mark?: Mark; now?: Now; beat: string; go: Go; open: (to: string) => (() => void) | null }) {
  const [file, setFile] = useState<FileView | null>(null);
  const [error, setError] = useState("");
  const [plain, setPlain] = useState(false);
  useEffect(() => {
    if (!exists) return;
    let here = true;
    get<FileView>(`project/file?${new URLSearchParams({ path })}`, floor).then((f) => { if (here) { setFile(f); setError(""); } }, (e: Error) => { if (here) setError(e.message); });
    return () => { here = false; };
  }, [path, exists, beat]);
  const doc = file?.kind === "text" && file.text.length < 60_000 && /\.(md|markdown)$/i.test(path);
  const lines = file?.kind === "text" ? file.text.replace(/\n$/, "").split("\n") : [];
  return <>
    <header>
      <h2>{front ? "Front page" : path.split("/").at(-1)}</h2>
      <span className="pr-soft">{front || path.includes("/") ? path : kindOf(path)}{lines.length > 0 && !doc ? `, ${count(lines.length, "line")}` : ""}</span>
      {doc && <button className="quiet" aria-pressed={plain} onClick={() => setPlain(!plain)}>{plain ? "Show it formatted" : "Show the plain text"}</button>}
    </header>
    {now && <p className="pr-notice">{now.who} is {now.isNew ? "adding" : "editing"} this file now, for {quote(now.task)}. {now.isNew ? "It joins your project when you approve the work." : "This is the version in your project until you approve the work."}</p>}
    {mark && <p className="pr-notice is-quiet">Last changed by {names(mark.who) || "your team"}{mark.at ? ` ${ago(mark.at)}` : ""}, for {quote(mark.goal)}. <button className="pr-link" onClick={() => go("changes", { change: mark.change })}>See that change</button></p>}
    {error ? <p className="error" role="alert">{error}</p> : !exists ? (now ? null : <p className="pr-note">This file is not in the project any more.</p>) : !file ? <p className="pr-note">Loading…</p>
      : file.kind === "none" ? <p className="pr-note">{file.why}</p>
      : file.kind === "image" ? <div className="pr-pictures"><img src={file.url} alt={path} /></div>
      : doc && !plain ? <Markdown text={file.text} open={open} />
      : !file.text ? <p className="pr-note">This file is empty.</p>
      : <pre className="pr-text" tabIndex={0} aria-label={`Contents of ${path}`}><span aria-hidden="true">{lines.map((_, i) => `${i + 1}\n`).join("")}</span><code>{file.text}</code></pre>}
  </>;
}
