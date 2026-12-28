import type { Level } from "../../../server/game/types.ts";

/** Progress through the current level. `pending` is work that still waits for a merge. */
export function XpBar({ level, label, pending = 0 }: { level: Level; label: string; pending?: number }) {
  const size = level.to - level.from, part = (xp: number) => `${Math.min(100, (Math.max(0, xp) / size) * 100)}%`;
  return (
    <span className="xp" role="img" aria-label={`${label}: ${level.xp - level.from} of ${size} to level ${level.level + 1}${pending ? `, ${pending} more waiting for a merge` : ""}`}>
      {pending > 0 && <i className="pending" style={{ width: part(level.xp - level.from + pending) }} />}
      <i style={{ width: part(level.xp - level.from) }} />
    </span>
  );
}
