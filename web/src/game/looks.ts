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
/** Everyone else who comes with a floor, one line per crew. */
const crews: [name: string, hair: string, hairColor: number, skin: number, outfit: string, color: number, extra?: string][] = [
  ["Harriet", "curly", 2, 0, "waistcoat", 4, "glasses"], ["Nico", "short", 0, 2, "hoodie", 5], ["Bea", "bob", 4, 0, "overalls", 7], ["Silas", "buzz", 0, 5, "stripes", 1, "glasses"],
  ["Desmond", "short", 0, 4, "waistcoat", 6], ["Lupe", "long", 1, 2, "overalls", 4], ["Finn", "swept", 4, 0, "stripes", 0], ["Wanda", "bun", 5, 1, "hoodie", 7, "glasses"],
  ["Celeste", "long", 3, 1, "waistcoat", 3], ["Arlo", "curly", 2, 0, "tee", 2], ["Mei", "swept", 0, 1, "hoodie", 0], ["Bruno", "short", 1, 2, "stripes", 9],
  ["Raj", "swept", 0, 3, "waistcoat", 5], ["Tilda", "spiky", 6, 0, "overalls", 6], ["Gus", "buzz", 4, 1, "hoodie", 1, "cap"], ["Odette", "curly", 0, 5, "stripes", 7],
  ["Ingrid", "bun", 4, 0, "waistcoat", 9], ["Pablo", "curly", 0, 2, "stripes", 3], ["June", "bob", 2, 1, "overalls", 0, "bow"], ["Cyrus", "short", 0, 3, "hoodie", 4, "glasses"],
  ["Winston", "buzz", 5, 4, "waistcoat", 2, "glasses"], ["Sofia", "long", 0, 1, "hoodie", 7], ["Ezra", "curly", 3, 0, "tee", 5, "glasses"], ["Dagny", "swept", 5, 0, "stripes", 3],
  ["Paloma", "curly", 1, 3, "waistcoat", 7], ["Hank", "short", 2, 1, "overalls", 5, "cap"], ["Aiko", "bob", 7, 0, "hoodie", 2], ["Percy", "spiky", 1, 4, "stripes", 6],
];
for (const [name, hair, hairColor, skin, outfit, color, extra = "none"] of crews) defaults[name] = { hair, hairColor: hairColors[hairColor]!, skin: skins[skin]!, outfit, color: colors[color]!, extra };
/** The chief of staff has a look nobody else has. */
defaults.Valerie = { hair: "parted", hairColor: "#2b2440", skin: "#f4cda4", outfit: "suit", color: "#1c7f78", extra: "clip" };

const own = <T,>(from: Record<string, T>, name: string): T | undefined => (Object.hasOwn(from, name) ? from[name] : undefined);
const usual = new Map(Object.entries(defaults));
/** Hired people look different from each other from the first day. Each part comes from their name alone, and says nothing about their job. */
export function defaultLook(name: string): Look {
  let look = usual.get(name);
  // With more floors than crews, namesakes such as "Robin 2" take after the first, in other clothes.
  const first = /^(.+) (\d+)$/.exec(name), known = first && own(defaults, first[1]!);
  if (!look && known) usual.set(name, (look = { ...known, color: colors[(colors.indexOf(known.color) + Number(first[2])) % colors.length]! }));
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
  version++;
  for (const l of listeners) l();
}
let version = 0;
/** Changes whenever anyone changes clothes, for pictures with many people in them. */
export const useLooks = () => useSyncExternalStore(onLooks, () => version);
export function onLooks(l: () => void): () => void { listeners.add(l); return () => listeners.delete(l); }
export const useLook = (name: string): Look => useSyncExternalStore(onLooks, () => lookOf(name));
