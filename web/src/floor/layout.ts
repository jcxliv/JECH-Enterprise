// Where everything stands. There is a wide floor for desktops and a tall one
// for phones; both show the same rooms and mean the same things.

export type RoomId = "manager" | "meeting" | "review" | "archive" | "open" | "arcade" | "power";
/** A room's back wall fills the top `wall` pixels of its box. */
export interface Room { id: RoomId; x: number; y: number; w: number; h: number; wall: number; sign?: string; /** Middle of the doorway in its own back wall. */ door?: number; windows?: number[] }
export type Seat = "desk" | "sofa" | "left" | "right" | "behind" | "stand";
export interface Spot { x: number; y: number; seat: Seat; /** Walked in order when coming from the corridor. */ way: [number, number][] }
export interface Place { id: string; x: number; y: number }
export interface Layout {
  w: number; h: number; corridor: number;
  rooms: Room[];
  /** Doorways from the open floor up into the top rooms. */
  doors: { x: number; sign: string }[];
  desks: Record<string, Spot>; table: Record<string, Spot>; sofa: Record<string, Spot>; party: Record<string, Spot>;
  things: Place[];
  /** Things on walls. The y is their middle, except the lift, which stands on the floor. */
  decor: Place[];
  /** Lamps that come on in the evening, with how far they reach. */
  lamps: { x: number; y: number; r: number }[];
  /** Flat rugs, painted on the floor. */
  rugs: { x: number; y: number; w: number; h: number; color: string; trim: string }[];
  sign: { x: number; y: number; w: number };
  tray: { x: number; y: number }; beacon: { x: number; y: number }; shelf: { x: number; y: number }; battery: { x: number; y: number };
}

const at = (x: number, y: number, seat: Seat, ...way: [number, number][]): Spot => ({ x, y, seat, way });

