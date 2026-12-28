// A small painter for pixel art. Everything on the floor is drawn with it, so
// there are no image files to download or license.

export const INK = "#1c1530";
const parse = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const mix = (a: string, b: string, t: number): string => {
  const x = parse(a), y = parse(b);
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, "0")).join("")}`;
};
// Shadows lean purple and highlights lean warm, which is most of the 16-bit look.
export const dark = (c: string, t = 0.3) => mix(c, "#1f1147", t);
export const light = (c: string, t = 0.28) => mix(c, "#fff0c2", t);

export class Pix {
  readonly canvas = document.createElement("canvas");
  readonly c: CanvasRenderingContext2D;
  constructor(w: number, h: number) {
    this.canvas.width = w; this.canvas.height = h;
    this.c = this.canvas.getContext("2d", { willReadFrequently: true })!;
  }
  at(x: number, y: number) { this.c.setTransform(1, 0, 0, 1, x, y); return this; }
  box(x: number, y: number, w: number, h: number, color: string) { this.c.fillStyle = color; this.c.fillRect(x, y, w, h); return this; }
  cut(x: number, y: number, w: number, h: number) { this.c.clearRect(x, y, w, h); return this; }
  /** A box with its corners knocked off. */
  blob(x: number, y: number, w: number, h: number, color: string) { return this.box(x + 1, y, w - 2, h, color).box(x, y + 1, w, h - 2, color); }
  /** A solid piece of furniture seen from above: a lit top and a shaded front. */
  slab(x: number, y: number, w: number, top: number, front: number, color: string) {
    this.box(x, y, w, top, color).box(x, y, w, 1, light(color)).box(x, y + top, w, front, dark(color, 0.32)).box(x, y + top, w, 1, dark(color, 0.14));
    return this.box(x, y + top + front - 1, w, 1, dark(color, 0.5));
  }
  map(x: number, y: number, rows: string[], colors: Record<string, string>) {
    rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const color = colors[row[i]!]; if (color) this.box(x + i, y + j, 1, 1, color); } });
    return this;
  }
  oval(cx: number, cy: number, rx: number, ry: number, color: string) {
    for (let y = -ry; y <= ry; y++) { const w = Math.round(rx * Math.sqrt(1 - (y / (ry + 0.4)) ** 2)); this.box(cx - w, cy + y, w * 2, 1, color); }
    return this;
  }
  /** Soft contact shadow. */
  shadow(cx: number, cy: number, rx: number, ry: number, alpha = 0.22) { return this.oval(cx, cy, rx, ry, `rgba(28,16,60,${alpha})`); }
  /** Trace everything drawn so far with a dark line. */
  outline(color = INK) {
    const { width: w, height: h } = this.canvas, img = this.c.getImageData(0, 0, w, h), a = img.data;
    const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && a[(y * w + x) * 4 + 3]! > 200;
    const edge: [number, number][] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) edge.push([x, y]);
    this.c.save(); this.c.setTransform(1, 0, 0, 1, 0, 0);
    for (const [x, y] of edge) this.box(x, y, 1, 1, color);
    this.c.restore();
    return this;
  }
}
