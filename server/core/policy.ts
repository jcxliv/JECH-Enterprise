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

/** An ordinary page on the internet, not something on this computer or its network, and not an address used to carry data out. */
export function publicPage(address: string): boolean {
  let url: URL;
  try { url = new URL(address); } catch { return false; }
  const host = url.hostname.toLowerCase();
  return /^https?:$/.test(url.protocol) && !url.username && !url.password && !url.port && address.length <= 700
    && host.includes(".") && !/^[\d.]+$/.test(host) && !host.includes("[") && !/(^|\.)(localhost|local|internal|lan|home|test|invalid|onion|arpa)$/.test(host);
}

/** A command that carries a whole script inside it, usually to edit files. */
export const writesByScript = (command: string): boolean => /<<-?\s*(['"]?)\w+\1/.test(command);

/**
 * Decides requests that Claude Code did not already allow. Commands that run
 * inside its sandbox never get here; everything else is refused or shown to
 * the owner.
 */
export function decide(role: Role, folder: string, tool: string, input: any, web = false): Decision {
  // Only on research floors, where the builders look things up and the reviewer opens their sources.
  if (web && (role === "builder" || role === "reviewer")) {
    if (tool === "WebSearch") return "allow";
    if (tool === "WebFetch") return publicPage(String(input?.url ?? "")) ? "allow" : { deny: "You can only open ordinary public web pages." };
  }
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
