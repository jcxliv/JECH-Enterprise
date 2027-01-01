import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

export interface CommandResult { ok: boolean; output: string }
export interface CommandOptions {
  cwd: string; gitDir: string; network?: boolean; timeoutMs?: number; signal?: AbortSignal;
  /** One more folder the command may write to, and where it sees it. */
  shared?: { from: string; to: string };
  /** Folders it may read although they are hidden, and extra variables. */
  readOnly?: string[]; env?: Record<string, string>;
  /** Throw away what the command changes in its folder, where this computer can do that. */
  discard?: boolean;
}
export type CommandRunner = (command: string, options: CommandOptions) => Promise<CommandResult>;

const has = (bin: string) => spawnSync("sh", ["-c", `command -v ${bin}`]).status === 0;

/** What this computer has for isolating agents. */
export function sandboxTools(): { bubblewrap: boolean; socat: boolean } {
  return { bubblewrap: has("bwrap"), socat: has("socat") };
}

/**
 * Folders inside the home folder that hold developer tools, such as Node.
 * Agents' shells cannot see the home folder, so these are opened read-only.
 */
export function toolFolders(path = process.env.PATH ?? "", home = realpathSync(homedir())): string[] {
  const found = new Set<string>();
  const add = (dir: string) => {
    const [top] = dir.startsWith(`${home}/`) ? dir.slice(home.length + 1).split("/") : [];
    if (top && ![".claude", ".jech", ".ssh", ".aws", ".gnupg", ".config", ".docker"].includes(top) && dir !== join(home, ".local")) found.add(dir);
  };
  for (const entry of new Set(path.split(":"))) {
    if (!entry.startsWith(`${home}/`) || !existsSync(entry)) continue;
    const dir = realpathSync(entry);
    // A tool's libraries sit next to its bin folder.
    const own = basename(dir) === "bin" && ![home, join(home, ".local")].includes(dirname(dir));
    add(own ? dirname(dir) : dir);
    for (const link of readdirSync(dir, { withFileTypes: true })) {
      if (!link.isSymbolicLink()) continue;
      let target: string;
      try { target = realpathSync(join(dir, link.name)); } catch { continue; }
      add(/^(.+?)\/(?:bin|lib)\//.exec(target.slice(home.length))?.[1]?.replace(/^/, home) ?? dirname(target));
    }
  }
  return [...found].sort();
}

/** Whether changes to a folder can go to a layer that disappears. Depends on the disk and the version of bubblewrap. */
const canLayer = (dir: string) => spawnSync("bwrap", ["--ro-bind", "/", "/", "--overlay-src", dir, "--tmp-overlay", dir, "true"], { timeout: 5000 }).status === 0;

export function bwrapArgs(command: string, o: CommandOptions): string[] {
  const home = homedir();
  const path = (process.env.PATH ?? "/usr/bin:/bin").split(":").filter((p) => p && !p.startsWith("/mnt/")).join(":");
  const args = ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp"];
  // Hide Windows drives and WSL's bridge to Windows, then the whole home folder except developer tools.
  for (const dir of ["/mnt", "/run"]) if (existsSync(dir)) args.push("--tmpfs", dir);
  args.push("--tmpfs", home, ...toolFolders().flatMap((dir) => ["--ro-bind", dir, dir]));
  // DNS settings live under /mnt/wsl on WSL.
  if (o.network && existsSync("/mnt/wsl/resolv.conf")) args.push("--ro-bind", "/mnt/wsl/resolv.conf", "/mnt/wsl/resolv.conf");
  args.push("--ro-bind", o.gitDir, o.gitDir, ...(o.discard && canLayer(o.cwd) ? ["--overlay-src", o.cwd, "--tmp-overlay", o.cwd] : ["--bind", o.cwd, o.cwd]));
  if (existsSync(join(o.cwd, ".git"))) args.push("--ro-bind", join(o.cwd, ".git"), join(o.cwd, ".git"));
  for (const dir of o.readOnly ?? []) args.push("--ro-bind", dir, dir);
  if (o.shared) args.push("--bind", o.shared.from, o.shared.to);
  args.push("--dir", "/tmp/home", "--unshare-pid", "--unshare-ipc", "--die-with-parent", "--new-session", "--clearenv");
  if (!o.network) args.push("--unshare-net");
  const env = { PATH: path, HOME: "/tmp/home", LANG: process.env.LANG ?? "C.UTF-8", CI: "1", npm_config_cache: "/tmp/npm", ...o.env };
  for (const [k, v] of Object.entries(env)) args.push("--setenv", k, v);
  args.push("--chdir", o.cwd, "bash", "-c", command);
  return args;
}

/** Start an isolated command. Use kill() to end it, never child.kill(). */
export function startSandboxed(command: string, o: CommandOptions): { child: ChildProcess; kill: () => void } {
  const child = spawn("bwrap", ["--json-status-fd", "3", ...bwrapArgs(command, o)], { stdio: ["ignore", "pipe", "pipe", "pipe"] });
  // Killing bwrap in its first moments leaves the command running without it.
  // So end the process inside instead, as soon as bwrap says which one it is.
  let inside = 0, ending = false, over = false;
  const kill = () => { ending = true; if (inside && !over) try { process.kill(inside, "SIGKILL"); } catch { /* It just ended. */ } };
  child.stdio[3]!.on("data", (d: Buffer) => { inside ||= Number(/"child-pid": *(\d+)/.exec(String(d))?.[1] ?? 0); if (ending) kill(); });
  child.on("exit", () => { over = true; });
  return { child, kill };
}

/** Run a floor's setup or test command. The code it runs was written by agents, so it is always isolated. */
export const runSandboxed: CommandRunner = (command, o) => new Promise((resolve) => {
  const { child, kill } = startSandboxed(command, o);
  let output = "";
  let note = "";
  const add = (d: Buffer) => { output = (output + d).slice(-20_000); };
  child.stdout!.on("data", add);
  child.stderr!.on("data", add);
  const minutes = (o.timeoutMs ?? 600_000) / 60_000;
  const timer = setTimeout(() => { note = `\nStopped: no result after ${minutes} minutes.`; kill(); }, minutes * 60_000);
  o.signal?.addEventListener("abort", kill, { once: true });
  const finish = (ok: boolean) => { clearTimeout(timer); o.signal?.removeEventListener("abort", kill); resolve({ ok, output: (output + note).trim() }); };
  child.on("error", (err) => { note += `\n${err.message}`; finish(false); });
  child.on("close", (code) => finish(code === 0 && !note));
});
