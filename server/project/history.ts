import { execFile } from "node:child_process";
import { extname } from "node:path";
import { git, type Repo } from "../core/git.ts";
import type { Comparison, FileChange, FileView } from "./types.ts";

// Everything here reads git's own objects. Files are found by looking their
// path up in git's lists, so a path from outside never reaches the disk.

const TEXT_LIMIT = 400_000, IMAGE_LIMIT = 2_000_000;
const images: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon", ".svg": "image/svg+xml" };
const LINK = "120000", SUBMODULE = "160000";

export interface TreeFile { path: string; mode: string; blob: string; size: number }
/** A changed file, with what git needs to show it. */
export interface Entry extends FileChange { old: Side | null; new: Side | null }
export interface Merge { from: string; to: string; entries: Entry[] }
interface Side { mode: string; blob: string }

/** What git knows never changes once it has an id, so answers are kept. */
class Kept<T> {
  private readonly map = new Map<string, Promise<T>>();
  get(key: string, make: () => Promise<T>): Promise<T> {
    let value = this.map.get(key);
    if (!value) {
      if (this.map.size > 500) this.map.clear();
      this.map.set(key, (value = make()));
      value.catch(() => this.map.delete(key));
    }
    return value;
  }
}

export class History {
  private readonly repo: Repo;
  private readonly entries = new Kept<Entry[]>();
  private readonly merges = new Kept<Merge>();
  private readonly trees = new Kept<TreeFile[]>();
  private readonly touched = new Kept<{ subject: string; files: string[] }[]>();
  constructor(repo: Repo) { this.repo = repo; }

  private git(...args: string[]) { return git(args, this.repo.path); }

  /** The full id of a commit, or null if git does not have it. */
  async commit(ref: string): Promise<string | null> {
    try { return (await this.git("rev-parse", "--verify", "-q", `${ref}^{commit}`)).trim(); } catch { return null; }
  }
  branch(name: string) { return this.commit(`refs/heads/${name}`); }
  /** What a merge changed, compared with main just before it. Null if git does not have it any more. */
  merge(id: string): Promise<Merge | null> {
    return this.merges.get(id, async () => {
      const to = await this.commit(id);
      if (!to) throw new Error("gone");
      const from = (await this.commit(`${to}^1`)) ?? (await this.git("hash-object", "-t", "tree", "/dev/null")).trim();
      return { from, to, entries: await this.changes(from, to) };
    }).catch(() => null);
  }
  /** Where a branch left main, or null when main already has all of it. */
  async startOf(branch: string, main: string): Promise<string | null> {
    const base = (await this.git("merge-base", main, branch).catch(() => "")).trim();
    return base && base !== branch ? base : null;
  }

  changes(from: string, to: string): Promise<Entry[]> {
    return this.entries.get(`${from}..${to}`, async () => {
      const parts = (await this.git("diff-tree", "-r", "-M", "--raw", "--numstat", "-z", from, to)).split("\0");
      const out = new Map<string, Entry>();
      let i = 0;
      while (parts[i]?.startsWith(":")) {
        const [oldMode, newMode, oldBlob, newBlob, code] = parts[i++]!.slice(1).split(" ") as [string, string, string, string, string];
        const first = parts[i++]!, path = /^[RC]/.test(code) ? parts[i++]! : first;
        const change = { A: "added", D: "removed", R: "renamed" } as const;
        out.set(path, {
          path, ...(path === first ? {} : { from: first }), change: change[code[0] as keyof typeof change] ?? "changed", added: 0, removed: 0, binary: false,
          old: Number(oldMode) ? { mode: oldMode, blob: oldBlob } : null, new: Number(newMode) ? { mode: newMode, blob: newBlob } : null,
        });
      }
      while (parts[i]) {
        const [, added, removed, name] = /^(\S+)\t(\S+)\t(.*)$/s.exec(parts[i++]!)!;
        // A renamed file has no name here; its old and new names come next.
        const path = name || parts[(i += 2) - 1]!;
        const entry = out.get(path);
        if (entry) Object.assign(entry, added === "-" ? { binary: true } : { added: Number(added), removed: Number(removed) });
      }
      return [...out.values()];
    });
  }

