import "pixi.js/unsafe-eval";
import { autoDetectRenderer, Container, Sprite, type Renderer } from "pixi.js";
import type { AgentState } from "../../../server/core/types.ts";
import type { Progress } from "../../../server/game/types.ts";
import { onLooks } from "../game/looks.ts";
import { fit, plain, textWidth } from "./font.ts";
import { battery, beacon, boards, bookcase, cat, changing, decor, doorSign, elevator, nameSign, readingLamp, rewardOf, screenLight, stringLights, tank, thing, tray, trophyCase, type Thing } from "./furniture.ts";
import { layouts } from "./layout.ts";
import { Person } from "./people.ts";
import { Pix } from "./pix.ts";
import { Seats } from "./seats.ts";
import { texture } from "./texture.ts";
import { paintLight, paintRooms, phaseOf, wallStrip, wallTone } from "./rooms.ts";

// The floor. Movement and lights here always mean something the platform
// reported, or the time of day. What people do on a break is clearly a break.

export interface SceneData {
  agents: AgentState[]; power: number | null; paused: boolean; finished: number; waiting: number;
  name?: string; who?: string | null; progress?: Progress;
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
const SCREEN: Partial<Record<AgentState["activity"], string>> = { thinking: "#93a0ee", reading: "#6fc4f0", writing: "#7fe0a8", running: "#cf97f0", reviewing: "#b39bff", waiting: "#ff9a70" };
const CONFETTI = ["#ffcb5c", "#ff8a8a", "#8be0b0", "#8cc4ff", "#d9a8ff", "#fff3d8"];

const sprite = (t: Thing, x: number, y: number, z = y): Sprite => {
  const s = new Sprite(texture(t.pix));
  s.position.set(x - t.x, y - t.y); s.zIndex = z;
  return s;
};

/**
 * Chrome turns WebGL off on some computers, for example with hardware
 * acceleration disabled. The floor is light enough to draw without it.
 */
async function makeRenderer(options: { background: string; antialias: boolean; width: number; height: number }): Promise<Renderer> {
  try { return await autoDetectRenderer({ ...options, preference: ["webgl", "canvas"] }); }
  catch (err) { console.warn("Drawing the floor without WebGL", err); return autoDetectRenderer({ ...options, preference: ["canvas"] }); }
}

/** `place` is told where each person stands, in hundredths of the picture. */
export async function createScene(host: HTMLElement, kind: keyof typeof layouts, place: (name: string, x: number, y: number) => void): Promise<FloorScene> {
  const layout = layouts[kind], { w: W, h: H } = layout, room = layout.rooms.find((r) => r.id === "open")!, hall = layout.rooms.find((r) => r.id === "meeting")!;
  const renderer = await makeRenderer({ background: "#40305c", antialias: false, width: W, height: H });
  const canvas = renderer.canvas as HTMLCanvasElement;
  host.appendChild(canvas);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const stage = new Container(), world = new Container(), stuff = new Container(), over = new Container();
  stuff.sortableChildren = true;
  stage.addChild(world);

  const ground = new Pix(W, H), light = new Pix(W, H);
  const groundSprite = new Sprite(texture(ground)), lightSprite = new Sprite(texture(light));
  lightSprite.blendMode = "multiply";
  world.addChild(groundSprite, stuff, lightSprite, over);

  let data: SceneData = { agents: [], power: null, paused: false, finished: 0, waiting: 0 };
  let now = new Date(), clock = 0, dirty = true, party = 0;
  const has = (reward: string) => { const r = data.progress?.rewards.find((x) => x.id === reward); return !!r && data.progress!.floor.level >= r.level; };
  const shown = (id: string) => { const r = rewardOf[id]; return !r || (r === "locked" ? !has("arcade") : has(r)); };

  // Walls people can walk behind.
  for (const r of layout.rooms) if (r.id === "open" || r.door || r.sign) {
    const strip = new Sprite(texture(wallStrip(layout, r)));
    strip.position.set(0, r.y - 4); strip.zIndex = r.y + r.wall;
    stuff.addChild(strip);
    if (r.sign && r.id !== "arcade") { const t = doorSign(r.sign), x = r.door ?? r.x + r.w / 2; stuff.addChild(sprite(t, Math.max(r.x + t.x, Math.min(r.x + r.w - t.x, x)), r.y - 1, r.y + r.wall + 0.4)); }
  }
  for (const d of layout.doors) stuff.addChild(sprite(doorSign(d.sign), d.x, room.y - 1, room.y + room.wall + 0.4));

  /** Drawings that change now and then. Each is redrawn only when its key does. */
  const slots = new Map<string, { key: string; sprite: Sprite }>();
  const slot = (id: string, key: string, draw: () => Thing | null, x: number, y: number, z = y, into = stuff) => {
    const old = slots.get(id);
    if (old?.key === key) return;
    dirty = true;
    if (old) { old.sprite.destroy({ texture: true, textureSource: true }); slots.delete(id); }
    const t = draw();
    if (!t) return;
    const s = sprite(t, x, y, z);
    into.addChild(s); slots.set(id, { key, sprite: s });
  };
  const cells = () => (data.power === null ? 8 : Math.round(Math.max(0, 1 - data.power / 100) * 8));
  const refresh = () => {
    const p = data.progress, earned = p?.trophies.filter((t) => t.earnedAt).length ?? 0, n = cells();
    layout.things.forEach((t, i) => { if (!changing.has(t.id)) slot(`${t.id}${i}`, String(shown(t.id)), () => (shown(t.id) ? thing(t.id) : null), t.x, t.y); });
    const spot = (id: string) => layout.things.find((t) => t.id === id)!;
    slot("case", `${has("case")}${earned}`, () => (has("case") ? trophyCase(earned, p!.trophies.length) : null), spot("case").x, spot("case").y);
    slot("shelf", String(data.finished), () => bookcase(data.finished), layout.shelf.x, layout.shelf.y);
    slot("tray", String(data.waiting), () => tray(data.waiting), layout.tray.x, layout.tray.y);
    const color = data.paused ? "#8a86a8" : data.power === null ? "#5fa8b8" : n <= 2 ? "#ee5a4a" : n <= 4 ? "#f2b04a" : "#6fd08a";
    slot("battery", `${n}${color}`, () => battery(n, color), layout.battery.x, layout.battery.y);
    slot("name", `${data.name}${has("gold")}`, () => (data.name ? nameSign(fit(data.name, layout.sign.w - 12), layout.sign.w, has("gold")) : null), layout.sign.x, layout.sign.y, room.y + room.wall + 0.3);
    slot("paused", String(data.paused), () => (data.paused ? nameSign("Paused", 56, false) : null), hall.x + hall.w / 2, hall.y + hall.wall + 12, 0, over);
    const arcade = layout.rooms.find((r) => r.id === "arcade")!;
    slot("boards", String(has("arcade")), () => (has("arcade") ? doorSign(arcade.sign!) : boards(p?.rewards.find((r) => r.id === "arcade")?.level)), arcade.door!, has("arcade") ? arcade.y - 1 : arcade.y + arcade.wall, arcade.y + arcade.wall + 0.4);
  };
  let lightKey = "", groundKey = "";
  const repaint = () => {
    const phase = phaseOf(now.getHours()), evening = phase !== "day";
    // A desk lamp is on only while its owner is working there.
    const lit = [...people.values()].flatMap((p) => (p.station ? [{ x: p.station.x, y: p.station.y + 2, r: p.station === layout.reading ? 44 : 34 }] : []));
    // The power meter, and the lamp over the papers when something waits, give their own light.
    lit.push({ x: layout.battery.x, y: layout.battery.y - 24, r: 44 });
    if (data.waiting) lit.push({ x: layout.beacon.x, y: layout.beacon.y + 6, r: 34 });
    if (has("lights") && evening && !data.paused) for (let x = room.x + 12; x < room.x + room.w; x += 24) lit.push({ x, y: room.y + 5, r: 22 });
    const lk = `${phase}${data.paused}${lit.map((l) => `${l.x},${l.y}`).join()}`, gk = `${phase}${has("arcade")}${has("garden")}${!!data.progress}`;
    if (gk !== groundKey) {
      groundKey = gk; dirty = true;
      const p = paintRooms(layout, phase, has);
      for (const t of layout.things) if (shown(t.id)) p.shadow(t.x + 1, t.y - 1, Math.round(thingWidth(t.id) / 2) - 1, 3);
      p.shadow(layout.shelf.x, layout.shelf.y - 1, 30, 3).shadow(layout.tray.x, layout.tray.y - 1, 12, 3).shadow(layout.battery.x, layout.battery.y - 1, 16, 3);
      ground.c.drawImage(p.canvas, 0, 0); groundSprite.texture.source.update();
    }
    if (lk !== lightKey) { lightKey = lk; dirty = true; paintLight(light, layout, phase, data.paused, lit); renderer.background.color = wallTone(phase, data.paused); lightSprite.texture.source.update(); }
    for (const p of people.values()) { const at = p.station?.seat === "desk" ? p.station : null, c = at ? SCREEN[p.state.activity] : undefined; slot(`screen${p.state.name}`, c ? `${c}${at!.x}` : "", () => (c ? screenLight(c) : null), at?.x ?? 0, (at?.y ?? 0) + 9, (at?.y ?? 0) + 9.1); }
    const reading = [...people.values()].some((p) => p.station === layout.reading), lamp = layout.things.find((t) => t.id === "readlamp")!;
    slot("readlamp", String(reading), () => readingLamp(reading), lamp.x, lamp.y);
    for (const [i, d] of layout.decor.entries()) slot(`decor${i}`, d.id === "clock" ? `${now.getHours()}:${now.getMinutes()}` : "", () => decor(d.id, now), d.x, d.y, (d.y > room.y ? room.y + room.wall : 0) + 0.1);
    layout.rooms.forEach((r) => { if (r.id === "open") slot("lights", `${has("lights")}${evening && !data.paused}`, () => (has("lights") ? stringLights(r.w, evening && !data.paused) : null), r.x, r.y + 2, r.y + r.wall + 0.2); });
  };
  const widths = new Map<string, number>();
  const thingWidth = (id: string) => { let w = widths.get(id); if (!w) widths.set(id, (w = id === "readlamp" ? 16 : changing.has(id) ? 34 : thing(id).pix.canvas.width - 4)); return w; };

  const beaconOff = texture(beacon(false).pix), beaconOn = texture(beacon(true).pix);
  const lampSprite = new Sprite(beaconOff);
  lampSprite.position.set(layout.beacon.x - 10, layout.beacon.y - 10); lampSprite.zIndex = layout.beacon.y + 14;
  stuff.addChild(lampSprite);

  const people = new Map<string, Person>(), seats = new Seats(layout);
  let first = true, welcome = 0;
  const arrive = (a: AgentState, i: number, enter: number | null, isNew: boolean) => {
    const p = new Person(a, layout, i, seats.for(a), enter, isNew);
    people.set(a.name, p); stuff.addChild(p.body); over.addChild(p.tag, p.bubble);
  };
  const remove = (name: string) => {
    people.get(name)!.destroy(); people.delete(name); dirty = true;
    slot(`screen${name}`, "", () => null, 0, 0);
  };
  const speck = texture(new Pix(1, 1).box(0, 0, 1, 1, "#ffffff"));
  const bits: { s: Sprite; vx: number; vy: number; life: number }[] = [];
  const burst = (x: number, y: number, n: number, speed: number, life: number) => {
    for (let i = 0; i < n; i++) {
      const s = new Sprite(speck), a = Math.random() * Math.PI * 2;
      s.width = i % 3 ? 3 : 2; s.height = i % 2 ? 2 : 3; s.tint = CONFETTI[i % CONFETTI.length]!; s.position.set(x, y);
      over.addChild(s); bits.push({ s, vx: Math.cos(a) * speed * Math.random(), vy: -speed * (0.5 + Math.random()), life: life * (0.6 + Math.random() * 0.4) });
    }
  };

  const resize = () => {
    const css = Math.max(host.clientWidth, 200), real = Math.round(css * devicePixelRatio), whole = Math.max(1, Math.floor(real / W)), spare = real / whole - W;
    // Whole-number scaling keeps pixels crisp. When the leftover would be too
    // wide, draw one size up and let the browser shrink the picture evenly.
    const exact = spare >= 0 && spare <= W * 0.07, scale = exact ? whole : Math.ceil(real / W);
    renderer.resize(exact ? real : W * scale, H * scale);
    canvas.style.width = `${css}px`; canvas.style.height = `${exact ? (H * scale) / devicePixelRatio : (css * H) / W}px`;
    world.scale.set(scale); world.x = exact ? Math.floor(spare / 2) * scale : 0;
    margin = exact ? spare / 2 : 0; dirty = true;
    for (const p of people.values()) p.moved = true;
  };
  let margin = 0;
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  const frame = (dt: number) => {
    clock += dt;
    const still = motion.matches, minute = new Date();
    if (minute.getMinutes() !== now.getMinutes() || minute.getHours() !== now.getHours()) { now = minute; repaint(); }
    if (party && clock > party) { party = 0; for (const p of people.values()) p.send(null, still); }
    if (welcome && clock > welcome) { welcome = 0; slot("welcome", "", () => null, 0, 0); }
    let desks = false;
    for (const p of people.values()) {
      const was = p.station;
      if (p.tick(dt, clock, still, data.paused, data.who === p.state.name)) dirty = true;
      if (p.station !== was) desks = true;
      if (p.moved) { p.moved = false; place(p.state.name, ((p.x + margin) / (W + margin * 2)) * 100, (p.y / H) * 100); }
    }
    for (const [name, p] of people) if (p.gone) remove(name);
    if (desks) repaint();
    const open = [...people.values()].some((p) => p.atLift);
    slot("lift", String(open), () => elevator(open), layout.lift.x, room.y + room.wall - 1, room.y + room.wall + 0.1);
    const on = data.waiting > 0 && (still || Math.floor(clock * 1.6) % 2 === 0), face = on ? beaconOn : beaconOff;
    if (lampSprite.texture !== face) { lampSprite.texture = face; dirty = true; }
    if (has("tank")) { const f = still ? 5 : Math.floor(clock * 1.5) % 40, t = layout.things.find((x) => x.id === "tank")!; slot("tank", `${f}/${data.progress!.merged.goals}`, () => tank(data.progress!.merged.goals, f), t.x, t.y); }
    if (has("cat")) { const f = still ? 0 : [0, 0, 1, 1, 0, 0, 1, 1, 0, 2, 0, 3][Math.floor(clock * 1.2) % 12]!, t = layout.things.find((x) => x.id === "cat")!; slot("cat", String(f), () => cat(f), t.x, t.y); }
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i]!; dirty = true;
      b.life -= dt; b.vy += 90 * dt; b.s.x += b.vx * dt; b.s.y += Math.min(b.vy, 34) * dt;
      if (b.life <= 0) { b.s.destroy(); bits.splice(i, 1); }
    }
    if (dirty) { dirty = false; renderer.render(stage); }
  };
  // A light loop: a look 30 times a second while someone walks and 15 otherwise,
  // a redraw only when something changed, and nothing while the tab is hidden.
  let timer = 0, last = performance.now();
  const loop = () => {
    const t = performance.now(), dt = Math.min((t - last) / 1000, 0.1);
    last = t; frame(dt);
    timer = window.setTimeout(loop, bits.length || [...people.values()].some((p) => p.walking) ? 33 : 66);
  };
  const wake = () => { clearTimeout(timer); last = performance.now(); if (!document.hidden) loop(); };
  document.addEventListener("visibilitychange", wake);
  const forget = onLooks(() => { for (const p of people.values()) p.redress(); dirty = true; });
  wake();

  return {
    update(d) {
      data = d;
      const jump = motion.matches || document.hidden;
      const here = new Set(d.agents.map((a) => a.name)), fresh: string[] = [];
      for (const [name, p] of people) if (!here.has(name) && !p.leaving) { seats.leave(name); p.leave(jump); if (jump) remove(name); }
      for (const a of d.agents) seats.release(a);
      let coming = 0;
      d.agents.forEach((a, i) => {
        const p = people.get(a.name), isNew = !!d.hires?.includes(a.name);
        if (p) p.update(a, seats.for(a), jump);
        // Whoever is here when the floor opens is simply here. Later arrivals come in by the elevator.
        else arrive(a, i, jump || (first && !isNew) ? null : 0.6 + coming++ * 0.9, isNew);
        if (!p && isNew) fresh.push(a.name);
      });
      first = false;
      if (fresh.length) {
        welcome = clock + 7;
        const text = `Welcome ${fresh.length === 1 ? plain(fresh[0]!) : "aboard"}`, shown = fit(text, 96), w = Math.ceil(textWidth(shown) / 2) * 2 + 14;
        slot("welcome", text, () => nameSign(shown, w, true), layout.lift.x + 22 + w / 2, layout.corridor - 34, 0, over);
        if (!motion.matches) burst(layout.lift.x + 10, layout.corridor - 24, 16, 38, 2);
      }
      refresh(); repaint(); dirty = true;
    },
    celebrate() {
      party = clock + 6.5;
      for (const p of people.values()) if (p.state.activity === "idle" && !p.leaving) p.send(layout.party[p.state.name], motion.matches || document.hidden);
      if (!motion.matches) { for (const at of [0.25, 0.45, 0.65]) burst(W * at, layout.corridor - 6, 36, 75, 4); }
    },
    finished(name) {
      const p = people.get(name);
      if (!p) return;
      p.cheer(clock);
      if (!motion.matches) burst(p.x, p.y - 26, 12, 34, 1.4);
    },
    destroy() {
      clearTimeout(timer); observer.disconnect(); forget(); document.removeEventListener("visibilitychange", wake);
      for (const p of people.values()) p.redress();
      stage.destroy({ children: true, texture: true, textureSource: true }); renderer.destroy(true);
    },
  };
}
