import { Sprite } from "pixi.js";
import type { Crew } from "../../../server/core/names.ts";
import type { AgentState } from "../../../server/core/types.ts";
import type { Progress } from "../../../server/game/types.ts";
import { isEmblem } from "./emblems.ts";
import { fit, plain, textWidth } from "./font.ts";
import { battery, beacon, boards, bookcase, cat, changing, counter, decor, doorSign, elevator, kindPoster, nameSign, readingLamp, rewardOf, screenLight, stringLights, tank, thing, tray, trophyCase } from "./furniture.ts";
import { layouts, postsOf, type Post } from "./layout.ts";
import { Seats } from "./seats.ts";
import { sprite, Stage, type Placer } from "./stage.ts";
import { texture } from "./texture.ts";
import { paintLight, paintRooms, paperOf, phaseOf, wallStrip, wallTone } from "./rooms.ts";

// The floor. Movement and lights here always mean something the platform
// reported, or the time of day. What people do on a break is clearly a break.

export interface SceneData {
  agents: AgentState[]; power: number | null; paused: boolean; finished: number; waiting: number;
  name?: string; who?: string | null; progress?: Progress;
  /** Open tickets at the quick desk. */
  tickets?: number;
  /** What the floor is for. It hangs on the wall. */
  kind?: string;
  /** People hired since the owner last looked at the floor. They walk in and are welcomed. */
  hires?: string[];
}
export interface FloorScene {
  update(d: SceneData): void;
  /** Everyone who is free gathers for a moment. */
  celebrate(): void;
  /** A small moment at one person's desk. */
  finished(name: string): void;
  destroy(): void;
}
// What each kind of work looks like on a monitor.
export const SCREEN: Partial<Record<AgentState["activity"], string>> = { thinking: "#93a0ee", reading: "#6fc4f0", writing: "#7fe0a8", running: "#cf97f0", reviewing: "#b39bff", waiting: "#ff9a70" };

