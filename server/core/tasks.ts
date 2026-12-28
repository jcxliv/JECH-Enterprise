import type { PlannedTask, TaskStatus } from "./types.ts";

const next: Record<TaskStatus, TaskStatus[]> = {
  proposed: ["ready", "cancelled"],
  ready: ["building", "testing", "cancelled"],
  building: ["testing", "ready", "blocked", "cancelled"],
  testing: ["reviewing", "building", "ready", "blocked", "cancelled"],
  reviewing: ["merging", "building", "ready", "blocked", "cancelled"],
  merging: ["done", "testing", "building", "ready", "blocked", "cancelled"],
  blocked: ["ready", "cancelled"],
  done: [],
  cancelled: [],
};

export function assertTransition(from: TaskStatus, to: TaskStatus): void {
  if (!next[from].includes(to)) throw new Error(`a task cannot go from ${from} to ${to}`);
}

export const MAX_TASKS = 12;

/** Check a manager's plan before a person sees it. Returns a clean copy. */
export function validatePlan(raw: unknown, most = MAX_TASKS, existing: string[] = []): PlannedTask[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("the plan needs at least one task");
  if (raw.length > most) throw new Error(`the plan has ${raw.length} tasks; the limit is ${most}`);
  const tasks = raw.map((t: any, i): PlannedTask => {
    const field = (name: string) => {
      const value = typeof t?.[name] === "string" ? t[name].trim() : "";
      if (!value) throw new Error(`task ${i + 1} is missing "${name}"`);
      return value;
    };
    const deps = t.depends_on ?? [];
    if (!Array.isArray(deps) || deps.some((d) => typeof d !== "string")) throw new Error(`task ${i + 1}: depends_on must be a list of task keys`);
    return { key: field("key"), title: field("title"), description: field("description"), done_when: field("done_when"), depends_on: [...new Set<string>(deps)],
      ...(typeof t.assign_to === "string" && t.assign_to.trim() ? { assign_to: t.assign_to.trim() } : {}),
      ...(Array.isArray(t.check_with) && t.check_with.length ? { check_with: [...new Set<string>(t.check_with.map((n: unknown) => String(n).trim()).filter(Boolean))] } : {}) };
  });
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  if (byKey.size !== tasks.length) throw new Error("task keys must be unique");
  for (const t of tasks) for (const d of t.depends_on) {
    if (!byKey.has(d) && !existing.includes(d)) throw new Error(`task "${t.key}" depends on unknown task "${d}"`);
  }
  for (const t of tasks) if (existing.includes(t.key)) throw new Error(`there is already a task called "${t.key}"; choose another key`);
  const state = new Map<string, "open" | "closed">();
  const visit = (key: string) => {
    if (state.get(key) === "closed" || !byKey.has(key)) return;
    if (state.get(key) === "open") throw new Error(`the plan has a dependency loop at "${key}"`);
    state.set(key, "open");
    byKey.get(key)!.depends_on.forEach(visit);
    state.set(key, "closed");
  };
  byKey.forEach((_, key) => visit(key));
  return tasks;
}