const wide: Layout = {
  w: 480, h: 272, corridor: 152,
  rooms: [
    { id: "manager", x: 4, y: 4, w: 108, h: 98, wall: 32, windows: [40, 78] },
    { id: "meeting", x: 116, y: 4, w: 156, h: 98, wall: 32, windows: [138, 250] },
    { id: "review", x: 276, y: 4, w: 112, h: 98, wall: 32, windows: [297, 335] },
    { id: "archive", x: 392, y: 4, w: 84, h: 98, wall: 32 },
    { id: "open", x: 4, y: 106, w: 472, h: 162, wall: 26 },
    { id: "arcade", x: 330, y: 178, w: 82, h: 90, wall: 26, door: 371, sign: "Arcade" },
    { id: "power", x: 416, y: 178, w: 60, h: 90, wall: 26, sign: "Power" },
  ],
  doors: [{ x: 94, sign: "Manager" }, { x: 150, sign: "Meeting" }, { x: 296, sign: "Review" }, { x: 436, sign: "Archive" }],
  desks: {
    Morgan: at(46, 79, "desk", [94, 152], [94, 64]), Quinn: at(334, 79, "desk", [296, 152], [296, 64]),
    Robin: at(64, 201, "desk", [64, 152]), Sam: at(160, 201, "desk", [160, 152]),
  },
  table: {
    Morgan: at(162, 82, "left", [150, 152], [150, 92]), Robin: at(226, 82, "right", [150, 152], [150, 97], [234, 97]), Sam: at(194, 68, "behind", [150, 152], [150, 60]),
  },
  sofa: { Robin: at(234, 217, "sofa", [206, 152], [206, 230]), Sam: at(262, 217, "sofa", [206, 152], [206, 232]), Quinn: at(290, 217, "sofa", [206, 152], [206, 234]) },
  party: { Morgan: at(146, 160, "stand"), Robin: at(184, 164, "stand"), Sam: at(218, 164, "stand"), Quinn: at(252, 160, "stand") },
  things: [
    { id: "desk:Morgan", x: 46, y: 88 }, { id: "desk:Quinn", x: 334, y: 88 }, { id: "desk:Robin", x: 64, y: 210 }, { id: "desk:Sam", x: 160, y: 210 },
    { id: "chair", x: 46, y: 78 }, { id: "chair", x: 334, y: 78 }, { id: "chair", x: 64, y: 200 }, { id: "chair", x: 160, y: 200 },
    { id: "cabinet", x: 15, y: 50 }, { id: "bigplant", x: 102, y: 48 }, { id: "plant", x: 126, y: 98 }, { id: "bigplant", x: 262, y: 50 }, { id: "plant", x: 286, y: 98 },
    { id: "table", x: 194, y: 92 }, { id: "stool", x: 162, y: 81 }, { id: "stool", x: 226, y: 81 }, { id: "stool", x: 194, y: 70 },
    { id: "boxes", x: 463, y: 97 }, { id: "ladder", x: 400, y: 60 },
    { id: "coffee", x: 340, y: 142 }, { id: "cooler", x: 466, y: 146 }, { id: "plant", x: 14, y: 176 }, { id: "copier", x: 20, y: 256 }, { id: "sideboard", x: 112, y: 262 }, { id: "bigplant", x: 192, y: 262 },
    { id: "sofa", x: 262, y: 221 }, { id: "lowtable", x: 262, y: 252 }, { id: "lamp", x: 318, y: 216 }, { id: "plant", x: 316, y: 263 }, { id: "rack", x: 465, y: 262 },
    { id: "case", x: 392, y: 141 }, { id: "tank", x: 112, y: 206 }, { id: "cat", x: 226, y: 260 },
    { id: "cabinet1", x: 344, y: 226 }, { id: "cabinet2", x: 400, y: 226 }, { id: "seat", x: 348, y: 244 }, { id: "claw", x: 398, y: 263 }, { id: "beanbag", x: 346, y: 263 }, { id: "crates", x: 370, y: 254 },
    { id: "garden", x: 112, y: 168 }, { id: "garden", x: 262, y: 140 }, { id: "garden", x: 262, y: 196 }, { id: "tree", x: 418, y: 98 }, { id: "garden", x: 64, y: 262 }, { id: "garden", x: 158, y: 262 },
  ],
  decor: [{ id: "elevator", x: 24, y: 131 }, { id: "poster0", x: 60, y: 118 }, { id: "poster1", x: 122, y: 118 }, { id: "clock", x: 266, y: 116 }, { id: "whiteboard", x: 194, y: 18 }],
  lamps: [{ x: 48, y: 74, r: 62 }, { x: 194, y: 72, r: 84 }, { x: 332, y: 74, r: 62 }, { x: 434, y: 66, r: 54 }, { x: 80, y: 156, r: 74 }, { x: 210, y: 156, r: 80 }, { x: 350, y: 148, r: 72 }, { x: 452, y: 148, r: 48 }, { x: 318, y: 206, r: 80 }, { x: 110, y: 236, r: 70 }],
  rugs: [
    { x: 14, y: 42, w: 64, h: 52, color: "#8f3f45", trim: "#e0a857" }, { x: 306, y: 42, w: 56, h: 52, color: "#54407c", trim: "#b59ad6" },
    { x: 28, y: 174, w: 72, h: 46, color: "#4f8a78", trim: "#a9d3a8" }, { x: 124, y: 174, w: 72, h: 46, color: "#c07a3e", trim: "#f0c778" },
    { x: 206, y: 194, w: 112, h: 66, color: "#a9485a", trim: "#f0b48a" },
  ],
  sign: { x: 208, y: 119, w: 84 }, tray: { x: 374, y: 90 }, beacon: { x: 374, y: 20 }, shelf: { x: 438, y: 70 }, battery: { x: 440, y: 240 },
};

