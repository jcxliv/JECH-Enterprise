import type { Look } from "../game/looks.ts";
import { dark, INK, light, mix, Pix } from "./pix.ts";

// Characters, built from a head, hair, clothes and arms. The feet stand at (0, 0).

export type View = "front" | "back" | "side";
export type Legs = "stand" | "step1" | "step2" | "sit" | "none";
export type Arms = "down" | "swing1" | "swing2" | "type1" | "type2" | "book1" | "book2" | "chin" | "raise" | "lens1" | "lens2" | "mug" | "sip" | "talk" | "cheer" | "lap";
export interface Pose { view: View; legs: Legs; arms: Arms; eyes?: "open" | "shut" | "happy" | "down"; /** Head lowered by this many pixels. */ nod?: number }

export const CELL = { w: 34, h: 48, x: 17, y: 44 };

const head = [
  "..ssssssss..", ".ssssssssss.", ".ssssssssss.", ".ssssssssss.", ".ssssssssss.", ".ssssssssss.",
  "SssssssssssS", "SssssssssssS", ".ssssssssss.", ".ssssssssss.", "..SSSSSSSS..",
];
const sideHead = [
  "..ssssssss..", ".ssssssssss.", ".ssssssssss.", ".ssssssssss.", ".ssssssssss.", ".ssssssssss.",
  ".sssSssssss.", ".sssSsssssss", ".ssssssssss.", "..sssssssss.", "...SSSSSSS..",
];

