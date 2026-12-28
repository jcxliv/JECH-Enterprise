import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { get, post, type OpenState, type PublishState } from "../api.ts";
import { Emblem, Icon } from "../game/Art.tsx";
import { sentence, useAction } from "../ui/useAction.tsx";
import { ago, count } from "./words.ts";

/** Shows exactly what would go to GitHub, and sends nothing before the owner says so. */
export function Publish({ s, close }: { s: OpenState; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), { id, main_branch: main } = s.floor, [p, setP] = useState<PublishState | null>(null), [sent, setSent] = useState<{ web: string; sent: number } | null>(null), look = useAction();
  const load = useCallback(() => look.run(async () => { setP(null); setP(await get<PublishState>("publish", id)); }), [id]);
  useEffect(() => { ref.current?.showModal(); void load(); }, [load]);
  return (
    <dialog ref={ref} className="pub" onClose={close} aria-labelledby="pub-title">
      <header><h2 id="pub-title"><Emblem id="plane" /> Publish to GitHub</h2><button onClick={() => ref.current?.close()}>Close</button></header>
      <div className="pub-body">
        {sent ? <section className="pub-done" role="status"><Emblem id="plane" zoom={5} /><h3>{count(sent.sent, "change")} sent</h3>{sent.web ? <><p>Your project is on GitHub now.</p><a className="button main" href={sent.web} target="_blank" rel="noopener noreferrer">Open it on GitHub</a><code>{sent.web}</code></> : <p>Everything arrived.</p>}</section>
          : !p ? look.problem ? <>{look.problem}<div className="buttons"><button onClick={load}>Try again</button></div></> : <p className="empty" role="status">Checking what would be sent, and whether it is safe to share. This takes a few seconds…</p>
          : <Ready key={p.sha + p.seen} p={p} floor={id} main={main} again={load} done={setSent} />}
      </div>
    </dialog>
  );
}

