import type { Activity } from "../../../server/core/types.ts";
import { drawn, fit, plain, textWidth, write } from "./font.ts";
import { INK, Pix } from "./pix.ts";

// Speech bubbles and name tags. They sit above the lighting so they always read.

type Icon = { color: string; frames: string[][] };
const icons: Record<Exclude<Activity, "idle"> | "done" | "star" | "asleep" | "hello" | "turn" | "idea", Icon> = {
  thinking: { color: "#7a739a", frames: [["", "", "", "##.......", "##......."], ["", "", "", "##.##....", "##.##...."], ["", "", "", "##.##.##.", "##.##.##."]] },
  reading: { color: "#2f7fb8", frames: [["", "####.####", "#...#...#", "#.#.#.#.#", "#...#...#", "#.#.#.#.#", "####.####", "....#...."]] },
  writing: { color: "#2a8f63", frames: [["......##.", ".....####", "....###.#", "...###.#.", "..###.#..", ".###.#...", ".##.#....", "###......"]] },
  running: { color: "#8a4fb0", frames: [["#........", ".#.......", "..#......", "...#.....", "..#......", ".#.......", "#........"], ["#........", ".#.......", "..#......", "...#.....", "..#......", ".#...####", "#....####"]] },
  meeting: { color: "#2f7fb8", frames: [["", ".#######.", "#.......#", "#.##.##.#", "#.......#", ".#######.", "...##....", "..#......"]] },
  reviewing: { color: "#7a55c4", frames: [["..###....", ".#...#...", "#.....#..", "#.....#..", "#.....#..", ".#...#...", "..######.", "......###"]] },
  waiting: { color: "#d63f2f", frames: [["...###...", "...###...", "...###...", "...###...", "....#....", ".........", "...###...", "...###..."]] },
  done: { color: "#2a9f5e", frames: [["", ".......##", "......##.", "##...##..", ".##.##...", "..###....", "...#.....", ""]] },
  star: { color: "#e89a1e", frames: [["....#....", "....#....", "...###...", "#########", ".#######.", "..#####..", ".###.###.", ".#.....#."]] },
  hello: { color: "#2a8f63", frames: [["", "#..#...#.", "#..#.....", "####...#.", "#..#...#.", "#..#...#.", "", ""]] },
  /** An hourglass: they have work, and wait for a free place. */
  turn: { color: "#7a739a", frames: [["#######", ".#...#.", "..#.#..", "...#...", "..#.#..", ".#.#.#.", "#######"].map((r) => ` ${r}`), ["#######", ".##.##.", "..###..", "...#...", "..#.#..", ".#...#.", "#######"].map((r) => ` ${r}`)] },
  /** A light bulb: a suggestion for the owner. */
  idea: { color: "#c9820f", frames: [["...###...", "..#...#..", ".#..#..#.", ".#..#..#.", "..#.#.#..", "...###...", "...###...", "....#...."]] },
  asleep: { color: "#7a739a", frames: [["", "#####....", "...#.....", "..#..###.", ".#.....#.", "#####.#..", ".....###.", ""], ["", "", "#####....", "...#.....", "..#......", ".#.......", "#####....", ""]] },
};
export type BubbleKind = keyof typeof icons;
export const bubbleFrames = (kind: BubbleKind) => icons[kind].frames.length;
/** The same little picture without its bubble, for the page. */
export const iconOf = (kind: BubbleKind, color?: string): Pix => new Pix(9, 8).map(0, 0, icons[kind].frames.at(-1)!, { "#": color ?? icons[kind].color });
export function bubble(kind: BubbleKind, frame: number): Pix {
  const icon = icons[kind], p = new Pix(19, 19).at(1, 1), loud = kind === "waiting";
  p.box(1, 0, 15, 13, loud ? "#ffe2a8" : "#fffaf0").box(0, 1, 17, 11, loud ? "#ffe2a8" : "#fffaf0").box(1, 11, 15, 1, loud ? "#f0b45c" : "#e2d8ee").box(3, 13, 4, 1, "#fffaf0").box(3, 14, 2, 1, "#fffaf0");
  p.map(4, 2, icon.frames[frame % icon.frames.length]!, { "#": icon.color });
  return p.outline(INK);
}
/** Names are at most this wide, so neighbours stay readable. The full name is on the person's card. */
const TAG = 50;
/** Visitors have orange names, like their badges. */
export function nameTag(name: string, on: boolean, visitor = false): Pix {
  const text = plain(name), color = on ? "#ffd45c" : visitor ? "#ffc9a0" : "#ffffff";
  // Letters we have not drawn ourselves come from the computer's own font.
  if (!drawn(text)) {
    const font = "600 10px system-ui, sans-serif", ruler = new Pix(1, 1).c;
    ruler.font = font;
    const p = new Pix(Math.min(TAG, Math.ceil(ruler.measureText(name).width)) + 6, 16).at(3, 2);
    p.c.font = font; p.c.fillStyle = color; p.c.textBaseline = "top"; p.c.fillText(name, 0, 0, TAG);
    return p.outline(INK).outline(INK);
  }
  const first = text.split(" ")[0]!, short = textWidth(text) <= TAG ? text : textWidth(first) <= TAG ? first : fit(text, TAG);
  const p = new Pix(textWidth(short) + 6, 13).at(3, 2);
  write(p, 0, 0, short, color);
  return p.outline(INK).outline(INK);
}
export const pointer = (): Pix => new Pix(11, 8).at(1, 1).box(0, 0, 9, 2, "#ffd45c").box(1, 2, 7, 1, "#ffd45c").box(2, 3, 5, 1, "#f0a83c").box(3, 4, 3, 1, "#f0a83c").box(4, 5, 1, 1, "#f0a83c").outline(INK);
