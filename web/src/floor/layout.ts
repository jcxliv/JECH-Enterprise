// Where everything stands. There is a wide floor for desktops and a tall one
// for phones; both show the same rooms and mean the same things.

export type RoomId = "manager" | "meeting" | "review" | "archive" | "open" | "arcade" | "power" | "lobby";
/** A room's back wall fills the top `wall` pixels of its box. */
export interface Room { id: RoomId; x: number; y: number; w: number; h: number; wall: number; sign?: string; /** Middle of the doorway in its own back wall. */ door?: number; windows?: number[] }
export type Seat = "desk" | "sofa" | "left" | "right" | "behind" | "stand";
export interface Spot { x: number; y: number; seat: Seat; /** Walked in order when coming from the corridor. */ way: [number, number][]; /** Lowers the name a little, so it clears a neighbour's. */ low?: number; /** Puts the bubble beside the head, where someone's name is right above. */ beside?: boolean }
export interface Place { id: string; x: number; y: number }
/**
 * Places of the core team are labelled with the first crew, who had them first.
 * On every other floor the person with the same job sits there.
 */
export type Post = "Morgan" | "Robin" | "Sam" | "Quinn";
export const postsOf = (c: { manager: string; builders: string[]; reviewer: string }): Record<Post, string> => ({ Morgan: c.manager, Robin: c.builders[0]!, Sam: c.builders[1]!, Quinn: c.reviewer });
/** Any picture people walk around in: a floor, or the lobby. */
export interface Ground {
  w: number; h: number; corridor: number;
  rooms: Room[];
  /** Doorways from the open floor up into the top rooms. */
  doors: { x: number; sign: string }[];
  /** Everyone who comes or goes uses the elevator. */
  lift: Spot;
  /** Where an adviser reads, by the lamp. */
  reading?: Spot;
  things: Place[];
  /** Things on walls. The y is their middle. */
  decor: Place[];
  /** Lamps that come on in the evening, with how far they reach. */
  lamps: { x: number; y: number; r: number }[];
  /** Flat rugs, painted on the floor. */
  rugs: { x: number; y: number; w: number; h: number; color: string; trim: string }[];
}
export interface Layout extends Ground {
  /** The core team's own places. At the table, hired people use whichever builder's seat is free. */
  desks: Record<string, Spot>; table: Record<string, Spot>; sofa: Record<string, Spot>; party: Record<string, Spot>;
  /** Shared by whoever needs them: desks for hired builders, and a chair for the adviser who reads. */
  spare: Spot[]; reading: Spot;
  /** Where hired people and visiting contractors spend a break. */
  free: Spot[]; visitors: Spot[];
  sign: { x: number; y: number; w: number };
  /** The quick desk, with room for two interns behind it. */
  counter: { x: number; y: number; w: number }; interns: Spot[];
  tray: { x: number; y: number }; beacon: { x: number; y: number }; shelf: { x: number; y: number }; battery: { x: number; y: number };
}

const at = (x: number, y: number, seat: Seat, ...way: [number, number][]): Spot => ({ x, y, seat, way });

const beside = (spot: Spot): Spot => ({ ...spot, beside: true });
/** The same place, with its name set lower. */
const low = (spot: Spot): Spot => ({ ...spot, low: 11 });

