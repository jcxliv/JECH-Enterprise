import { CHIEF } from "../../../server/core/names.ts";
import type { AgentState } from "../../../server/core/types.ts";
import { beacon, companySign, decor, entrance, frontDesk, frontLight, mainLift, thing } from "../floor/furniture.ts";
import type { Ground, Spot } from "../floor/layout.ts";
import type { Kind } from "../floor/Picture.tsx";
import { paintLight, paintRooms, phaseOf, sky, wallTone, type Lamp } from "../floor/rooms.ts";
import { SCREEN } from "../floor/scene.ts";
import { Stage, type Placer } from "../floor/stage.ts";

// The ground floor: the front desk with Valerie, the elevator, and a place to
// sit for people of the company who are on no open floor.

export interface LobbyData {
  /** Valerie is working on an answer. */
  busy: boolean;
  /** Suggestions the owner has not answered. */
  ideas: number;
  /** Everything that waits for the owner, on any floor. */
  needs: number;
  /** One color for each floor's lamp over the elevator, top floor last. */
  lamps: string[];
  /** Employees who are on no open floor. */
  guests: { name: string; title: string }[];
}
export interface LobbyScene { update(d: LobbyData): void; destroy(): void }

interface Hall extends Ground { sign: { x: number; y: number }; desk: { x: number; y: number }; chief: Spot; seats: Spot[]; street: number }
const at = (x: number, y: number, seat: Spot["seat"], ...way: [number, number][]): Spot => ({ x, y, seat, way });

const wide: Hall = {
  w: 480, h: 150, corridor: 132, rooms: [{ id: "lobby", x: 4, y: 4, w: 472, h: 142, wall: 52, windows: [94, 344, 386] }], doors: [],
  lift: at(30, 60, "stand", [30, 132]), sign: { x: 220, y: 24 }, desk: { x: 220, y: 112 }, chief: { ...at(220, 95, "desk"), low: 9 }, street: 442,
  seats: [at(330, 108, "sofa", [300, 132], [300, 122]), at(358, 108, "sofa", [300, 132], [300, 122]), at(386, 108, "sofa", [300, 132], [300, 122])],
  things: [{ id: "coffee", x: 108, y: 92 }, { id: "bigplant", x: 152, y: 112 }, { id: "bigplant", x: 288, y: 112 }, { id: "sofa", x: 358, y: 112 }, { id: "lowtable", x: 358, y: 136 }, { id: "plant", x: 424, y: 112 }, { id: "plant", x: 60, y: 82 }],
  decor: [{ id: "clock", x: 62, y: 28 }],
  lamps: [{ x: 60, y: 60, r: 70 }, { x: 140, y: 100, r: 90 }, { x: 220, y: 80, r: 110 }, { x: 320, y: 100, r: 90 }, { x: 410, y: 80, r: 80 }],
  rugs: [{ x: 172, y: 116, w: 96, h: 26, color: "#8f3f45", trim: "#e0a857" }, { x: 306, y: 100, w: 104, h: 40, color: "#3f7268", trim: "#a6d0b2" }],
};
const tall: Hall = {
  w: 240, h: 176, corridor: 158, rooms: [{ id: "lobby", x: 4, y: 4, w: 232, h: 168, wall: 52 }], doors: [],
  lift: at(26, 60, "stand", [26, 158]), sign: { x: 140, y: 24 }, desk: { x: 120, y: 118 }, chief: { ...at(120, 101, "desk"), low: 9 }, street: 0,
  seats: [at(208, 112, "sofa", [186, 158], [186, 126]), at(208, 158, "sofa", [186, 158])],
  things: [{ id: "bigplant", x: 54, y: 112 }, { id: "plant", x: 184, y: 84 }, { id: "guest", x: 208, y: 116 }, { id: "guest", x: 208, y: 162 }, { id: "plant", x: 18, y: 168 }],
  decor: [],
  lamps: [{ x: 40, y: 70, r: 70 }, { x: 120, y: 90, r: 100 }, { x: 200, y: 110, r: 80 }, { x: 60, y: 150, r: 70 }],
  rugs: [{ x: 72, y: 124, w: 96, h: 40, color: "#8f3f45", trim: "#e0a857" }],
};
export const halls: Record<Kind, Hall> = { wide, tall };

