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
const own = <T,>(from: Record<string, T>, name: string): T | undefined => (Object.hasOwn(from, name) ? from[name] : undefined);
const usual = new Map(Object.entries(defaults));
/** Hired people look different from each other from the first day. Each part comes from their name alone, and says nothing about their job. */
export function defaultLook(name: string): Look {
  let look = usual.get(name);
  if (!look) {
    let n = 2166136261;
    for (const ch of name.trim().toLowerCase()) n = Math.imul(n ^ ch.codePointAt(0)!, 16777619);
    const pick = <T,>(list: T[]): T => { n = Math.imul(n ^ (n >>> 15), 2246822519) + 0x9e3779b9; return list[((n ^ (n >>> 13)) >>> 0) % list.length]!; };
    const start = (list: Choice[]) => pick(list.filter((c) => c.level === 1)).id;
    look = { hair: start(hairs), hairColor: pick(hairColors.slice(0, 6)), skin: pick(skins), outfit: start(outfits), color: pick(colors), extra: pick(["none", "none", "none", "glasses"]) };
    usual.set(name, look);
  }
  return look;
}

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
export const lookOf = (name: string): Look => own(saved(), name) ?? defaultLook(name);
export function setLook(name: string, look: Look | null): void {
  const next = { ...saved() };
  if (look) next[name] = look; else delete next[name];
  cache = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Kept until the page closes. */ }
  for (const l of listeners) l();
}
export function onLooks(l: () => void): () => void { listeners.add(l); return () => listeners.delete(l); }
export const useLook = (name: string): Look => useSyncExternalStore(onLooks, () => lookOf(name));
