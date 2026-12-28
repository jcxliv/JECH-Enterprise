import { useEffect, useRef, useState } from "react";
import { listen, type LobbyState, type State } from "./api.ts";
import { Alerts } from "./building/Alerts.tsx";
import { Bar } from "./building/Bar.tsx";
import { FloorView } from "./floor/FloorView.tsx";
import { Lobby } from "./lobby/Lobby.tsx";
import { ClosedFloor } from "./lobby/OpenFloor.tsx";
import { usePlace, type Place } from "./place.ts";
import { SettingsPage } from "./settings/SettingsPage.tsx";

/** What the page shows: a place, and the state that belongs to it. */
interface Shown { place: Place; state: State }

/** Follows whichever floor the address names. The old page stays until the new one has something to show. */
function useBuilding(): { shown: Shown | null; up: boolean } {
  const place = usePlace(), [up, setUp] = useState(true), [got, setGot] = useState<{ floor: number; state: State } | null>(null), last = useRef<Shown | null>(null);
  useEffect(() => listen(place.floor, (state) => setGot({ floor: place.floor, state }), setUp), [place.floor]);
  if (got?.floor === place.floor) last.current = { place, state: got.state };
  return { shown: last.current, up };
}

export function App() {
  const { shown, up } = useBuilding();
  const waiting = shown?.state.building.reduce((n, f) => n + f.needs, 0) ?? 0;
  useEffect(() => { document.title = waiting ? `(${waiting}) JECH Enterprise` : "JECH Enterprise"; }, [waiting]);
  const page = shown && `${shown.place.page}${shown.place.floor}`;
  useEffect(() => { scrollTo(0, 0); }, [page]);
  if (!shown) return <p className="loading">{up ? "Opening the building…" : "Can't reach JECH Enterprise. Is it still running in your terminal?"}</p>;
  const { place, state } = shown;
  return (
    <>
      {!up && <p className="banner bad" role="status">Connection lost. Restart JECH Enterprise in your terminal; your work is saved.</p>}
      {!state.sandboxed && <p className="banner">Agents will ask you before every shell command, because <code>socat</code> is missing. Run <code>sudo apt-get install socat</code>, then restart.</p>}
      <Bar s={state} place={place} />
      {place.page === "settings" ? <SettingsPage key={place.floor} s={state} floor={place.floor} find={place.path[0] ?? ""} />
        : place.page === "floor" ? (state.floor ? <FloorView key={place.floor} s={state} tab={place.tab} path={place.path} /> : <ClosedFloor s={state as LobbyState} id={place.floor} />)
        : <Lobby s={state as LobbyState} />}
      <Alerts s={state} />
    </>
  );
}
