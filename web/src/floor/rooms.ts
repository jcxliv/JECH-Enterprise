import type { Ground, Room, RoomId } from "./layout.ts";
import { dark, light, mix, Pix } from "./pix.ts";

// Floors, walls, windows and the sky outside, painted once per change of light.

export type Phase = "dawn" | "day" | "dusk" | "night";
/** The owner's own clock decides what is outside the windows. */
export function phaseOf(hour: number): Phase {
  return hour < 6 ? "night" : hour < 8 ? "dawn" : hour < 17 ? "day" : hour < 20 ? "dusk" : "night";
}
const CAP = "#40305c", CAP_LIGHT = "#5f4a80";
interface Style { wall: string; panel: string; floor: string; kind: "planks" | "carpet" | "tiles" | "arcade" | "marble" }
const styles: Record<RoomId, Style> = {
  manager: { wall: "#8fae8b", panel: "#a9673f", floor: "#a8683f", kind: "planks" },
  meeting: { wall: "#6f9cc0", panel: "#48708f", floor: "#4c8f93", kind: "carpet" },
  review: { wall: "#ad94cc", panel: "#77609c", floor: "#7f68a6", kind: "carpet" },
  archive: { wall: "#c08d5e", panel: "#8a5a3c", floor: "#94603c", kind: "planks" },
  open: { wall: "#efd8ae", panel: "#c08050", floor: "#d6a672", kind: "planks" },
  arcade: { wall: "#7a4fa8", panel: "#e8709a", floor: "#3c2c64", kind: "arcade" },
  power: { wall: "#7683ac", panel: "#525d88", floor: "#5a648c", kind: "tiles" },
  lobby: { wall: "#7f5f94", panel: "#7d4a34", floor: "#e3cfae", kind: "marble" },
};
/** Wallpaper and paneling of the open floor. Each floor has its own, so the owner sees at once which one this is. */
const papers = [{ wall: "#efd8ae", panel: "#c08050" }, { wall: "#b9d3a8", panel: "#6f8f5e" }, { wall: "#a9cbe0", panel: "#5c84a6" }, { wall: "#f0c0a8", panel: "#b06a58" }, { wall: "#cdbbe6", panel: "#8069ab" }, { wall: "#f2d484", panel: "#b98a3c" }, { wall: "#a8d6cb", panel: "#4d9488" }, { wall: "#e6b7c8", panel: "#a86482" }];
export const paperOf = (floor: number) => papers[(((floor - 1) % papers.length) + papers.length) % papers.length]!;

