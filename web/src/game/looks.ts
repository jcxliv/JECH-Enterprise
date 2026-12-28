import { useSyncExternalStore } from "react";

/** How a character is dressed. Purely for show, and kept in this browser. */
export interface Look { hair: string; hairColor: string; skin: string; outfit: string; color: string; extra: string }
export interface Choice { id: string; name: string; /** The character's level that unlocks it. */ level: number }

const free = (id: string, name: string): Choice => ({ id, name, level: 1 });
export const hairs = [free("short", "Short"), free("spiky", "Spiky"), free("bob", "Bob"), free("long", "Long"), free("bun", "Bun"), free("curly", "Curly"), free("swept", "Swept"), free("buzz", "Buzz cut")];
export const outfits = [free("tee", "T-shirt"), free("stripes", "Stripes"), free("hoodie", "Hoodie"), free("overalls", "Overalls"), free("waistcoat", "Waistcoat"), { id: "blazer", name: "Blazer", level: 2 }, { id: "coat", name: "Lab coat", level: 3 }, { id: "captain", name: "Captain", level: 4 }, { id: "armor", name: "Armor", level: 6 }];
export const extras = [free("none", "Nothing"), free("glasses", "Glasses"), free("bow", "Bow"), free("cap", "Cap"), { id: "headphones", name: "Headphones", level: 2 }, { id: "shades", name: "Shades", level: 3 }, { id: "party", name: "Party hat", level: 4 }, { id: "wizard", name: "Wizard hat", level: 5 }, { id: "crown", name: "Crown", level: 7 }];
export const hairColors = ["#3a2b4a", "#5b3426", "#8f4a2a", "#d9742f", "#ecb64f", "#d5d3e6", "#c4567e", "#4f8fc4"];
export const skins = ["#fbd9b9", "#f0bd94", "#d99a6c", "#b3744d", "#85523a", "#5c3a30"];
export const colors = ["#d8503f", "#e58a35", "#ecbb48", "#3f9d6b", "#2f8f98", "#4a74c9", "#8060c4", "#cf5f92", "#ece4d4", "#4d4a66"];

const defaults: Record<string, Look> = {
  Morgan: { hair: "bun", hairColor: "#5b3426", skin: "#f0bd94", outfit: "waistcoat", color: "#d8503f", extra: "none" },
  Robin: { hair: "spiky", hairColor: "#d9742f", skin: "#fbd9b9", outfit: "hoodie", color: "#3f9d6b", extra: "none" },
  Sam: { hair: "curly", hairColor: "#3a2b4a", skin: "#b3744d", outfit: "overalls", color: "#ecbb48", extra: "none" },
  Quinn: { hair: "bob", hairColor: "#d5d3e6", skin: "#f0bd94", outfit: "stripes", color: "#8060c4", extra: "glasses" },
};
export const defaultLook = (name: string): Look => defaults[name] ?? defaults.Robin!;

const KEY = "jech.looks";
const known: Record<keyof Look, string[]> = { hair: hairs.map((h) => h.id), hairColor: hairColors, skin: skins, outfit: outfits.map((o) => o.id), color: colors, extra: extras.map((e) => e.id) };
let cache: Record<string, Look> | undefined;
const listeners = new Set<() => void>();

function saved(): Record<string, Look> {
  if (cache) return cache;
  cache = {};
  try {
    for (const [name, raw] of Object.entries(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Partial<Look>>)) {
      const look = { ...defaultLook(name) };
      // Ignore anything this version does not know how to draw.
      for (const k of Object.keys(known) as (keyof Look)[]) if (known[k].includes(raw?.[k] ?? "")) look[k] = raw[k]!;
      cache[name] = look;
    }
  } catch { /* A blocked or damaged store only means default clothes. */ }
  return cache;
}
export const lookOf = (name: string): Look => saved()[name] ?? defaultLook(name);
export function setLook(name: string, look: Look | null): void {
  const next = { ...saved() };
  if (look) next[name] = look; else delete next[name];
  cache = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Kept until the page closes. */ }
  for (const l of listeners) l();
}
export function onLooks(l: () => void): () => void { listeners.add(l); return () => listeners.delete(l); }
export const useLook = (name: string): Look => useSyncExternalStore(onLooks, () => lookOf(name));