// Hair is 14 wide and starts four rows above the head.
const hair: Record<string, { front: string[]; side: string[]; /** How far down it falls behind. */ back: number }> = {
  short: { back: 8, front: [
    "", "", "", "....hhhhhh....", "..hhllhhhhhh..", ".hhllhhhhhhhh.", ".hhlhhhhhhhhh.", ".hhhhhhhhhhhh.", ".hhhhdhhhhhdh.", ".hd.d.dddd.dh.", ".d..........d.",
  ], side: [
    "", "", "", "....hhhhhh....", "..hhhllhhhhh..", ".hhhllhhhhhhh.", ".hhhlhhhhhhhh.", ".hhhhhhhhhhhh.", ".hhhhhhhhhhdh.", ".hhhhhd.dd.d..", ".hhhd.........", ".hhhd.........", ".dhd..........", "..d...........",
  ] },
  spiky: { back: 9, front: [
    "", "", "....h..h...h..", ".h.hhhhhh.hh..", ".hhhhllhhhhhh.", "hhhhllhhhhhhhh", ".hhhlhhhhhhhh.", "hhhhhhhhhhhhhh", ".hhhdhhhdhhhh.", "hhd.h.dh..dhhh", ".hd...d....dh.", ".d..........d.",
  ], side: [
    "", "", "...h..h..h....", ".h.hhhhhhhhh..", "hhhhhllhhhhhh.", ".hhhllhhhhhhhh", "hhhhlhhhhhhhh.", ".hhhhhhhhhhhhh", "hhhhhhhhdhhdh.", ".hhhhhhd.h..d.", "hhhhhd........", ".hhhd.........", "hhhd..........", "..d...........",
  ] },
  bob: { back: 12, front: [
    "", "", "", "...hhhhhhhh...", "..hhllhhhhhh..", ".hhllhhhhhhhh.", "hhhlhhhhhhhdhh", "hhlhhhhhdhhhdh", "hhhhhhhdhhhhhh", "hhhhddd..dhhhh", "hhd........dhh", "hhd........dhh", "hhd........dhh", "hhh........hhh", ".ddd......ddd.",
  ], side: [
    "", "", "", "...hhhhhhh....", "..hhhllhhhhh..", ".hhhllhhhhhhh.", "hhhhlhhhhhhhh.", "hhhhhhhhhhhhhh", "hhhhhhhhhhhhhh", "hhhhhhhhddhddd", "hhhhhhhd......", "hhhhhhhd......", "hhhhhhd.......", "hhhhhhd.......", ".dddddd.......",
  ] },
  long: { back: 17, front: [
    "", "", "", "...hhhhhhhh...", "..hhllhhhhhh..", ".hhllhhhdhhhh.", "hhhlhhhd.dhhhh", "hhhhhhd...dhhh", "hhhhhd.....dhh", "hhhhd......dhh", "hhd........dhh", "hhd........dhh", "hhd........dhh", "hhh........hhh", "hhh........hhh", "hhh........hhh", "hhd........dhh", "hh..........hh", ".d..........d.",
  ], side: [
    "", "", "", "...hhhhhhh....", "..hhhllhhhhh..", ".hhhllhhhhhhh.", "hhhhlhhhhhhhh.", "hhhhhhhhhhhhh.", "hhhhhhhhhddhh.", "hhhhhhhhd...d.", "hhhhhhhd......", "hhhhhhhd......", "hhhhhhd.......", "hhhhhhd.......", "hhhhhd........", "hhhhhd........", "hhhhd.........", "hhhd..........", ".dd...........",
  ] },
  bun: { back: 8, front: [
    ".....hhhh.....", "....hllhhh....", "....hlhhhd....", ".....dddd.....", "...hhhhhhhh...", "..hllhhhhhhh..", ".hllhhhhhhhhh.", ".hhhhhhhhhhhh.", ".hhhhhhhhhdhh.", ".hhdddddd..dh.", ".hd.........d.", ".d............",
  ], side: [
    "..hhhh........", ".hllhhh.......", ".hlhhhd.......", "..dddd........", "..hhhhhhhhh...", ".hhhllhhhhhh..", ".hhllhhhhhhhh.", ".hhhhhhhhhhhh.", ".hhhhhhhhhhhh.", ".hhhhhhddddd..", ".hhhhd........", ".dhhd.........", "..dd..........",
  ] },
  curly: { back: 10, front: [
    "", "", "...hhh.hhhh...", "..hlhhhhlhhh..", ".hllhhhhlhhhh.", "hhhhhdhhhhhhhh", "hlhhhhhhhdhhhh", "hhhhhhhhhhhhdh", "hhdhhdhhdhhdhh", "hhhd......dhhh", "hdh........hdh", "hhd........dhh", ".h..........h.",
  ], side: [
    "", "", "..hhh.hhhh....", ".hlhhhhlhhhh..", "hhllhhhhhhhhh.", "hhhhhdhhhlhhhh", "hlhhhhhhhhhhh.", "hhhhhhdhhhhhhh", "hhdhhhhhhhdhh.", "hhhhhhhd.hh.h.", "hhhdhhd.......", "hhhhhd........", "hdhhh.........", ".hhd..........", "..d...........",
  ] },
  swept: { back: 9, front: [
    "", "", ".....hhhhhh...", "...hhhllhhhh..", "..hhhllhhhhhh.", ".hhhllhhhhhhh.", ".hhhlhhhhhhhd.", ".hhhhhhhhhdhh.", ".hhhhhhhdd.dh.", ".hhhhdd.....h.", ".hhd........d.", ".hd...........", ".d............",
  ], side: [
    "", "", ".....hhhhhhh..", "...hhhhllhhhh.", "..hhhhllhhhhhh", ".hhhhllhhhhhhd", ".hhhhlhhhhhdd.", ".hhhhhhhhhd...", ".hhhhhhhdd....", ".hhhhhhd......", ".hhhhd........", ".hhhd.........", ".dhd..........", "..d...........",
  ] },
  /** Smooth and shoulder length, parted on one side. */
  parted: { back: 13, front: [
    "", "", "", "....hhhhhh....", "..hhhhhllhhh..", ".hhhhhllhhhhh.", ".hhhhllhhhhhh.", "hhhhhdhhhhhhhh", "hhhhd..dhhhhhh", "hhhd......dhhh", "hhd........dhh", "hhd........dhh", "hhd........dhh", "hhh........hhh", "hhh........hhh", ".hhd......dhh.", "..d........d..",
  ], side: [
    "", "", "", "....hhhhhh....", "..hhhllhhhhh..", ".hhhllhhhhhhh.", "hhhhlhhhhhhhh.", "hhhhhhhhhhhhhh", "hhhhhhhhhhhddh", "hhhhhhhhhdd..d", "hhhhhhhhd.....", "hhhhhhhd......", "hhhhhhhd......", "hhhhhhd.......", "hhhhhhd.......", ".hhhhd........", "..ddd.........",
  ] },
  buzz: { back: 7, front: [
    "", "", "", "", "...hhhhhhhh...", "..hllhhhhhhh..", ".hlhhhhhhhhhh.", ".hhhhhhhhhhhh.", ".hd........dh.", ".d..........d.",
  ], side: [
    "", "", "", "", "...hhhhhhhh...", "..hhllhhhhhh..", ".hhlhhhhhhhhh.", ".hhhhhhhhhhhh.", ".hhhhhhhd.....", ".hhhhhd.......", ".hhhd.........", ".dhd..........",
  ] },
};
function hairBack(style: { front: string[]; back: number }): string[] {
  const rows: string[] = [];
  for (let r = 0; r < style.back + 4; r++) {
    const f = style.front[r] ?? "", inside = r >= 4 && r <= 13;
    let row = "";
    for (let i = 0; i < 14; i++) {
      const on = f[i] === "h" || f[i] === "l" || f[i] === "d" || (inside && i >= (r === 4 ? 3 : 1) && i <= (r === 4 ? 10 : 12)) || (r > 13 && i > 0 && i < 13);
      const last = r === style.back + 3;
      row += !on ? "." : last ? (i % 3 === 1 ? "." : "d") : f[i] === "l" ? "l" : r > 8 && (i * 7 + r) % 11 === 0 ? "d" : "h";
    }
    rows.push(row);
  }
  return rows;
}

