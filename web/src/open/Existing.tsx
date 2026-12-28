import { useState, type ReactNode } from "react";
import type { Look } from "../api.ts";
import { kindOf } from "../building/kind.tsx";
import { Emblem } from "../game/Art.tsx";
import { at } from "../place.ts";
import { count, names } from "../project/words.ts";
import { CheckField, KindField, type Check } from "./fields.tsx";
import { Folders, useLook } from "./Folders.tsx";

/** What the owner chose about a folder they have. What is missing follows what was found in it. */
export interface Found { path?: string; kind?: string; note?: string; initGit?: boolean; check?: Check; testCommand?: string; setupCommand?: string; startCommand?: string }
/** The owner's choices, with the best guesses filled in. */
export function settled(f: Found, look: Look | null) {
  const kind = f.kind ?? look?.kind ?? "", testCommand = f.testCommand ?? look?.testCommand ?? "";
  return { kind, note: f.note ?? "", initGit: !!f.initGit, testCommand, setupCommand: f.setupCommand ?? look?.setupCommand ?? "", startCommand: f.startCommand ?? look?.startCommand ?? "",
    check: f.check ?? (look?.testCommand ? "command" : kind && kindOf(kind).checks === "review" ? "none" : "setup") satisfies Check };
}
/** Whether everything the server needs to know is there. */
export const complete = (f: Found, look: Look | null) => { const x = settled(f, look); return !!look?.exists && !look.floors.some((o) => o.open) && !!x.kind && (look.git === "ready" || x.initGit) && (x.check !== "command" || kindOf(x.kind).checks === "sources" || !!x.testCommand.trim()); };

/** Choosing a folder, and everything worth knowing about the one that was chosen. */
export function ExistingFields({ f, set, id, department, children }: { f: Found; set: (change: Found) => void; id: string; /** Offer another team for a project that is open already. */ department?: (of: number) => void; children?: (look: Look) => ReactNode }) {
  const { look, error } = useLook(f.path ?? ""), [again, setAgain] = useState(false), x = settled(f, look);
  // Another folder needs its own answers.
  const use = (path: string) => { set({ path, kind: undefined, note: undefined, initGit: undefined, check: undefined, testCommand: undefined, setupCommand: undefined, startCommand: undefined }); setAgain(false); };
  if (!f.path || again) return <Folders start={again ? look?.path : undefined} verb="Use this folder" use={use} close={again ? () => setAgain(false) : undefined} />;
  const other = <button type="button" className="quiet" onClick={() => setAgain(true)}>Choose another folder</button>;
  if (error) return <><p className="error" role="alert">{error}.</p>{other}</>;
  if (!look) return <p className="empty" role="status">Looking at the folder…</p>;
  const open = look.floors.find((o) => o.open), closed = look.floors.find((o) => !o.open);
  return (
    <>
      <div className="op-place"><p><Emblem id={look.git === "ready" ? "project" : "folder"} /><span>Your folder:<code>{look.shown}</code></span>{other}</p></div>
      {!look.exists ? <p className="error" role="alert">There is no folder at {look.shown}. Check the spelling, or choose it from the list.</p>
        : open ? <div className="tm-hint"><p><b>This project is open already, on {open.name}.</b> You can give that floor more work, or add a second team to the same project.</p>
          <div className="buttons"><a className="button main" href={at(open.id).home}>Go to {open.name}</a>{department && <button type="button" onClick={() => department(open.id)}>Add a department</button>}</div></div>
        : <>
          {closed && <p className="op-fact"><b>Welcome back.</b> {closed.name} worked here before. Its history, level and people's notes come back with it.</p>}
          {look.git !== "ready" && <Agree look={look} on={x.initGit} set={(initGit) => set({ initGit })} />}
          <KindField group="project" kind={x.kind} note={x.note} set={set} label="What is it?" />
          <CheckField name={`${id}-check`} kind={x.kind} check={x.check} command={x.testCommand} found={look.testCommand} set={set} />
          {children?.(look)}
        </>}
    </>
  );
}

/** Asks before the app starts to keep versions of a folder that has none. */
function Agree({ look, on, set }: { look: Look; on: boolean; set: (on: boolean) => void }) {
  const { first } = look;
  return (
    <section className="op-agree" aria-label="Saved versions">
      <h4>This folder has no saved versions yet</h4>
      <p>Your team works on copies, and saves each finished step so that you can see what changed and go back. For that, the app has to keep a history of this folder. It lives in a hidden folder called <code>.git</code> inside it. Your files stay where they are.</p>
      {first && <ul>
        <li>{look.empty ? "The folder is empty, so the history starts empty too." : <><b>Saved first:</b> {first.files > 5000 ? "more than 5,000 files" : count(first.files, "file")}, {first.megabytes < 0.1 ? "less than 0.1" : first.megabytes} MB.</>}</li>
        <li><b>Left out:</b> {first.left.length ? <>{names(first.left)}. These hold passwords, or can be downloaded again.</> : "passwords, keys and downloaded packages, if there ever are any."}</li>
      </ul>}
      <label className="pick"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span>Yes, keep a history of this folder</span></label>
    </section>
  );
}

/** The two commands that are only asked for when someone wants to change them. */
export function Commands({ f, look, set }: { f: Found; look: Look; set: (change: Found) => void }) {
  const x = settled(f, look), found = (now: string, was: string) => !!was && now === was && <i>Found for you</i>;
  return <>
    <label><span>Setup command <em>optional</em> {found(x.setupCommand, look.setupCommand)}</span><input className="mono" value={x.setupCommand} onChange={(e) => set({ setupCommand: e.target.value })} placeholder="npm ci" spellCheck={false} autoComplete="off" /><small>Gets what the project needs. It runs once in each new work folder, with internet.</small></label>
    <label><span>Start command <em>optional</em> {found(x.startCommand, look.startCommand)}</span><input className="mono" value={x.startCommand} onChange={(e) => set({ startCommand: e.target.value })} placeholder="npm start" spellCheck={false} autoComplete="off" /><small>Runs the project when you want to try it. Leave it empty for plain web pages.</small></label>
  </>;
}
