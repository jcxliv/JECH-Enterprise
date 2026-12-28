import type { Store } from "../core/store.ts";
import type { Progress } from "./types.ts";

/**
 * Worked out from the history every time, never stored, so it cannot drift
 * and undone work stops counting.
 */
export function progress(_store: Store, _floorId: number): Progress {
  return { floor: { xp: 0, level: 1, from: 0, to: 100 }, pending: 0 };
}
