import type { FileChange } from "../../../server/project/types.ts";

const kinds: [RegExp, string][] = [
  [/(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.[^/]+$/i, "test"], [/\.html?$/i, "page"], [/\.(css|scss|less)$/i, "styling"],
  [/\.(m?[jt]sx?|cjs|py|rb|go|rs|java|kt|c|cc|cpp|h|cs|php|swift|sh|sql|vue|svelte)$/i, "code"], [/\.(png|jpe?g|gif|webp|avif|svg|ico)$/i, "picture"],
  [/\.(md|markdown|txt|rst)$/i, "text"], [/\.(json|ya?ml|toml|ini|lock)$|(^|\/)\.[^/]+$/i, "settings"],
];
/** What a file is for, in a word. */
export const kindOf = (path: string): string => kinds.find(([match]) => match.test(path))?.[1] ?? "file";
const order = ["page", "styling", "code", "picture", "text", "file", "settings", "test"];
/** What people can see comes first, tests last. */
export const byInterest = (a: FileChange, b: FileChange) => order.indexOf(kindOf(a.path)) - order.indexOf(kindOf(b.path)) || a.path.localeCompare(b.path);

export const changeWord = { added: "New", changed: "Changed", removed: "Removed", renamed: "Moved" } as const;
export const names = (list: string[], type: "conjunction" | "disjunction" = "conjunction") => new Intl.ListFormat("en", { type }).format(list);
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const firstLine = (text: string, max = 90) => { const line = text.trim().split("\n")[0]!; return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line; };

/** Someone's words inside a sentence. */
export const quote = (text: string) => `"${firstLine(text).replace(/[.!?]+$/, "")}"`;

export const clockTime = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
/** "at 23:00" today, and otherwise "tomorrow at 23:00" or "on Friday at 23:00". */
export function atTime(ts: number, now = Date.now()): string {
  const days = Math.round((new Date(ts).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000), day = new Date(ts).toLocaleDateString("en", days < 7 ? { weekday: "long" } : { weekday: "long", day: "numeric", month: "long" });
  return `${days === 0 ? "" : days === 1 ? "tomorrow " : `on ${day} `}at ${clockTime(ts)}`;
}

export function ago(ts: number, now = Date.now()): string {
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" }), minutes = Math.round((ts - now) / 60_000);
  if (minutes > -1) return "just now";
  if (minutes > -60) return format.format(minutes, "minute");
  if (minutes > -36 * 60) return format.format(Math.round(minutes / 60), "hour");
  if (minutes > -30 * 1440) return format.format(Math.round(minutes / 1440), "day");
  return `on ${new Date(ts).toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" })}`;
}

/** "3 files changed", or "3 files: 1 new, 2 changed" */
export function tally(files: FileChange[]): string {
  const groups = Object.entries(changeWord).map(([kind, word]) => [files.filter((f) => f.change === kind).length, word.toLowerCase()] as const).filter(([n]) => n);
  if (groups.length === 1) return groups[0]![1] === "new" ? count(files.length, "new file") : `${count(files.length, "file")} ${groups[0]![1]}`;
  return `${count(files.length, "file")}: ${groups.map(([n, word]) => `${n} ${word}`).join(", ")}`;
}
