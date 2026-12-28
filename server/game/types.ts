export interface Level { xp: number; level: number; /** XP at the start of this level. */ from: number; /** XP needed for the next level. */ to: number }
export interface Progress {
  floor: Level;
  /** XP waiting for the owner to merge the work that earned it. */
  pending: number;
}