function clothes(p: Pix, look: Look, view: View, x: number, y: number, w: number, h: number) {
  const c = look.color, white = "#f6efe0", d = dark(c, 0.26), l = light(c), o = look.outfit;
  const fill = (color: string) => p.box(x + 1, y, w - 2, 1, color).box(x, y + 1, w, h - 1, color).box(x + w - 2, y + 1, 2, h - 1, dark(color, 0.22)).box(x, y + h - 1, w, 1, dark(color, 0.3)).box(x + 1, y + 1, 1, h - 3, light(color));
  const mid = x + Math.floor(w / 2) - 1, front = view === "front";
  if (o === "overalls") {
    fill(white);
    p.box(x + 1, y + 4, w - 2, h - 4, c).box(x + 1, y + h - 1, w - 2, 1, d);
    if (view === "side") p.box(mid, y, 2, 4, c); else { p.box(x + 1, y, 2, 4, c).box(x + w - 3, y, 2, 4, c); if (front) p.box(mid - 1, y + 5, 4, 2, d).box(x + 2, y + 4, 1, 1, "#ffe9a0").box(x + w - 3, y + 4, 1, 1, "#ffe9a0"); }
    return;
  }
  if (o === "coat") { fill("#f1eee6"); if (front) p.box(mid - 1, y, 4, 4, c).box(mid, y + 4, 2, h - 4, "#cfc8c4").box(x + 1, y + 5, 2, 1, "#b9b2b8"); return; }
  if (o === "armor") { fill("#aeb6c9"); p.box(x, y + 4, w, 1, "#7d86a3").box(x, y + h - 2, w, 1, c); if (front) p.box(mid, y + 2, 2, 2, c); return; }
  fill(c);
  if (o === "stripes") for (let i = 2; i < h - 1; i += 2) p.box(x, y + i, w - 1, 1, mix(c, white, 0.6));
  if (o === "captain") { p.box(x, y + h - 3, w, 1, "#f2c14e").box(x, y + 1, 2, 1, "#f2c14e").box(x + w - 2, y + 1, 2, 1, "#f2c14e"); if (front) p.box(mid - 1, y + 2, 1, 1, "#ffe08a").box(mid + 2, y + 2, 1, 1, "#ffe08a").box(mid - 1, y + 4, 1, 1, "#ffe08a").box(mid + 2, y + 4, 1, 1, "#ffe08a"); }
  if (o === "hoodie") {
    if (front) p.box(mid - 2, y, 6, 1, d).box(mid - 1, y + 1, 1, 2, white).box(mid + 2, y + 1, 1, 2, white).box(mid - 2, y + 5, 6, 2, d).box(mid - 2, y + 5, 6, 1, l);
    if (view === "back") p.box(mid - 2, y, 6, 3, d).box(mid - 1, y + 3, 4, 1, d);
    if (view === "side") p.box(x, y, 3, 2, d);
  }
  if (o === "tee" && front) p.box(mid - 1, y, 4, 1, dark(look.skin, 0.15));
  if (o === "waistcoat" && front) p.box(mid - 1, y, 4, 2, white).box(mid, y + 2, 2, 2, white).box(mid, y + 5, 1, 1, "#ffe9a0").box(mid, y + 7, 1, 1, "#ffe9a0");
  if (o === "suit" && front) p.box(mid - 1, y, 4, 2, "#fdf3dc").box(mid, y + 2, 2, 2, "#fdf3dc").box(mid - 2, y, 1, 3, l).box(mid + 3, y, 1, 3, l).box(mid - 1, y + 2, 1, 2, l).box(mid + 2, y + 2, 1, 2, l).box(mid, y + 4, 1, h - 5, d).box(mid - 3, y + 3, 1, 2, "#ffd45c").box(mid + 1, y + 5, 1, 1, "#ffe9a0");
  if (o === "suit" && !front) p.box(x + 1, y, w - 2, 1, l);
  if (o === "blazer" && front) p.box(mid - 1, y, 4, 4, white).box(mid, y, 2, 4, "#2c2747").box(mid - 2, y + 1, 1, 4, l).box(mid + 3, y + 1, 1, 4, d).box(mid, y + 5, 1, 1, "#ffe9a0");
}
const sleeve = (look: Look) => (look.outfit === "coat" ? "#e3dfd8" : look.outfit === "armor" ? "#98a1b8" : look.outfit === "overalls" || look.outfit === "waistcoat" ? "#f6efe0" : look.color);

