import { textWidth, write } from "./font.ts";
import { dark, INK, light, mix, Pix } from "./pix.ts";

/** A drawing and the point in it that stands on the floor. */
export interface Thing { pix: Pix; x: number; y: number }
const make = (w: number, h: number, x: number, y: number, draw: (p: Pix) => void, outline = true): Thing => {
  const pix = new Pix(w, h).at(x, y);
  draw(pix);
  if (outline) pix.outline();
  return { pix, x, y };
};
const WOOD = "#b9743f", OAK = "#d39a5c", WALNUT = "#7d4a34", LEAF = "#4fa35f", POT = "#c9643f", CREAM = "#f6ead2", STEEL = "#8d96b3";

const leaves = (p: Pix, spots: [number, number, number][], color = LEAF) => { for (const [x, y, r] of spots) p.oval(x, y, r, Math.max(1, r - 1), dark(color, 0.25)); for (const [x, y, r] of spots) p.oval(x - 1, y - 1, Math.max(1, r - 1), Math.max(1, r - 2), color).box(x - 2, y - r + 1, 2, 1, light(color)); };
const pot = (p: Pix, w: number, h: number, color = POT) => p.box(-w / 2, -h, w, h, color).box(-w / 2 - 1, -h, w + 2, 2, light(color, 0.15)).box(w / 2 - 2, -h + 2, 2, h - 2, dark(color)).box(-w / 2, -1, w, 1, dark(color));

/** What each person keeps on their desk. */
function deskItems(p: Pix, who: string) {
  if (who === "Morgan") { p.box(-21, -13, 9, 6, "#fff6e4").box(-20, -11, 6, 1, "#b9a9c4").box(-20, -9, 4, 1, "#b9a9c4").box(-21, -13, 9, 1, "#d8503f"); p.box(-8, -12, 5, 4, "#d8503f").box(-8, -12, 5, 1, "#8a4a35"); }
  if (who === "Robin") { p.box(-19, -13, 6, 4, "#ffd34d").box(-20, -15, 4, 3, "#ffd34d").box(-22, -14, 2, 1, "#e98232").box(-19, -15, 1, 1, INK); p.box(-10, -10, 7, 1, "#8fd3c0").box(-9, -11, 7, 1, "#f0c06a"); }
  if (who === "Sam") { p.box(-19, -11, 4, 4, "#c9643f").box(-19, -17, 4, 6, LEAF).box(-21, -15, 2, 3, LEAF).box(-15, -16, 2, 3, LEAF).box(-18, -17, 1, 5, light(LEAF)).box(-18, -18, 2, 1, "#ff9ab0"); p.box(-9, -12, 4, 4, "#fff6e4").box(-9, -12, 4, 1, "#8a5a3c"); }
  if (who === "Quinn") { for (let i = 0; i < 4; i++) p.box(-21 + (i % 2), -10 - i * 2, 11, 2, i % 2 ? "#e2d6c2" : "#fffaf0"); p.box(-7, -11, 4, 3, "#54407c").box(-6, -14, 1, 3, "#ffcb5c").box(-4, -13, 1, 2, "#d8503f"); }
  // The shared desks belong to nobody, so they stay tidy.
  if (who === "one") p.box(-20, -11, 9, 4, "#fffaf0").box(-19, -10, 6, 1, "#b9a9c4").box(-19, -8, 4, 1, "#b9a9c4").box(-7, -12, 4, 4, "#6cb0d8").box(-6, -15, 1, 3, "#d8503f").box(-4, -14, 1, 2, "#ffcb5c");
  if (who === "two") p.box(-20, -12, 5, 5, "#7ccf8a").box(-20, -12, 5, 1, "#c6f0cc").box(-13, -11, 9, 4, "#ffe08a").box(-13, -11, 9, 1, "#fff3c4").box(-12, -9, 5, 1, "#c9a24e");
}
const desk = (who: string) => make(54, 34, 27, 32, (p) => {
  p.slab(-24, -14, 48, 7, 11, OAK);
  p.box(-22, -5, 28, 8, dark(OAK, 0.6)).box(-22, -5, 28, 1, dark(OAK, 0.75)).box(-24, 3, 48, 1, dark(OAK, 0.6)).cut(-22, 2, 28, 2);
  for (const y of [-6, -2]) p.box(8, y, 14, 3, dark(OAK, 0.2)).box(8, y, 14, 1, light(OAK, 0.1)).box(14, y + 1, 2, 1, "#ffe3a0");
  deskItems(p, who);
  // The back of a monitor: its light shows on the rim and the badge.
  p.box(12, -12, 4, 2, "#4a4670").box(9, -10, 10, 1, "#4a4670").box(5, -25, 18, 13, "#5c5885").box(5, -25, 18, 1, "#8480b0").box(6, -14, 16, 2, "#45416b").box(21, -24, 2, 11, "#4a4670");
});

