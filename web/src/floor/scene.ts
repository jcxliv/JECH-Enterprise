import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Text } from "pixi.js";
import type { Activity, AgentState } from "../../../server/core/types.ts";

// The floor, drawn in code at a small size and scaled up. Everything that
// moves or lights up here reflects something the platform reported.

const W = 480, H = 256, CORRIDOR = 113;
interface Spot { x: number; y: number; door?: number; seated?: boolean }

const desks: Record<string, Spot> = {
  Morgan: { x: 60, y: 60, door: 60, seated: true },
  Quinn: { x: 330, y: 60, door: 330, seated: true },
  Robin: { x: 84, y: 176, seated: true },
  Sam: { x: 204, y: 176, seated: true },
};
const table: Record<string, Spot> = {
  Morgan: { x: 174, y: 62, door: 200 }, Robin: { x: 226, y: 62, door: 200 }, Sam: { x: 200, y: 48, door: 200 },
};
const sofa: Record<string, Spot> = {
  Robin: { x: 296, y: 212, seated: true }, Sam: { x: 318, y: 212, seated: true }, Quinn: { x: 340, y: 212, seated: true },
};
function spotFor(a: AgentState): Spot {
  if (a.activity === "meeting" && table[a.name]) return table[a.name]!;
  if (a.activity === "idle" && a.taskId === null && sofa[a.name]) return sofa[a.name]!;
  return desks[a.name] ?? { x: 240, y: CORRIDOR };
}

const looks: Record<string, { hair: number; skin: number; shirt: number; legs: number }> = {
  Morgan: { hair: 0x3a2a3f, skin: 0xd9a27c, shirt: 0xc8553d, legs: 0x2f3350 },
  Robin: { hair: 0xd98a3a, skin: 0xf0c6a0, shirt: 0x3f8f7a, legs: 0x3a4468 },
  Sam: { hair: 0x1f2233, skin: 0x8f5f45, shirt: 0xe0b145, legs: 0x4a3a55 },
  Quinn: { hair: 0xb9bfd0, skin: 0xe6b48f, shirt: 0x6a5fb5, legs: 0x2a2f48 },
};

const icons: Record<Exclude<Activity, "idle">, { color: number; map: string[] }> = {
  thinking: { color: 0x59617f, map: [".......", ".......", ".......", "#..#..#", ".......", ".......", "......."] },
  reading: { color: 0x2f6f9f, map: [".......", "###.###", "#..#..#", "#..#..#", "#..#..#", "###.###", "...#..."] },
  writing: { color: 0x2f7f5f, map: [".....#.", "....###", "...###.", "..###..", ".###...", ".##....", "#......"] },
  running: { color: 0x8a4fa0, map: [".......", "#......", ".#.....", "..#....", ".#.....", "#..####", "......."] },
  meeting: { color: 0x2f6f9f, map: ["######.", "#....#.", "#.##.#.", "#....#.", "######.", ".##....", ".#....."] },
  reviewing: { color: 0x6a4fb5, map: [".###...", "#...#..", "#...#..", "#...#..", ".####..", "....##.", ".....##"] },
  waiting: { color: 0xd0402f, map: ["..##...", "..##...", "..##...", "..##...", ".......", "..##...", "..##..."] },
};

const box = (g: Graphics, x: number, y: number, w: number, h: number, c: number) => g.rect(x, y, w, h).fill(c);

