import { useEffect, useRef, useState } from "react";
import { getDiff } from "../api.ts";

/** Shows a change from any address that returns { diff }. */
export function Diff({ title, path, floor, close }: { title: string; path: string; floor: number; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState<string | null>(null);
  useEffect(() => { ref.current?.showModal(); getDiff(path, floor).then(setText, (e) => setText(String(e.message))); }, [path, floor]);
  const kind = (l: string) => l.startsWith("diff ") ? "file" : l.startsWith("@@") ? "at" : /^(\+\+\+|---|index |new file|deleted file)/.test(l) ? "meta" : l[0] === "+" ? "add" : l[0] === "-" ? "del" : "";
  return (
    <dialog ref={ref} onClose={close}>
      <header><h2>{title}</h2><button onClick={() => ref.current?.close()}>Close</button></header>
      <pre className="diff">{text === null ? "Loading…" : text === "" ? "No committed changes yet." : text.split("\n").slice(0, 5000).map((l, i) => <span key={i} className={kind(l)}>{l + "\n"}</span>)}</pre>
    </dialog>
  );
}