const plants: Record<string, () => Thing> = {
  plant: () => make(20, 26, 10, 24, (p) => { pot(p, 8, 7); leaves(p, [[-4, -11, 4], [4, -11, 4], [0, -15, 5], [0, -10, 3]]); }),
  bigplant: () => make(26, 42, 13, 40, (p) => { pot(p, 10, 9, "#e6dccb"); p.box(-1, -20, 2, 12, WALNUT); leaves(p, [[-6, -17, 4], [6, -18, 4], [-5, -25, 5], [5, -26, 5], [0, -31, 5], [0, -21, 4]], "#3f9468"); }),
  garden: () => make(34, 26, 17, 24, (p) => { p.slab(-13, -7, 26, 2, 6, "#a8623c"); leaves(p, [[-9, -9, 4], [-2, -11, 5], [6, -10, 5], [11, -8, 3]], "#5bb06a"); for (const [x, y, c] of [[-10, -12, "#ff8fa8"], [-4, -15, "#ffd45c"], [2, -11, "#ff8fa8"], [7, -14, "#fff3d8"], [11, -10, "#ffd45c"], [-7, -8, "#fff3d8"]] as const) p.box(x, y, 2, 2, c).box(x, y + 1, 1, 1, dark(c, 0.2)); }),
  tree: () => make(40, 50, 20, 48, (p) => { p.slab(-9, -9, 18, 2, 8, "#a8623c"); p.box(-1, -24, 3, 16, WALNUT).box(1, -24, 1, 16, dark(WALNUT)); leaves(p, [[-9, -26, 6], [9, -27, 6], [-5, -34, 7], [6, -35, 7], [0, -40, 5], [0, -28, 7]], "#58ac5e"); for (const [x, y] of [[-9, -24], [4, -30], [10, -26], [-3, -36]] as const) p.box(x, y, 3, 3, "#ff8a4d").box(x, y, 1, 1, "#ffd0a0"); }),
};