const wide: Layout = {
  w: 480, h: 320, corridor: 152,
  rooms: [
    { id: "manager", x: 4, y: 4, w: 108, h: 98, wall: 32, windows: [40, 78] },
    { id: "meeting", x: 116, y: 4, w: 156, h: 98, wall: 32, windows: [138, 250] },
    { id: "review", x: 276, y: 4, w: 112, h: 98, wall: 32, windows: [297, 335] },
    { id: "archive", x: 392, y: 4, w: 84, h: 98, wall: 32 },
    { id: "open", x: 4, y: 106, w: 472, h: 210, wall: 26 },
    { id: "arcade", x: 330, y: 230, w: 82, h: 86, wall: 26, door: 371, sign: "Arcade" },
    { id: "power", x: 416, y: 230, w: 60, h: 86, wall: 26, sign: "Power" },
  ],
  doors: [{ x: 94, sign: "Manager" }, { x: 150, sign: "Meeting" }, { x: 296, sign: "Review" }, { x: 436, sign: "Archive" }],
  desks: {
    Morgan: at(46, 79, "desk", [94, 152], [94, 64]), Quinn: at(334, 79, "desk", [296, 152], [296, 64]),
    Robin: at(72, 201, "desk", [72, 152]), Sam: at(164, 201, "desk", [164, 152]),
  },
  spare: [at(72, 272, "desk", [118, 152], [118, 238], [72, 238]), at(164, 272, "desk", [118, 152], [118, 238], [164, 238])],
  reading: at(340, 200, "sofa", [365, 152], [365, 216]),
  table: {
    Morgan: at(162, 82, "left", [150, 152], [150, 92]), Robin: at(226, 82, "right", [150, 152], [150, 97], [234, 97]), Sam: at(194, 68, "behind", [150, 152], [150, 60]),
  },
  sofa: { Robin: at(234, 217, "sofa", [206, 152], [206, 230]), Sam: at(262, 217, "sofa", [206, 152], [206, 232]), Quinn: at(290, 217, "sofa", [206, 152], [206, 234]) },
  party: { Morgan: at(146, 160, "stand"), Robin: at(184, 164, "stand"), Sam: at(218, 164, "stand"), Quinn: at(252, 160, "stand") },
  free: [
    at(390, 200, "sofa", [365, 152], [365, 216]), at(230, 292, "sofa", [206, 152], [206, 262]), at(316, 158, "stand", [316, 152]),
    at(294, 292, "sofa", [206, 152], [206, 262], [294, 262]), at(440, 200, "sofa", [365, 152], [365, 216], [440, 216]), at(444, 151, "stand", [444, 152]),
  ],
  visitors: [at(22, 178, "sofa", [38, 152]), at(22, 234, "sofa", [38, 152], [38, 228]), at(22, 290, "sofa", [38, 152], [38, 284])].map(beside),
  lift: at(24, 133, "stand", [24, 152]),
  things: [
    { id: "desk:Morgan", x: 46, y: 88 }, { id: "desk:Quinn", x: 334, y: 88 }, { id: "desk:Robin", x: 72, y: 210 }, { id: "desk:Sam", x: 164, y: 210 }, { id: "desk:one", x: 72, y: 281 }, { id: "desk:two", x: 164, y: 281 },
    { id: "chair", x: 46, y: 78 }, { id: "chair", x: 334, y: 78 }, { id: "chair", x: 72, y: 200 }, { id: "chair", x: 164, y: 200 }, { id: "chair", x: 72, y: 271 }, { id: "chair", x: 164, y: 271 },
    { id: "cabinet", x: 15, y: 50 }, { id: "bigplant", x: 102, y: 48 }, { id: "plant", x: 126, y: 98 }, { id: "bigplant", x: 262, y: 50 }, { id: "plant", x: 286, y: 98 },
    { id: "table", x: 194, y: 92 }, { id: "stool", x: 162, y: 81 }, { id: "stool", x: 226, y: 81 }, { id: "stool", x: 194, y: 70 },
    { id: "boxes", x: 463, y: 97 }, { id: "ladder", x: 400, y: 60 },
    { id: "coffee", x: 340, y: 142 }, { id: "cooler", x: 466, y: 146 }, { id: "copier", x: 118, y: 306 }, { id: "bigplant", x: 198, y: 314 },
    { id: "guest", x: 22, y: 182 }, { id: "guest", x: 22, y: 238 }, { id: "guest", x: 22, y: 294 },
    { id: "sofa", x: 262, y: 221 }, { id: "lowtable", x: 262, y: 250 }, { id: "bean0", x: 230, y: 296 }, { id: "bean1", x: 294, y: 296 }, { id: "plant", x: 317, y: 313 },
    { id: "readlamp", x: 318, y: 207 }, { id: "armchair0", x: 340, y: 204 }, { id: "books", x: 354, y: 208 }, { id: "armchair1", x: 390, y: 204 }, { id: "armchair2", x: 440, y: 204 }, { id: "rack", x: 465, y: 311 },
    { id: "case", x: 392, y: 141 }, { id: "tank", x: 286, y: 188 }, { id: "cat", x: 262, y: 284 },
    { id: "cabinet1", x: 344, y: 278 }, { id: "cabinet2", x: 400, y: 278 }, { id: "seat", x: 348, y: 294 }, { id: "claw", x: 398, y: 312 }, { id: "beanbag", x: 346, y: 312 }, { id: "crates", x: 370, y: 304 },
    { id: "garden", x: 122, y: 139 }, { id: "garden", x: 262, y: 140 }, { id: "garden", x: 238, y: 190 }, { id: "tree", x: 418, y: 98 },
  ],
  decor: [{ id: "poster1", x: 122, y: 118 }, { id: "clock", x: 266, y: 116 }, { id: "whiteboard", x: 194, y: 18 }],
  lamps: [{ x: 48, y: 74, r: 62 }, { x: 194, y: 72, r: 84 }, { x: 332, y: 74, r: 62 }, { x: 434, y: 66, r: 54 }, { x: 80, y: 156, r: 74 }, { x: 210, y: 156, r: 80 }, { x: 350, y: 156, r: 76 }, { x: 446, y: 170, r: 60 }, { x: 318, y: 208, r: 70 }, { x: 118, y: 236, r: 84 }, { x: 262, y: 276, r: 72 }, { x: 40, y: 262, r: 60 }],
  rugs: [
    { x: 14, y: 42, w: 64, h: 52, color: "#8f3f45", trim: "#e0a857" }, { x: 306, y: 42, w: 56, h: 52, color: "#54407c", trim: "#b59ad6" },
    { x: 40, y: 174, w: 64, h: 46, color: "#4f8a78", trim: "#a9d3a8" }, { x: 132, y: 174, w: 64, h: 46, color: "#c07a3e", trim: "#f0c778" },
    { x: 40, y: 245, w: 64, h: 46, color: "#5d6fa3", trim: "#b4c3e8" }, { x: 132, y: 245, w: 64, h: 46, color: "#5d6fa3", trim: "#b4c3e8" },
    { x: 206, y: 194, w: 112, h: 114, color: "#a9485a", trim: "#f0b48a" }, { x: 325, y: 186, w: 132, h: 34, color: "#3f7268", trim: "#a6d0b2" },
  ],
  counter: { x: 60, y: 146, w: 42 }, interns: [at(51, 134, "behind", [94, 152], [94, 135]), low(at(71, 134, "behind", [94, 152], [94, 135]))],
  sign: { x: 208, y: 119, w: 84 }, tray: { x: 374, y: 90 }, beacon: { x: 374, y: 20 }, shelf: { x: 438, y: 70 }, battery: { x: 440, y: 290 },
};

