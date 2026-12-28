import { useEffect } from "react";
import { CHIEF } from "../../../server/core/names.ts";
import type { LobbyState } from "../api.ts";
import { lampOf } from "../building/words.ts";
import { Picture, Spot, usePicture } from "../floor/Picture.tsx";
import { createLobby, halls, type LobbyData, type LobbyScene as Live } from "./picture.ts";

const colors = { needs: "#ff8a2c", working: "#7fe0a8", turn: "#4a8a6b", paused: "#8a86a8", problem: "#ee5a4a", free: "#5f5890" };

export function LobbyScene({ s, talk }: { s: LobbyState; /** The owner clicked Valerie. */ talk: () => void }) {
  const open = new Set(s.building.map((f) => f.id));
  const data: LobbyData = {
    busy: s.chiefBusy, needs: s.needs.length, lamps: s.building.map((f) => colors[lampOf(f, s.office)]).reverse(),
    ideas: s.desk.reduce((n, d) => n + d.offers.filter((o) => o.status === "open" && (o.action !== "work" || open.has(o.floorId))).length, 0),
    guests: s.staff.filter((e) => e.kind === "full" && !e.floors.some((id) => open.has(id))).map(({ name, title }) => ({ name, title })),
  };
  const show = (scene: Live | undefined) => scene?.update(data);
  const { scene, kind, ready, failed, hold, box, host } = usePicture<Live>(createLobby, show);
  useEffect(() => show(scene.current));
  const size = halls[kind];
  return (
    <Picture box={box} host={host} size={size} ready={ready} failed={failed} label="Pixel-art view of the lobby, with Valerie at the front desk." sorry="The lobby could not be drawn in this browser. Everything else still works.">
      <Spot name={CHIEF} line="Chief of staff" doing={data.busy ? "Thinking about your question" : data.ideas ? "Has a suggestion for you" : "Happy to help. Click to talk"} tone={data.busy ? "thinking" : data.ideas ? "waiting" : "idle"} pick={talk} hold={hold(CHIEF)} size={size} />
      {data.guests.slice(0, size.seats.length).map((g) => <Spot key={g.name} name={g.name} line={g.title} doing="Works on no open floor" tone="idle" hold={hold(g.name)} size={size} />)}
    </Picture>
  );
}
