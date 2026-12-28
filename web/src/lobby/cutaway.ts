import { everyone } from "../../../server/core/names.ts";
import { bubble, type BubbleKind } from "../floor/bubbles.ts";
import { waitsForTurn } from "../floor/doing.ts";
import { framed, isEmblem } from "../floor/emblems.ts";
import { textWidth, write } from "../floor/font.ts";
import { CELL, drawPerson, type Arms, type Pose } from "../floor/person.ts";
import { dark, light, mix, Pix } from "../floor/pix.ts";
import { BAYER, paperOf, phaseOf, windowAt } from "../floor/rooms.ts";
import { SCREEN } from "../floor/scene.ts";
import type { FloorCard } from "../api.ts";
import { lookOf } from "../game/looks.ts";

// A slice through one floor, as seen from the lobby. A still picture, drawn
// again only when what it shows changes.

export const SLICE = 56;
const WALL = 32, OAK = "#d39a5c";
const arms: Record<string, Arms> = { thinking: "chin", reading: "book1", writing: "type1", running: "type1", reviewing: "lens1", waiting: "raise", meeting: "talk" };
const night = { day: "", dawn: "#cbb2cc", dusk: "#b893b4", night: "#7672b4" };

/** A floor with its visitors marked, so they wear their badge here too. */
export type Slice = Omit<FloorCard, "people"> & { people: (FloorCard["people"][number] & { visitor?: boolean })[] };
type Someone = Slice["people"][number];

/** `w` is how much of the floor fits. The core team is always there, and hired people as far as there is room. */
export function cutaway(f: Slice, w: number, hour: number): Pix {
  const p = new Pix(w, SLICE), { wall, panel } = paperOf(f.id), phase = phaseOf(hour), step = w < 200 ? 41 : 44, start = w < 200 ? 24 : 28;
  p.box(0, 0, w, WALL, wall);
  for (let x = 3; x < w; x += 8) p.box(x, 0, 3, WALL - 7, light(wall, 0.14));
  p.box(0, 0, w, 1, dark(wall, 0.25)).box(0, WALL - 7, w, 7, panel).box(0, WALL - 7, w, 1, light(panel, 0.25)).box(0, WALL - 1, w, 1, dark(panel, 0.5));
  p.box(0, WALL, w, SLICE - WALL, "#d6a672").box(0, WALL, w, 3, "rgba(28,16,60,.25)");
  for (let y = WALL + 6, n = 0; y < SLICE; y += 7, n++) { p.box(0, y, w, 1, dark("#d6a672", 0.15)); for (let x = (n * 23) % 44; x < w; x += 44) p.box(x, y - 6, 1, 6, dark("#d6a672", 0.17)); }
  for (const i of [0, 2]) windowAt(p, start + step * i + step / 2, 6, phase, f.id + i);
  if (isEmblem(f.kind)) framed(p, start + step + 25, 4, f.kind);
  const core = new Set(everyone(f.crew)), team = f.people.filter((x) => core.has(x.name)), hired = f.people.filter((x) => !core.has(x.name));
  const pose = (a: Someone, legs: Pose["legs"]): Pose => ({ view: "front", legs, arms: arms[a.activity] ?? "lap", eyes: f.paused ? "shut" : ["reading", "reviewing", "running"].includes(a.activity) ? "down" : "open" });
  const put = (a: Someone, x: number, y: number, legs: Pose["legs"]) => p.c.drawImage(drawPerson(lookOf(a.name), pose(a, legs), a.visitor).canvas, x - CELL.x, y - CELL.y);
  const sign = (a: Someone, x: number, y: number) => {
    const kind: BubbleKind | null = waitsForTurn(a) ? "turn" : a.activity === "idle" ? null : a.activity;
    if (kind) p.c.drawImage(bubble(kind, 9).canvas, x, y);
  };
  // Standing people first, then the desks in front.
  const room = Math.max(0, Math.floor((w - (start + step * 3 + 26)) / 19)), seen = hired.slice(0, hired.length > room ? Math.max(0, room - 1) : room);
  seen.forEach((a, i) => { p.shadow(start + step * 3 + 36 + i * 19, 52, 7, 2, 0.3); put(a, start + step * 3 + 36 + i * 19, 52, "stand"); });
  if (hired.length > seen.length && room) { const t = `+${hired.length - seen.length}`; p.box(w - textWidth(t) - 7, 38, textWidth(t) + 5, 11, "#2b2547"); write(p, w - textWidth(t) - 4, 40, t, "#fff3dc"); }
  [0, 1, 2, 3].forEach((i) => {
    const x = start + step * i, a = team[i];
    if (a) put(a, x, 45, "none");
    p.slab(x - 17, 41, 34, 4, 9, OAK).box(x - 15, 47, 18, 6, dark(OAK, 0.55)).box(x + 5, 47, 10, 1, light(OAK, 0.1)).box(x + 9, 49, 2, 1, "#ffe3a0");
    const on = a && !f.paused ? SCREEN[a.activity] : undefined;
    p.box(x + 8, 40, 4, 2, "#4a4670").box(x + 3, 30, 14, 11, on ?? "#8480b0").box(x + 4, 31, 12, 9, "#5c5885").box(x + 9, 34, 2, 2, on ?? "#4a4670");
  });
  seen.forEach((a, i) => sign(a, start + step * 3 + 38 + i * 19, 1));
  // After dark, and when paused, only the desks where someone works are bright.
  const tone = f.paused || f.problem ? "#5a5890" : night[phase];
  if (tone) {
    const shade = new Pix(w, SLICE), steps = [0, 0.25, 0.5, 0.75, 1].map((t) => mix(tone, "#ffeecb", t)), lit = f.paused ? [] : team.flatMap((a, i) => (a.activity === "idle" ? [] : [start + step * i + 2]));
    for (let y = 0; y < SLICE; y++) for (let x = 0; x < w; x++) { const v = Math.max(0, ...lit.map((c) => Math.min(1, (1 - Math.hypot(x - c, y - 34) / 34) * 1.8))); shade.box(x, y, 1, 1, steps[Math.min(4, Math.floor(v * 4 + BAYER[(y % 4) * 4 + (x % 4)]! / 16))]!); }
    p.c.globalCompositeOperation = "multiply"; p.c.drawImage(shade.canvas, 0, 0); p.c.globalCompositeOperation = "source-over";
  }
  team.forEach((a, i) => sign(a, start + step * i + 5, 1));
  return p;
}
