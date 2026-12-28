import { glyphs } from "../floor/font.ts";

// Turns our own letters into a real font for headings. It is built here, in
// memory, because the app loads nothing from anywhere else.

const PX = 100, u16 = (n: number) => [(n >> 8) & 255, n & 255], u32 = (n: number) => [...u16(n >>> 16), ...u16(n)];
const pad = (b: number[]) => { while (b.length % 4) b.push(0); return b; };

function outline(rows: string[]): number[] {
  const boxes: [x0: number, y0: number, x1: number, y1: number][] = [];
  rows.forEach((row, r) => { for (const m of row.matchAll(/#+/g)) boxes.push([m.index * PX, (6 - r) * PX, (m.index + m[0].length) * PX, (7 - r) * PX + (r && rows[r - 1]!.slice(m.index, m.index + m[0].length).includes("#") ? 6 : 0)]); });
  if (!boxes.length) return [];
  const points = boxes.flatMap(([a, b, c, d]) => [[a, b], [a, d], [c, d], [c, b]]);
  const xs = points.map((p) => p[0]!), ys = points.map((p) => p[1]!);
  const steps = (v: number[]) => v.flatMap((n, i) => u16(n - (i ? v[i - 1]! : 0)));
  return pad([...u16(boxes.length), ...u16(Math.min(...xs)), ...u16(Math.min(...ys)), ...u16(Math.max(...xs)), ...u16(Math.max(...ys)),
    ...boxes.flatMap((_, i) => u16(i * 4 + 3)), ...u16(0), ...points.map(() => 1), ...steps(xs), ...steps(ys)]);
}

function build(): ArrayBuffer {
  const chars = [...glyphs].map(([ch, rows]) => ({ code: ch.codePointAt(0)!, shape: outline(rows), width: (rows[0]!.length + 1) * PX })).sort((a, b) => a.code - b.code);
  const all = [{ code: -1, shape: [] as number[], width: 6 * PX }, { code: 32, shape: [], width: 4 * PX }, ...chars], n = all.length;
  const loca = [0]; for (const g of all) loca.push(loca.at(-1)! + g.shape.length);
  const mapped = all.slice(1).map((g, i) => ({ code: g.code, id: i + 1 })), segs = mapped.length + 1, pow = 2 ** Math.floor(Math.log2(segs));
  const cmap = [...u16(4), ...u16(16 + segs * 8), ...u16(0), ...u16(segs * 2), ...u16(pow * 2), ...u16(Math.log2(pow)), ...u16((segs - pow) * 2),
    ...mapped.flatMap((m) => u16(m.code)), 255, 255, ...u16(0), ...mapped.flatMap((m) => u16(m.code)), 255, 255, ...mapped.flatMap((m) => u16(m.id - m.code)), ...u16(1), ...Array(segs).fill(0).flatMap(() => u16(0))];
  const names = [[1, "Jech Pixel"], [2, "Regular"], [4, "Jech Pixel"], [6, "JechPixel"]] as const, text = names.flatMap(([, s]) => [...s].flatMap((c) => u16(c.charCodeAt(0))));
  let at = 0;
  const records = names.flatMap(([id, s]) => { const r = [...u16(3), ...u16(1), ...u16(0x409), ...u16(id), ...u16(s.length * 2), ...u16(at)]; at += s.length * 2; return r; });
  const zeros = (k: number) => Array<number>(k).fill(0), up = 8 * PX, down = 3 * PX;
  const tables: Record<string, number[]> = {
    "OS/2": [...u16(3), ...u16(5 * PX), ...u16(400), ...u16(5), ...u16(0), ...zeros(20), ...u16(0), ...zeros(10), ...zeros(16), 74, 69, 67, 72, ...u16(64), ...u16(32), ...u16(0xffff), ...u16(up), ...u16(-down), ...u16(0), ...u16(up), ...u16(down), ...zeros(8), ...u16(5 * PX), ...u16(7 * PX), ...u16(0), ...u16(32), ...u16(1)],
    cmap: [...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12), ...cmap],
    glyf: all.flatMap((g) => g.shape),
    head: [...u32(0x10000), ...u32(0x10000), ...u32(0), ...u32(0x5f0f3cf5), ...u16(3), ...u16(10 * PX), ...zeros(16), ...u16(0), ...u16(-down), ...u16(6 * PX), ...u16(up), ...u16(0), ...u16(8), ...u16(2), ...u16(1), ...u16(0)],
    hhea: [...u32(0x10000), ...u16(up), ...u16(-down), ...u16(0), ...u16(6 * PX), ...zeros(4), ...u16(6 * PX), ...u16(1), ...zeros(14), ...u16(n)],
    hmtx: all.flatMap((g) => [...u16(g.width), ...u16(0)]),
    loca: loca.flatMap(u32),
    maxp: [...u32(0x10000), ...u16(n), ...u16(160), ...u16(40), ...u16(0), ...u16(0), ...u16(1), ...zeros(18)],
    name: [...u16(0), ...u16(names.length), ...u16(6 + names.length * 12), ...records, ...text],
    post: [...u32(0x30000), ...zeros(28)],
  };
  const tags = Object.keys(tables), k = tags.length, p2 = 2 ** Math.floor(Math.log2(k));
  let offset = 12 + k * 16;
  const directory: number[] = [], body: number[] = [];
  for (const tag of tags) {
    const t = tables[tag]!, size = t.length;
    pad(t);
    let sum = 0; for (let i = 0; i < t.length; i += 4) sum = (sum + ((t[i]! << 24) | (t[i + 1]! << 16) | (t[i + 2]! << 8) | t[i + 3]!)) >>> 0;
    directory.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(sum), ...u32(offset), ...u32(size));
    for (const b of t) body.push(b);
    offset += t.length;
  }
  return new Uint8Array([...u32(0x10000), ...u16(k), ...u16(p2 * 16), ...u16(Math.log2(p2)), ...u16((k - p2) * 16), ...directory, ...body]).buffer;
}
// Headings fall back to the system font if a browser refuses this one.
try { document.fonts.add(new FontFace("Jech Pixel", build())); } catch (err) { console.warn("The pixel font could not be made", err); }
