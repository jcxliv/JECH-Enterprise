import "pixi.js/unsafe-eval";
import { autoDetectRenderer, Container, Sprite, type Renderer } from "pixi.js";
import type { AgentState } from "../../../server/core/types.ts";
import { onLooks } from "../game/looks.ts";
import type { Thing } from "./furniture.ts";
import type { Ground, Spot } from "./layout.ts";
import { Person } from "./people.ts";
import { Pix } from "./pix.ts";
import { texture } from "./texture.ts";

// What every living picture needs, a floor as well as the lobby: a canvas that
// keeps its pixels crisp, people who walk, light, and a slow, cheap clock.

const CONFETTI = ["#ffcb5c", "#ff8a8a", "#8be0b0", "#8cc4ff", "#d9a8ff", "#fff3d8"];
export const sprite = (t: Thing, x: number, y: number, z = y): Sprite => {
  const s = new Sprite(texture(t.pix));
  s.position.set(x - t.x, y - t.y); s.zIndex = z;
  return s;
};

/**
 * Chrome turns WebGL off on some computers, for example with hardware
 * acceleration disabled. The pictures are light enough to draw without it.
 */
async function makeRenderer(options: { background: string; antialias: boolean; width: number; height: number }): Promise<Renderer> {
  try { return await autoDetectRenderer({ ...options, preference: ["webgl", "canvas"] }); }
  catch (err) { console.warn("Drawing without WebGL", err); return autoDetectRenderer({ ...options, preference: ["canvas"] }); }
}

/** Told where each person stands, in hundredths of the picture. */
export type Placer = (name: string, x: number, y: number) => void;
/** What happened since the last look. */
export interface Look { dt: number; /** The minute changed, or someone sat down or got up, so lights and clocks may differ. */ settle: boolean }

export class Stage {
  /** Furniture and people, sorted by how far down they stand. */
  readonly stuff = new Container();
  /** Names, bubbles and signs. They sit above the light, so they always read. */
  readonly over = new Container();
  readonly people = new Map<string, Person>();
  now = new Date();
  clock = 0;
  dirty = true;
  /** Everyone rests when paused. `who` is the person the owner picked. */
  mood: { paused: boolean; who: string | null } = { paused: false, who: null };
  /** Called at every look at the picture, before it is drawn. */
  onLook: (look: Look) => void = () => {};
  private readonly host: HTMLElement;
  private readonly layout: Ground;
  private readonly place: Placer;
  private readonly renderer: Renderer;
  private readonly root = new Container();
  private readonly world = new Container();
  private readonly ground: Pix;
  private readonly light: Pix;
  private readonly groundSprite: Sprite;
  private readonly lightSprite: Sprite;
  private readonly keys = { ground: "", light: "" };
  /** Drawings that change now and then. Each is redrawn only when its key does. */
  private readonly slots = new Map<string, { key: string; sprite: Sprite }>();
  private readonly speck = texture(new Pix(1, 1).box(0, 0, 1, 1, "#ffffff"));
  private readonly bits: { s: Sprite; vx: number; vy: number; life: number }[] = [];
  private readonly motion = matchMedia("(prefers-reduced-motion: reduce)");
  private readonly watchers: { disconnect(): void }[] = [];
  private readonly forget: () => void;
  private margin = 0;
  private timer = 0;
  private last = 0;
  private inView = true;

  static async open(host: HTMLElement, layout: Ground, place: Placer): Promise<Stage> {
    return new Stage(host, layout, place, await makeRenderer({ background: "#40305c", antialias: false, width: layout.w, height: layout.h }));
  }
  private constructor(host: HTMLElement, layout: Ground, place: Placer, renderer: Renderer) {
    this.host = host; this.layout = layout; this.place = place; this.renderer = renderer;
    host.appendChild(renderer.canvas as HTMLCanvasElement);
    this.stuff.sortableChildren = true;
    this.ground = new Pix(layout.w, layout.h); this.light = new Pix(layout.w, layout.h);
    this.groundSprite = new Sprite(texture(this.ground)); this.lightSprite = new Sprite(texture(this.light));
    this.lightSprite.blendMode = "multiply";
    this.root.addChild(this.world);
    this.world.addChild(this.groundSprite, this.stuff, this.lightSprite, this.over);
    // Resizing clears the canvas, so draw at once instead of showing nothing until the next look.
    const size = new ResizeObserver(() => { this.resize(); this.draw(); }), view = new IntersectionObserver(([e]) => { this.inView = e!.isIntersecting; this.wake(); });
    size.observe(host); view.observe(host);
    this.watchers.push(size, view);
    this.resize();
    document.addEventListener("visibilitychange", this.wake);
    this.forget = onLooks(() => { for (const p of this.people.values()) p.redress(); this.dirty = true; });
  }

  /** The owner asked for less motion. */
  get still(): boolean { return this.motion.matches; }
  /** People should simply be in their new place instead of walking there. */
  get jump(): boolean { return this.still || document.hidden; }

