import { Container, Sprite, type Texture } from "pixi.js";
import type { AgentState } from "../../../server/core/types.ts";
import { lookOf } from "../game/looks.ts";
import { bubble, bubbleFrames, nameTag, pointer, type BubbleKind } from "./bubbles.ts";
import { asSeen, waitsForTurn } from "./doing.ts";
import { route, type Ground, type Seat, type Spot, type Step } from "./layout.ts";
import { CELL, drawPerson, type Arms, type Pose } from "./person.ts";
import { Pix } from "./pix.ts";
import { texture } from "./texture.ts";

const SPEED = 84, BREAK = 14;
const shared = new Map<string, Texture>();
const once = (key: string, draw: () => Pix) => { let t = shared.get(key); if (!t || t.destroyed) shared.set(key, (t = texture(draw()))); return t; };

/** Someone on the floor: where they are, and how they look doing it. */
export class Person {
  readonly body = new Container();
  readonly tag = new Sprite();
  readonly bubble = new Sprite();
  state: AgentState;
  x: number; y: number;
  /** The desk or chair they are at while something is reported. It gets some light. */
  station: Spot | null = null;
  /** Leaving by the elevator, and then out of the building. */
  leaving = false; gone = false;
  get walking(): boolean { return this.steps.length > 0; }
  /** True while the elevator doors should be open for them. */
  get atLift(): boolean { const l = this.layout.lift; return this.wait > 0 ? this.wait < 0.5 : this.walking && Math.abs(this.x - l.x) < 3 && this.y < this.layout.corridor - 2; }
  /** Set when the page's own buttons need to follow. */
  moved = true;
  /** Never dozes off, for someone at the front desk. */
  alert = false;
  /** Something they want to show while they are free. */
  sign: BubbleKind | null = null;
  private readonly me = new Sprite();
  private readonly shade = new Sprite();
  private readonly arrow = new Sprite();
  private readonly layout: Ground;
  private readonly index: number;
  private readonly poses = new Map<string, Texture>();
  /** Where they belong now, where they are heading, and the last place they settled. */
  private base: Spot;
  private spot: Spot;
  private at: Spot;
  private depth: number;
  private steps: Step[] = [];
  private called: Spot | null = null;
  private stay = 0;
  /** Seconds before they step out of the elevator, so a group does not arrive as one. */
  private wait = 0;
  private greet = 0;
  private walked = 0;
  private idleFor = 0;
  private last = "";

  /** With `enter`, they come in by the elevator after that many seconds. A new hire says hello on the way. */
  constructor(state: AgentState, layout: Ground, index: number, base: Spot, enter: number | null = null, isNew = false) {
    this.state = asSeen(state); this.layout = layout; this.index = index; this.base = base;
    this.spot = this.at = enter === null ? base : layout.lift; this.depth = this.spot.way.length;
    this.x = this.spot.x; this.y = this.spot.y;
    this.shade.texture = once("shade", () => new Pix(18, 6).at(9, 3).shadow(0, 0, 7, 2, 0.3));
    this.shade.position.set(-9, -4);
    this.arrow.texture = once("pointer", pointer);
    this.body.addChild(this.shade, this.me);
    if (enter !== null) { this.wait = enter; this.greet = isNew ? 5 : 0; this.body.visible = this.tag.visible = enter <= 0; this.go(false); }
  }
  update(state: AgentState, base: Spot, jump: boolean) {
    if (state.activity !== "idle") { this.idleFor = 0; this.called = null; }
    this.state = asSeen(state); this.base = base; this.leaving = false;
    this.go(jump);
  }
  /** Call someone somewhere for a moment, or with null let them get back. Without a place of its own, a celebration happens where they are. */
  send(to: Spot | null | undefined, jump: boolean) { this.called = to === undefined ? this.base : to; this.go(jump); }
  leave(jump: boolean) {
    this.leaving = true; this.called = null; this.base = this.layout.lift;
    this.state = { ...this.state, activity: "idle", detail: "", taskId: null };
    this.go(jump);
    if (jump) this.gone = true;
  }
  cheer(clock: number) { this.stay = clock + 2.2; }
  redress() { for (const t of this.poses.values()) t.destroy(true); this.poses.clear(); this.last = ""; }
  destroy() { this.redress(); this.body.destroy({ children: true }); this.tag.destroy(); this.bubble.destroy(); }