export function sky(p: Pix, x: number, y: number, w: number, h: number, phase: Phase, seed: number) {
  const bands = { day: ["#6db7ea", "#8ccbf0", "#aeddf5", "#cfeef8"], dawn: ["#7f86c9", "#c59ac8", "#f3b6b0", "#ffd9b0"], dusk: ["#5b4a93", "#a65a93", "#e9776f", "#ffb765"], night: ["#141a3d", "#1a2250", "#232c61", "#2e3872"] }[phase];
  bands.forEach((c, i) => p.box(x, y + Math.floor((h * i) / 4), w, Math.ceil(h / 4), c));
  if (phase === "night") { for (let i = 0; i < 6; i++) p.box(x + ((i * 11 + seed * 7) % w), y + ((i * 5 + seed) % Math.floor(h * 0.6)), 1, 1, i % 3 ? "#cfd8ff" : "#fff3c8"); if (seed % 3 === 0) p.oval(x + w - 6, y + 5, 3, 3, "#fff3cf").box(x + w - 9, y + 3, 2, 3, bands[1]!); }
  if (phase === "day" && seed % 2) p.box(x + 3, y + 5, 9, 2, "#ffffff").box(x + 5, y + 4, 5, 1, "#ffffff").box(x + 14, y + 9, 6, 1, "#eefaff");
  if (phase === "dusk" || phase === "dawn") p.oval(x + ((seed * 9) % Math.max(w - 6, 1)) + 3, y + h - 6, 3, 3, "#fff0c0");
  // The city, with windows of its own after dark.
  const near = { day: "#7fa6bd", dawn: "#8d7ba8", dusk: "#6a4a80", night: "#10142f" }[phase];
  for (let i = 0, bx = x; bx < x + w; i++) {
    const bw = 4 + ((i * 3 + seed) % 4), bh = 4 + ((i * 7 + seed * 5) % 8), b = Math.min(bw, x + w - bx);
    p.box(bx, y + h - bh, b, bh, i % 2 ? near : mix(near, bands[3]!, 0.2));
    if (phase === "night" || phase === "dusk") for (let k = 0; k < 3; k++) if ((i + k + seed) % 2) p.box(bx + 1 + (k % 2), y + h - bh + 1 + k * 2, 1, 1, "#ffd98a");
    bx += bw;
  }
}
const WINDOW = { w: 28, h: 20 };
export function windowAt(p: Pix, cx: number, top: number, phase: Phase, seed: number) {
  const { w, h } = WINDOW, x = cx - w / 2, frame = "#f4e6cc";
  p.box(x - 3, top - 3, w + 6, h + 6, dark(frame, 0.45)).box(x - 2, top - 2, w + 4, h + 4, frame).box(x - 2, top + h + 1, w + 4, 1, dark(frame, 0.2));
  sky(p, x, top, w, h, phase, seed);
  p.box(cx - 1, top, 2, h, frame).box(x, top + 9, w, 1, frame);
  if (phase === "day" || phase === "dawn") for (let i = 0; i < 6; i++) p.box(x + 3 + i, top + 7 - i, 2, 1, "rgba(255,255,255,.55)");
  p.box(x - 4, top + h + 2, w + 8, 2, frame).box(x - 4, top + h + 4, w + 8, 1, dark(frame, 0.35));
  // Curtains.
  for (const s of [-1, 1]) { const cx2 = s < 0 ? x - 4 : x + w - 1; p.box(cx2, top - 3, 5, h + 3, "#d8604f").box(cx2 + (s < 0 ? 0 : 4), top - 3, 1, h + 3, "#a8413f").box(cx2 + 2, top - 3, 1, h + 3, "#e9826a"); }
  p.box(x - 5, top - 5, w + 10, 2, "#7d4a34");
}

