import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { git } from "../core/git.ts";
import { starterFiles, writeFiles } from "./starter.ts";

const run = promisify(execFile);
/** The JECH_Enterprise folder itself. New projects go next to it, unless the owner says otherwise. */
export const appFolder = resolve(import.meta.dirname, "..", "..");

/** Accepts ~, and Windows paths such as C:\\Users\\me\\app when running under WSL. */
export function toPath(typed: string): string {
  const t = typed.trim().replace(/^"(.*)"$/, "$1"), win = /^([a-z]):[\\/](.*)$/i.exec(t), wsl = /^\\\\wsl(?:\.localhost|\$)\\[^\\]+\\(.*)$/i.exec(t);
  if (wsl) return resolve("/", wsl[1]!.replaceAll("\\", "/"));
  if (win) return resolve("/mnt", win[1]!.toLowerCase(), win[2]!.replaceAll("\\", "/"));
  return resolve(t.replace(/^~(?=\/|$)/, homedir()));
}
/** How the owner knows a folder: Windows folders in Windows words. */
export function shown(path: string): string {
  const m = /^\/mnt\/([a-z])(?:\/(.*))?$/.exec(path);
  return m ? `${m[1]!.toUpperCase()}:\\${(m[2] ?? "").replaceAll("/", "\\")}` : path.replace(new RegExp(`^${homedir()}(?=/|$)`), "~");
}

// Windows keeps many folders in a home folder that are never projects.
const boring = /^(AppData|Application Data|Cookies|Local Settings|NTUSER.*|NetHood|PrintHood|Recent|SendTo|Start Menu|Templates|My Documents|node_modules|\$Recycle\.Bin|System Volume Information|Windows|Program Files.*|ProgramData|Recovery|PerfLogs)$/i;

export interface FolderEntry { name: string; path: string; shown: string; git: boolean }
export interface FolderList { path: string; shown: string; parent: string | null; entries: FolderEntry[]; more: number; places: { name: string; path: string }[] }

export function listFolders(typed: string, projects: string): FolderList {
  const path = typed ? toPath(typed) : projects;
  let names: string[];
  try { names = readdirSync(path, { withFileTypes: true }).filter((f) => f.isDirectory() && !f.name.startsWith(".") && !boring.test(f.name)).map((f) => f.name); }
  catch { throw new Error(`${shown(path)} cannot be opened`); }
  names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
  const places = [{ name: "New projects", path: projects }, { name: "Linux home", path: homedir() }, ...windowsHomes()];
  return {
    path, shown: shown(path), parent: dirname(path) === path ? null : dirname(path), more: Math.max(0, names.length - 300),
    entries: names.slice(0, 300).map((name) => { const p = join(path, name); return { name, path: p, shown: shown(p), git: existsSync(join(p, ".git")) }; }),
    places: places.filter((p, i) => existsSync(p.path) && places.findIndex((q) => q.path === p.path) === i),
  };
}
let homes: { name: string; path: string }[] | undefined;
function windowsHomes(): { name: string; path: string }[] {
  if (homes) return homes;
  try {
    homes = readdirSync("/mnt/c/Users", { withFileTypes: true }).filter((f) => f.isDirectory() && !/^(Public|Default.*|All Users|desktop.ini)$/i.test(f.name) && existsSync(join("/mnt/c/Users", f.name, "AppData")))
      .flatMap((f) => { const p = join("/mnt/c/Users", f.name); return [{ name: "Windows home", path: p }, { name: "Windows Documents", path: join(p, "Documents") }, { name: "OneDrive Documents", path: join(p, "OneDrive", "Documents") }]; });
  } catch { homes = []; }
  return homes;
}

// ---- What is in a folder ----

export interface FolderLook {
  path: string; shown: string; name: string; exists: boolean; empty: boolean;
  /** "none" has no git yet, "empty" has git but nothing saved in it. */
  git: "none" | "empty" | "ready"; branch: string;
  kind: string; testCommand: string; setupCommand: string; startCommand: string;
  /** For a folder without git: what would be saved first, and what looks like it should not be. */
  first: { files: number; megabytes: number; left: string[]; /** There is more than was counted. */ more: boolean } | null;
  /** A whole home folder or drive, which is never one project. */
  broad: boolean;
}
const readJson = (file: string): any => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };

