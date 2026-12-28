import { useEffect, useMemo, useState } from "react";
import type { Comparison, FileList, FileView, Overview } from "../../../server/project/types.ts";
import { get, type OpenState } from "../api.ts";
import { Emblem } from "../game/Art.tsx";
import { at } from "../place.ts";
import { useFresh } from "./data.ts";
import { Markdown } from "./Markdown.tsx";
import type { Go } from "./ProjectRoom.tsx";
import { ago } from "./words.ts";

/** Kinds of floors that make something to read, and where they keep it. */
export const TEXTS: Partial<Record<string, { folder: string; name: string; read: string; approve: string; none: string }>> = {
  research: { folder: "reports/", name: "Reports", read: "Read the report", approve: "Approve the report", none: "Ask a question on the Floor tab. The answer becomes a report here, with a source for every claim." },
  writing: { folder: "texts/", name: "Texts", read: "Read the text", approve: "Approve the text", none: "Give the team a first goal on the Floor tab. What they write appears here." },
};

/** What this floor wrote, set like a page in a book. Work that waits for approval can be read as well. */
export function Read({ s, data, path, go }: { s: OpenState; data: Overview; path: string | null; go: Go }) {
  const { folder, name, none } = TEXTS[s.floor.kind]!, { data: all, error } = useFresh<FileList>("project/files", s.floor.id, s);
  const mine = (p: string) => p.startsWith(folder) && /\.md$/i.test(p) && !/readme\.md$/i.test(p);
  if (!all) return error ? <p className="error" role="alert">{error}</p> : <p className="empty">Looking for the {name.toLowerCase()}…</p>;
  const fresh = new Set(data.waiting?.files.filter((f) => mine(f.path) && f.change !== "removed").map((f) => f.path)), when = new Map(all.recent.map((m) => [m.path, m.at]));
  const list = [...fresh, ...all.files.map((f) => f.path).filter((p) => mine(p) && !fresh.has(p)).sort((a, b) => (s.floor.kind === "research" ? (when.get(b) ?? 0) - (when.get(a) ?? 0) : 0) || a.localeCompare(b))];
  const now = path && list.includes(path) ? path : list[0];
  if (!now) return <section className="pr-panel pr-none"><h2>Nothing to read yet</h2><p>{none}</p><div className="buttons"><a className="pr-button" href={at(s.floor.id).home}>Go to the Floor tab</a></div></section>;
  return (
    <div className="pr-browse">
      <nav className="pr-panel pr-reports" aria-label={name}><h3>{name}</h3><ul>{list.map((p) => <li key={p}><button aria-current={p === now ? "true" : undefined} onClick={() => go("read", { file: p })}>
        <Emblem id={s.floor.kind} /><span>{title(p.slice(folder.length))}<small>{fresh.has(p) ? "Waiting for your approval" : when.get(p) ? `Added ${ago(when.get(p)!)}` : ""}</small></span></button></li>)}</ul></nav>
      <Page key={`${now}${fresh.has(now)}`} floor={s.floor.id} path={now} waiting={fresh.has(now)} beat={fresh.has(now) ? data.waiting!.commit : all.commit} />
    </div>
  );
}
const title = (file: string) => { const t = file.replace(/\.md$/i, "").replace(/^\d+[-_ ]/, "").replace(/[-_]+/g, " "); return t[0]!.toUpperCase() + t.slice(1); };

function Page({ floor, path, waiting, beat }: { floor: number; path: string; waiting: boolean; beat: string }) {
  const [text, setText] = useState<string | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let here = true;
    const got = waiting ? get<Comparison>(`project/change?${new URLSearchParams({ id: "waiting", file: path })}`, floor).then((c) => (c.kind === "text" ? c.lines.filter((l) => l[0] !== "-").map((l) => l.slice(1)).join("\n") : c.kind === "none" ? Promise.reject(new Error(c.why)) : ""))
      : get<FileView>(`project/file?${new URLSearchParams({ path })}`, floor).then((f) => (f.kind === "text" ? f.text : Promise.reject(new Error(f.kind === "none" ? f.why : "This is a picture."))));
    got.then((t) => { if (here) { setText(t); setError(""); } }, (e: Error) => { if (here) setError(e.message); });
    return () => { here = false; };
  }, [path, waiting, beat]);
  return (
    <article className="pr-paper" aria-label={title(path.split("/").at(-1)!)}>
      {waiting && <p className="pr-stamp"><span>Not approved yet.</span> <a href={at(floor).home}>Approve it on the Floor tab</a></p>}
      {error ? <p className="error" role="alert">{error}</p> : text === null ? <p>Opening it…</p> : <Report text={text} />}
      <p className="pr-soft">{path}</p>
    </article>
  );
}

interface Source { n: string; title: string; url: string; more: string }
/** Takes the numbered list of sources out of a report, so that every number can lead to its source. */
export function readSources(text: string): { body: string; sources: Source[]; rest: string } {
  const heading = /^#{1,3}\s*sources\s*$/im.exec(text);
  if (!heading) return { body: text, sources: [], rest: "" };
  const after = text.slice(heading.index + heading[0].length), next = after.search(/^#{1,3}\s/m), list = next < 0 ? after : after.slice(0, next), other: string[] = [];
  const sources = list.split("\n").flatMap((line): Source[] => {
    const m = /^\s*(?:[-*]\s*)?\[(\d+)\][:.]?\s+(.*)$/.exec(line), link = m && /https?:\/\/[^\s<>)\]]+/i.exec(m[2]!), url = link?.[0].replace(/[.,;:]+$/, "");
    if (!m || !url) { other.push(line); return []; }
    const clean = (t: string) => t.replace(/[[\]()<>]/g, "").replace(/^[\s,.;:]+|[\s,;:]+$/g, "");
    return [{ n: m[1]!, title: clean(m[2]!.slice(0, link!.index)) || url, url, more: clean(m[2]!.slice(link!.index + url.length)) }];
  });
  return { body: text.slice(0, heading.index), sources, rest: `${other.join("\n")}\n${next < 0 ? "" : after.slice(next)}`.trim() };
}
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

function Report({ text }: { text: string }) {
  const { body, sources, rest } = useMemo(() => readSources(text), [text]), by = new Map(sources.map((x) => [x.n, x]));
  const cite = (n: string) => { const x = by.get(n); return x ? <a className="pr-cite" href={x.url} target="_blank" rel="noopener noreferrer" title={`${x.title}, ${host(x.url)}`} aria-label={`Source ${n}: ${x.title}`}>{n}</a> : `[${n}]`; };
  return (
    <>
      <Markdown text={body} cite={sources.length ? cite : undefined} />
      {sources.length > 0 && <section className="pr-sources" aria-label="Sources"><h3>Sources</h3>
        <ol>{sources.map((x) => <li key={x.n}><b>{x.n}</b><div><a href={x.url} target="_blank" rel="noopener noreferrer">{x.title}</a><small>{host(x.url)}{x.more && `, ${x.more}`}</small></div></li>)}</ol></section>}
      {rest && <Markdown text={rest} cite={cite} />}
    </>
  );
}
