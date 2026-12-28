/** Turns a file comparison into rows for the screen. */
export interface Line { kind: "same" | "add" | "del"; text: string; before?: number; after?: number }
/** Side by side: what was there on the left, what is there now on the right. */
export interface Row { left: Line | null; right: Line | null }
export interface Block { fold: boolean; rows: Row[] }

const changed = (r: Row) => r.left !== r.right;

/** Pair up removed and added lines. Unchanged lines are the same on both sides. */
export function toRows(lines: string[]): Row[] {
  const out: Row[] = [];
  let before = 1, after = 1, removed: Line[] = [], added: Line[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) out.push({ left: removed[i] ?? null, right: added[i] ?? null });
    removed = []; added = [];
  };
  for (const line of lines) {
    const text = line.slice(1);
    if (line[0] === "-") { if (added.length) flush(); removed.push({ kind: "del", text, before: before++ }); }
    else if (line[0] === "+") added.push({ kind: "add", text, after: after++ });
    else { flush(); const same: Line = { kind: "same", text, before: before++, after: after++ }; out.push({ left: same, right: same }); }
  }
  flush();
  return out;
}

/** Hide long unchanged parts, keeping a few lines around each change. */
export function toBlocks(rows: Row[], keep = 3, atLeast = 5): Block[] {
  const out: Block[] = [];
  const add = (fold: boolean, part: Row[]) => {
    if (!part.length) return;
    const last = out.at(-1);
    if (!fold && last && !last.fold) last.rows.push(...part); else out.push({ fold, rows: [...part] });
  };
  for (let i = 0; i < rows.length;) {
    let end = i;
    while (end < rows.length && !changed(rows[end]!)) end++;
    if (end > i) {
      const from = i === 0 ? 0 : i + keep, to = end === rows.length ? end : end - keep;
      if (to - from >= atLeast) { add(false, rows.slice(i, from)); add(true, rows.slice(from, to)); add(false, rows.slice(to, end)); }
      else add(false, rows.slice(i, end));
      i = end;
    } else { while (end < rows.length && changed(rows[end]!)) end++; add(false, rows.slice(i, end)); i = end; }
  }
  return out;
}

/** The same rows one above the other: each change shows what went, then what came. */
export function stack(rows: Row[]): Line[] {
  const out: Line[] = [];
  for (let i = 0; i < rows.length;) {
    if (!changed(rows[i]!)) { out.push(rows[i++]!.left!); continue; }
    const start = i;
    while (i < rows.length && changed(rows[i]!)) i++;
    const run = rows.slice(start, i);
    out.push(...run.flatMap((r) => r.left ?? []), ...run.flatMap((r) => r.right ?? []));
  }
  return out;
}

/** The part of a line that differs from its pair, or null when they have too little in common to say. */
export function difference(text: string, other: string): [start: number, end: number] | null {
  const short = Math.min(text.length, other.length);
  let start = 0, tail = 0;
  while (start < short && text[start] === other[start]) start++;
  while (tail < short - start && text[text.length - 1 - tail] === other[other.length - 1 - tail]) tail++;
  const shared = text.slice(0, start).trim().length + text.slice(text.length - tail).trim().length;
  return shared < Math.max(text.trim().length, other.trim().length) * 0.3 ? null : [start, text.length - tail];
}