export async function lookAt(typed: string): Promise<FolderLook> {
  if (!typed.trim()) throw new Error("choose a folder first");
  let path = toPath(typed);
  const none = { path, shown: shown(path), name: basename(path), exists: false, empty: true, git: "none" as const, branch: "", kind: "", testCommand: "", setupCommand: "", startCommand: "", first: null, broad: false };
  if (!existsSync(path)) return none;
  if (!statSync(path).isDirectory()) throw new Error(`${shown(path)} is a file, not a folder`);
  path = realpathSync(path);
  if (isBroad(path)) return { ...none, path, shown: shown(path), exists: true, empty: false, broad: true };
  let state: FolderLook["git"] = "none", branch = "";
  try {
    const top = (await git(["rev-parse", "--show-toplevel"], path)).trim();
    // A folder inside a project belongs to that project.
    path = top; state = "empty";
    branch = (await git(["symbolic-ref", "--short", "HEAD"], path)).trim();
    await git(["rev-parse", "--verify", "-q", "HEAD^{commit}"], path);
    state = "ready";
  } catch { /* Not a project yet, or nothing saved in it. */ }
  const names = readdirSync(path).filter((n) => n !== ".git");
  return { ...none, path, shown: shown(path), name: basename(path), exists: true, empty: !names.length, git: state, branch, ...detect(path, names), first: state === "ready" ? null : firstSave(path) };
}

/** Best guesses about a project, for the owner to accept or change. */
export function detect(path: string, names = readdirSync(path)): Pick<FolderLook, "kind" | "testCommand" | "setupCommand" | "startCommand"> {
  const has = (n: string) => names.includes(n), pkg = has("package.json") ? readJson(join(path, "package.json")) : null, scripts = pkg?.scripts ?? {};
  const manager = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : "npm", deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const page = ["", "public", "docs", "dist", "www", "site"].some((d) => existsSync(join(path, d, "index.html")));
  const files = (dir: string) => { try { return readdirSync(join(path, dir)); } catch { return []; } };
  let testCommand = "";
  if (typeof scripts.test === "string" && !/no test specified/.test(scripts.test)) testCommand = manager === "npm" ? "npm test" : `${manager} test`;
  else if (has("pytest.ini") || has("conftest.py") || [...files("tests"), ...files("test")].some((f) => /^test_.*\.py$|_test\.py$/.test(f))) testCommand = "python3 -m pytest";
  else if (has("Cargo.toml")) testCommand = "cargo test";
  else if (has("go.mod")) testCommand = "go test ./...";
  else if ([...files("test"), ...files("tests")].some((f) => /\.test\.[mc]?[jt]s$/.test(f))) testCommand = "node --test";
  const setupCommand = pkg && Object.keys(deps).length ? (manager === "npm" ? (has("package-lock.json") ? "npm ci" : "npm install") : `${manager} install`) : "";
  const startCommand = typeof scripts.start === "string" ? (manager === "npm" ? "npm start" : `${manager} start`) : typeof scripts.dev === "string" ? `${manager} run dev${/\bvite\b/.test(scripts.dev) ? `${manager === "npm" ? " --" : ""} --port $PORT` : ""}` : "";
  const text = names.filter((n) => /\.(md|txt|docx?)$/i.test(n)).length, code = names.filter((n) => /\.([mc]?[jt]sx?|py|go|rs|java|cs|rb|php)$/i.test(n) && !/[._-]test\.|\.config\./.test(n)).length + (has("src") ? 1 : 0);
  const kind = /phaser|three|kaboom|kaplay|pixi/.test(Object.keys(deps).join(" ")) || names.some((n) => /^(game|sprites?|levels?)(\.|$)/i.test(n)) ? "game"
    : names.some((n) => /\.(csv|xlsx?|tsv)$/i.test(n)) || files("data").some((n) => /\.(csv|xlsx?|tsv)$/i.test(n)) ? "data"
    : page && (code || Object.keys(pkg?.dependencies ?? {}).length || typeof scripts.start === "string") ? "webapp" : page ? "website" : startCommand ? "webapp" : pkg || code || testCommand ? "software" : text ? "writing" : "";
  return { kind, testCommand, setupCommand, startCommand: page && !scripts.start ? "" : startCommand };
}