/** `floor` picks the wallpaper, and `crew` says whose desk is whose. */
export async function createScene(host: HTMLElement, kind: keyof typeof layouts, place: Placer, floor: number, crew: Crew): Promise<FloorScene> {
  const layout = layouts[kind], { w: W } = layout, room = layout.rooms.find((r) => r.id === "open")!, hall = layout.rooms.find((r) => r.id === "meeting")!;
  const stage = await Stage.open(host, layout, place), { stuff, over, people } = stage, paper = paperOf(floor);
  const posts = postsOf(crew), postOf = (name: string) => (Object.keys(posts) as Post[]).find((p) => posts[p] === name);

  let data: SceneData = { agents: [], power: null, paused: false, finished: 0, waiting: 0 };
  let party = 0;
  const has = (reward: string) => { const r = data.progress?.rewards.find((x) => x.id === reward); return !!r && data.progress!.floor.level >= r.level; };
  const shown = (id: string) => { const r = rewardOf[id]; return !r || (r === "locked" ? !has("arcade") : has(r)); };
  /** A desk carries what its owner keeps on it. */
  const kept = (id: string) => { const post = id.startsWith("desk:") && posts[id.slice(5) as Post]; return post ? `desk:${post}` : id; };

  // Walls people can walk behind.
  for (const r of layout.rooms) if (r.id === "open" || r.door || r.sign) {
    const strip = new Sprite(texture(wallStrip(layout, r, paper)));
    strip.position.set(0, r.y - 4); strip.zIndex = r.y + r.wall;
    stuff.addChild(strip);
    if (r.sign && r.id !== "arcade") { const t = doorSign(r.sign), x = r.door ?? r.x + r.w / 2; stuff.addChild(sprite(t, Math.max(r.x + t.x, Math.min(r.x + r.w - t.x, x)), r.y - 1, r.y + r.wall + 0.4)); }
  }
  for (const d of layout.doors) stuff.addChild(sprite(doorSign(d.sign), d.x, room.y - 1, room.y + room.wall + 0.4));

  const slot: Stage["slot"] = (...a) => stage.slot(...a);
  const cells = () => (data.power === null ? 8 : Math.round(Math.max(0, 1 - data.power / 100) * 8));
  const refresh = () => {
    const p = data.progress, earned = p?.trophies.filter((t) => t.earnedAt).length ?? 0, n = cells();
    layout.things.forEach((t, i) => { if (!changing.has(t.id)) slot(`${t.id}${i}`, String(shown(t.id)), () => (shown(t.id) ? thing(kept(t.id)) : null), t.x, t.y); });
    const spot = (id: string) => layout.things.find((t) => t.id === id)!;
    slot("case", `${has("case")}${earned}`, () => (has("case") ? trophyCase(earned, p!.trophies.length) : null), spot("case").x, spot("case").y);
    slot("shelf", String(data.finished), () => bookcase(data.finished), layout.shelf.x, layout.shelf.y);
    slot("tray", String(data.waiting), () => tray(data.waiting), layout.tray.x, layout.tray.y);
    slot("counter", String(data.tickets ?? 0), () => counter(data.tickets ?? 0, layout.counter.w), layout.counter.x, layout.counter.y);
    const color = data.paused ? "#8a86a8" : data.power === null ? "#5fa8b8" : n <= 2 ? "#ee5a4a" : n <= 4 ? "#f2b04a" : "#6fd08a";
    slot("battery", `${n}${color}`, () => battery(n, color), layout.battery.x, layout.battery.y);
    slot("name", `${data.name}${has("gold")}`, () => (data.name ? nameSign(fit(data.name, layout.sign.w - 12), layout.sign.w, has("gold")) : null), layout.sign.x, layout.sign.y, room.y + room.wall + 0.3);
    slot("paused", String(data.paused), () => (data.paused ? nameSign("Paused", 56, false) : null), hall.x + hall.w / 2, hall.y + hall.wall + 12, 0, over);
    const arcade = layout.rooms.find((r) => r.id === "arcade")!;
    slot("boards", String(has("arcade")), () => (has("arcade") ? doorSign(arcade.sign!) : boards(p?.rewards.find((r) => r.id === "arcade")?.level)), arcade.door!, has("arcade") ? arcade.y - 1 : arcade.y + arcade.wall, arcade.y + arcade.wall + 0.4);
  };
  const repaint = () => {
    const { now } = stage, phase = phaseOf(now.getHours()), evening = phase !== "day";
    // A desk lamp is on only while its owner is working there.
    const lit = [...people.values()].flatMap((p) => (p.station ? [{ x: p.station.x, y: p.station.y + 2, r: p.station === layout.reading ? 44 : 34 }] : []));
    // The power meter, and the lamp over the papers when something waits, give their own light.
    lit.push({ x: layout.battery.x, y: layout.battery.y - 24, r: 44 });
    if (data.waiting) lit.push({ x: layout.beacon.x, y: layout.beacon.y + 6, r: 34 });
    if (has("lights") && evening && !data.paused) for (let x = room.x + 12; x < room.x + room.w; x += 24) lit.push({ x, y: room.y + 5, r: 22 });
    stage.paintGround(`${phase}${has("arcade")}${has("garden")}${!!data.progress}`, () => {
      const p = paintRooms(layout, phase, has);
      for (const t of layout.things) if (shown(t.id)) p.shadow(t.x + 1, t.y - 1, Math.round(thingWidth(t.id) / 2) - 1, 3);
      return p.shadow(layout.counter.x, layout.counter.y - 1, layout.counter.w / 2, 3).shadow(layout.shelf.x, layout.shelf.y - 1, 30, 3).shadow(layout.tray.x, layout.tray.y - 1, 12, 3).shadow(layout.battery.x, layout.battery.y - 1, 16, 3);
    });
    stage.paintLight(`${phase}${data.paused}${lit.map((l) => `${l.x},${l.y}`).join()}`, (p) => paintLight(p, layout, phase, data.paused, lit), wallTone(phase, data.paused));
    for (const p of people.values()) { const at = p.station?.seat === "desk" ? p.station : null, c = at ? SCREEN[p.state.activity] : undefined; slot(`screen${p.state.name}`, c ? `${c}${at!.x}` : "", () => (c ? screenLight(c) : null), at?.x ?? 0, (at?.y ?? 0) + 9, (at?.y ?? 0) + 9.1); }
    const reading = [...people.values()].some((p) => p.station === layout.reading), lamp = layout.things.find((t) => t.id === "readlamp")!;
    slot("readlamp", String(reading), () => readingLamp(reading), lamp.x, lamp.y);
    for (const [i, d] of layout.decor.entries()) slot(`decor${i}`, d.id === "clock" ? `${now.getHours()}:${now.getMinutes()}` : d.id === "poster1" ? data.kind ?? "" : "", () => (d.id === "poster1" && data.kind && isEmblem(data.kind) ? kindPoster(data.kind) : decor(d.id, now)), d.x, d.y, (d.y > room.y ? room.y + room.wall : 0) + 0.1);
    slot("lights", `${has("lights")}${evening && !data.paused}`, () => (has("lights") ? stringLights(room.w, evening && !data.paused) : null), room.x, room.y + 2, room.y + room.wall + 0.2);
  };
  const widths = new Map<string, number>();
  const thingWidth = (id: string) => { let w = widths.get(id); if (!w) widths.set(id, (w = id === "readlamp" ? 16 : changing.has(id) ? 34 : thing(id).pix.canvas.width - 4)); return w; };

  const beaconOff = texture(beacon(false).pix), beaconOn = texture(beacon(true).pix);
  const lampSprite = new Sprite(beaconOff);
  lampSprite.position.set(layout.beacon.x - 10, layout.beacon.y - 10); lampSprite.zIndex = layout.beacon.y + 14;
  stuff.addChild(lampSprite);

  const seats = new Seats(layout, postOf);
  let first = true, welcome = 0;
  stage.onLook = ({ settle }) => {
    const { clock, still } = stage;
    if (party && clock > party) { party = 0; for (const p of people.values()) p.send(null, still); }
    if (welcome && clock > welcome) { welcome = 0; slot("welcome", "", () => null, 0, 0); }
    if (settle) repaint();
    const open = [...people.values()].some((p) => p.atLift);
    slot("lift", String(open), () => elevator(open), layout.lift.x, room.y + room.wall - 1, room.y + room.wall + 0.1);
    const on = data.waiting > 0 && (still || Math.floor(clock * 1.6) % 2 === 0), face = on ? beaconOn : beaconOff;
    if (lampSprite.texture !== face) { lampSprite.texture = face; stage.dirty = true; }
    if (has("tank")) { const f = still ? 5 : Math.floor(clock * 1.5) % 40, t = layout.things.find((x) => x.id === "tank")!; slot("tank", `${f}/${data.progress!.merged.goals}`, () => tank(data.progress!.merged.goals, f), t.x, t.y); }
    if (has("cat")) { const f = still ? 0 : [0, 0, 1, 1, 0, 0, 1, 1, 0, 2, 0, 3][Math.floor(clock * 1.2) % 12]!, t = layout.things.find((x) => x.id === "cat")!; slot("cat", String(f), () => cat(f), t.x, t.y); }
  };
  stage.wake();

  return {
    update(d) {
      data = d;
      stage.mood = { paused: d.paused, who: d.who ?? null };
      const { jump } = stage, here = new Set(d.agents.map((a) => a.name)), fresh: string[] = [];
      for (const [name, p] of people) if (!here.has(name) && !p.leaving) { seats.leave(name); p.leave(jump); if (jump) stage.remove(name); }
      for (const a of d.agents) seats.release(a);
      let coming = 0;
      d.agents.forEach((a, i) => {
        const p = people.get(a.name), isNew = !!d.hires?.includes(a.name);
        if (p) p.update(a, seats.for(a), jump);
        // Whoever is here when the floor opens is simply here. Later arrivals come in by the elevator.
        else stage.arrive(a, i, seats.for(a), jump || (first && !isNew) ? null : 0.6 + coming++ * 0.9, isNew);
        if (!p && isNew) fresh.push(a.name);
      });
      first = false;
      if (fresh.length) {
        welcome = stage.clock + 7;
        const text = `Welcome ${fresh.length === 1 ? plain(fresh[0]!) : "aboard"}`, words = fit(text, 96), w = Math.ceil(textWidth(words) / 2) * 2 + 14;
        slot("welcome", text, () => nameSign(words, w, true), layout.lift.x + 22 + w / 2, layout.corridor - 34, 0, over);
        stage.burst(layout.lift.x + 10, layout.corridor - 24, 16, 38, 2);
      }
      refresh(); repaint(); stage.draw();
    },
    celebrate() {
      party = stage.clock + 6.5;
      for (const p of people.values()) { const post = postOf(p.state.name); if (p.state.activity === "idle" && !p.leaving) p.send(post && layout.party[post], stage.jump); }
      for (const at of [0.25, 0.45, 0.65]) stage.burst(W * at, layout.corridor - 6, 36, 75, 4);
    },
    finished(name) {
      const p = people.get(name);
      if (!p) return;
      p.cheer(stage.clock);
      stage.burst(p.x, p.y - 26, 12, 34, 1.4);
    },
    destroy() { stage.destroy(); },
  };
}