  slot(id: string, key: string, draw: () => Thing | null, x: number, y: number, z = y, into = this.stuff): void {
    const old = this.slots.get(id);
    if (old?.key === key) return;
    this.dirty = true;
    if (old) { old.sprite.destroy({ texture: true, textureSource: true }); this.slots.delete(id); }
    const t = draw();
    if (!t) return;
    const s = sprite(t, x, y, z);
    into.addChild(s); this.slots.set(id, { key, sprite: s });
  }
  paintGround(key: string, draw: () => Pix): void {
    if (key === this.keys.ground) return;
    this.keys.ground = key; this.dirty = true;
    this.ground.c.drawImage(draw().canvas, 0, 0); this.groundSprite.texture.source.update();
  }
  /** The picture is multiplied by the light. `edge` is the color around it. */
  paintLight(key: string, draw: (p: Pix) => void, edge: string): void {
    if (key === this.keys.light) return;
    this.keys.light = key; this.dirty = true;
    draw(this.light); this.renderer.background.color = edge; this.lightSprite.texture.source.update();
  }

  arrive(a: AgentState, index: number, base: Spot, enter: number | null, isNew = false): Person {
    const p = new Person(a, this.layout, index, base, enter, isNew);
    this.people.set(a.name, p); this.stuff.addChild(p.body); this.over.addChild(p.tag, p.bubble);
    return p;
  }
  /** Gone at once, without walking to the elevator. */
  remove(name: string): void {
    this.people.get(name)?.destroy(); this.people.delete(name); this.dirty = true;
    this.slot(`screen${name}`, "", () => null, 0, 0);
  }
  /** Confetti. Out of sight nothing moves, so it would only pile up there. */
  burst(x: number, y: number, n: number, speed: number, life: number): void {
    if (this.jump || !this.inView) return;
    for (let i = 0; i < n; i++) {
      const s = new Sprite(this.speck), a = Math.random() * Math.PI * 2;
      s.width = i % 3 ? 3 : 2; s.height = i % 2 ? 2 : 3; s.tint = CONFETTI[i % CONFETTI.length]!; s.position.set(x, y);
      this.over.addChild(s); this.bits.push({ s, vx: Math.cos(a) * speed * Math.random(), vy: -speed * (0.5 + Math.random()), life: life * (0.6 + Math.random() * 0.4) });
    }
  }

  private resize(): void {
    const { w: W, h: H } = this.layout, canvas = this.renderer.canvas as HTMLCanvasElement;
    const css = Math.max(this.host.clientWidth, 200), real = Math.round(css * devicePixelRatio), whole = Math.max(1, Math.floor(real / W)), spare = real / whole - W;
    // Whole-number scaling keeps pixels crisp. When the leftover would be too
    // wide, draw one size up and let the browser shrink the picture evenly.
    const exact = spare >= 0 && spare <= W * 0.07, scale = exact ? whole : Math.ceil(real / W);
    this.renderer.resize(exact ? real : W * scale, H * scale);
    canvas.style.width = `${css}px`; canvas.style.height = `${exact ? (H * scale) / devicePixelRatio : (css * H) / W}px`;
    this.world.scale.set(scale); this.world.x = exact ? Math.floor(spare / 2) * scale : 0;
    this.margin = exact ? spare / 2 : 0; this.dirty = true;
    for (const p of this.people.values()) p.moved = true;
  }

  /** Draw right now instead of at the next look, so nobody ever sees an empty picture. */
  draw(): void { this.dirty = true; this.look(0); }
  private look(dt: number): void {
    const { w: W, h: H } = this.layout, minute = new Date();
    this.clock += dt;
    let settle = false;
    if (minute.getMinutes() !== this.now.getMinutes() || minute.getHours() !== this.now.getHours()) { this.now = minute; settle = true; }
    for (const p of this.people.values()) {
      const was = p.station;
      if (p.tick(dt, this.clock, this.still, this.mood.paused, this.mood.who === p.state.name)) this.dirty = true;
      if (p.station !== was) settle = true;
      if (p.moved) { p.moved = false; this.place(p.state.name, ((p.x + this.margin) / (W + this.margin * 2)) * 100, (p.y / H) * 100); }
    }
    for (const [name, p] of this.people) if (p.gone) this.remove(name);
    this.onLook({ dt, settle });
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i]!; this.dirty = true;
      b.life -= dt; b.vy += 90 * dt; b.s.x += b.vx * dt; b.s.y += Math.min(b.vy, 34) * dt;
      if (b.life <= 0) { b.s.destroy(); this.bits.splice(i, 1); }
    }
    if (this.dirty) { this.dirty = false; this.renderer.render(this.root); }
  }
  // A light loop: a look 30 times a second while someone walks and 15 otherwise,
  // a redraw only when something changed, and nothing while it is out of sight.
  private readonly loop = (): void => {
    const t = performance.now(), dt = Math.min((t - this.last) / 1000, 0.1);
    this.last = t; this.look(dt);
    this.timer = window.setTimeout(this.loop, this.bits.length || [...this.people.values()].some((p) => p.walking) ? 33 : 66);
  };
  /** Start, or carry on after being out of sight. */
  readonly wake = (): void => { clearTimeout(this.timer); this.last = performance.now(); if (!document.hidden && this.inView) this.loop(); };

  destroy(): void {
    clearTimeout(this.timer); this.forget(); document.removeEventListener("visibilitychange", this.wake);
    for (const w of this.watchers) w.disconnect();
    for (const p of this.people.values()) p.redress();
    this.root.destroy({ children: true, texture: true, textureSource: true }); this.renderer.destroy(true);
  }
}
