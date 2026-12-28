import { settingFor, settings, type Setting, type Value } from "../../../server/core/settings.ts";
import type { Shared } from "../api.ts";

export { settingFor, settings, type Setting, type Value };

/** What counts here: the floor's own choice, or else the company's, or else the default. */
export function valueOf<T extends Value = Value>(s: Pick<Shared, "settings">, key: string): T {
  return (s.settings.floor[key] ?? s.settings.company[key] ?? settingFor(key).default) as T;
}
/** What the company chose, or the default. */
export const companyValue = (s: Pick<Shared, "settings">, key: string): Value => s.settings.company[key] ?? settingFor(key).default;

const single: Record<string, string> = { people: "person", times: "time", hours: "hour", tasks: "task", tries: "try", minutes: "minute", steps: "step", advisers: "adviser" };
export const unitFor = (s: Setting, n: Value) => (s.unit ? (Number(n) === 1 && single[s.unit]) || s.unit : "");
/** A value in words, such as "2 people", "90%" or "Ask me first". */
export function inWords(s: Setting, v: Value): string {
  if (s.kind === "switch") return v ? "On" : "Off";
  if (s.kind === "choice") return s.options!.find((o) => o.value === v)?.label ?? String(v);
  if (s.kind === "text") return v ? `"${String(v).length > 60 ? `${String(v).slice(0, 59).trimEnd()}…` : v}"` : "Empty";
  return s.unit === "%" ? `${v}%` : `${v} ${unitFor(s, v)}`.trim();
}