// Never saved in a project's history without the owner saying so in a .gitignore of their own.
const never = ["node_modules/", ".env*", "*.pem", "*.key", "*.pfx", "id_rsa*", "id_ed25519*", ".venv/", "venv/", "__pycache__/", ".DS_Store", "Thumbs.db", "desktop.ini"];
const isNever = (n: string) => /^(node_modules|\.env.*|.*\.(pem|key|pfx)|id_(rsa|ed25519).*|\.?venv|__pycache__|\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(n);
const isBroad = (path: string): boolean => path === "/" || path === "/home" || path === realpathSync(homedir()) || /^\/mnt\/[a-z](\/Users(\/[^/]+)?)?$/i.test(path);
/** Counting stops after a while, because Windows folders are slow to go through. */
function firstSave(root: string, ms = 2500): NonNullable<FolderLook["first"]> {
  const until = Date.now() + ms;
  let files = 0, bytes = 0, more = false;
  const left = new Set<string>(), walk = (dir: string, depth: number) => {
    if (files > 6000 || depth > 12 || Date.now() > until) { more = true; return; }
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      if (f.name === ".git") continue;
      if (isNever(f.name)) { left.add(f.name); continue; }
      const full = join(dir, f.name);
      if (f.isDirectory()) walk(full, depth + 1);
      else if (f.isFile()) { files++; try { bytes += statSync(full).size; } catch { /* It just went away. */ } }
    }
  };
  walk(root, 0);
  return { files, megabytes: Math.round(bytes / 104_857.6) / 10, left: [...left].slice(0, 12), more };
}

/** Turn an existing folder into a project, saving what is there as its first version. */
export async function startGit(path: string): Promise<void> {
  const look = await lookAt(path);
  if (look.git === "ready") return;
  if (look.broad) throw new Error("choose a folder for one project, not a whole home folder or drive");
  const all = firstSave(look.path, 60_000);
  if (all.more || all.files > 5000 || all.megabytes > 500) throw new Error(`that folder holds ${all.files}${all.more ? " or more" : ""} files and ${all.megabytes} MB, which is too much for one project; choose the project's own folder`);
  if (look.git === "none") await git(["init", "-q", "-b", "main"], look.path);
  await git(["config", "core.autocrlf", "false"], look.path);
  const ignore = join(look.path, ".gitignore"), old = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
  const add = never.filter((n) => !old.split(/\r?\n/).includes(n));
  if (add.length) writeFileSync(ignore, `${old}${old && !old.endsWith("\n") ? "\n" : ""}${add.join("\n")}\n`);
  await git(["add", "-A"], look.path);
  await git(["commit", "-q", "--no-verify", "-m", "First version, saved when the floor was opened"], look.path);
}

/** A folder name made from a project's name, or empty if nothing usable is left. */
export function folderName(name: string): string {
  const slug = name.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);
  // Windows keeps these names for itself.
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(slug) ? "" : slug;
}
/** Create a new project folder with its first files. Returns its path. */
export async function createProject(o: { parent: string; name: string; kind: string; idea: string }): Promise<string> {
  const name = o.name.trim(), slug = folderName(name);
  if (!slug) throw new Error("give the project a name with a few letters");
  const parent = toPath(o.parent);
  if (!existsSync(parent)) throw new Error(`${shown(parent)} does not exist; choose another place`);
  const path = join(parent, slug), fresh = !existsSync(path);
  if (!fresh && readdirSync(path).length) throw new Error(`${shown(path)} already exists and is not empty; choose another name, or open that folder instead`);
  try {
    mkdirSync(path, { recursive: true });
    writeFiles(path, starterFiles(o.kind, name, slug, o.idea));
    await git(["init", "-q", "-b", "main"], path);
    // Windows and Linux programs both open these files, so line endings stay as they are.
    await git(["config", "core.autocrlf", "false"], path);
    await git(["add", "-A"], path);
    await git(["commit", "-q", "--no-verify", "-m", `Start ${name}`], path);
    return path;
  } catch (err) {
    // Leave nothing half made, but never remove a folder that was there before.
    if (fresh) rmSync(path, { recursive: true, force: true });
    throw err;
  }
}

/** Whether a program exists on this computer. */
export async function has(program: string): Promise<boolean> {
  try { await run("sh", ["-c", `command -v ${program}`]); return true; } catch { return false; }
}
