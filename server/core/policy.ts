import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Role } from "./types.ts";

export type Decision = "allow" | "ask" | { deny: string };

/** Where a path really points, following links even when the file does not exist yet. */
function real(path: string): string {
  let base = path;
  while (!existsSync(base) && dirname(base) !== base) base = dirname(base);
  return join(realpathSync(base), relative(base, path));
}
export function isInside(folder: string, path: string): boolean {
  const rel = relative(realpathSync(folder), real(isAbsolute(path) ? path : resolve(folder, path)));
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

const reads = new Set(["Read", "Glob", "Grep", "LS", "NotebookRead"]);
const writes = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

/**
 * Decides requests that Claude Code did not already allow. Commands that run
 * inside its sandbox never get here; everything else is refused or shown to
 * the owner.
 */
export function decide(role: Role, folder: string, tool: string, input: any): Decision {
  if (reads.has(tool)) {
    return isInside(folder, input?.file_path ?? input?.path ?? ".") ? "allow" : { deny: "You can only read files in your own folder." };
  }
  if (role !== "builder") return { deny: `Your role is read-only, so ${tool} is not available.` };
  if (writes.has(tool)) {
    const path = String(input?.file_path ?? input?.notebook_path ?? "");
    if (!path || !isInside(folder, path)) return { deny: "You can only change files in your own folder." };
    const parts = relative(realpathSync(folder), real(resolve(folder, path))).split(sep);
    if (parts.some((p) => p === ".git" || p === ".claude")) return { deny: "Git and Claude settings are off limits." };
    return "allow";
  }
  if (tool.startsWith("mcp__")) return { deny: "That tool is not available." };
  return "ask";
}