function extras(p: Pix, look: Look, view: View, y: number, open: boolean) {
  const e = look.extra, front = view === "front", side = view === "side", back = view === "back";
  if (e === "glasses" && !back) {
    const f = "#4d3f7d", g = "#e4f4f5", E = "#2a1c3a";
    const lens = (x: number, eye: number) => { p.box(x, y + 5, 4, 1, f).box(x, y + 8, 4, 1, f).box(x, y + 6, 1, 2, f).box(x + 3, y + 6, 1, 2, f); if (open) p.box(x + 1, y + 6, 2, 2, g).box(eye, y + 6, 1, 2, E); };
    if (front) { lens(-5, -3); lens(1, 2); p.box(-1, y + 6, 2, 1, f); } else { lens(1, 2); p.box(-2, y + 6, 3, 1, f); }
  }
  if (e === "shades" && !back) { const f = "#17122b"; if (front) p.box(-6, y + 5, 12, 1, f).box(-5, y + 6, 4, 2, f).box(1, y + 6, 4, 2, f).box(-4, y + 6, 1, 1, "#7a74a8").box(2, y + 6, 1, 1, "#7a74a8"); else p.box(-2, y + 5, 7, 1, f).box(1, y + 6, 4, 2, f).box(2, y + 6, 1, 1, "#7a74a8"); }
  // A gold clip on the side without the parting.
  if (e === "clip") { const c = "#ffd45c"; if (side) p.box(-4, y + 3, 3, 1, c).box(-4, y + 4, 2, 1, "#d99a2c"); else p.box(back ? -6 : 4, y + 3, 2, 1, c).box(back ? -6 : 4, y + 4, 1, 1, "#d99a2c"); }
  if (e === "bow") { const c = "#e8506a", d = "#a8304c"; const x = side ? -4 : back ? -3 : 3; p.box(x - 2, y - 2, 2, 3, c).box(x + 1, y - 2, 2, 3, c).box(x, y - 1, 1, 2, d).box(x - 2, y, 2, 1, d).box(x + 1, y, 2, 1, d); }
  if (e === "headphones") { const c = "#3a3358", a = "#ff9a4d"; if (side) p.box(-2, y - 3, 3, 1, c).box(-2, y - 2, 2, 7, c).box(-3, y + 4, 4, 5, a).box(-3, y + 8, 4, 1, dark(a)); else p.box(-5, y - 3, 10, 1, c).box(-7, y - 2, 2, 6, c).box(5, y - 2, 2, 6, c).box(-8, y + 4, 3, 5, a).box(5, y + 4, 3, 5, a).box(-8, y + 8, 3, 1, dark(a)).box(5, y + 8, 3, 1, dark(a)); }
  if (e === "cap") { const c = look.color === "#d8503f" ? "#4a74c9" : "#d8503f", d = dark(c); p.box(-6, y - 2, 12, 5, c).box(-5, y - 3, 10, 1, c).box(-4, y - 2, 4, 1, light(c)).box(-6, y + 2, 12, 1, d); if (front) p.box(-7, y + 3, 14, 2, d).box(-6, y + 3, 12, 1, light(c, 0.1)).box(-1, y - 1, 2, 2, "#fff3d8"); if (side) p.box(3, y + 3, 7, 1, d).box(3, y + 2, 7, 1, c); if (back) p.box(-2, y + 1, 4, 2, dark(look.hairColor)); }
  if (e === "party") { const c = "#e8506a", b = "#ffd45c"; for (let i = 0; i < 8; i++) p.box(-Math.ceil((i + 1) / 2), y - 9 + i, Math.ceil((i + 1) / 2) * 2, 1, i % 3 === 2 ? b : c); p.box(-1, y - 11, 2, 2, "#fff3d8"); }
  if (e === "wizard") { const c = "#5b46b0", d = dark(c); for (let i = 0; i < 9; i++) p.box(-Math.ceil((i + 1) / 2) + (i < 3 ? 2 : i < 5 ? 1 : 0), y - 10 + i, Math.ceil((i + 1) / 2) * 2, 1, c); p.box(-8, y - 1, 16, 2, d).box(-8, y - 1, 16, 1, c).box(-5, y - 2, 10, 1, "#ffd45c").box(-1, y - 6, 1, 1, "#ffd45c").box(1, y - 4, 1, 1, "#ffd45c"); }
  if (e === "crown") { const c = "#ffcf4a", d = "#c98a24"; p.box(-5, y - 2, 10, 3, c).box(-5, y - 4, 2, 2, c).box(-1, y - 5, 2, 3, c).box(3, y - 4, 2, 2, c).box(-5, y, 10, 1, d).box(-1, y - 1, 2, 1, "#e8506a").box(-4, y - 1, 1, 1, "#69d2e7").box(3, y - 1, 1, 1, "#69d2e7"); }
}