const tall: Layout = {
  w: 240, h: 366, corridor: 140,
  rooms: [
    { id: "manager", x: 4, y: 4, w: 106, h: 92, wall: 32, windows: [40, 78] },
    { id: "meeting", x: 114, y: 4, w: 122, h: 92, wall: 32, windows: [215] },
    { id: "open", x: 4, y: 100, w: 232, h: 176, wall: 26 },
    { id: "review", x: 4, y: 280, w: 104, h: 82, wall: 26, door: 78, sign: "Review" },
    { id: "archive", x: 112, y: 280, w: 62, h: 82, wall: 26, sign: "Archive" },
    { id: "arcade", x: 178, y: 280, w: 58, h: 82, wall: 26, door: 207, sign: "Arcade" },
  ],
  doors: [{ x: 84, sign: "Manager" }, { x: 140, sign: "Meeting" }],
  desks: {
    Morgan: at(42, 74, "desk", [84, 140], [84, 60]), Quinn: at(36, 336, "desk", [75, 140], [75, 214], [80, 230], [78, 264], [78, 318]),
    Robin: at(36, 183, "desk", [36, 140]), Sam: at(112, 183, "desk", [112, 140]),
  },
  table: {
    Morgan: at(146, 76, "left", [140, 140], [140, 86]), Robin: at(208, 76, "right", [140, 140], [140, 91], [214, 91]), Sam: at(177, 62, "behind", [140, 140], [140, 54]),
  },
  sofa: { Robin: at(118, 236, "sofa", [75, 140], [75, 214], [88, 246]), Sam: at(146, 236, "sofa", [75, 140], [75, 214], [88, 248]), Quinn: at(174, 236, "sofa", [75, 140], [75, 214], [88, 250]) },
  party: { Morgan: at(46, 148, "stand"), Robin: at(84, 152, "stand"), Sam: at(118, 152, "stand"), Quinn: at(152, 148, "stand") },
  things: [
    { id: "desk:Morgan", x: 42, y: 83 }, { id: "desk:Quinn", x: 36, y: 345 }, { id: "desk:Robin", x: 36, y: 192 }, { id: "desk:Sam", x: 112, y: 192 },
    { id: "chair", x: 42, y: 73 }, { id: "chair", x: 36, y: 335 }, { id: "chair", x: 36, y: 182 }, { id: "chair", x: 112, y: 182 },
    { id: "cabinet", x: 15, y: 48 }, { id: "bigplant", x: 101, y: 48 }, { id: "table", x: 177, y: 86 }, { id: "stool", x: 146, y: 75 }, { id: "stool", x: 208, y: 75 }, { id: "stool", x: 177, y: 64 }, { id: "bigplant", x: 227, y: 52 },
    { id: "plant", x: 14, y: 222 }, { id: "coffee", x: 34, y: 264 }, { id: "cooler", x: 226, y: 224 },
    { id: "sofa", x: 146, y: 240 }, { id: "lowtable", x: 146, y: 270 }, { id: "lamp", x: 204, y: 231 },
    { id: "case", x: 217, y: 270 }, { id: "tank", x: 166, y: 194 }, { id: "cat", x: 182, y: 272 },
    { id: "cabinet1", x: 188, y: 326 }, { id: "cabinet2", x: 226, y: 326 }, { id: "seat", x: 191, y: 344 }, { id: "beanbag", x: 218, y: 357 }, { id: "crates", x: 207, y: 352 },
    { id: "garden", x: 90, y: 361 }, { id: "garden", x: 146, y: 212 }, { id: "garden", x: 187, y: 140 },
  ],
  decor: [{ id: "elevator", x: 24, y: 125 }, { id: "clock", x: 52, y: 111 }, { id: "poster1", x: 112, y: 113 }, { id: "whiteboard", x: 160, y: 18 }],
  lamps: [{ x: 44, y: 70, r: 62 }, { x: 177, y: 70, r: 74 }, { x: 60, y: 146, r: 74 }, { x: 176, y: 146, r: 74 }, { x: 204, y: 230, r: 84 }, { x: 60, y: 232, r: 72 }, { x: 42, y: 330, r: 62 }, { x: 143, y: 330, r: 50 }],
  rugs: [
    { x: 11, y: 40, w: 62, h: 50, color: "#8f3f45", trim: "#e0a857" }, { x: 9, y: 310, w: 54, h: 46, color: "#54407c", trim: "#b59ad6" },
    { x: 7, y: 156, w: 58, h: 44, color: "#4f8a78", trim: "#a9d3a8" }, { x: 83, y: 156, w: 58, h: 44, color: "#c07a3e", trim: "#f0c778" },
    { x: 92, y: 214, w: 108, h: 60, color: "#a9485a", trim: "#f0b48a" },
  ],
  sign: { x: 200, y: 113, w: 64 }, tray: { x: 95, y: 340 }, beacon: { x: 99, y: 293 }, shelf: { x: 143, y: 349 }, battery: { x: 208, y: 192 },
};
export const layouts = { wide, tall };

export interface Step { x: number; y: number; spot: Spot; /** How far along the spot's way this step is. */ depth: number }
/**
 * Walk out to the corridor, along it, and in again, skipping any part both
 * ends share. `depth` is how many points of the old spot's way are behind the
 * walker, so someone called away halfway turns around where they are.
 */
export function route(from: Spot, depth: number, to: Spot): Step[] {
  let shared = 0;
  while (shared < depth && to.way[shared] && from.way[shared]![0] === to.way[shared]![0] && from.way[shared]![1] === to.way[shared]![1]) shared++;
  const steps = (spot: Spot) => spot.way.map(([x, y], i): Step => ({ x, y, spot, depth: i }));
  return [...steps(from).slice(Math.max(shared - 1, 0), depth).reverse(), ...steps(to).slice(shared), { x: to.x, y: to.y, spot: to, depth: to.way.length }];
}