const still: Record<string, () => Thing> = {
  ...plants,
  table: () => make(56, 32, 28, 30, (p) => {
    p.box(-3, -10, 6, 9, dark(WOOD, 0.4)).box(-9, -3, 18, 3, dark(WOOD, 0.3));
    p.oval(0, -13, 23, 7, dark(WOOD, 0.35)).oval(0, -16, 23, 7, WOOD).oval(0, -17, 20, 5, light(WOOD, 0.12)).oval(0, -16, 18, 4, WOOD);
    p.box(-14, -19, 8, 5, "#fffaf0").box(-13, -18, 5, 1, "#b9a9c4").box(-13, -16, 3, 1, "#b9a9c4").box(3, -15, 9, 4, "#fffaf0").box(4, -14, 5, 1, "#8fb0d8").box(4, -20, 4, 4, "#4a9aa0").box(4, -20, 4, 1, "#8a5a3c");
  }),
  chair: () => make(26, 28, 13, 26, (p) => { const c = "#3f8f98"; p.blob(-9, -24, 18, 17, c).box(-8, -24, 16, 1, light(c)).box(-6, -21, 12, 11, dark(c, 0.16)).box(-6, -21, 12, 1, dark(c, 0.3)).box(-11, -11, 3, 6, "#4a4670").box(8, -11, 3, 6, "#4a4670").box(-9, -7, 18, 3, light(c, 0.15)).box(-1, -4, 2, 3, "#4a4670").box(-6, -2, 12, 2, "#4a4670"); }),
  cabinet: () => make(28, 34, 14, 32, (p) => { p.slab(-10, -26, 20, 4, 21, "#6f7ba0"); for (const y of [-20, -13, -6]) p.box(-8, y, 16, 5, "#7e8ab0").box(-8, y, 16, 1, light("#7e8ab0")).box(-2, y + 2, 4, 1, "#39406a"); p.box(-7, -29, 7, 4, "#d8503f").box(-6, -31, 6, 2, "#ecbb48"); }),
  boxes: () => make(34, 32, 17, 30, (p) => { const box = (x: number, y: number, w: number, h: number) => p.slab(x, y, w, 4, h, "#c99560").box(x + w / 2 - 1, y, 2, 4 + h / 2, "#e9cf9c"); box(-12, -13, 14, 9); box(1, -11, 11, 7); box(-8, -24, 12, 8); }),
  ladder: () => make(20, 48, 10, 46, (p) => { p.box(-6, -42, 2, 42, OAK).box(4, -42, 2, 42, dark(OAK, 0.2)); for (let y = -38; y < -2; y += 6) p.box(-4, y, 8, 2, light(OAK, 0.1)).box(-4, y + 1, 8, 1, dark(OAK, 0.3)); }),
  coffee: () => make(66, 44, 33, 42, (p) => {
    p.slab(-29, -17, 58, 6, 11, CREAM);
    for (const x of [-28, -14, 1, 15]) p.box(x, -9, 13, 8, "#6fa79a").box(x, -9, 13, 1, light("#6fa79a")).box(x + 11, -6, 1, 2, "#ffe3a0");
    p.box(-26, -32, 15, 16, "#5a5680").box(-26, -32, 15, 2, "#8984b5").box(-24, -28, 11, 5, "#2b2547").box(-23, -27, 2, 1, "#ff7a5c").box(-20, -27, 2, 1, "#ffcb5c").box(-22, -22, 7, 5, "#2b2547").box(-20, -20, 4, 3, "#fff6e4");
    p.box(-7, -18, 4, 4, "#d8503f").box(-1, -18, 4, 4, "#ffcb5c").box(5, -18, 4, 4, "#6cb0d8").box(12, -19, 13, 2, "#e9cf9c").box(13, -22, 4, 3, "#e0a050").box(18, -22, 5, 3, "#c97a45").box(14, -22, 1, 1, "#fff3d8");
  }),
  cooler: () => make(20, 38, 10, 36, (p) => p.box(-6, -18, 12, 18, "#e8e4f0").box(4, -18, 2, 18, "#bdb6d0").box(-6, -18, 12, 1, "#ffffff").box(-4, -14, 8, 5, "#a9a2c4").box(-3, -13, 2, 2, "#5aa7e0").box(1, -13, 2, 2, "#e8705a").box(-5, -32, 10, 13, "#7cc7ea").box(-5, -32, 3, 13, "#bfe9f7").box(-3, -34, 6, 2, "#d9eef5").box(-5, -26, 10, 1, "#a5dcf2")),
  copier: () => make(34, 30, 17, 28, (p) => { p.slab(-13, -20, 26, 6, 13, "#d9d3e4"); p.box(-11, -19, 15, 4, "#f7f3fb").box(6, -19, 5, 3, "#6fd0a0").box(-11, -10, 22, 4, "#9a92b8").box(-9, -11, 18, 3, "#fffaf0").box(-11, -4, 22, 1, "#a9a2c4"); }),
  sofa: () => make(102, 36, 51, 32, (p) => {
    const c = "#4f7fb0";
    p.box(-43, -25, 86, 17, c).box(-42, -26, 84, 1, light(c)).box(-43, -25, 86, 2, light(c, 0.18)).box(-43, -11, 86, 4, dark(c, 0.35));
    for (const x of [-14, 13]) p.box(x, -23, 1, 13, dark(c, 0.25));
    for (const x of [-41, -13, 15]) p.box(x, -10, 26, 6, light(c, 0.12)).box(x, -10, 26, 1, light(c, 0.35)).box(x, -5, 26, 2, dark(c, 0.2));
    p.box(-41, -3, 82, 3, dark(c, 0.45));
    for (const x of [-48, 41]) p.box(x, -17, 7, 17, c).box(x, -18, 7, 3, light(c, 0.25)).box(x, -2, 7, 2, dark(c, 0.45)).box(x + 5, -15, 2, 13, dark(c, 0.2));
  }),
  lowtable: () => make(40, 20, 20, 18, (p) => { p.slab(-16, -11, 32, 6, 4, WALNUT); p.box(-15, -2, 3, 3, dark(WALNUT, 0.5)).box(12, -2, 3, 3, dark(WALNUT, 0.5)); p.box(-11, -10, 9, 4, "#e8705a").box(-10, -9, 5, 1, "#fff3d8").box(3, -11, 4, 4, "#fff6e4").box(3, -11, 4, 1, "#8a5a3c").box(9, -10, 4, 3, "#ffcb5c"); }),
  rack: () => make(20, 40, 10, 38, (p) => { p.box(-8, -34, 16, 34, "#39406a").box(-8, -34, 16, 2, "#6a74a8").box(6, -34, 2, 34, "#2b2f55"); for (let y = -30; y < -3; y += 5) p.box(-6, y, 11, 3, "#20233f").box(-5, y + 1, 1, 1, "#5e6a96").box(-3, y + 1, 1, 1, "#5e6a96").box(1, y + 1, 3, 1, "#4a5380"); }),
  cabinet1: () => arcade("#e8506a", "#ffcb5c"),
  cabinet2: () => arcade("#4a9ad8", "#8be0b0"),
  claw: () => make(26, 44, 13, 42, (p) => { p.box(-10, -38, 20, 38, "#f08a9a").box(-10, -38, 20, 3, "#ffc0c8").box(8, -38, 2, 38, "#c95a78").box(-8, -33, 16, 18, "#cfeaf5").box(-8, -33, 3, 18, "#ffffff").box(-1, -33, 2, 5, "#6a6690").box(-3, -28, 6, 2, "#6a6690"); for (const [x, y, c] of [[-7, -19, "#ffcb5c"], [-3, -20, "#7ccf8a"], [1, -19, "#a98be0"], [4, -20, "#ff8a5c"]] as const) p.box(x, y, 4, 4, c).box(x + 1, y + 1, 1, 1, INK); p.box(-8, -11, 8, 6, "#5a2f55").box(3, -11, 4, 2, "#ffe08a"); }),
  stool: () => make(16, 16, 8, 14, (p) => p.box(-1, -8, 2, 7, STEEL).box(-4, -2, 8, 2, STEEL).oval(0, -9, 5, 2, "#e8705a").box(-3, -11, 5, 1, "#ffa58a")),
  seat: () => make(16, 16, 8, 14, (p) => p.box(-1, -8, 2, 7, STEEL).box(-4, -2, 8, 2, STEEL).oval(0, -9, 5, 2, "#6fd0c0").box(-3, -11, 5, 1, "#b5efe2")),
  beanbag: () => make(28, 20, 14, 18, (p) => p.oval(0, -6, 11, 6, dark("#ff9a4d", 0.25)).oval(-1, -8, 9, 5, "#ff9a4d").oval(-2, -10, 5, 2, light("#ff9a4d"))),
  /** For visitors: a plain chair with an orange seat, like the badge they wear. */
  guest: () => make(26, 34, 13, 30, (p) => p.box(-6, -4, 2, 4, dark(OAK, 0.45)).box(4, -4, 2, 4, dark(OAK, 0.45)).blob(-9, -25, 18, 15, "#e98a3c").box(-8, -25, 16, 1, "#ffc48a").box(-7, -22, 14, 9, "#d9772c").box(-7, -22, 14, 1, "#a8561c").blob(-10, -10, 20, 6, "#e98a3c").box(-9, -10, 18, 1, "#ffc48a").box(-9, -5, 18, 1, "#a8561c")),
  books: () => make(16, 16, 8, 14, (p) => p.box(-5, -4, 10, 3, "#d8503f").box(-4, -7, 9, 3, "#4a74c9").box(-5, -10, 9, 3, "#ecbb48").box(4, -4, 1, 3, "#fff6e4").box(4, -7, 1, 3, "#fff6e4").box(3, -10, 1, 3, "#fff6e4").box(-5, -4, 9, 1, "#f09080").box(-4, -7, 8, 1, "#8fb0ea").box(-5, -10, 8, 1, "#ffe08a")),
  crates: () => make(64, 44, 32, 42, (p) => { const crate = (x: number, y: number, s: number) => { p.slab(x, y - s, s, 4, s - 4, "#a8744a").box(x + 2, y - s + 6, s - 4, 1, dark("#a8744a", 0.55)).box(x + 2, y - 4, s - 4, 1, dark("#a8744a", 0.55)); }; crate(-28, 0, 18); crate(-8, 0, 16); crate(-22, -14, 15); p.box(13, -22, 13, 22, "#d8d2e6").box(11, -10, 17, 10, "#c2bad6").box(15, -23, 9, 1, "#f3eefb").box(18, -20, 1, 18, "#aaa0c4"); }),
};
const cushions = ["#e39a3c", "#4f9d7a", "#8a6cc4", "#d0607c"], covers = ["#3f8f98", "#c46a4a", "#7d6bb8"];
const armchair = (c: string) => make(34, 36, 17, 32, (p) => {
  p.blob(-11, -25, 22, 18, c).box(-10, -25, 20, 2, light(c, 0.22)).box(-9, -21, 18, 9, dark(c, 0.12)).box(-11, -11, 22, 4, dark(c, 0.35));
  p.box(-9, -10, 18, 6, light(c, 0.12)).box(-9, -10, 18, 1, light(c, 0.35)).box(-9, -5, 18, 2, dark(c, 0.2)).box(-11, -3, 22, 3, dark(c, 0.45));
  for (const x of [-14, 9]) p.box(x, -16, 5, 16, c).box(x, -17, 5, 3, light(c, 0.25)).box(x, -2, 5, 2, dark(c, 0.45)).box(x + 4, -14, 1, 12, dark(c, 0.2));
});
const beanSeat = (c: string) => make(34, 30, 17, 27, (p) => p.oval(0, -6, 13, 6, dark(c, 0.28)).oval(0, -13, 11, 9, dark(c, 0.12)).oval(-1, -14, 9, 7, c).oval(-1, -5, 11, 4, c).box(-7, -20, 6, 1, light(c, 0.35)).box(-9, -18, 3, 1, light(c, 0.35)).box(-8, -7, 9, 1, light(c, 0.3)));
function arcade(c: string, screen: string): Thing {
  return make(22, 44, 11, 42, (p) => {
    p.box(-8, -38, 16, 38, c).box(6, -38, 2, 38, dark(c)).box(-8, -38, 2, 38, light(c)).box(-8, -38, 16, 6, dark(c, 0.15)).box(-6, -37, 12, 4, "#fff0b8").box(-4, -36, 2, 2, c).box(-1, -36, 2, 2, c).box(2, -36, 2, 2, c);
    p.box(-6, -31, 12, 11, "#1d1638").box(-5, -30, 10, 9, mix(screen, "#1d1638", 0.55)).box(-3, -28, 2, 2, screen).box(2, -26, 2, 2, "#ffffff").box(-4, -23, 8, 1, screen);
    p.box(-8, -19, 16, 5, "#3a2f5c").box(-5, -18, 1, 3, "#fff0b8").box(-6, -19, 3, 2, "#ff7a5c").box(1, -18, 2, 1, "#ffcb5c").box(4, -18, 2, 1, "#8be0b0").box(-3, -10, 6, 5, dark(c, 0.45)).box(-1, -8, 2, 1, "#ffe08a");
  });
}
export function thing(id: string): Thing {
  if (id.startsWith("desk:")) return desk(id.slice(5));
  if (id.startsWith("bean") && id !== "beanbag") return beanSeat(cushions[Number(id.at(-1))]!);
  if (id.startsWith("armchair")) return armchair(covers[Number(id.at(-1))]!);
  return (still[id] ?? still.plant!)();
}
/** Things a floor reward unlocks, and the reward's id. The crates are there until the arcade is. */
export const rewardOf: Record<string, string> = { case: "case", tank: "tank", cat: "cat", garden: "garden", tree: "garden", cabinet1: "arcade", cabinet2: "arcade", claw: "arcade", seat: "arcade", crates: "locked", beanbag: "arcade" };
/** Things that are redrawn when what they show changes. */
export const changing = new Set(["case", "tank", "cat", "readlamp"]);
/** Switched on only while an adviser is reading beside it. */
export const readingLamp = (on: boolean): Thing => make(22, 44, 11, 42, (p) => {
  const [a, b, c] = on ? ["#ffe7ac", "#ffd98a", "#fff6d8"] : ["#a99a86", "#8f8274", "#bcae98"];
  p.box(-1, -28, 2, 27, "#4a4670").box(-5, -2, 10, 2, "#4a4670").box(-7, -32, 14, 5, b).box(-5, -39, 10, 7, a).box(-6, -36, 12, 4, a).box(-7, -28, 14, 1, dark(b, 0.25)).box(3, -38, 2, 10, dark(a, 0.12)).box(-4, -38, 2, 9, c);
});