const tall: Layout = {
  w: 240, h: 502, corridor: 140,
  rooms: [
    { id: "manager", x: 4, y: 4, w: 106, h: 92, wall: 32, windows: [40, 78] },
    { id: "meeting", x: 114, y: 4, w: 122, h: 92, wall: 32, windows: [215] },
    { id: "open", x: 4, y: 100, w: 232, h: 312, wall: 26 },
    { id: "review", x: 4, y: 416, w: 104, h: 82, wall: 26, door: 60, sign: "Review" },
    { id: "archive", x: 112, y: 416, w: 62, h: 82, wall: 26, sign: "Archive" },
    { id: "arcade", x: 178, y: 416, w: 58, h: 82, wall: 26, door: 207, sign: "Arcade" },
  ],
  doors: [{ x: 84, sign: "Manager" }, { x: 140, sign: "Meeting" }],
  desks: {
    Morgan: at(42, 74, "desk", [84, 140], [84, 60]), Quinn: at(36, 472, "desk", [222, 140], [222, 350], [146, 350], [60, 350], [60, 454]),
    Robin: at(29, 183, "desk", [29, 140]), Sam: at(81, 183, "desk", [81, 140]),
  },
  spare: [at(133, 183, "desk", [133, 140]), at(185, 183, "desk", [185, 140])],
  reading: at(64, 256, "sofa", [222, 140], [222, 226], [64, 226]),
  table: {
    Morgan: at(146, 76, "left", [140, 140], [140, 86]), Robin: at(208, 76, "right", [140, 140], [140, 91], [214, 91]), Sam: at(177, 62, "behind", [140, 140], [140, 54]),
  },
  sofa: { Robin: at(90, 322, "sofa", [222, 140], [222, 350], [90, 350]), Sam: at(118, 322, "sofa", [222, 140], [222, 350], [118, 350]), Quinn: at(146, 322, "sofa", [222, 140], [222, 350], [146, 350]) },
  party: { Morgan: at(46, 148, "stand"), Robin: at(84, 152, "stand"), Sam: at(118, 152, "stand"), Quinn: at(152, 148, "stand") },
  free: [
    at(196, 322, "sofa", [222, 140], [222, 350], [196, 350]), at(84, 380, "sofa", [222, 140], [222, 350], [84, 350]), at(144, 380, "sofa", [222, 140], [222, 350], [144, 350]),
    at(30, 330, "stand", [222, 140], [222, 350], [30, 350]), low(at(114, 380, "sofa", [222, 140], [222, 350], [114, 350])), low(at(174, 380, "sofa", [222, 140], [222, 350], [174, 350])),
  ],
  visitors: [at(122, 256, "sofa", [222, 140], [222, 226], [122, 226]), at(182, 256, "sofa", [222, 140], [222, 226], [182, 226]), low(at(152, 256, "sofa", [222, 140], [222, 226], [152, 226]))],
  lift: at(24, 127, "stand", [24, 140]),
  things: [
    { id: "desk:Morgan", x: 42, y: 83 }, { id: "desk:Quinn", x: 36, y: 481 }, { id: "desk:Robin", x: 29, y: 192 }, { id: "desk:Sam", x: 81, y: 192 }, { id: "desk:one", x: 133, y: 192 }, { id: "desk:two", x: 185, y: 192 },
    { id: "chair", x: 42, y: 73 }, { id: "chair", x: 36, y: 471 }, { id: "chair", x: 29, y: 182 }, { id: "chair", x: 81, y: 182 }, { id: "chair", x: 133, y: 182 }, { id: "chair", x: 185, y: 182 },
    { id: "cabinet", x: 15, y: 48 }, { id: "bigplant", x: 101, y: 48 }, { id: "table", x: 177, y: 86 }, { id: "stool", x: 146, y: 75 }, { id: "stool", x: 208, y: 75 }, { id: "stool", x: 177, y: 64 }, { id: "bigplant", x: 227, y: 52 },
    { id: "armchair0", x: 64, y: 260 }, { id: "readlamp", x: 88, y: 262 }, { id: "guest", x: 122, y: 260 }, { id: "guest", x: 152, y: 260 }, { id: "guest", x: 182, y: 260 },
    { id: "coffee", x: 36, y: 314 }, { id: "sofa", x: 118, y: 326 }, { id: "armchair1", x: 196, y: 326 },
    { id: "bean0", x: 84, y: 384 }, { id: "bean1", x: 114, y: 384 }, { id: "bean2", x: 144, y: 384 }, { id: "bean3", x: 174, y: 384 },
    { id: "case", x: 214, y: 408 }, { id: "tank", x: 25, y: 402 }, { id: "cat", x: 168, y: 355 },
    { id: "cabinet1", x: 188, y: 462 }, { id: "cabinet2", x: 226, y: 462 }, { id: "seat", x: 191, y: 480 }, { id: "beanbag", x: 218, y: 493 }, { id: "crates", x: 207, y: 488 },
    { id: "garden", x: 90, y: 497 }, { id: "garden", x: 187, y: 138 },
  ],
  decor: [{ id: "clock", x: 52, y: 111 }, { id: "poster1", x: 159, y: 113 }, { id: "whiteboard", x: 160, y: 18 }],
  lamps: [{ x: 44, y: 70, r: 62 }, { x: 177, y: 70, r: 74 }, { x: 60, y: 150, r: 80 }, { x: 176, y: 150, r: 80 }, { x: 80, y: 250, r: 84 }, { x: 170, y: 250, r: 74 }, { x: 60, y: 330, r: 84 }, { x: 170, y: 340, r: 84 }, { x: 42, y: 466, r: 62 }, { x: 143, y: 466, r: 50 }],
  rugs: [
    { x: 11, y: 40, w: 62, h: 50, color: "#8f3f45", trim: "#e0a857" }, { x: 9, y: 446, w: 54, h: 46, color: "#54407c", trim: "#b59ad6" },
    { x: 7, y: 156, w: 44, h: 44, color: "#4f8a78", trim: "#a9d3a8" }, { x: 59, y: 156, w: 44, h: 44, color: "#c07a3e", trim: "#f0c778" }, { x: 111, y: 156, w: 44, h: 44, color: "#5d6fa3", trim: "#b4c3e8" }, { x: 163, y: 156, w: 44, h: 44, color: "#5d6fa3", trim: "#b4c3e8" },
    { x: 48, y: 236, w: 48, h: 34, color: "#3f7268", trim: "#a6d0b2" }, { x: 72, y: 300, w: 138, h: 104, color: "#a9485a", trim: "#f0b48a" },
  ],
  counter: { x: 112, y: 137, w: 32 }, interns: [at(105, 126, "behind", [84, 140], [84, 127]), low(at(120, 126, "behind", [84, 140], [84, 127]))],
  sign: { x: 200, y: 113, w: 64 }, tray: { x: 95, y: 476 }, beacon: { x: 99, y: 429 }, shelf: { x: 143, y: 485 }, battery: { x: 24, y: 264 },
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
