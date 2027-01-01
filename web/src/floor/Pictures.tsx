import { useEffect, useRef, useState, type ReactNode } from "react";
import { Emblem } from "../game/Art.tsx";
import { useWide } from "../project/data.ts";

/** A page as it was and as it is with the finished work. `before` is null when the page is new. */
export interface Seen { page: string; size: "desktop" | "phone"; before: string | null; after: string }
const sizes = { desktop: "Desktop", phone: "Phone" } as const, times = ["before", "after"] as const;
const pageName = (page: string) => (page === "index.html" ? "Front page" : page === "the page" ? "The page" : page);

/** Before and after of every page that changed, small on the card and large on a click. */
export function Pictures({ floor, card, list }: { floor: number; /** A new card has new pictures under the same names, which the browser would not notice. */ card: number; list: Seen[] }) {
  const from = `?floor=${floor}&card=${card}`;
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
        {now[t] ? <button type="button" onClick={() => setBig(t)} aria-label={`Look closer: ${pageName(now.page)}, ${sizes[now.size].toLowerCase()} size, ${t}`}><Shot from={from} s={now} t={t} small /></button> : <p className="empty">This page is new.</p>}</figure>)}</div>
      <small>Choose a picture to see it large.</small>
      {big && <Closer from={from} s={now} first={big} picks={picks} close={() => setBig(null)} />}
    </section>
  );
}

/** The page with things on it, as the reviewer left it. A page is often fine while it is empty. */
export function InUse({ floor, card, who, list }: { floor: number; card: number; who: string; list: { size: Seen["size"]; file: string }[] }) {
  const [gone, setGone] = useState<string[]>([]), here = list.filter((x) => !gone.includes(x.file));
  if (!here.length) return null;
  return (
    <section className="seen" aria-label="In use">
      <h4><Emblem id="camera" /> In use</h4>
      <p>{who} used the page with made-up content. This is how it looked afterwards.</p>
      <div className="seen-used">{here.map(({ size, file }) => { const src = `/api/pictures/${file}?floor=${floor}&card=${card}`; return <figure key={file} className={`is-${size}`}><figcaption>{sizes[size]}</figcaption><a href={src} target="_blank" rel="noreferrer" aria-label={`Open the whole picture: the page in use, ${sizes[size].toLowerCase()} size`}><img src={src} alt={`The page in use, ${sizes[size].toLowerCase()} size`} onError={() => setGone((g) => [...g, file])} /></a></figure>; })}</div>
    </section>
  );
}

function Shot({ from, s, t, small }: { from: string; s: Seen; t: "before" | "after"; /** Only the top of a long page fits. */ small?: boolean }) {
  const [gone, setGone] = useState(false), [more, setMore] = useState(false), name = s[t]!;
  useEffect(() => setGone(false), [name]);
  if (gone) return <span className="empty">This picture is not there any more.</span>;
  return <><img src={`/api/pictures/${name}${from}`} alt={`${pageName(s.page)}, ${sizes[s.size].toLowerCase()} size, ${t}`} onError={() => setGone(true)} onLoad={({ currentTarget: i }) => setMore(!!small && i.naturalHeight / i.naturalWidth > (i.clientHeight / i.clientWidth) * 1.15)} />{more && <span className="more" aria-hidden>More below</span>}</>;
}

/** Both pictures large and whole, starting at the top and scrolling together. A narrow screen shows one at a time in the same place, so differences jump out. */
function Closer({ from, s, first, picks, close }: { from: string; s: Seen; first: "before" | "after"; picks: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), wide = useWide("(min-width: 800px)"), [one, setOne] = useState(first), t = s.before ? one : "after";
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="seen-big" onClose={close} aria-label="Before and after, large">
      <header><h2>{pageName(s.page)}</h2><button onClick={() => ref.current?.close()}>Close</button></header>
      <div className="seen-bar">{picks}{!wide && s.before && <div role="group" aria-label="Which one">{times.map((x) => <button key={x} type="button" aria-pressed={t === x} onClick={() => setOne(x)}>{x === "before" ? "Before" : "After"}</button>)}</div>}{!wide && s.size === "desktop" && <small>Move the picture to see the rest of it.</small>}</div>
      <div className={`seen-view is-${s.size}`} tabIndex={0} role="group" aria-label="Pictures">
        {times.filter((x) => s[x] && (wide || x === t)).map((x) => <figure key={x}>{wide && <figcaption>{x === "before" ? "Before" : "After"}</figcaption>}<Shot from={from} s={s} t={x} /></figure>)}
      </div>
    </dialog>
  );
}