function Ready({ p, floor, main, again, done }: { p: PublishState; floor: number; main: string; again: () => Promise<unknown>; done: (r: { web: string; sent: number }) => void }) {
  const [accepted, setAccepted] = useState(false), [name, setName] = useState(p.suggestedName), [visibility, setVisibility] = useState<"private" | "public">("private"), [about, setAbout] = useState(""), send = useAction(), newer = useAction();
  const github = !p.remote || /^https:\/\/github\.com\//i.test(p.remote.address), signedOut = github && !p.account, place = p.remote?.web ? "GitHub" : "the other side";
  if (p.problem) return <><p className="tm-hint"><b>Nothing was sent.</b> {p.problem}</p>{signedOut && <SignIn />}<div className="buttons"><button className="main" onClick={again}>Try again</button></div></>;
  if (p.behind > 0) return <section className="pub-part">
    <p className="tm-hint"><b>{place === "GitHub" ? "GitHub" : "The other side"} has {count(p.behind, "newer change")} that this computer does not have.</b> Maybe you or someone else worked on it elsewhere. Get {p.behind === 1 ? "it" : "them"} first, so nothing is overwritten.</p>
    {p.total === 0 ? <>{newer.problem}<div className="buttons"><button className="main" disabled={newer.busy} onClick={() => newer.run(async () => { await post("publish/newer", {}, floor); await again(); })}>{newer.busy ? "Getting it…" : "Get the newer version"}</button></div></>
      : <><p>There are {count(p.total, "change")} here too, so the two have to be combined. Run this in a terminal, then check again:</p><Command text={`git -C "${p.path}" pull --no-rebase`} /><div className="buttons"><button onClick={again}>Check again</button></div></>}
  </section>;
  if (!p.total) return <section className="pub-part"><p className="pub-ok"><Icon kind="done" color="#7fe0a8" /> Everything is published already. {place === "GitHub" ? "GitHub" : "The other side"} has the newest version.</p>{p.remote?.web && <p><a href={p.remote.web} target="_blank" rel="noopener noreferrer">{p.remote.web}</a></p>}</section>;
  const risky = p.findings.some((f) => f.level === "stop");
  const go = () => send.run(async () => done(await post("publish", { sha: p.sha, seen: p.seen, accepted, ...(p.remote ? {} : { create: { name, visibility, about } }) }, floor)));
  return (
    <>
      <p>This sends the {main} version of your project. Nothing leaves this computer before you press the button, and work you have not approved is never sent.</p>
      {p.findings.length > 0 ? <section className={`pub-part pub-warn${risky ? " is-stop" : ""}`} aria-label="Warnings">
        <h3>{risky ? "Stop: this looks secret" : "Look at this first"}</h3>
        <ul>{[...p.findings].sort((a, b) => Number(b.level === "stop") - Number(a.level === "stop")).map((f) => <li key={f.id} className={`is-${f.level}`}><Icon kind="waiting" color={f.level === "stop" ? "#ff9d88" : "#ffcb5c"} /><span><b>{f.what}</b> in <code>{f.where}</code>{f.sample && <> <samp>{f.sample}</samp></>}</span></li>)}</ul>
        {risky && <p>If it is real, do not publish yet. Give the team the goal to take it out of the project, and change the password or key where you use it: old versions keep it, so taking it out is not enough.</p>}
        <label className="pick"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} /><span>I looked at {p.findings.length === 1 ? "it" : `all ${p.findings.length}`}, and it is fine to publish</span></label>
      </section> : <p className="pub-ok"><Icon kind="done" color="#7fe0a8" /> No passwords, keys or private addresses were found.</p>}
      <section className="pub-part" aria-label="What is sent">
        <h3>What is sent</h3>
        <p>{p.remote ? <><b>{count(p.total, "change")}</b> in {count(p.files, "file")}, to <Where p={p} />.</> : <>The whole project: <b>{count(p.files, "file")}</b>, with {count(p.total, "saved change")}.{p.total > 1 && " Older versions of your files go along."}</>}</p>
        <ul className="pub-changes">{p.commits.slice(0, 5).map((c) => <li key={c.sha}>{c.title} <small>{ago(c.when)}</small></li>)}</ul>
        {p.total > 5 && <details><summary>Show {p.commits.length - 5} more{p.total > p.commits.length && ` of ${p.total}`}</summary><ul className="pub-changes">{p.commits.slice(5).map((c) => <li key={c.sha}>{c.title} <small>{ago(c.when)}</small></li>)}</ul></details>}
      </section>
      {signedOut ? <SignIn again={again} /> : <>
        {!p.remote && <section className="pub-part" aria-label="Where it goes"><h3>Where it goes</h3>
          <label>Name on GitHub<input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} spellCheck={false} autoComplete="off" /><small>github.com/{p.account}/{name || "…"}</small></label>
          <fieldset className="tm-choice pub-who"><legend>Who can see it?</legend>
            <label><input type="radio" name="visibility" checked={visibility === "private"} onChange={() => setVisibility("private")} /><span><b>Only you</b><small>Private. You can invite people later.</small></span></label>
            <label><input type="radio" name="visibility" checked={visibility === "public"} onChange={() => setVisibility("public")} /><span><b>Everyone</b><small>Public. Anyone can find it and copy it.</small></span></label>
          </fieldset>
          <label><span>Short description <em>optional</em></span><input value={about} maxLength={300} onChange={(e) => setAbout(e.target.value)} /></label>
        </section>}
        {send.problem}
        <div className="buttons"><button className="main" disabled={send.busy || (p.findings.length > 0 && !accepted) || (!p.remote && !name.trim())} onClick={go}>{send.busy ? "Sending…" : p.remote ? `Send ${count(p.total, "change")}` : visibility === "public" ? "Publish for everyone" : "Publish privately"}</button></div>
      </>}
    </>
  );
}
const Where = ({ p }: { p: PublishState }) => (p.remote!.web ? <a href={p.remote!.web} target="_blank" rel="noopener noreferrer">{p.remote!.web.replace("https://", "")}</a> : <code>{p.remote!.address}</code>);

function SignIn({ again }: { again?: () => void }) {
  return <section className="pub-part"><h3>Sign in to GitHub first</h3><p>This computer is not signed in. Run this in a terminal and follow its steps. You need it only once.</p><Command text="gh auth login" />{again && <div className="buttons"><button onClick={again}>I signed in, check again</button></div>}</section>;
}
function Command({ text }: { text: string }): ReactNode {
  const [copied, setCopied] = useState(""), copy = () => navigator.clipboard.writeText(text).then(() => setCopied("Copied"), () => setCopied(sentence("select the line and copy it by hand")));
  return <div className="pub-command"><code>{text}</code><button onClick={copy}>{copied || "Copy"}</button></div>;
}
