import { useEffect, useMemo, useState } from "react";
import type { Change, Comparison, FileChange } from "../../../server/project/types.ts";
import { get } from "../api.ts";
import { difference, stack, toBlocks, toRows, type Block, type Line, type Row } from "./compare.ts";
import { useWide } from "./data.ts";
import { changeWord, count, kindOf } from "./words.ts";

/** One changed file, before and after. It loads when opened. */
export function FileCompare({ floor, f, change, start, openFile }: { floor: number; f: FileChange; change: Change; start: boolean; openFile?: () => void }) {
  const [open, setOpen] = useState(start);
  const [data, setData] = useState<Comparison | null>(null);
  const [error, setError] = useState("");
  // Unapproved work can change while it is on screen, so follow its commit.
  useEffect(() => {
    if (!open) return;
    let here = true;
    get<Comparison>(`project/change?${new URLSearchParams({ id: String(change.id), file: f.path })}`, floor).then((d) => { if (here) { setData(d); setError(""); } }, (e: Error) => { if (here) setError(e.message); });
    return () => { here = false; };
  }, [open, change.id, change.commit, f.path]);
  return (
    <section className="pr-file">
      <h4>
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className={`pr-word is-${f.change}`}>{changeWord[f.change]}</span> <span className="pr-name">{f.path}</span> <span className="pr-soft">{kindOf(f.path)}</span>
          {!f.binary && <span className="pr-counts">{[f.added && `${count(f.added, "line")} added`, f.removed && `${count(f.removed, "line")} removed`].filter(Boolean).join(", ")}</span>}
        </button>
      </h4>
      {open && <div className="pr-body">
        {error ? <p className="error" role="alert">{error}</p> : !data ? <p className="pr-note">Loading…</p>
          : data.kind === "none" ? <p className="pr-note">{data.why}</p>
          : data.kind === "image" ? <div className="pr-pictures">{([["Before", data.before], ["After", data.after]] as const).map(([name, src]) => <figure key={name}><figcaption>{name}</figcaption>{src ? <img src={src} alt={`${f.path}, ${name.toLowerCase()}`} /> : <p className="pr-note">{name === "Before" ? "This picture is new." : "This picture was removed."}</p>}</figure>)}</div>
          : <Lines lines={data.lines} label={f.path} />}
        {openFile && <button className="quiet" onClick={openFile}>Open this file as it is now</button>}
      </div>}
    </section>
  );
}

const LIMIT = 500;

function Lines({ lines, label }: { lines: string[]; label: string }) {
  const wide = useWide();
  const rows = useMemo(() => toRows(lines), [lines]);
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  const [all, setAll] = useState(false);
  const blocks = useMemo(() => toBlocks(rows), [rows]);
  useEffect(() => { setShown(new Set()); setAll(false); }, [lines]);
  // A new or removed file has only one side, so there is nothing to put next to it.
  const oneSided = !rows.some((r) => r.left) || !rows.some((r) => r.right), split = wide && !oneSided;
  const parts: { block: Block; index: number }[] = [];
  let left = all ? Infinity : LIMIT;
  blocks.forEach((block, index) => {
    if (left <= 0) return;
    if (block.fold && !shown.has(index)) { parts.push({ block, index }); return; }
    parts.push({ block: { fold: false, rows: block.rows.slice(0, left) }, index });
    left -= block.rows.length;
  });
  const hidden = left < 0 ? rows.length - LIMIT : 0;
  return <>
    <table className={split ? "pr-lines is-split" : "pr-lines"}>
      <caption className="pr-hidden">{label}, {oneSided ? "line by line" : "before and after"}</caption>
      {split ? <colgroup><col className="pr-num" /><col /><col className="pr-num" /><col /></colgroup> : <colgroup><col className="pr-num" /><col /></colgroup>}
      {split && <thead><tr><th scope="col" colSpan={2}>Before</th><th scope="col" colSpan={2}>After</th></tr></thead>}
      {parts.map(({ block, index }) => <tbody key={index}>{block.fold
        ? <tr className="pr-fold"><td colSpan={split ? 4 : 2}><button onClick={() => setShown(new Set([...shown, index]))}>Show {count(block.rows.length, "unchanged line")}</button></td></tr>
        : split ? block.rows.map((r, i) => <SplitRow key={i} r={r} />) : stack(block.rows).map((l, i) => <tr key={i}><Cells l={l} /></tr>)}</tbody>)}
    </table>
    {hidden > 0 && <button onClick={() => setAll(true)}>Show the other {count(hidden, "line")}</button>}
  </>;
}

function SplitRow({ r }: { r: Row }) {
  const paired = r.left && r.right && r.left !== r.right;
  return <tr><Cells l={r.left} before focus={paired ? difference(r.left!.text, r.right!.text) : null} /><Cells l={r.right} focus={paired ? difference(r.right!.text, r.left!.text) : null} /></tr>;
}

// The sign and its spoken name mark a line without relying on colour.
const signs = { add: <span className="pr-sign" role="img" aria-label="Added:">+</span>, del: <span className="pr-sign" role="img" aria-label="Removed:">−</span>, same: <span className="pr-sign" /> };

function Cells({ l, before, focus }: { l: Line | null; before?: boolean; focus?: [number, number] | null }) {
  if (!l) return <><td className="pr-num is-gap" /><td className="is-gap" /></>;
  const text = l.text || " ";
  return <><td className="pr-num">{before ? l.before : l.after ?? l.before}</td><td className={`is-${l.kind}`}>{signs[l.kind]}{focus && focus[1] > focus[0] ? <>{text.slice(0, focus[0])}<mark>{text.slice(...focus)}</mark>{text.slice(focus[1])}</> : text}</td></>;
}