const books = ["#d8503f", "#ecbb48", "#3f9d6b", "#6c9ad8", "#a07ad0", "#e58a35"];
/** The archive holds one book for every finished task. */
export const bookcase = (n: number): Thing => make(62, 66, 31, 64, (p) => {
  p.box(-29, -60, 58, 60, WALNUT).box(-29, -62, 58, 3, light(WALNUT, 0.2)).box(26, -59, 3, 59, dark(WALNUT, 0.3));
  for (let s = 0; s < 4; s++) {
    const y = -57 + s * 14;
    p.box(-26, y, 52, 11, dark(WALNUT, 0.62)).box(-26, y, 52, 2, dark(WALNUT, 0.8)).box(-26, y + 11, 52, 2, light(WALNUT, 0.12));
    for (let i = 0; i < 10; i++) if (s * 10 + i < n) {
      const c = books[(s * 4 + i * 5 + (i >> 2)) % books.length]!, h = 8 + ((i * 7 + s * 3) % 3), x = -25 + i * 5;
      p.box(x, y + 11 - h, 4, h, c).box(x, y + 11 - h, 1, h, light(c)).box(x + 3, y + 11 - h, 1, h, dark(c)).box(x + 1, y + 13 - h, 2, 1, "#fff0c0");
    }
  }
});
/** One paper for everything waiting on the owner. */
export const tray = (n: number): Thing => make(30, 38, 15, 36, (p) => {
  p.slab(-10, -15, 20, 6, 9, "#a06a44").box(-8, -6, 16, 4, dark("#a06a44", 0.2)).box(-1, -5, 2, 1, "#ffe3a0");
  p.box(-7, -14, 14, 3, "#5c5885").box(-7, -14, 14, 1, "#8480b0");
  for (let i = 0; i < Math.min(n, 6); i++) p.box(-6 + (i % 2), -16 - i * 2, 12, 2, i % 2 ? "#e2d6c2" : "#fffaf0");
  if (n) p.box(-3, -17 - Math.min(n, 6) * 2 + 2, 5, 1, "#d8503f");
});
export const beacon = (on: boolean): Thing => make(20, 20, 10, 10, (p) => p.blob(-7, 3, 14, 4, "#5c5885").box(-6, 3, 12, 1, "#8480b0").box(-4, -5, 8, 8, on ? "#ff8a2c" : "#75688a").box(-3, -6, 6, 1, on ? "#ffb45c" : "#8d809f").box(-3, -4, 2, 5, on ? "#fff0c8" : "#a89ab2").box(2, -4, 1, 6, on ? "#e0641c" : "#5f5474"));
/** Light from a monitor, seen from behind: along its edge, on its badge and on the desk. */
export const screenLight = (color: string): Thing => make(54, 34, 27, 32, (p) => p.box(5, -26, 18, 1, light(color, 0.4)).box(4, -25, 1, 13, color).box(23, -25, 1, 13, color).box(12, -21, 4, 4, color).box(12, -21, 2, 1, light(color, 0.6)).box(5, -12, 7, 1, light(color, 0.3)).box(16, -12, 7, 1, light(color, 0.3)), false);

