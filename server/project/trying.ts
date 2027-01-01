// Using a project's page like a person: steps in, and what happened out.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addressOf, besidePage, canTakePictures, pagesOf, PARTS, readOwn, readParts, readPicture, SIZES, type Picture, type ShootOptions } from "./pictures.ts";

export const DOINGS = ["type", "click", "choose", "key", "drag", "scroll", "wait", "reload", "picture", "offline", "online"] as const;
export interface Step { do: (typeof DOINGS)[number]; on: string; to: string; text: string; nth: number; times: number; ms: number; enter: boolean; answer?: string }
export const MOST_STEPS = 60;

/** Steps as an agent wrote them, or an error that says how to write them. */
export function readSteps(raw: unknown): Step[] {
  if (!Array.isArray(raw)) throw new Error("give the steps as a list");
  if (raw.length > MOST_STEPS) throw new Error(`at most ${MOST_STEPS} steps in one go`);
  return raw.map((r: any, i) => {
    const fail = (what: string) => { throw new Error(`step ${i + 1}: ${what}`); };
    const words = (v: unknown, most: number) => { const t = typeof v === "string" ? v : v === undefined || v === null ? "" : String(v); if (t.length > most) fail(`keep it under ${most} letters`); return t; };
    const whole = (v: unknown, most: number) => Math.min(most, Math.max(1, Math.round(Number(v)) || 1));
    if (!DOINGS.includes(r?.do)) fail(`"do" is one of: ${DOINGS.join(", ")}`);
    const s: Step = { do: r.do, on: words(r.on, 300).trim(), to: words(r.to, 300).trim(), text: words(r.text, 2000), nth: whole(r.nth, 500), times: whole(r.times, 50), ms: Math.min(5000, Math.max(0, Number(r.ms ?? r.text) || 500)), enter: r.enter === true, ...(r.answer === undefined ? {} : { answer: words(r.answer, 300) }) };
    if (["type", "click", "choose", "drag"].includes(s.do) && !s.on) fail(`say in "on" what to ${s.do === "type" ? "type into" : s.do}, by the name people see`);
    if (s.do === "choose" && !s.text) fail(`say in "text" which option`);
    if (s.do === "drag" && !s.to) fail(`say in "to" where it goes`);
    if (s.do === "key" && !s.text) fail(`say in "text" which key, e.g. Enter or Ctrl+Z`);
    return s;
  });
}

/** One step in words, for the agent's answer and the floor's log. */
export function stepText(s: Step): string {
  const on = s.on ? `"${s.on}"` : "", short = s.text.length > 60 ? `${s.text.slice(0, 60)}…` : s.text;
  switch (s.do) {
    case "type": return `${short ? `type "${short.replace(/\s+/g, " ")}" into` : "empty"} ${on}${s.enter ? " and press Enter" : ""}`;
    case "click": return `press ${on}`;
    case "choose": return `choose "${short}" in ${on}`;
    case "key": return `press ${s.text}${s.times > 1 ? ` ${s.times} times` : ""}`;
    case "drag": return `drag ${on} to "${s.to}"`;
    case "scroll": return s.on ? `scroll to ${on}` : `scroll ${s.text || "down"}`;
    case "wait": return `wait ${s.ms / 1000} seconds`;
    case "picture": return "take a picture";
    case "offline": return "lose the internet connection";
    case "online": return "get the connection back";
    default: return s.do;
  }
}

export interface Trial {
  size: Picture["size"]; steps: { ok: boolean; note: string; asked: string[]; said: string[]; errors: string[] }[]; stopped: string;
  /** What is on the page at the end, screen by screen. */
  outline: string[]; more: number; screens: number; notes: string[]; errors: string[];
  /** Pictures on the way and the whole page at the end, with its parts if it is long. */
  pictures: { name: string; png: Buffer }[]; whole: Buffer | null; parts: Buffer[];
  /** Why the page could not be opened at all. */
  problem: string;
}
export type Trier = (folder: string, o: Omit<ShootOptions, "pages"> & { page: string; size: Picture["size"]; steps: Step[] }) => Promise<Trial>;

