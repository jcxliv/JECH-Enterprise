import type { OpenState } from "../api.ts";
import { at } from "../place.ts";
import { XpBar } from "./XpBar.tsx";

/** The floor's level, for its header. */
export function Hud({ s }: { s: OpenState }) {
  const { floor, pending } = s.progress;
  return <a className="level" href={at(s.floor.id).trophies} aria-label={`Floor level ${floor.level}. Open trophies.`}><b>Lv {floor.level}</b><XpBar level={floor} pending={pending} label="Floor XP" /></a>;
}