function drawRooms(): Graphics {
  const g = new Graphics();
  box(g, 0, 0, W, H, 0x1a1e33);
  const planks = (x: number, y: number, w: number, h: number, a: number, b: number) => {
    box(g, x, y, w, h, a);
    for (let i = 0; i < h; i += 8) { box(g, x, y + i, w, 1, b); for (let j = (i / 8) % 2 ? 12 : 30; j < w; j += 36) box(g, x + j, y + i, 1, 8, b); }
  };
  const tiles = (x: number, y: number, w: number, h: number, a: number, b: number) => {
    box(g, x, y, w, h, a);
    for (let i = 0; i < h; i += 12) for (let j = (i / 12) % 2 ? 12 : 0; j < w; j += 24) box(g, x + j, y + i, Math.min(12, w - j), Math.min(12, h - i), b);
  };
  planks(4, 26, 112, 74, 0x9a6a48, 0x875a3c);
  tiles(120, 26, 160, 74, 0x3b6470, 0x365c68);
  planks(284, 26, 112, 74, 0x7d6a8f, 0x6f5d80);
  planks(400, 26, 76, 74, 0x8a5f3f, 0x784f33);
  tiles(4, 104, 472, 148, 0xb9a88a, 0xb09e80);
  tiles(272, 178, 92, 60, 0x4c7a66, 0x46715e);
  box(g, 384, 150, 92, 102, 0x2b3150);
  // Walls with windows showing the night outside.
  for (const [x, w] of [[4, 112], [120, 160], [284, 112], [400, 76]] as const) {
    box(g, x, 4, w, 22, 0x4a5278); box(g, x, 24, w, 2, 0x363d5e);
    for (let i = x + 10; i + 18 <= x + w - 6; i += 30) {
      box(g, i, 7, 18, 13, 0x2a3052); box(g, i + 1, 8, 16, 11, 0x10142a);
      box(g, i + 4, 10, 1, 1, 0xfff2c0); box(g, i + 11, 13, 1, 1, 0xfff2c0); box(g, i + 8, 16, 2, 3, 0x39406a);
    }
  }
  box(g, 116, 4, 4, 100, 0x363d5e); box(g, 280, 4, 4, 100, 0x363d5e); box(g, 396, 4, 4, 100, 0x363d5e);
  // The corridor wall, with a doorway into each room.
  const doors = [60, 200, 330, 436];
  for (const d of doors) box(g, d - 12, 98, 24, 6, 0xb9a88a);
  let from = 4;
  for (const d of [...doors, W + 8]) { const to = Math.min(d - 12, W - 4); box(g, from, 98, to - from, 6, 0x4a5278); from = d + 12; }
  box(g, 380, 146, 96, 4, 0x4a5278); box(g, 380, 146, 4, 106, 0x4a5278);
  return g;
}
function plant(x: number, y: number): Graphics {
  const g = new Graphics();
  box(g, -4, -6, 8, 6, 0xb0583a); box(g, -2, -14, 4, 8, 0x3f8f5a); box(g, -6, -12, 4, 5, 0x4fa56a); box(g, 2, -13, 5, 5, 0x57b374);
  g.position.set(x, y); g.zIndex = y; return g;
}
function desk(x: number, y: number): { base: Graphics; screen: Graphics } {
  const base = new Graphics();
  box(base, -22, 0, 44, 5, 0xc79a68); box(base, -22, 5, 44, 9, 0x94683f); box(base, -20, 14, 3, 5, 0x6d4a2c); box(base, 17, 14, 3, 5, 0x6d4a2c);
  box(base, 8, -9, 13, 10, 0x2a2f48); box(base, 13, 1, 3, 2, 0x2a2f48); box(base, -19, -1, 5, 2, 0xf4efe0);
  const screen = new Graphics();
  base.position.set(x, y + 6); base.zIndex = y + 8; screen.position.set(x + 9, y - 2); screen.zIndex = y + 9;
  return { base, screen };
}