function floorOf(p: Pix, r: Room) {
  const s = styles[r.id], x = r.x, y = r.y + r.wall, w = r.w, h = r.h - r.wall, c = s.floor;
  p.c.save(); p.c.beginPath(); p.c.rect(x, y, w, h); p.c.clip();
  p.box(x, y, w, h, c);
  if (s.kind === "planks") for (let i = 0, n = 0; i < h; i += 7, n++) {
    for (let j = -((n * 23) % 44); j < w; j += 44) { p.box(x + j, y + i, 43, 6, [c, light(c, 0.07), dark(c, 0.05)][(n * 5 + j * j) % 3]!).box(x + j + 43, y + i, 1, 6, dark(c, 0.17)); if ((n + j) % 4 === 0) p.box(x + j + 12, y + i + 3, 9, 1, dark(c, 0.09)); }
    p.box(x, y + i + 6, w, 1, dark(c, 0.15));
  }
  if (s.kind === "carpet") { for (let j = 0; j < h; j += 4) for (let i = (j / 4) % 2 ? 2 : 0; i < w; i += 4) p.box(x + i, y + j, 1, 1, dark(c, 0.12)); p.box(x + 3, y + 3, w - 6, 1, light(c, 0.2)).box(x + 3, y + h - 4, w - 6, 1, light(c, 0.2)).box(x + 3, y + 3, 1, h - 6, light(c, 0.2)).box(x + w - 4, y + 3, 1, h - 6, light(c, 0.2)); }
  if (s.kind === "tiles") for (let j = 0; j < h; j += 12) for (let i = 0; i < w; i += 12) p.box(x + i, y + j, 11, 11, (i + j) % 24 ? c : light(c, 0.07)).box(x + i, y + j, 11, 1, light(c, 0.16)).box(x + i + 1, y + j + 1, 1, 1, dark(c, 0.3)).box(x + i + 9, y + j + 9, 1, 1, dark(c, 0.3));
  if (s.kind === "marble") for (let j = 0, n = 0; j < h; j += 14, n++) for (let i = 0, m = 0; i < w; i += 14, m++) { const t = (n + m) % 2 ? c : dark(c, 0.13); p.box(x + i, y + j, 14, 14, t).box(x + i, y + j, 14, 1, light(t, 0.25)).box(x + i, y + j, 1, 14, light(t, 0.12)); if ((n * 7 + m * 3) % 5 === 0) p.box(x + i + 4, y + j + 5, 4, 1, light(t, 0.35)).box(x + i + 7, y + j + 6, 3, 1, light(t, 0.3)); }
  if (s.kind === "arcade") for (let i = 0; i < (w * h) / 38; i++) p.box(x + ((i * 37) % w), y + ((i * 53 + i * i) % h), i % 3 ? 2 : 1, i % 4 ? 1 : 2, ["#6fd0c0", "#ff8fa8", "#ffcb5c", "#8f7ae0"][i % 4]!);
  // The wall's own shadow, then the side walls'.
  p.box(x, y, w, 3, "rgba(28,16,60,.28)").box(x, y + 3, w, 2, "rgba(28,16,60,.14)").box(x, y, 2, h, "rgba(28,16,60,.14)");
  p.c.restore();
}
function wallOf(p: Pix, r: Room, doors: number[], paper?: { wall: string; panel: string }) {
  const s = { ...styles[r.id], ...(r.id === "open" ? paper : {}) }, { x, y, w, wall } = r, rail = wall - 10;
  p.c.save(); p.c.beginPath(); p.c.rect(x, y, w, wall); p.c.clip();
  p.box(x, y, w, wall, s.wall);
  if (r.id === "archive" || r.id === "power") { for (let j = 0; j < rail; j += 5) for (let i = (j / 5) % 2 ? 5 : 0; i < w; i += 10) p.box(x + i, y + j, 1, 5, dark(s.wall, 0.12)); for (let j = 4; j < rail; j += 5) p.box(x, y + j, w, 1, dark(s.wall, 0.12)); }
  else for (let i = 3; i < w; i += 8) p.box(x + i, y, 3, rail, light(s.wall, 0.14));
  p.box(x, y, w, 2, dark(s.wall, 0.25)).box(x, y + rail, w, 10, s.panel).box(x, y + rail, w, 2, light(s.panel, 0.25)).box(x, y + rail + 2, w, 1, dark(s.panel, 0.25));
  for (let i = 5; i < w - 6; i += 14) p.box(x + i, y + rail + 4, 10, 3, dark(s.panel, 0.14)).box(x + i, y + rail + 7, 10, 1, light(s.panel, 0.12));
  p.box(x, y + wall - 1, w, 1, dark(s.panel, 0.5));
  for (const d of doors) {
    p.box(d - 13, y + 1, 26, wall - 1, "#6b3f33").box(d - 13, y + 1, 26, 1, "#a8684a").box(d - 13, y + 1, 1, wall - 1, "#a8684a").box(d - 11, y + 2, 22, 1, "#3c2230");
    p.cut(d - 10, y + 3, 20, wall - 3);
  }
  p.c.restore();
}
/** The line of wall that people walk behind, with real gaps for the doors. */
export function wallStrip(layout: Ground, room: Room, paper?: { wall: string; panel: string }): Pix {
  const p = new Pix(layout.w, room.wall + 4).at(0, 4 - room.y);
  const doors = room.id === "open" ? layout.doors.map((d) => d.x) : room.door ? [room.door] : [];
  p.box(room.x - 4, room.y - 4, room.w + 8, 4, CAP).box(room.x - 4, room.y - 4, room.w + 8, 1, CAP_LIGHT);
  wallOf(p, room, doors, paper);
  return p;
}
export function paintRooms(layout: Ground, phase: Phase, open: (reward: string) => boolean): Pix {
  const p = new Pix(layout.w, layout.h);
  p.box(0, 0, layout.w, layout.h, CAP);
  for (const r of layout.rooms) {
    // Inner rooms sit on top of the open floor, so give them their own walls.
    if (r.x > 4 || r.id !== "open") p.box(r.x - 4, r.y - 4, r.w + 8, r.h + 8, CAP).box(r.x - 4, r.y - 4, r.w + 8, 1, CAP_LIGHT);
    floorOf(p, r);
    if (r.id !== "open" && !r.door) wallOf(p, r, []);
    if (r.id === "arcade" && !open("arcade")) p.box(r.x, r.y + r.wall, r.w, r.h - r.wall, "rgba(20,14,40,.45)");
    (r.windows ?? []).forEach((x, i) => windowAt(p, x, r.y + 5, phase, i * 2 + r.x));
  }
  // The floor carries on through each doorway.
  const open_ = layout.rooms.find((r) => r.id === "open");
  const step = (x: number, y: number, h: number) => p.box(x - 10, y, 20, h, "#a8683f").box(x - 10, y, 20, h, "rgba(28,16,60,.2)").box(x - 10, y + h - 3, 20, 1, "#e0b27c");
  if (open_) for (const d of layout.doors) step(d.x, open_.y - 4, open_.wall + 4);
  for (const r of layout.rooms) if (r.door) step(r.door, r.y - 4, r.wall + 4);
  for (const g of layout.rugs) {
    p.box(g.x + 1, g.y + 1, g.w, g.h, "rgba(28,16,60,.2)").box(g.x, g.y, g.w, g.h, g.color).box(g.x + 2, g.y + 2, g.w - 4, g.h - 4, g.trim).box(g.x + 3, g.y + 3, g.w - 6, g.h - 6, g.color);
    for (let i = 0; i < g.h; i += 3) p.box(g.x - 1, g.y + i, 1, 2, g.trim).box(g.x + g.w, g.y + i, 1, 2, g.trim);
    for (let j = 9; j < g.h - 8; j += 10) for (let i = 9; i < g.w - 8; i += 12) p.box(g.x + i, g.y + j - 1, 1, 3, mix(g.color, g.trim, 0.4)).box(g.x + i - 1, g.y + j, 3, 1, mix(g.color, g.trim, 0.4));
  }
  return p;
}