/** `badge` is for visitors: an orange cord with a card on it. */
export function drawPerson(look: Look, pose: Pose, badge = false): Pix {
  const p = new Pix(CELL.w, CELL.h).at(CELL.x, CELL.y);
  const { view, legs, arms } = pose, side = view === "side", front = view === "front";
  const pants = look.outfit === "overalls" ? look.color : look.outfit === "armor" ? "#7d86a3" : "#3d3a63", shoe = "#4a2f3a";
  const s = look.skin, S = dark(s, 0.2), cloth = sleeve(look), clothD = dark(cloth, 0.2);
  const top = legs === "sit" ? -11 : legs === "none" ? -12 : -13, bottom = legs === "none" ? 12 : 8;
  const leg = (x: number, y: number, h: number) => p.box(x, y, 3, h, pants).box(x + 2, y, 1, h, dark(pants)).box(x, y + h - 2, 3, 2, shoe).box(x, y + h - 2, 3, 1, light(shoe, 0.15));

  if (side) {
    if (legs === "stand") leg(-2, -5, 5);
    if (legs === "step1") { leg(-4, -5, 4); leg(1, -5, 5); }
    if (legs === "step2") { leg(1, -5, 4); leg(-3, -5, 5); }
    if (legs === "sit") p.box(-3, -5, 8, 3, pants).box(-3, -3, 8, 1, dark(pants)).box(3, -3, 3, 3, pants).box(3, -1, 4, 2, shoe);
  } else {
    if (legs === "stand") { leg(-4, -5, 5); leg(1, -5, 5); }
    if (legs === "step1") { leg(-4, -5, 3); leg(1, -5, 5); }
    if (legs === "step2") { leg(-4, -5, 5); leg(1, -5, 3); }
    if (legs === "sit") { leg(-5, -4, 4); leg(2, -4, 4); }
  }

  const hand = (x: number, y: number) => p.box(x, y, 2, 2, s).box(x, y + 1, 2, 1, S);
  const arm = (x: number, y: number, h: number) => p.box(x, y, 2, h, cloth).box(x + 1, y, 1, h, clothD);
  // In side view the far arm goes behind the body.
  if (side && arms === "swing1") { arm(2, top + 2, 3); hand(3, top + 5); }
  if (side && arms === "swing2") { arm(-4, top + 2, 3); hand(-5, top + 5); }
  if (side) clothes(p, look, view, -4, top, 8, bottom); else clothes(p, look, view, -5, top, 10, bottom);
  if (badge) {
    const cord = "#ff8a3c";
    if (view === "back") p.box(-3, top, 6, 1, cord);
    else if (side) p.box(0, top, 1, 4, cord).box(0, top + 4, 3, 4, "#fffaf0").box(0, top + 4, 3, 1, cord);
    else p.box(-3, top, 1, 2, cord).box(2, top, 1, 2, cord).box(-2, top + 2, 1, 2, cord).box(1, top + 2, 1, 2, cord).box(-2, top + 4, 4, 4, "#fffaf0").box(-2, top + 4, 4, 1, cord).box(-1, top + 6, 2, 1, "#7a6a86");
  }

  const hy = top - 11 + (pose.nod ?? 0), eyes = pose.eyes ?? "open", E = "#2a1c3a";
  const drawHead = () => {
    p.map(-6, hy, side ? sideHead : head, { s, S });
    if (view !== "back") {
      const blush = mix(s, "#e8506a", 0.32), at = side ? [2] : [-3, 2];
      for (const x of at) {
        if (eyes === "open") p.box(x, hy + 6, 1, 2, E);
        if (eyes === "down") p.box(x, hy + 7, 1, 1, E).box(x, hy + 6, 1, 1, dark(s, 0.25));
        if (eyes === "shut") p.box(x - (side ? 0 : x < 0 ? 1 : 0), hy + 7, 2, 1, E);
        if (eyes === "happy") p.box(x - 1, hy + 7, 1, 1, E).box(x, hy + 6, 1, 1, E).box(x + 1, hy + 7, 1, 1, E);
      }
      if (side) p.box(1, hy + 8, 1, 1, blush).box(3, hy + 9, 1, 1, dark(s, 0.35));
      else { p.box(-4, hy + 8, 1, 1, blush).box(3, hy + 8, 1, 1, blush); if (eyes === "happy" || arms === "talk") p.box(-1, hy + 9, 2, 1, "#8c2f3f"); else p.box(-1, hy + 9, 2, 1, mix(s, "#8c2f3f", 0.5)); }
    }
    const style = hair[look.hair] ?? hair.short!, hc = { h: look.hairColor, d: dark(look.hairColor, 0.34), l: light(look.hairColor, 0.38) };
    p.map(-7, hy - 4, side ? style.side : front ? style.front : hairBack(style), hc);
    extras(p, look, view, hy, eyes === "open");
  };
  const mug = (x: number, y: number) => p.box(x, y, 4, 4, "#fff6e4").box(x + 4, y + 1, 1, 2, "#fff6e4").box(x, y + 3, 4, 1, "#d9c9b4").box(x, y, 4, 1, "#8a5a3c");

  drawHead();
  if (side) {
    if (arms === "swing1") { arm(-2, top + 2, 3); hand(-3, top + 5); }
    else if (arms === "swing2") { arm(0, top + 2, 3); hand(1, top + 5); }
    else if (arms === "talk") { arm(-1, top + 2, 3); p.box(1, top + 4, 3, 2, cloth); hand(4, top + 3); }
    else if (arms === "type1" || arms === "type2") { arm(-1, top + 2, 3); p.box(1, top + 4, 4, 2, cloth); hand(5, top + (arms === "type1" ? 4 : 3)); }
    else { arm(-1, top + 2, 4); hand(-1, top + 6); }
    return p.outline(INK);
  }
  const left = (y = top + 1) => { arm(-7, y, 5); hand(-7, y + 5); }, right = (y = top + 1) => { arm(5, y, 5); hand(5, y + 5); };
  switch (arms) {
    case "swing1": left(top); right(top + 2); break;
    case "swing2": left(top + 2); right(top); break;
    case "type1": case "type2": {
      const a = arms === "type1" ? 0 : 1;
      arm(-7, top + 1, 4); arm(5, top + 1, 4);
      p.box(-6, top + 5, 3, 2, cloth).box(3, top + 5, 3, 2, clothD); hand(-4, top + 5 + a); hand(2, top + 6 - a); break;
    }
    case "book1": case "book2": {
      arm(-7, top + 1, 4); arm(5, top + 1, 4);
      const y = top + 2;
      p.box(-6, y, 12, 7, "#b4483f").box(-5, y - 1, 10, 7, "#fff6e4").box(-1, y - 1, 1, 7, "#d9c9b4").box(0, y - 1, 1, 7, "#efe2cc");
      for (const r of [1, 3]) p.box(-4, y + r, 2, 1, "#a99cb8").box(2, y + r, 2, 1, "#a99cb8");
      if (arms === "book2") p.box(-1, y - 2, 4, 6, "#fffdf6").box(2, y - 2, 1, 6, "#d9c9b4");
      hand(-7, y + 4); hand(5, y + 4); break;
    }
    case "chin": left(); arm(5, top + 1, 4); p.box(3, top + 3, 3, 2, cloth).box(2, top, 2, 3, cloth); hand(1, top - 2); break;
    case "raise": left(); arm(6, top - 8, 10); p.box(5, top + 1, 2, 2, cloth); p.box(5, top - 11, 3, 3, s).box(5, top - 9, 3, 1, S); break;
    case "lens1": case "lens2": {
      const x = arms === "lens1" ? 0 : -2;
      left(); arm(5, top + 1, 4); p.box(x + 4, top + 4, 3, 2, cloth); hand(x + 3, top + 3);
      p.box(x + 1, top + 2, 2, 2, "#7a4a2c").box(x - 3, top - 3, 5, 1, "#7a4a2c").box(x - 3, top + 2, 5, 1, "#7a4a2c").box(x - 4, top - 2, 1, 4, "#7a4a2c").box(x + 2, top - 2, 1, 4, "#7a4a2c").box(x - 3, top - 2, 5, 4, "#bfeef2").box(x - 2, top - 2, 1, 2, "#ffffff"); break;
    }
    case "mug": left(); arm(5, top + 1, 4); p.box(3, top + 4, 3, 2, cloth); mug(-1, top + 2); hand(2, top + 3); break;
    case "sip": left(); arm(5, top + 1, 4); p.box(3, top + 2, 3, 2, cloth); mug(-2, top - 3); hand(2, top - 1); break;
    case "talk": left(); arm(5, top + 1, 3); p.box(6, top + 3, 3, 2, cloth); hand(8, top + 1); break;
    case "cheer": arm(-8, top - 6, 8); arm(6, top - 6, 8); hand(-8, top - 8); hand(6, top - 8); break;
    case "lap": arm(-7, top + 1, 4); arm(5, top + 1, 4); p.box(-6, top + 5, 3, 2, cloth).box(3, top + 5, 3, 2, clothD); hand(-3, top + 5); hand(1, top + 5); break;
    default: left(); right();
  }
  return p.outline(INK);
}
