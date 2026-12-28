import { execFile, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);
// Windows programs may be left off the path inside WSL.
const FALLBACK = "/mnt/c/Windows/explorer.exe";
let known: boolean | undefined;

/** True under WSL, where Windows Explorer can show Linux folders. */
export function hasExplorer(): boolean {
  return (known ??= spawnSync("sh", ["-c", "command -v wslpath"]).status === 0 && (existsSync(FALLBACK) || spawnSync("sh", ["-c", "command -v explorer.exe"]).status === 0));
}

export async function openInExplorer(folder: string): Promise<void> {
  if (!hasExplorer()) throw new Error("Windows Explorer is only available when this runs under WSL");
  const path = (await run("wslpath", ["-w", folder])).stdout.replace(/\r?\n$/, "");
  for (const program of ["explorer.exe", FALLBACK]) {
    try { await run(program, [path], { timeout: 15_000 }); return; }
    catch (err: any) {
      // Explorer reports failure even when the window opened. Only a missing program is a real problem.
      if (err.code !== "ENOENT") return;
    }
  }
  throw new Error("Windows Explorer could not be started. Copy the folder path instead.");
}
