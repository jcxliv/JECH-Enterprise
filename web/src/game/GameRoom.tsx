import type { OpenState } from "../api.ts";
import { Cup, RewardArt } from "./Art.tsx";
import { Portrait } from "./Portrait.tsx";
import { Wardrobe } from "./Wardrobe.tsx";
import { hiredHere, link, record, worksHere } from "../team/who.ts";
import { XpBar } from "./XpBar.tsx";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function GameRoom({ s }: { s: OpenState }) {
  const { floor, pending, agents, trophies, rewards, merged } = s.progress, main = s.floor.main_branch;
  const won = trophies.filter((t) => t.earnedAt), hired = hiredHere(s), next = rewards.find((r) => r.level > floor.level);
  return (
    <main className="room game">
      <section className="frame standing" aria-labelledby="standing">
        <div className="badge"><span>Level</span><b>{floor.level}</b></div>
        <div className="sum">
          <h2 id="standing">{s.floor.name}</h2>
          <XpBar level={floor} pending={pending} label="Floor XP" />
          <p>{floor.xp} XP. {floor.to - floor.xp} more to level {floor.level + 1}.{pending > 0 && <span className="waiting"> {pending} XP counts once you merge the finished work.</span>}</p>
          <p className="rule">XP comes only from tasks that were checked, reviewed and merged into {main}: {plural(merged.tasks, "task")} in {plural(merged.goals, "goal")} so far. Undoing a goal takes its XP back.</p>
          <p className="rule">Levels are for fun and make nobody better at the job. What the team really learned is in its <a href={link(s).reports("lessons")}>handbook</a>.</p>
        </div>
        <ul className="staff">{agents.map((a) => <li key={a.name}><Portrait name={a.name} /><div><strong>{a.name}</strong> <span className="lv">Lv {a.level}</span><XpBar level={a} label={`${a.name}'s XP`} /><small>{a.title}. {record[a.role](a.count)}.</small></div></li>)}</ul>
        {hired.length > 0 && <p className="rule">Hired specialists earn XP too. See their levels on the <a href={link(s).team}>Team page</a>.</p>}
      </section>

      <section className="frame" aria-labelledby="levels">
        <h2 id="levels">{next ? "What the next levels add" : "Every floor extra is yours"}</h2>
        <p>Extras for the floor. They change how it looks, never what you can do.</p>
        <ol className="track">{rewards.map((r) => {
          const has = floor.level >= r.level;
          return <li key={r.id} className={has ? "has" : r === next ? "next" : ""}><span className="stop">Lv {r.level}</span><RewardArt id={r.id} /><strong>{r.name}</strong><small>{r.about}</small><em>{has ? "On the floor" : r === next ? "Next" : "Later"}</em></li>;
        })}</ol>
      </section>

      <section className="frame" aria-labelledby="trophies">
        <h2 id="trophies">Trophies <b>{won.length} of {trophies.length}</b></h2>
        <ul className="trophies">{[...won, ...trophies.filter((t) => !t.earnedAt)].map((t) => (
          <li key={t.id} className={t.earnedAt ? "won" : ""}><Cup id={t.id} won={!!t.earnedAt} />
            <div><strong>{t.name}</strong><p>{t.about}</p>{t.earnedAt ? <small>Earned {new Date(t.earnedAt).toLocaleDateString([], { day: "numeric", month: "long" })}</small> : <span className="part"><progress max={t.need} value={t.have} aria-label={`${t.name}: ${t.have} of ${t.need}`} /><small>{t.have} of {t.need}</small></span>}</div>
          </li>))}</ul>
      </section>

      <Wardrobe agents={[...agents, ...s.staff.filter((e) => e.status !== "left" && worksHere(s, e))]} />
    </main>
  );
}