/** What is left of the Claude plan, in eight cells. */
export function battery(cells: number, color: string): Thing {
  return make(36, 58, 18, 56, (p) => {
    p.box(-14, -48, 28, 48, "#4b5480").box(-14, -48, 28, 2, "#8c97c8").box(12, -48, 2, 48, "#353c63").box(-14, -3, 28, 3, "#2c3154").box(-5, -53, 10, 5, "#8c97c8").box(-5, -53, 10, 1, "#c0c8ea");
    p.box(-11, -44, 22, 38, "#171a33");
    for (let i = 0; i < 8; i++) { const y = -11 - i * 4.5 | 0; p.box(-9, y, 18, 3, i < cells ? color : "#2a2f52"); if (i < cells) p.box(-9, y, 18, 1, light(color, 0.45)); }
  });
}
const cups = ["#ffcb5c", "#e8b04a", "#ffd98a"];
export const trophyCase = (earned: number, total: number): Thing => make(42, 44, 21, 42, (p) => {
  p.box(-18, -38, 36, 38, "#8a5236").box(-18, -40, 36, 3, light("#8a5236")).box(15, -37, 3, 37, dark("#8a5236")).box(-18, -3, 36, 3, dark("#8a5236", 0.5));
  for (let s = 0; s < 2; s++) {
    p.box(-15, -35 + s * 16, 30, 14, "#3a3460").box(-15, -35 + s * 16, 30, 1, "#1f1a3a").box(-15, -22 + s * 16, 30, 1, "#c98a50");
    for (let i = 0; i < 5; i++) { const n = s * 5 + i, x = -14 + i * 6, y = -30 + s * 16; if (n >= total) continue; const c = n < earned ? cups[n % 3]! : "#544d80"; p.box(x, y, 4, 3, c).box(x + 1, y + 3, 2, 3, c).box(x, y + 6, 4, 2, n < earned ? "#8a5a3c" : "#474070"); if (n < earned) p.box(x, y, 1, 2, "#fff6d8"); }
  }
  p.box(-15, -35, 2, 30, "#6a63a0");
});
export const tank = (fish: number, frame: number): Thing => make(40, 38, 20, 36, (p) => {
  p.slab(-16, -13, 32, 2, 11, WALNUT).box(-16, -34, 32, 21, "#3f94bf").box(-15, -33, 30, 3, "#bfeaf5").box(-15, -30, 30, 4, "#62b7d8").box(-15, -17, 30, 3, "#e9cf9c").box(-16, -35, 32, 2, "#4a4670");
  p.box(-12, -24, 2, 7, "#3f9d6b").box(-10, -21, 1, 4, "#5bb06a").box(10, -26, 2, 9, "#3f9d6b").box(8, -21, 2, 4, "#5bb06a").box(3, -19, 5, 3, "#a89ab2").box(-14, -32, 1, 14, "#d5f3fa");
  for (let i = 0; i < Math.min(fish, 8); i++) {
    const wide = 20, t = (i * 7 + frame) % (wide * 2), right = t < wide, x = -12 + (right ? t : wide * 2 - t), y = -29 + ((i * 5) % 11), c = ["#ff8a4d", "#ffcb5c", "#ff8fa8", "#fff3d8"][i % 4]!;
    p.box(x, y, 4, 2, c).box(right ? x - 1 : x + 4, y - (frame % 2), 1, 2, dark(c, 0.15)).box(right ? x + 3 : x, y, 1, 1, INK);
  }
});
/** Curled up, with a breath and now and then an ear or a tail. */
export const cat = (frame: number): Thing => make(32, 20, 16, 17, (p) => {
  const c = "#f0a35a", d = dark(c, 0.25), up = frame === 1 ? 1 : 0;
  p.oval(0, -3, 13, 3, "#a9485a").oval(0, -4, 11, 2, "#d87a86");
  p.oval(1, -6 - up, 8, 3 + up, c).box(-2, -9 - up, 2, 3, d).box(2, -9 - up, 2, 3, d).box(6, -8 - up, 2, 3, d);
  p.box(-9, -9, 7, 6, c).box(-9, -11 + (frame === 2 ? 1 : 0), 2, 2, c).box(-4, -11, 2, 2, c).box(-8, -6, 2, 1, INK).box(-5, -6, 2, 1, INK).box(-6, -5, 1, 1, "#d8506a");
  p.box(-3, -3, 11, 2, d).box(8, -4 - (frame === 3 ? 2 : 0), 2, 3, d);
});

