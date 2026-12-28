import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const windows = "/mnt/c/Windows/System32", shell = `${windows}/WindowsPowerShell/v1.0/powershell.exe`;
const onWindows = (): boolean => existsSync(shell);

/**
 * Keeps Windows from falling asleep while a team is at work, the way a video
 * player does. It changes no settings, and ends by itself with the app:
 * the helper stops as soon as nobody writes to it any more.
 */
export class Awake {
  private helper?: ChildProcess;
  private beat?: NodeJS.Timeout;
  keep(needed: boolean): void {
    if (!needed) return this.stop();
    if (this.helper || !onWindows()) return;
    const script = `$t = Add-Type -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint e);' -Name Awake -Namespace Jech -PassThru; while ($null -ne [Console]::In.ReadLine()) { [void]$t::SetThreadExecutionState(1) }`;
    const helper = spawn(shell, ["-NoProfile", "-NonInteractive", "-Command", script], { stdio: ["pipe", "ignore", "ignore"], cwd: "/mnt/c" });
    this.helper = helper;
    helper.on("error", () => { this.helper = undefined; });
    helper.on("exit", () => { if (this.helper === helper) { this.helper = undefined; clearInterval(this.beat); } });
    helper.stdin!.on("error", () => {});
    const tick = () => { helper.stdin!.write("\n"); };
    tick();
    this.beat = setInterval(tick, 50_000);
    this.beat.unref();
  }
  get active(): boolean { return !!this.helper; }
  stop(): void {
    clearInterval(this.beat);
    this.helper?.stdin?.end();
    this.helper = undefined;
  }
}

export interface Night { /** Minutes until the computer sleeps by itself; 0 means never, null means unknown. */ pluggedIn: number | null; battery: number | null; onBattery: boolean | null }
/** What could stop work overnight. */
export function nightCheck(): Night {
  let pluggedIn: number | null = null, battery: number | null = null, onBattery: boolean | null = null;
  try {
    const supplies = readdirSync("/sys/class/power_supply").filter((n) => existsSync(`/sys/class/power_supply/${n}/online`));
    if (supplies.length) onBattery = supplies.every((n) => readFileSync(`/sys/class/power_supply/${n}/online`, "utf8").trim() === "0");
  } catch { /* A desktop, or not known here. */ }
  if (onWindows()) {
    const out = spawnSync(`${windows}/powercfg.exe`, ["/query", "SCHEME_CURRENT", "SUB_SLEEP", "STANDBYIDLE"], { encoding: "utf8", timeout: 8000, cwd: "/mnt/c" }).stdout ?? "";
    // The labels are translated on other languages' Windows, but the two values always come last, plugged in first.
    const values = [...out.matchAll(/0x([0-9a-f]{8})/gi)].slice(-2).map((m) => Math.round(parseInt(m[1]!, 16) / 60));
    if (values.length === 2) [pluggedIn, battery] = values as [number, number];
  }
  return { pluggedIn, battery, onBattery };
}