  private go(jump: boolean) {
    const to = this.called ?? this.base;
    if (jump) this.wait = this.greet = 0;
    if (to === this.spot) return;
    if (jump) { this.steps = []; this.x = to.x; this.y = to.y; this.depth = to.way.length; this.moved = true; this.spot = this.at = to; return; }
    // Turned around on the way: start from the stretch being walked right now.
    const next = this.steps[0], leaving = next && next.spot !== this.spot;
    this.steps = route(next ? next.spot : this.spot, next ? next.depth + (leaving ? 1 : 0) : this.depth, to);
    this.spot = to;
  }

  /** Returns true when the picture changed. */
  tick(dt: number, clock: number, still: boolean, paused: boolean, chosen: boolean): boolean {
    if (this.wait > 0) { this.wait -= dt; if (this.wait > 0) return false; this.body.visible = this.tag.visible = true; this.last = ""; }
    if (this.greet > 0) this.greet -= dt;
    const cheering = this.stay > clock, turn = waitsForTurn(this.state), asleep = !turn && !this.alert && (paused || this.idleFor > BREAK * 4);
    const a = this.state.activity, next = cheering ? undefined : this.steps[0];
    // A cheer happens on the spot, even when the next place is already known.
    const settled = this.at.x === this.x && this.at.y === this.y, place = settled ? this.at.seat : "stand";
    let pose: Pose, flip = false;
    if (next) {
      const dx = next.x - this.x, dy = next.y - this.y, d = Math.hypot(dx, dy), move = SPEED * dt;
      if (d <= move) { this.x = next.x; this.y = next.y; this.steps.shift(); if (!this.steps.length) { this.depth = this.spot.way.length; this.at = this.spot; } }
      else { this.x += (dx / d) * move; this.y += (dy / d) * move; }
      this.walked += dt; this.moved = true;
      const beat = Math.floor(this.walked * 8) % 4, view = Math.abs(dx) > Math.abs(dy) ? "side" : dy < 0 ? "back" : "front";
      flip = view === "side" && dx < 0;
      pose = { view, legs: beat === 0 ? "step1" : beat === 2 ? "step2" : "stand", arms: beat === 0 ? "swing1" : beat === 2 ? "swing2" : "down" };
    } else {
      this.idleFor = a === "idle" ? this.idleFor + dt : 0;
      pose = this.sitting(place, clock + this.index * 2.7, still, asleep, turn, cheering);
      flip = place === "right";
    }
    this.station = !next && a !== "idle" && (this.spot.seat === "desk" || this.spot === this.layout.reading || a === "reading") ? this.spot : null;
    if (this.leaving && !this.steps.length) this.gone = true;

    const x = Math.round(this.x), hop = pose.arms === "cheer" && !still && place === "stand" ? Math.floor(clock * 5 + this.index) % 2 : 0, y = Math.round(this.y);
    let kind: BubbleKind | null = null;
    if (cheering) kind = "done";
    else if (this.called && !next) kind = "star";
    else if (!next && a !== "idle") kind = a;
    else if (this.greet > 0) kind = "hello";
    else if (!next && turn) kind = "turn";
    else if (!next && this.sign) kind = this.sign;
    else if (!next && asleep) kind = "asleep";
    const frame = !kind ? 0 : still ? bubbleFrames(kind) - 1 : Math.floor(clock * (kind === "asleep" || kind === "turn" ? 0.8 : 2.2)) % bubbleFrames(kind);
    const bob = kind === "waiting" && !still ? Math.floor(clock * 2.5) % 2 : 0;
    const key = [x, y, hop, flip, JSON.stringify(pose), kind, frame, bob, chosen, chosen && !still ? Math.floor(clock * 2) % 2 : 0].join();
    if (key === this.last) return false;
    this.last = key;

    const seat = next ? "" : place;
    this.me.texture = this.posed(pose);
    this.me.scale.x = flip ? -1 : 1;
    this.me.position.set(flip ? CELL.x : -CELL.x, -CELL.y - hop);
    this.shade.visible = !seat || seat === "stand";
    this.body.position.set(x, y);
    // Sofas and chairs stand in front of their seats, so sitters go on top of them.
    this.body.zIndex = seat === "sofa" || (this.spot.seat === "sofa" && this.steps.length < 2) ? y + 6 : y;
    const visitor = this.state.hired === "contract" || this.state.hired === "intern", tag = (this.tag.texture = once(`tag${this.state.name}${chosen}${visitor}`, () => nameTag(this.state.name, chosen, visitor)));
    this.tag.position.set(Math.max(4, Math.min(this.layout.w - 4 - tag.width, x - Math.round(tag.width / 2))), y + (seat === "desk" ? 13 : seat === "sofa" ? 7 : seat === "behind" ? 26 : 2) + (settled ? this.at.low ?? 0 : 0));
    const top = y - (pose.legs === "none" ? 30 : 32);
    this.bubble.visible = !!kind || chosen;
    if (kind) { this.bubble.texture = once(`${kind}${frame}`, () => bubble(kind, frame)); if (kind === "asleep" && seat !== "desk") this.bubble.position.set(x + 8, top - 5); else if (settled && this.at.beside) this.bubble.position.set(x + 11, top + 1 - bob); else this.bubble.position.set(x + 4, top - 14 - bob); }
    else if (chosen) { this.bubble.texture = once("pointer", pointer); this.bubble.position.set(x - 5, top - 9 - (still ? 0 : Math.floor(clock * 2) % 2)); }
    return true;
  }
  private posed(pose: Pose): Texture {
    const key = JSON.stringify(pose);
    let t = this.poses.get(key);
    if (!t) this.poses.set(key, (t = texture(drawPerson(lookOf(this.state.name), pose, this.state.hired === "contract" || this.state.hired === "intern"))));
    return t;
  }
  private sitting(seat: Seat, t: number, still: boolean, asleep: boolean, turn: boolean, cheering: boolean): Pose {
    const a = this.state.activity;
    const legs = seat === "desk" ? "none" : seat === "stand" ? "stand" : "sit";
    const view = seat === "left" || seat === "right" ? "side" : "front";
    const eyes = !still && t % 3.7 < 0.13 ? "shut" : "open";
    if (cheering) return { view, legs, arms: "cheer", eyes: "happy" };
    if (this.called) return { view, legs, arms: still || Math.floor(t * 2.5) % 2 ? "cheer" : "down", eyes: "happy" };
    const on = (n: number, rate: number) => !still && Math.floor(t * rate) % n === 1;
    switch (a) {
      case "thinking": return { view, legs, arms: "chin", eyes };
      case "reading": return { view, legs, arms: !still && t % 2.6 < 0.28 ? "book2" : "book1", eyes: "down" };
      case "writing": return { view, legs, arms: on(2, 9) && t % 5 < 4.2 ? "type2" : "type1", eyes };
      case "running": return { view, legs, arms: "type1", eyes: eyes === "open" ? "down" : eyes };
      case "reviewing": return { view, legs, arms: on(2, 0.9) ? "lens2" : "lens1", eyes: "down" };
      case "waiting": return { view, legs, arms: "raise", eyes };
      // One person talks at a time.
      case "meeting": return { view, legs, arms: Math.floor((still ? 0 : t - this.index * 2.7) / 1.6) % 2 === this.index % 2 ? "talk" : view === "side" ? "down" : "lap", eyes };
    }
    // A break: hands down, a sip now and then, and in the end a nap.
    if (asleep) return { view, legs, arms: "lap", eyes: "shut", nod: !still && t % 3 < 1.5 ? 1 : 0 };
    if (turn) return { view, legs, arms: "lap", eyes };
    // Never with raised arms, which would look like waiting for the owner.
    const beat = still ? 0 : t % BREAK, humming = beat > 11;
    const arms: Arms = beat > 6 && beat < 7 ? "mug" : beat >= 7 && beat < 8.4 ? "sip" : beat >= 8.4 && beat < 10 ? "mug" : "lap";
    return { view, legs, arms, eyes: arms === "sip" ? "shut" : humming ? "happy" : eyes, nod: humming ? Math.floor(t * 2) % 2 : 0 };
  }
}
