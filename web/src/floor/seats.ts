import type { AgentState } from "../../../server/core/types.ts";
import { isScout } from "./doing.ts";
import type { Layout, Post, Spot } from "./layout.ts";

/**
 * Who sits where. The core team have places of their own. Everyone else shares:
 * a desk while they build and the reading chair while they advise. Employees
 * keep the same seat for breaks. Visitors take whichever chair is free.
 */
export class Seats {
  private readonly held = new Map<Spot, string>();
  private readonly layout: Layout;
  private readonly postOf: (name: string) => Post | undefined;
  constructor(layout: Layout, postOf: (name: string) => Post | undefined) { this.layout = layout; this.postOf = postOf; }

  private take(name: string, spots: Spot[]): Spot | undefined {
    const spot = spots.find((s) => this.held.get(s) === name) ?? spots.find((s) => !this.held.has(s));
    if (spot) this.held.set(spot, name);
    return spot;
  }
  private drop(name: string, spots: Spot[]) { for (const s of spots) if (this.held.get(s) === name) this.held.delete(s); }

  /** Give back what someone no longer needs. Do this for everyone before asking where anyone goes. */
  release(a: AgentState): void {
    if (a.activity !== "meeting") this.drop(a.name, this.table);
    if (onBreak(a)) this.drop(a.name, [...this.layout.spare, this.layout.reading]);
    else if (a.hired === "contract" && !isScout(a)) this.drop(a.name, [...this.layout.visitors, ...this.layout.free]);
  }
  leave(name: string): void { for (const [s, who] of this.held) if (who === name) this.held.delete(s); }

  for(a: AgentState): Spot {
    const l = this.layout, post = this.postOf(a.name);
    if (a.activity === "meeting") { const seat = post === "Morgan" ? l.table.Morgan : this.take(a.name, post === "Sam" ? [...this.table].reverse() : this.table); if (seat) return seat; }
    if (a.hired === "intern") return this.take(a.name, l.interns) ?? this.spare;
    if (post) return (onBreak(a) ? l.sofa[post] : undefined) ?? l.desks[post]!;
    // Investigators often come together, and read side by side in the visitors' chairs.
    const place = onBreak(a) || isScout(a) ? undefined : this.take(a.name, a.role === "adviser" ? [l.reading] : l.spare);
    return place ?? this.take(a.name, a.hired === "contract" ? [...l.visitors, ...l.free] : [...l.free, ...l.visitors]) ?? this.spare;
  }
  private get table(): Spot[] { return [this.layout.table.Robin!, this.layout.table.Sam!]; }
  /** Only if there are more people than places, which the platform does not allow. */
  private get spare(): Spot { return this.layout.party.Sam!; }
}
const onBreak = (a: AgentState) => a.activity === "idle" && a.taskId === null;