class Person {
  readonly body = new Container();
  readonly tag: Text;
  private readonly g = new Graphics();
  private readonly bubble = new Graphics();
  private path: Spot[] = [];
  private at: Spot;
  private clock = Math.random() * 10;
  state: AgentState;
  constructor(state: AgentState) {
    this.state = state;
    this.at = spotFor(state);
    this.body.position.set(this.at.x, this.at.y);
    this.body.addChild(this.g, this.bubble);
    this.tag = new Text({ text: state.name, style: { fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontSize: 12, fontWeight: "600", fill: 0xffffff, stroke: { color: 0x1a1e33, width: 3 } }, resolution: 2 });
    this.tag.anchor.set(0.5, 0);
  }
  update(state: AgentState, jump: boolean) {
    this.state = state;
    const to = spotFor(state);
    if (to === this.at) return;
    this.path = jump ? [to] : route({ x: this.body.x, y: this.body.y, door: this.body.y < 100 ? this.at.door : undefined }, to);
    if (jump) { this.body.position.set(to.x, to.y); this.path = []; }
    this.at = to;
  }
  tick(seconds: number, calm: boolean) {
    this.clock += seconds;
    const next = this.path[0];
    let step = 0;
    if (next) {
      const dx = next.x - this.body.x, dy = next.y - this.body.y, d = Math.hypot(dx, dy), move = 75 * seconds;
      if (d <= move) { this.body.position.set(next.x, next.y); this.path.shift(); }
      else this.body.position.set(this.body.x + (dx / d) * move, this.body.y + (dy / d) * move);
      step = Math.floor(this.clock * 8) % 2 ? 1 : -1;
    }
    const seated = !next && !!this.at.seated;
    this.draw(step, seated, calm);
    this.body.zIndex = this.body.y + (seated && this.at.y === 212 ? 6 : 0);
  }
  private draw(step: number, seated: boolean, calm: boolean) {
    const c = looks[this.state.name] ?? looks.Robin!, g = this.g.clear(), a = this.state.activity;
    const busy = !calm && !step;
    const hands = busy && (a === "writing" || a === "running") ? Math.floor(this.clock * 9) % 2 : 0;
    const y = seated ? 4 : 0;
    if (!seated) { box(g, -4, -6 + (step > 0 ? 1 : 0), 3, 6 - (step > 0 ? 1 : 0), c.legs); box(g, 1, -6 + (step < 0 ? 1 : 0), 3, 6 - (step < 0 ? 1 : 0), c.legs); }
    else box(g, -4, -4, 8, 4, c.legs);
    box(g, -5, -15 + y, 10, 9, c.shirt);
    const raised = !step && a === "waiting";
    box(g, -7, -14 + y + hands, 2, 7, c.shirt); box(g, -7, -8 + y + hands, 2, 2, c.skin);
    if (raised) { box(g, 5, -23 + y, 2, 10, c.shirt); box(g, 5, -25 + y, 2, 3, c.skin); }
    else { box(g, 5, -14 + y + (1 - hands), 2, 7, c.shirt); box(g, 5, -8 + y + (1 - hands), 2, 2, c.skin); }
    box(g, -5, -24 + y, 10, 9, c.skin); box(g, -6, -26 + y, 12, 4, c.hair); box(g, -6, -23 + y, 2, 5, c.hair); box(g, 4, -23 + y, 2, 5, c.hair);
    const blink = a === "idle" || (!calm && this.clock % 4 < 0.12);
    box(g, -3, -20 + y, 2, blink ? 1 : 2, 0x23263a); box(g, 1, -20 + y, 2, blink ? 1 : 2, 0x23263a);

    const b = this.bubble.clear();
    if (a === "idle" || step) return;
    const icon = icons[a], bob = !calm && a === "waiting" && Math.floor(this.clock * 3) % 2 ? -1 : 0;
    b.position.set(8, -40 + y + bob);
    box(b, 0, 0, 13, 13, 0x23263a); box(b, 1, 1, 11, 11, 0xfffaf0); box(b, 1, 13, 3, 2, 0x23263a);
    icon.map.forEach((row, i) => [...row].forEach((p, j) => { if (p === "#" && (a !== "thinking" || calm || Math.floor(this.clock * 3) % 4 > j / 3 - 1)) box(b, 3 + j, 3 + i, 1, 1, icon.color); }));
  }
}
function route(from: Spot, to: Spot): Spot[] {
  if (from.door !== undefined && from.door === to.door) return [to];
  const out = from.door !== undefined ? [{ x: from.door, y: from.y }, { x: from.door, y: CORRIDOR }] : [{ x: from.x, y: CORRIDOR }];
  const back = to.door !== undefined ? [{ x: to.door, y: CORRIDOR }, { x: to.door, y: to.y }] : [{ x: to.x, y: CORRIDOR }];
  return [...out, ...back, to];
}

export interface SceneData { agents: AgentState[]; power: number | null; paused: boolean; finished: number; waiting: number }