const list = (v: unknown): string[] => (Array.isArray(v) ? v : []).slice(0, 200).map((x) => String(x).slice(0, 400));
export const tryPage: Trier = async (folder, o) => {
  const nothing: Trial = { size: o.size, steps: [], stopped: "", outline: [], more: 0, screens: 0, notes: [], errors: [], pictures: [], whole: null, parts: [], problem: "" };
  if (!canTakePictures()) return { ...nothing, problem: "The browser is not installed." };
  const page = o.startCommand ? o.page : o.page || pagesOf(folder)[0];
  if (page === undefined) return { ...nothing, problem: "This project has no page to open yet." };
  const out = mkdtempSync(join(tmpdir(), "jech-try-")), size = SIZES.find((s) => s.id === o.size)!;
  try {
    writeFileSync(join(out, "job.json"), JSON.stringify({ url: addressOf(page), w: size.w, h: size.h, part: size.part, parts: PARTS, steps: o.steps, seconds: 75 }));
    const r = await besidePage(folder, o, out, "try.mjs"), raw = readOwn(join(out, "result.json"), 2 << 20);
    let got: any;
    try { got = JSON.parse(String(raw)); } catch { /* It did not get that far. */ }
    if (!got) return { ...nothing, problem: r.output.slice(-1500) || "The page could not be opened." };
    // The page runs next to the program that wrote this, so take nothing for granted.
    const steps = (Array.isArray(got.steps) ? got.steps : []).slice(0, o.steps.length).map((s: any) => ({ ok: s?.ok === true, note: String(s?.note ?? "").slice(0, 900), asked: list(s?.asked), said: list(s?.said), errors: list(s?.errors) }));
    const pictures = list(got.pictures).filter((n) => /^(step-\d+|end)$/.test(n)).flatMap((name) => { const png = readPicture(join(out, `${name}.png`)); return png ? [{ name, png }] : []; });
    return { size: o.size, steps, stopped: String(got.stopped ?? "").slice(0, 500), outline: list(got.outline), more: Number(got.more) || 0, screens: Number(got.screens) || 0, notes: list(got.notes), errors: list(got.errors), pictures, whole: readPicture(join(out, "whole.png")), parts: readParts(out, "whole"), problem: "" };
  } finally { rmSync(out, { recursive: true, force: true }); }
};

/** The visit in words, for the agent who asked for it. `files` are the pictures it may open. */
export function trialText(steps: Step[], t: Trial, files: string[]): string {
  if (t.problem) return `The page could not be tried:\n${t.problem}`;
  const did = t.steps.map((s, i) => [`${i + 1}. ${stepText(steps[i]!)}: ${s.ok ? "done" : "COULD NOT BE DONE"}${s.note ? `, ${s.note}` : ""}`,
    ...s.asked.map((x) => `   The page asked: ${x}`), ...s.said.map((x) => `   The page said: ${x}`), ...s.errors.map((x) => `   The page reported an error: ${x}`)].join("\n"));
  return [`On a ${t.size}, starting with an empty page as on a first visit:`, did.join("\n") || "You opened the page and did nothing yet.", t.stopped,
    t.errors.length && `Errors the page reported:\n${t.errors.map((e) => `- ${e}`).join("\n")}`,
    t.outline.length && `The page now, ${t.screens} screen${t.screens === 1 ? "" : "s"} tall:\n${t.outline.join("\n")}${t.more ? `\n(and ${t.more} more lines)` : ""}`,
    t.notes.length && `Measured:\n${t.notes.map((n) => `- ${n}`).join("\n")}`,
    files.length && `Pictures, to open with Read:\n${files.map((f) => `- ${f}`).join("\n")}`].filter(Boolean).join("\n\n");
}
