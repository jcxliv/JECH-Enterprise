import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { get, type FolderList, type Look } from "../api.ts";
import { Emblem } from "../game/Art.tsx";
import { count } from "../project/words.ts";
import { sentence } from "../ui/useAction.tsx";

const said = (err: unknown) => sentence(err instanceof Error ? err.message : String(err));
const query = (path: string) => new URLSearchParams({ path });

/** What the server finds in a folder. Asked again for every new path. */
export function useLook(path: string): { look: Look | null; error: string } {
  const [got, setGot] = useState<{ path: string; look: Look | null; error: string }>({ path: "", look: null, error: "" });
  useEffect(() => {
    let here = true;
    if (path) get<Look>(`folders/look?${query(path)}`).then((look) => { if (here) setGot({ path, look, error: "" }); }, (err) => { if (here) setGot({ path, look: null, error: said(err) }); });
    return () => { here = false; };
  }, [path]);
  return got.path === path ? got : { look: null, error: "" };
}

/** Goes through the folders of this computer by clicking. A path can be pasted as well. */
export function Folders({ start = "", verb, use, close }: { start?: string; /** What choosing a folder does, for its button. */ verb: string; use: (path: string, shown: string) => void; close?: () => void }) {
  const [path, setPath] = useState(start), [list, setList] = useState<FolderList | null>(null), [error, setError] = useState(""), [typed, setTyped] = useState(""), place = useRef<HTMLElement>(null), moved = useRef(false);
  useEffect(() => {
    let here = true;
    get<FolderList>(`folders?${query(path)}`).then((l) => { if (here) { setList(l); setError(""); } }, (err) => { if (here) setError(said(err)); });
    return () => { here = false; };
  }, [path]);
  // The button that was pressed is gone, so the keyboard goes on from the new place.
  useEffect(() => { if (moved.current) place.current?.focus({ preventScroll: true }); moved.current = false; }, [list]);
  const to = (p: string) => { moved.current = true; setPath(p); };
  const paste = () => { if (typed.trim()) use(typed.trim(), typed.trim()); };
  const enter = (e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); paste(); } };
  return (
    <div className="op-folders" role="group" aria-label="Choose a folder">
      {error && <p className="error" role="alert">{error}.</p>}
      {!list ? !error && <p className="empty">Looking at your folders…</p> : <>
        <div className="op-places"><span>Go to</span>{list.places.map((p) => <button type="button" key={p.path} aria-current={list.path === p.path ? "true" : undefined} onClick={() => to(p.path)}>{p.name}</button>)}</div>
        <div className="op-here"><button type="button" disabled={!list.parent} onClick={() => to(list.parent!)}>Up</button><code ref={place} tabIndex={-1}>{list.shown}</code><button type="button" className="main" onClick={() => use(list.path, list.shown)}>{verb}</button></div>
        <ul className="op-list">
          {list.entries.map((f) => <li key={f.path}>
            <button type="button" className="into" onClick={() => to(f.path)} title={`Look inside ${f.shown}`}><Emblem id={f.git ? "project" : "folder"} /><span>{f.name}{f.git && <small>Project with saved versions</small>}</span></button>
            <button type="button" aria-label={`${verb}: ${f.name}`} onClick={() => use(f.path, f.shown)}>Choose</button>
          </li>)}
          {!list.entries.length && <li className="empty">There are no folders in here.</li>}
        </ul>
        {list.more > 0 && <p className="empty">And {count(list.more, "more folder")}. Paste the path below to choose one of those.</p>}
      </>}
      <div className="op-paste"><label>Or paste its path<input value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={enter} placeholder="C:\Users\Ann\Documents\my-app" spellCheck={false} autoComplete="off" /></label><button type="button" disabled={!typed.trim()} onClick={paste}>Use this path</button></div>
      {close && <button type="button" className="quiet" onClick={close}>Keep it as it was</button>}
    </div>
  );
}

/** The same letters the server makes a folder name from, to show where a project will go. */
export function folderName(name: string): string {
  const slug = name.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(slug) ? "" : slug;
}
const inside = (parent: string, name: string) => { const mark = /^[A-Z]:/.test(parent) ? "\\" : "/"; return `${parent.replace(/[\\/]$/, "")}${mark}${name}`; };

export interface Parent { path: string; shown: string }
/** Where a new project's folder goes, spelled out while the owner types its name. */
export function NewPlace({ name, usual, parent, set }: { name: string; /** The usual place, as the owner knows it. */ usual: string; parent: Parent | null; set: (parent: Parent | null) => void }) {
  const [open, setOpen] = useState(false), slug = folderName(name), where = parent?.shown ?? usual;
  return (
    <div className="op-place">
      <p><Emblem id="folder" /><span>{name.trim() && !slug ? <>Give it a name with a few ordinary letters, so its folder can have a name too.</> : <>This makes a new folder:<code>{inside(where, slug || "…")}</code></>}</span>
        {!open && <button type="button" className="quiet" onClick={() => setOpen(true)}>Choose another place</button>}</p>
      {open && <Folders start={parent?.path} verb="Put it here" close={() => setOpen(false)} use={(path, shown) => { set({ path, shown }); setOpen(false); }} />}
    </div>
  );
}
