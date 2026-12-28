import type { AgentState } from "../../../server/core/types.ts";
import type { Layout, Spot } from "./layout.ts";

/**
 * Who sits where. The core team have places of their own. Everyone else shares:
 * a desk while they build, the reading chair while they advise, and a seat for
 * breaks that stays theirs for as long as they are here.
 */
export class Seats {
  private readonly held = new Map<Spot, string>();
  private readonly layout: Layout;
  constructor(layout: Layout) { this.layout = layout; }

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
  }
  leave(name: string): void { for (const [s, who] of this.held) if (who === name) this.held.delete(s); }

  for(a: AgentState): Spot {
    const l = this.layout, own = l.desks[a.name];
    if (a.activity === "meeting") { const seat = a.role === "manager" ? l.table[a.name] : this.take(a.name, a.name === "Sam" ? [...this.table].reverse() : this.table); if (seat) return seat; }
    if (!a.hired) return (onBreak(a) ? l.sofa[a.name] : undefined) ?? own ?? this.spare;
    const seat = this.take(a.name, a.hired === "contract" ? [...l.visitors, ...l.free] : [...l.free, ...l.visitors]) ?? this.spare;
    return onBreak(a) ? seat : this.take(a.name, a.role === "adviser" ? [l.reading] : l.spare) ?? seat;
  }
  private get table(): Spot[] { return [this.layout.table.Robin!, this.layout.table.Sam!]; }
  /** Only if there are more people than places, which the platform does not allow. */
  private get spare(): Spot { return this.layout.party.Sam!; }
}
const onBreak = (a: AgentState) => a.activity === "idle" && a.taskId === null;