  /** Each commit's title and files, used to tell which task changed what. */
  commits(from: string, to: string): Promise<{ subject: string; files: string[] }[]> {
    return this.touched.get(`${from}..${to}`, async () => {
      if (!(await this.commit(from))) return [];
      const out = await this.git("log", "--no-merges", "--no-renames", "--name-only", "--format=%x01%s", "-z", `${from}..${to}`);
      return out.split("\x01").slice(1).map((c) => { const [subject, ...files] = c.split("\0"); return { subject: subject!, files: files.map((f) => f.replace(/^\n/, "")).filter(Boolean) }; });
    });
  }

  files(commit: string): Promise<TreeFile[]> {
    return this.trees.get(commit, async () => (await this.git("ls-tree", "-r", "-l", "-z", "--full-tree", commit)).split("\0").filter(Boolean).map((line) => {
      const [, mode, blob, size, path] = /^(\d+) \w+ (\w+) +(\S+)\t(.*)$/s.exec(line)!;
      return { path: path!, mode: mode!, blob: blob!, size: Number(size) || 0 };
    }));
  }

  /** git() only returns text, and images are not text. */
  private blob(id: string, limit: number): Promise<Buffer | null> {
    return new Promise((resolve) => {
      execFile("git", ["cat-file", "blob", id], { cwd: this.repo.path, encoding: "buffer", maxBuffer: limit }, (err, out) => resolve(err ? null : out));
    });
  }
  async text(blob: string): Promise<string | null> {
    const data = await this.blob(blob, TEXT_LIMIT);
    return !data || data.subarray(0, 8000).includes(0) ? null : data.toString("utf8");
  }
  private async image(path: string, blob: string): Promise<string | null> {
    const type = images[extname(path).toLowerCase()], data = type && (await this.blob(blob, IMAGE_LIMIT));
    return data ? `data:${type};base64,${data.toString("base64")}` : null;
  }

  async view(f: TreeFile): Promise<FileView> {
    const { size } = f;
    if (f.mode === SUBMODULE) return { kind: "none", why: "This is a link to another project.", size };
    if (f.mode === LINK) return { kind: "none", why: `This is a shortcut to ${await this.text(f.blob)}. Shortcuts are not followed here.`, size };
    if (extname(f.path).toLowerCase() in images && size) {
      const url = await this.image(f.path, f.blob);
      return url ? { kind: "image", url, size } : { kind: "none", why: "This picture is too big to show here.", size };
    }
    if (size > TEXT_LIMIT) return { kind: "none", why: "This file is too big to show here.", size };
    const text = await this.text(f.blob);
    return text === null ? { kind: "none", why: "This file is not text, so it can't be shown here.", size } : { kind: "text", text, size };
  }

  async compare(e: Entry): Promise<Comparison> {
    if ([e.old?.mode, e.new?.mode].includes(SUBMODULE)) return { kind: "none", why: "This is a link to another project." };
    if (extname(e.path).toLowerCase() in images && (e.binary || extname(e.path).toLowerCase() === ".svg")) {
      const [before, after] = await Promise.all([e.old && this.image(e.from ?? e.path, e.old.blob), e.new && this.image(e.path, e.new.blob)]);
      if (before || after) return { kind: "image", before, after };
    }
    if (e.binary) return { kind: "none", why: "This file is not text, so its changes can't be shown." };
    const [before, after] = await Promise.all([e.old && this.text(e.old.blob), e.new && this.text(e.new.blob)]);
    if ((e.old && before === null) || (e.new && after === null)) return { kind: "none", why: "This file is too big to compare here." };
    if (!e.old || !e.new) {
      const lines = (after ?? before ?? "").split("\n");
      if (lines.at(-1) === "") lines.pop();
      return lines.length ? { kind: "text", lines: lines.map((l) => (e.old ? "-" : "+") + l) } : { kind: "none", why: "This file is empty." };
    }
    if (e.old.blob === e.new.blob) return { kind: "none", why: e.from ? `Moved here from ${e.from}. Nothing inside it changed.` : "Only the file's settings changed, not what is inside." };
    // More context than any file has lines, so the whole file comes back.
    const diff = (await this.git("diff", "--no-ext-diff", "--no-textconv", "--no-color", "-U1000000", e.old.blob, e.new.blob)).split("\n");
    return { kind: "text", lines: diff.slice(diff.findIndex((l) => l.startsWith("@@")) + 1).filter((l) => /^[ +-]/.test(l)) };
  }
}
