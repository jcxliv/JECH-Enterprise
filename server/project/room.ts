import type { Floor } from "../core/floor.ts";
import type { Store } from "../core/store.ts";

/** Everything the Project tab shows. App sends it requests under /api/project/. */
export class ProjectRoom {
  private readonly store: Store;
  constructor(store: Store) { this.store = store; }

  async get(path: string, _query: URLSearchParams, _floor: Floor): Promise<unknown> { throw new Error(`unknown request ${path}`); }
  async post(path: string, _body: Record<string, unknown>, _floor: Floor): Promise<unknown> { throw new Error(`unknown request ${path}`); }
  /** Stop anything still running, such as previews. Called when the app closes or the floor changes. */
  async close(): Promise<void> { void this.store; }
}
