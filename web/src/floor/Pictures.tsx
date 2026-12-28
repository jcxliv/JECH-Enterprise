import { useEffect, useRef, useState, type ReactNode } from "react";
import { Emblem } from "../game/Art.tsx";
import { useWide } from "../project/data.ts";

/** A page as it was and as it is with the finished work. `before` is null when the page is new. */
export interface Seen { page: string; size: "desktop" | "phone"; before: string | null; after: string }
const sizes = { desktop: "Desktop", phone: "Phone" } as const, times = ["before", "after"] as const;
const pageName = (page: string) => (page === "index.html" ? "Front page" : page === "the page" ? "The page" : page);

/** Before and after of every page that changed, small on the card and large on a click. */
export function Pictures({ floor, list }: { floor: number; list: Seen[] }) {
  const pages = [...new Set(list.map((x) => x.page))], [page, setPage] = useState(pages[0]!), [size, setSize] = useState<Seen["size"]>("desktop"), [big, setBig] = useState<"before" | "after" | null>(null);
  const here = list.filter((x) => x.page === page), now = here.find((x) => x.size === size) ?? here[0] ?? list[0]!;
  const picks = (
    <div className="seen-picks">
      {pages.length > 1 && <label>Page<select value={now.page} onChange={(e) => setPage(e.target.value)}>{pages.map((x) => <option key={x} value={x}>{pageName(x)}</option>)}</select></label>}
      <div role="group" aria-label="Screen size">{(Object.keys(sizes) as Seen["size"][]).filter((x) => here.some((y) => y.size === x)).map((x) => <button key={x} type="button" aria-pressed={now.size === x} onClick={() => setSize(x)}>{sizes[x]}</button>)}</div>
    </div>
  );
  return (
    <section className="seen" aria-label="Before and after">
      <h4><Emblem id="camera" /> {now.before ? "Before and after" : "A new page"}</h4>
      {picks}
      <div className={`seen-pair is-${now.size}`}>{times.map((t) => <figure key={t}><figcaption>{t === "before" ? "Before" : "After"}</figcaption>
        {now[t] ? <button type="button" onClick={() => setBig(t)} aria-label={`Look closer: ${pageName(now.page)}, ${sizes[now.size].toLowerCase()} size, ${t}`}><Shot floor={floor} s={now} t={t} /></button> : <p className="empty">This page is new.</p>}</figure>)}</div>
      <small>Choose a picture to see it large.</small>
      {big && <Closer floor={floor} s={now} first={big} picks={picks} close={() => setBig(null)} />}
    </section>
  );
}

function Shot({ floor, s, t }: { floor: number; s: Seen; t: "before" | "after" }) {
  const [gone, setGone] = useState(false), name = s[t]!;
  useEffect(() => setGone(false), [name]);
  return gone ? <span className="empty">This picture is not there any more.</span> : <img src={`/api/pictures/${name}?floor=${floor}`} alt={`${pageName(s.page)}, ${sizes[s.size].toLowerCase()} size, ${t}`} onError={() => setGone(true)} />;
}

/** Both pictures large. A narrow screen shows one at a time in the same place, so differences jump out. */
function Closer({ floor, s, first, picks, close }: { floor: number; s: Seen; first: "before" | "after"; picks: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), wide = useWide("(min-width: 800px)"), [one, setOne] = useState(first), t = s.before ? one : "after";
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="seen-big" onClose={close} aria-label="Before and after, large">
      <header><h2>{pageName(s.page)}</h2><button onClick={() => ref.current?.close()}>Close</button></header>
      <div className="seen-bar">{picks}{!wide && s.before && <div role="group" aria-label="Which one">{times.map((x) => <button key={x} type="button" aria-pressed={t === x} onClick={() => setOne(x)}>{x === "before" ? "Before" : "After"}</button>)}</div>}</div>
      <div className={`seen-view is-${s.size}`} tabIndex={0} role="group" aria-label="Pictures">
        {times.filter((x) => s[x] && (wide || x === t)).map((x) => <figure key={x}>{wide && <figcaption>{x === "before" ? "Before" : "After"}</figcaption>}<Shot floor={floor} s={s} t={x} /></figure>)}
      </div>
    </dialog>
  );
}
