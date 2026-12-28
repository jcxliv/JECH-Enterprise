import type { LobbyState } from "../api.ts";
import { hasPages } from "../building/kind.tsx";
import { SeePages } from "../ui/SeePages.tsx";
import { Floors } from "./Floors.tsx";
import { LobbyScene } from "./LobbyScene.tsx";
import { Morning } from "./Morning.tsx";
import { Needs } from "./Needs.tsx";
import { OpenFloor } from "./OpenFloor.tsx";
import { talk, Valerie } from "./Valerie.tsx";

/** The ground floor: what needs the owner, every floor at a glance, and Valerie. */
export function Lobby({ s }: { s: LobbyState }) {
  const none = !s.building.length, side = <aside key="side">{none ? <Valerie s={s} /> : <Needs s={s} />}</aside>;
  // News from the night comes first, and then what needs the owner, also for the keyboard and on a phone.
  return (
    <main className={`building lobby${none ? " is-new" : ""}${s.digest ? " has-news" : ""}`}>
      {s.digest && <Morning s={s} />}
      {!none && side}
      <div className="lb-main">
        <section className="lb-tower" aria-label="The building"><Floors s={s}><LobbyScene s={s} talk={talk} /></Floors></section>
        {!none && <Valerie s={s} />}
        <OpenFloor s={s} />
        {s.building.some((f) => hasPages(f.kind)) && <SeePages s={s} dismiss />}
      </div>
      {none && side}
    </main>
  );
}
