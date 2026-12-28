import type { TaskRow } from "../api.ts";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { XpBar } from "../game/XpBar.tsx";
import { jobLine, type Someone } from "../team/who.ts";
import { isScout, nowDoing, waitsForTurn } from "./doing.ts";

/** Hired people get a smaller card, so the core team stays easy to find. */
export function Agent({ p, on, pick, task }: { p: Someone; on: boolean; pick: () => void; task?: TaskRow }) {
  const a = p.now!, turn = waitsForTurn(a);
  return (
    <li className={p.staff ? "hired" : ""}><button className={`agent ${turn ? "turn" : a.activity}`} aria-pressed={on} onClick={pick} title="Show only this person in the log">
      <Portrait name={a.name} />
      <span className="name"><strong>{a.name}</strong>{!isScout(a) && <span className="lv">Lv {p.level}</span>}</span>
      <span className="role">{jobLine(p)}</span>
      <XpBar level={p} label={`${a.name}'s XP`} />
      <span className="now">{turn && <Icon kind="turn" color="#c6bbdf" zoom={1.5} />}{nowDoing(a, task)}</span>
    </button></li>
  );
}
