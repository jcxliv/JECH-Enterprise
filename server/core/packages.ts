import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const NAME = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(@[\w.^~<>=*+-]+)?$/i;

export interface Install { command: string; names: string[]; /** What fetches the same packages in every other folder. */ setup: string }

/** The command that adds these packages, or a reason why it cannot be done. */
export function installFor(folder: string, raw: unknown, dev: boolean): Install {
  const names = (Array.isArray(raw) ? raw : []).map((n) => String(n).trim()).filter(Boolean);
  if (!names.length || names.length > 8) throw new Error("name 1 to 8 packages");
  const bad = names.find((n) => !NAME.test(n) || n.includes(".."));
  if (bad) throw new Error(`"${bad.slice(0, 80)}" is not a package name; links and folders are not allowed`);
  if (!existsSync(join(folder, "package.json"))) throw new Error("only JavaScript projects can add packages this way; do without, or say in your summary what is needed");
  const has = (f: string) => existsSync(join(folder, f)), list = names.join(" ");
  // The packages' own install scripts stay off: they would run strangers' code with internet access.
  if (has("pnpm-lock.yaml")) return { names, command: `pnpm add ${dev ? "--save-dev " : ""}--ignore-scripts ${list}`, setup: "pnpm install --frozen-lockfile --ignore-scripts" };
  if (has("yarn.lock")) return { names, command: `yarn add ${dev ? "--dev " : ""}--ignore-scripts ${list}`, setup: "yarn install --frozen-lockfile --ignore-scripts" };
  return { names, command: `npm install ${dev ? "--save-dev " : ""}--ignore-scripts --no-audit --no-fund ${list}`, setup: "npm ci --ignore-scripts --no-audit --no-fund" };
}
/** Whether a project already lists everything it was given, so nothing needs asking again. */
export function alreadyListed(folder: string, names: string[]): boolean {
  try {
    const p = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")), all = { ...p.dependencies, ...p.devDependencies };
    return names.every((n) => n.replace(/(?<=.)@.*$/, "") in all) && existsSync(join(folder, "node_modules"));
  } catch { return false; }
}