export async function createScene(host: HTMLElement): Promise<{ update(d: SceneData): void; destroy(): void }> {
  const app = new Application();
  await app.init({ background: 0x1a1e33, antialias: false, autoDensity: true, resolution: window.devicePixelRatio || 1, preference: "webgl" });
  host.appendChild(app.canvas);
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const world = new Container(), stuff = new Container(), labels = new Container(), live = new Graphics();
  stuff.sortableChildren = true;
  world.addChild(drawRooms(), live, stuff);
  app.stage.addChild(world, labels);

  const screens = new Map<string, Graphics>();
  for (const [name, s] of Object.entries(desks)) { const d = desk(s.x, s.y); screens.set(name, d.screen); stuff.addChild(d.base, d.screen); }
  const big = new Graphics();
  box(big, -20, 0, 40, 10, 0xc79a68); box(big, -20, 10, 40, 5, 0x94683f); box(big, -8, 2, 7, 5, 0xf4efe0); box(big, 3, 4, 6, 4, 0xf4efe0);
  big.position.set(200, 68); big.zIndex = 70;
  const couch = new Graphics();
  box(couch, 0, 0, 72, 12, 0x8c3f4a); box(couch, 0, 10, 72, 10, 0xa84f5c); box(couch, -4, 4, 6, 17, 0x8c3f4a); box(couch, 70, 4, 6, 17, 0x8c3f4a);
  couch.position.set(282, 196); couch.zIndex = 200;
  stuff.addChild(big, couch, plant(108, 96), plant(130, 40), plant(272, 40), plant(14, 246), plant(372, 170), plant(292, 40));

  const caption = (text: string, x: number, y: number) => {
    const t = new Text({ text, style: { fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontSize: 11, letterSpacing: 1, fill: 0xe9e2cf, stroke: { color: 0x1a1e33, width: 3 } }, resolution: 2 });
    t.anchor.set(0.5, 0); labels.addChild(t); return { t, x, y };
  };
  const captions = [caption("MANAGER", 60, 106), caption("MEETING", 200, 106), caption("REVIEW", 330, 106), caption("ARCHIVE", 436, 106), caption("POWER", 430, 236)];

  const people = new Map<string, Person>();
  let data: SceneData = { agents: [], power: null, paused: false, finished: 0, waiting: 0 };
  let scale = 1, clock = 0;

  const drawLive = () => {
    const g = live.clear();
    // Archive: one book per finished task.
    for (let s = 0; s < 3; s++) {
      box(g, 406, 34 + s * 17, 64, 15, 0x5a3b24); box(g, 408, 36 + s * 17, 60, 11, 0x3d2716);
      for (let i = 0; i < 12; i++) if (s * 12 + i < data.finished) box(g, 409 + i * 5, 37 + s * 17 + (i % 3 === 0 ? 1 : 0), 4, 10 - (i % 3 === 0 ? 1 : 0), [0xc8553d, 0xe0b145, 0x3f8f7a, 0x6a8fd0][i % 4]!);
    }
    // Review room: a paper for everything waiting on the owner.
    box(g, 364, 60, 26, 14, 0x94683f); box(g, 364, 58, 26, 3, 0xc79a68);
    for (let i = 0; i < Math.min(data.waiting, 6); i++) box(g, 370, 56 - i * 2, 14, 2, i % 2 ? 0xe4ddc8 : 0xfffaf0);
    const lit = data.waiting > 0 && (still.matches || Math.floor(clock * 2) % 2 === 0);
    box(g, 374, 32, 6, 6, lit ? 0xffb03a : 0x59506a);
    // Power meter: what is left of the plan, when Claude reports it.
    box(g, 412, 160, 36, 72, 0x161a2e); box(g, 414, 162, 32, 68, 0x3a4166);
    const left = data.power === null ? 1 : Math.max(0, 1 - data.power / 100), n = Math.round(left * 8);
    for (let i = 0; i < 8; i++) box(g, 417, 222 - i * 8, 26, 6, i < n ? (data.paused ? 0x7a7f98 : data.power === null ? 0x4f8f9a : n <= 2 ? 0xd0402f : n <= 4 ? 0xe0a23a : 0x57b374) : 0x22273f);
    for (const [name, screen] of screens) {
      const a = data.agents.find((x) => x.name === name)?.activity ?? "idle";
      const p = people.get(name), home = p && Math.abs(p.body.x - desks[name]!.x) < 2 && Math.abs(p.body.y - desks[name]!.y) < 2;
      box(screen.clear(), 0, 0, 11, 8, home && a !== "idle" ? { thinking: 0x7f8fd0, reading: 0x6fb8e0, writing: 0x6fd09f, running: 0xc08fe0, reviewing: 0xa58ff0, waiting: 0xf08a6a, meeting: 0x39406a }[a] : 0x39406a);
    }
  };
  const resize = () => {
    const w = Math.max(host.clientWidth, 200);
    scale = w / W;
    app.renderer.resize(w, Math.round(H * scale));
    world.scale.set(scale);
    labels.visible = scale > 1.05;
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  app.ticker.add((t) => {
    const dt = Math.min(t.deltaMS / 1000, 0.1);
    clock += dt;
    for (const p of people.values()) { p.tick(dt, still.matches); p.tag.position.set(p.body.x * scale, (p.body.y + (p.body.y === 212 ? 8 : desks[p.state.name]?.y === p.body.y ? 26 : 3)) * scale); }
    for (const c of captions) c.t.position.set(c.x * scale, c.y * scale);
    drawLive();
  });

  return {
    update(d) {
      data = d;
      for (const a of d.agents) {
        const p = people.get(a.name);
        if (p) p.update(a, still.matches || document.hidden);
        else { const n = new Person(a); people.set(a.name, n); stuff.addChild(n.body); labels.addChild(n.tag); }
      }
    },
    destroy() { observer.disconnect(); app.destroy(true, { children: true }); },
  };
}