// Light. The floor is multiplied by this picture, so white leaves it alone.
/** Turns a smooth change into a pattern of dots. */
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export interface Lamp { x: number; y: number; r: number }
const tones = { day: { base: "#f3ecf5", lamp: "#ffffff" }, dawn: { base: "#cbb2cc", lamp: "#fff0e2" }, dusk: { base: "#b893b4", lamp: "#ffe9c8" }, night: { base: "#6c69aa", lamp: "#ffeecb" }, paused: { base: "#50507e", lamp: "#b3a6c0" } };
/** The outer wall, as dark as the light makes it. */
export function wallTone(phase: Phase, paused: boolean): string {
  const at = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16), base = tones[paused ? "paused" : phase].base;
  return `#${[1, 3, 5].map((i) => Math.round((at(CAP, i) * at(base, i)) / 255).toString(16).padStart(2, "0")).join("")}`;
}
export function paintLight(p: Pix, layout: Ground, phase: Phase, paused: boolean, desks: Lamp[]): void {
  const { w, h } = layout, glow = new Float32Array(w * h);
  const tone = tones[paused ? "paused" : phase];
  const pool = ({ x, y, r }: Lamp, k = 1) => {
    for (let j = Math.max(0, Math.floor(y - r * 0.8)); j < Math.min(h, y + r * 0.8); j++) for (let i = Math.max(0, Math.floor(x - r)); i < Math.min(w, x + r); i++) {
      const v = (1 - Math.hypot((i - x) / r, (j - y) / (r * 0.8))) * 1.7 * k, n = j * w + i;
      if (v > glow[n]!) glow[n] = Math.min(v, 1);
    }
  };
  if (!paused && phase !== "day") layout.lamps.forEach((l) => pool(l));
  // Sunlight falls in from the windows.
  if (!paused && phase === "day") for (const r of layout.rooms) for (const x of r.windows ?? []) for (let j = 0; j < r.h - r.wall; j++) for (let i = 0; i < WINDOW.w; i++) {
    const at = (r.y + r.wall + j) * w + x - WINDOW.w / 2 + i + Math.floor(j / 3);
    if (x - WINDOW.w / 2 + i + j / 3 < r.x + r.w && i !== 13 && i !== 14) glow[at] = Math.max(glow[at]!, 1 - j / 90);
  }
  desks.forEach((d) => pool(d));
  const img = p.c.createImageData(w, h), rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const steps = [0, 0.25, 0.5, 0.75, 1].map((t) => rgb(mix(tone.base, tone.lamp, t)));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const n = j * w + i, s = steps[Math.min(4, Math.floor(glow[n]! * 4 + BAYER[(j % 4) * 4 + (i % 4)]! / 16))]!;
    img.data[n * 4] = s[0]!; img.data[n * 4 + 1] = s[1]!; img.data[n * 4 + 2] = s[2]!; img.data[n * 4 + 3] = 255;
  }
  p.c.putImageData(img, 0, 0);
}