export async function createLobby(host: HTMLElement, kind: Kind, place: Placer): Promise<LobbyScene> {
  const hall = halls[kind], stage = await Stage.open(host, hall, place), { people } = stage, wall = hall.rooms[0]!.y + hall.rooms[0]!.wall;
  let data: LobbyData = { busy: false, ideas: 0, needs: 0, lamps: [], guests: [] }, first = true;
  const slot: Stage["slot"] = (...a) => stage.slot(...a);
  hall.things.forEach((t, i) => slot(`${t.id}${i}`, "", () => thing(t.id), t.x, t.y));
  slot("sign", "", () => companySign("JECH Enterprise"), hall.sign.x, hall.sign.y, 1);

  const repaint = () => {
    const { now } = stage, phase = phaseOf(now.getHours()), chief = people.get(CHIEF), lit: Lamp[] = [];
    // Her lamp is on while she works, and the one over the papers while something waits.
    if (chief?.station) lit.push({ x: hall.chief.x, y: hall.chief.y, r: 48 });
    if (data.needs) lit.push({ x: hall.desk.x - 28, y: hall.desk.y - 24, r: 30 });
    stage.paintGround(phase, () => {
      const p = paintRooms(hall, phase, () => true);
      for (const t of hall.things) p.shadow(t.x + 1, t.y - 1, t.id === "sofa" ? 48 : t.id === "coffee" ? 30 : 9, 3);
      return p.shadow(hall.desk.x + 1, hall.desk.y - 1, 53, 4);
    });
    stage.paintLight(`${phase}${JSON.stringify(lit)}`, (p) => paintLight(p, hall, phase, false, lit), wallTone(phase, false));
    if (hall.street) slot("entrance", phase, () => entrance((p, x, y, w, h) => sky(p, x, y, w, h, phase, 5)), hall.street, wall, 1);
    for (const [i, d] of hall.decor.entries()) slot(`decor${i}`, d.id === "clock" ? `${now.getHours()}:${now.getMinutes()}` : "", () => decor(d.id, now), d.x, d.y, 1);
    const color = data.busy ? SCREEN.thinking! : "";
    slot("screen", color, () => (color ? frontLight(color) : null), hall.desk.x, hall.desk.y, hall.desk.y + 0.1);
  };
  stage.onLook = ({ settle }) => {
    if (settle) repaint();
    const open = [...people.values()].some((p) => p.atLift);
    slot("lift", `${open}${data.lamps}`, () => mainLift(open, data.lamps), hall.lift.x, wall, 2);
    const on = data.needs > 0 && (stage.still || Math.floor(stage.clock * 1.6) % 2 === 0);
    slot("beacon", String(on), () => beacon(on), hall.desk.x - 42, hall.desk.y - 27, hall.desk.y + 0.2);
  };
  stage.wake();
  const person = (name: string, more: Partial<AgentState> = {}): AgentState => ({ name, role: "manager", activity: "idle", detail: "", taskId: null, ...more });
  return {
    update(d) {
      data = d;
      const chief = person(CHIEF, d.busy ? { activity: "thinking" } : {});
      if (!people.has(CHIEF)) stage.arrive(chief, 0, hall.chief, null).alert = true;
      const valerie = people.get(CHIEF)!;
      valerie.sign = d.ideas ? "idea" : null;
      valerie.update(chief, hall.chief, stage.jump);
      const sitting = d.guests.slice(0, hall.seats.length);
      for (const [name, p] of people) if (name !== CHIEF && !p.leaving && !sitting.some((g) => g.name === name)) { p.leave(stage.jump); if (stage.jump) stage.remove(name); }
      sitting.forEach((g, i) => { const p = people.get(g.name), a = person(g.name); if (p) p.update(a, hall.seats[i]!, stage.jump); else stage.arrive(a, i + 1, hall.seats[i]!, first || stage.jump ? null : 0.6 + i * 0.9); });
      first = false;
      slot("desk", String(d.needs), () => frontDesk(d.needs), hall.desk.x, hall.desk.y);
      repaint(); stage.draw();
    },
    destroy() { stage.destroy(); },
  };
}