// Things that hang on walls. Their point is the middle.
export function decor(id: string, now: Date): Thing {
  if (id === "clock") return clock(now.getHours(), now.getMinutes());
  if (id === "whiteboard") return whiteboard();
  return poster(Number(id.at(-1)));
}
const clock = (hour: number, minute: number): Thing => make(19, 19, 9, 9, (p) => {
  p.oval(0, 0, 7, 7, "#8a5236").oval(0, 0, 6, 6, "#fffaf0").box(0, -5, 1, 1, "#a99cb8").box(0, 4, 1, 1, "#a99cb8").box(-5, 0, 1, 1, "#a99cb8").box(4, 0, 1, 1, "#a99cb8");
  const hand = (turn: number, r: number, color: string) => { for (let i = 0; i <= r; i++) p.box(Math.round(Math.sin(turn * Math.PI * 2) * i), Math.round(-Math.cos(turn * Math.PI * 2) * i), 1, 1, color); };
  hand(((hour % 12) + minute / 60) / 12, 3, INK); hand(minute / 60, 4, "#d8503f");
});
const poster = (kind: number): Thing => make(24, 26, 12, 13, (p) => {
  p.box(-8, -10, 16, 20, "#fff6e4");
  if (kind === 0) p.box(-7, -9, 14, 18, "#f2a65a").oval(0, -1, 4, 4, "#ffe6a8").box(-7, 3, 14, 6, "#3f7f86").box(-5, 1, 4, 3, "#2f6570").box(2, 0, 4, 4, "#2f6570");
  if (kind === 1) p.box(-7, -9, 14, 18, "#5b46b0").box(-1, -7, 2, 9, "#fff3d8").box(-2, -4, 4, 6, "#fff3d8").box(-3, 1, 6, 2, "#e8506a").box(-1, 3, 2, 3, "#ffcb5c").box(-5, -6, 1, 1, "#ffe08a").box(4, -3, 1, 1, "#ffe08a").box(-5, 5, 1, 1, "#ffe08a");
  if (kind === 2) p.box(-6, -7, 12, 2, "#4a74c9").box(-6, -3, 9, 1, "#a99cb8").box(-6, -1, 11, 1, "#a99cb8").box(-6, 1, 7, 1, "#a99cb8").box(-5, 4, 4, 4, "#ffcb5c").box(1, 4, 4, 4, "#8bd0a0");
});
const whiteboard = (): Thing => make(64, 28, 32, 14, (p) => p.box(-28, -10, 56, 20, "#c9c2dc").box(-26, -8, 52, 16, "#fdfbff").box(-23, -5, 9, 5, "#ffd98a").box(-10, -5, 9, 5, "#a9dcc0").box(-14, -3, 4, 1, "#8a83a8").box(-1, -3, 4, 1, "#8a83a8").box(3, -5, 9, 5, "#f5b0a8").box(-22, 3, 20, 1, "#6c9ad8").box(-22, 5, 13, 1, "#6c9ad8").box(15, -6, 8, 8, "#e6e0f2").box(16, -1, 2, 3, "#3f9d6b").box(19, -3, 2, 5, "#3f9d6b").box(-26, 9, 52, 1, "#8a83a8").box(8, 8, 5, 1, "#d8503f"));
/** The doors slide open only when someone arrives or leaves. */
export const elevator = (open: boolean): Thing => make(34, 30, 17, 28, (p) => {
  p.box(-13, -24, 26, 24, "#5c5885").box(-13, -24, 26, 1, "#8480b0").box(-4, -24, 8, 4, open ? "#ffcb5c" : "#2b2547").box(11, -12, 1, 3, "#ffcb5c");
  if (open) p.box(-10, -20, 20, 20, "#ffe9b8").box(-10, -20, 20, 3, "#fff6dc").box(-10, -4, 20, 4, "#c9a26a").box(-10, -20, 3, 20, "#a9b0cf").box(7, -20, 3, 20, "#a9b0cf").box(-10, -20, 1, 20, "#dfe4f5");
  else p.box(-10, -20, 20, 20, "#a9b0cf").box(-10, -20, 9, 20, "#bcc3df").box(-1, -20, 1, 20, "#4a4670").box(-9, -19, 1, 18, "#dfe4f5");
});
/** The floor's name over the corridor. */
export const nameSign = (text: string, w: number, gold: boolean): Thing => make(w + 6, 24, w / 2 + 3, 12, (p) => {
  const c = gold ? "#ffcf4a" : "#7d4a34", ink = gold ? "#5a3414" : "#ffe9b8", x = -w / 2;
  p.box(x + 1, -8, w - 2, 17, c).box(x, -7, w, 15, c).box(x + 1, -8, w - 2, 1, light(c, 0.4)).box(x + 1, 8, w - 2, 1, dark(c, 0.4)).box(x + 2, -6, w - 4, 13, dark(c, gold ? 0.08 : 0.35));
  for (const [i, j] of [[x + 2, -6], [-x - 3, -6], [x + 2, 6], [-x - 3, 6]] as const) p.box(i, j, 1, 1, "#fff0c0");
  write(p, -Math.floor(textWidth(text) / 2), -3, text, ink);
});
export const doorSign = (text: string): Thing => { const w = textWidth(text) + 6; return make(w + 2, 14, Math.ceil(w / 2) + 1, 7, (p) => { const x = -Math.ceil(w / 2); p.box(x, -5, w, 11, "#f3dfb4").box(x, 4, w, 2, "#c99a5e").box(x, -5, w, 1, "#fff6dc"); write(p, x + 3, -3, text, "#4a2c3a"); }); };
export const boards = (level?: number): Thing => make(34, 32, 17, 30, (p) => {
  p.box(-10, -24, 20, 24, "#2a2143");
  for (const [y, s] of [[-21, 1], [-13, -1], [-5, 1]] as const) for (let i = 0; i < 24; i++) p.box(-12 + i, y + (((i * s) >> 3) | 0), 1, 4, i % 9 === 0 ? dark(OAK, 0.25) : OAK).box(-12 + i, y + (((i * s) >> 3) | 0) + 3, 1, 1, dark(OAK, 0.35));
  if (!level) return;
  const t = `Lv ${level}`, w = textWidth(t) + 6; const x = -Math.floor(w / 2); p.box(x, -17, w, 11, "#ffcb5c").box(x, -8, w, 2, "#c98a24"); write(p, x + 3, -15, t, "#4a2c18");
});
/** Bulbs along a wall. */
export const stringLights = (w: number, lit: boolean): Thing => make(w, 10, 0, 1, (p) => {
  for (let x = 0; x < w; x++) p.box(x, Math.round(Math.sin(((x % 24) / 24) * Math.PI) * 3), 1, 1, "#3b2a4a");
  for (let x = 4; x < w; x += 8) { const y = Math.round(Math.sin(((x % 24) / 24) * Math.PI) * 3) + 1, c = ["#ffcb5c", "#ff8a8a", "#8be0b0", "#8cc4ff"][(x >> 3) % 4]!; p.box(x, y, 2, 3, lit ? c : mix(c, "#6a5f80", 0.55)); if (lit) p.box(x, y, 1, 1, "#ffffff"); }
}, false);
