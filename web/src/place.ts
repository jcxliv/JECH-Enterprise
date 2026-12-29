import { useEffect, useState } from "react";

// Every page has its own address, so Back, reload and bookmarks work.
//   #lobby   #floor/3   #floor/3/team/who/Ines   #settings   #settings/3

export const tabs = { floor: "Floor", team: "Team", project: "Project", reports: "Reports", trophies: "Trophies" } as const;
export type Tab = keyof typeof tabs;
/** `floor` is 0 in the lobby, and in settings when they are about the whole company. */
export type Place = { page: "lobby" | "settings"; floor: number; path: string[] } | { page: "floor"; floor: number; tab: Tab; path: string[] };

export function parse(hash: string): Place {
  const [page, id, ...rest] = hash.replace(/^#/, "").split("/").map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  const floor = /^\d+$/.test(id ?? "") ? Number(id) : 0;
  if (page === "settings") return { page, floor, path: rest };
  if (page !== "floor" || !floor) return { page: "lobby", floor: 0, path: [] };
  const [tab = "floor", ...path] = rest;
  return Object.hasOwn(tabs, tab) ? { page, floor, tab: tab as Tab, path } : { page, floor, tab: "floor", path: [] };
}

export const LOBBY = "#lobby";
/** Addresses on one floor. */
export function at(floor: number) {
  const home = `#floor/${floor}`, team = `${home}/team`;
  return { home, team, brief: `${team}/brief`, hire: (id = "") => `${team}/hire${id && `/${id}`}`, who: (name: string) => `${team}/who/${encodeURIComponent(name)}`, project: `${home}/project`, reports: (part = "") => `${home}/reports${part && `/${part}`}`, trophies: `${home}/trophies` };
}
/** Settings for one floor, or with 0 for the whole company. With a key, that setting is brought into view. */
export const settingsAt = (floor = 0, key = "") => `#settings${floor ? `/${floor}` : key && "/all"}${key && `/${encodeURIComponent(key)}`}`;
export function go(to: string): void { location.hash = to; }

export function usePlace(): Place {
  const [place, setPlace] = useState(() => parse(location.hash));
  useEffect(() => { const moved = () => setPlace(parse(location.hash)); addEventListener("hashchange", moved); return () => removeEventListener("hashchange", moved); }, []);
  return place;
}
