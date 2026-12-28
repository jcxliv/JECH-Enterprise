import { useEffect, useRef } from "react";
import { iconOf, type BubbleKind } from "../floor/bubbles.ts";
import { emblem, isEmblem, type EmblemId } from "../floor/emblems.ts";
import { textWidth, write } from "../floor/font.ts";
import { cat, nameSign, stringLights, tank, thing, trophyCase } from "../floor/furniture.ts";
import { dark, light, Pix } from "../floor/pix.ts";

/** Shows a drawing at a whole-number zoom. */
export function Picture({ pix, zoom, className }: { pix: Pix; zoom: number; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null), { width, height } = pix.canvas;
  useEffect(() => { const c = ref.current!.getContext("2d")!; c.clearRect(0, 0, width, height); c.drawImage(pix.canvas, 0, 0); }, [pix]);
  return <canvas ref={ref} className={className} width={width} height={height} style={{ width: width * zoom, height: height * zoom }} aria-hidden />;
}
const made = new Map<string, Pix>();
const once = (key: string, draw: () => Pix) => { if (!made.has(key)) made.set(key, draw()); return made.get(key)!; };

export const Icon = ({ kind, color, zoom = 2 }: { kind: BubbleKind; color?: string; zoom?: number }) => <Picture className="icon" zoom={zoom} pix={once(`icon${kind}${color}`, () => iconOf(kind, color))} />;
/** What a floor is for, and other small signs. */
export const Emblem = ({ id, zoom = 2 }: { id: EmblemId | (string & {}); zoom?: number }) => { const known = isEmblem(id) ? id : "other"; return <Picture className="emblem" zoom={zoom} pix={once(`emblem${known}`, () => emblem(known))} />; };

const rewardArt: Record<string, () => Pix> = {
  case: () => trophyCase(4, 10).pix, tank: () => tank(4, 5).pix, arcade: () => thing("cabinet1").pix, cat: () => cat(0).pix,
  garden: () => thing("garden").pix, lights: () => stringLights(40, true).pix, gold: () => nameSign("Name", 40, true).pix,
};
export const RewardArt = ({ id }: { id: string }) => <Picture className="art" zoom={2} pix={once(`reward${id}`, rewardArt[id] ?? rewardArt.garden!)} />;

const emblems: Record<string, string[]> = {
  open: ["..#..", ".###.", "#####", ".#.#.", ".#.#."], together: ["##.##", "##.##", ".....", "#####", "##.##"], wind: ["####.", "#...#", "..#.#", ".##.#", "..#.."],
  sweep: ["....#", "...#.", "#.#..", ".#...", "....."], roll: ["..#..", ".##..", ".###.", "#.###", ".###."], pace: ["#.#.#", "#####", "#...#", "#.#.#", "#####"],
  mission: ["#....", "###..", "#####", "###..", "#...."], deliveries: ["#####", "#.#.#", "#.#.#", "#...#", "#####"], shelves: ["#.#.#", "#.#.#", "#####", "#.##.", "#####"],
};
function cup(id: string, won: boolean): Pix {
  const c = won ? "#f7bf3f" : "#5d5388", d = dark(c, 0.3), l = light(c, 0.5), ink = won ? "#7a4312" : "#3c3463";
  const p = new Pix(28, 30).at(14, 1);
  p.box(-7, 0, 14, 13, c).box(-6, 13, 12, 2, c).box(-4, 15, 8, 2, d).box(-7, 0, 14, 2, l).box(-7, 2, 2, 9, l).box(5, 2, 2, 11, d).box(-2, 17, 4, 4, d).box(-5, 21, 10, 2, c).box(-7, 23, 14, 4, won ? "#8a5236" : "#443b6c").box(-7, 23, 14, 1, won ? "#b5744c" : "#5d5388");
  for (const s of [-1, 1]) p.box(s < 0 ? -11 : 7, 2, 4, 2, c).box(s < 0 ? -11 : 9, 4, 2, 4, c).box(s < 0 ? -10 : 7, 8, 3, 2, d);
  if (id === "ten") write(p, -Math.floor(textWidth("10") / 2), 4, "10", ink); else p.map(-2, 5, emblems[id] ?? emblems.open!, { "#": ink });
  return p.outline();
}
export const Cup = ({ id, won }: { id: string; won: boolean }) => <Picture className="cup" zoom={2} pix={once(`cup${id}${won}`, () => cup(id, won))} />;
