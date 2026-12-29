import { execFile } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
/** Where a project's first floor collects finished work. Departments have their own. */
export const WORK_BRANCH = "jech/work";

// Agents can edit files in their folder, so git must never run hooks or
// helpers that an agent could have planted there.
const safe = [
  "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false",
  "-c", "user.name=JECH Enterprise", "-c", "user.email=jech@localhost", "-c", "commit.gpgsign=false",
];

export class GitError extends Error {}

// Files in Windows folders often end their lines the Windows way while git has
// them the Linux way. Without this, every such file would look changed.
const windows = ["-c", "core.autocrlf=input", "-c", "core.safecrlf=false"];

export async function git(args: string[], cwd?: string): Promise<string> {
  try {
    if ([cwd ?? "", args[0]!.replace("--git-dir=", "")].some((p) => /^\/mnt\/[a-z]\//.test(p))) args = [...windows, ...args];
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true" };
    return (await run("git", [...safe, ...args], { cwd, env, maxBuffer: 64 << 20 })).stdout;
  } catch (err: any) {
    throw new GitError(`git ${args.find((a) => !a.startsWith("-") && !/^core\./.test(a))}: ${(err.stderr || err.stdout || err.message).trim().slice(0, 1500)}`);
  }
}

export interface TestChange { file: string; change: "added to" | "edited" | "deleted" | "renamed" }

const testFile = /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.[^/]+$|(^|\/)test_[^/]+$/i;

export class Repo {
  readonly path: string;
  readonly main: string;
  readonly gitDir: string;
  /** The branch where this floor collects finished work. */
  readonly work: string;
  private constructor(path: string, main: string, gitDir: string, work: string) { this.path = path; this.main = main; this.gitDir = gitDir; this.work = work; }

  static async open(path: string, main?: string, work = WORK_BRANCH): Promise<Repo> {
    const root = resolve(path);
    if (!existsSync(root)) throw new Error(`${root} does not exist`);
    const top = (await git(["rev-parse", "--show-toplevel"], root)).trim();
    const gitDir = resolve(top, (await git(["rev-parse", "--git-common-dir"], top)).trim());
    const branch = main || (await git(["symbolic-ref", "--short", "HEAD"], top)).trim();
    try { await git(["rev-parse", "--verify", `refs/heads/${branch}^{commit}`], top); }
    catch { throw new Error(`branch "${branch}" has no commits yet; make a first commit, then open the floor`); }
    return new Repo(top, branch, gitDir, work);
  }

  /**
   * Run git in a worktree with its git folder given explicitly. The `.git`
   * file inside the worktree is agent-writable, so it is never trusted.
   */
  private wt(dir: string, args: string[]): Promise<string> {
    return git([`--git-dir=${join(this.gitDir, "worktrees", basename(dir))}`, `--work-tree=${dir}`, ...args], dir);
  }
  private async sha(ref: string): Promise<string | null> {
    try { return (await git(["rev-parse", "--verify", "-q", `${ref}^{commit}`], this.path)).trim(); } catch { return null; }
  }
  private async contains(newer: string, older: string): Promise<boolean> {
    try { await git(["merge-base", "--is-ancestor", older, newer], this.path); return true; } catch { return false; }
  }

  /** Start a goal from main. Unmerged work from an earlier goal is kept on a backup branch. */
  async resetWork(label: string): Promise<string | null> {
    const old = await this.sha(this.work);
    const main = (await this.sha(this.main))!;
    let backup: string | null = null;
    if (old && !(await this.contains(main, old))) {
      backup = `jech/kept-${label}`;
      await git(["branch", "-f", backup, old], this.path);
    }
    await git(["update-ref", `refs/heads/${this.work}`, main], this.path);
    return backup;
  }

  async addWorktree(dir: string, branch: string | null, from: string): Promise<void> {
    if (existsSync(dir) && existsSync(join(this.gitDir, "worktrees", basename(dir)))) return;
    await this.removeWorktree(dir);
    // An existing branch holds committed work from before a restart: reuse it.
    const target = !branch ? ["--detach", dir, from] : (await this.sha(branch)) ? [dir, branch] : ["-b", branch, dir, from];
    await git(["worktree", "add", ...target], this.path);
    const expected = join(this.gitDir, "worktrees", basename(dir));
    if (!readFileSync(join(dir, ".git"), "utf8").includes(expected)) throw new GitError(`unexpected worktree location for ${dir}`);
  }
  async removeWorktree(dir: string, branch?: string): Promise<void> {
    rmSync(dir, { recursive: true, force: true });
    await git(["worktree", "prune"], this.path);
    if (branch && (await this.sha(branch))) await git(["branch", "-D", branch], this.path);
  }

  /** Commit everything in a worktree. Returns files that still hold conflict markers instead, if any. */
  async commitAll(dir: string, message: string): Promise<{ committed: boolean; unresolved: string[] }> {
    const conflicted = (await this.wt(dir, ["diff", "--name-only", "--diff-filter=U", "-z"])).split("\0").filter(Boolean);
    const unresolved = conflicted.filter((f) => {
      const full = join(dir, f);
      return existsSync(full) && /^(<{7}|>{7}) /m.test(readFileSync(full, "utf8"));
    });
    if (unresolved.length) return { committed: false, unresolved };
    // Downloaded packages never belong in the project's history, even when it forgot to say so.
    await this.wt(dir, ["add", "-A", "--", ".", ":(exclude,glob)**/node_modules/**", ":(exclude,glob).jech/**"]);
    const merging = existsSync(join(this.gitDir, "worktrees", basename(dir), "MERGE_HEAD"));
    if (!merging && !(await this.wt(dir, ["diff", "--cached", "--name-only"])).trim()) return { committed: false, unresolved: [] };
    await this.wt(dir, ["commit", "--no-verify", "-m", message]);
    return { committed: true, unresolved: [] };
  }

  /** Names of files a task branch changes. */
  async changedFiles(from: string, to: string): Promise<string[]> { return (await git(["diff", "--name-only", "-z", "--diff-filter=d", `${from}...${to}`], this.path)).split("\0").filter(Boolean); }
  /** What a task branch changes compared with the shared work so far. */
  async taskDiff(branch: string, from = this.work): Promise<string> { return git(["diff", "--no-ext-diff", "--no-textconv", `${from}...${branch}`], this.path); }
  /** How much a branch changes. Pictures and other files without lines count as files only. */
  async size(branch: string, from: string): Promise<{ files: string[]; lines: number }> {
    const rows = (await git(["diff", "--numstat", "-z", "--no-renames", `${from}...${branch}`], this.path)).split("\0").filter(Boolean).map((l) => l.split("\t"));
    return { files: rows.map((r) => r[2]!), lines: rows.reduce((n, [plus, minus]) => n + (Number(plus) || 0) + (Number(minus) || 0), 0) };
  }
  /** What one merge brought into main. */
  async mergeDiff(sha: string): Promise<string> { return git(["diff", "--no-ext-diff", "--no-textconv", `${sha}^1`, sha], this.path); }
  async goalDiff(): Promise<{ stat: string; diff: string }> {
    const range = `${this.main}...${this.work}`;
    return {
      stat: await git(["diff", "--no-ext-diff", "--no-textconv", "--stat", range], this.path),
      diff: await git(["diff", "--no-ext-diff", "--no-textconv", range], this.path),
    };
  }
  /** Changes to tests that existed before. New tests are fine; edited ones deserve a look. */
  async testChanges(branch: string, from = this.work): Promise<TestChange[]> {
    const parts = (await git(["diff", "--name-status", "-z", "--diff-filter=MDR", `${from}...${branch}`], this.path)).split("\0").filter(Boolean);
    // Lines removed per file. Adding tests to a file is normal; removing or rewriting lines deserves a look.
    const removed = new Map((await git(["diff", "--numstat", "-z", "--no-renames", "--diff-filter=M", `${from}...${branch}`], this.path)).split("\0").filter(Boolean)
      .map((l) => { const [, minus, file] = l.split("\t"); return [file!, minus!] as const; }));
    const out: TestChange[] = [];
    for (let i = 0; i < parts.length;) {
      const code = parts[i++]!, file = parts[i++]!;
      if (code.startsWith("R")) i++;
      if (testFile.test(file)) out.push({ file, change: code.startsWith("D") ? "deleted" : code.startsWith("R") ? "renamed" : removed.get(file) === "0" ? "added to" : "edited" });
    }
    return out;
  }

  /** Bring other finished work into a task. Conflicts stay in the folder for the worker to resolve. */
  async updateFrom(dir: string, ref: string): Promise<{ changed: boolean; conflicts: string[] }> {
    const head = (await this.wt(dir, ["rev-parse", "HEAD"])).trim();
    if (await this.contains(head, ref)) return { changed: false, conflicts: [] };
    try {
      await this.wt(dir, ["merge", "--no-ff", "--no-verify", "-m", `Combine with ${ref}`, ref]);
      return { changed: true, conflicts: [] };
    } catch (err) {
      const conflicts = (await this.wt(dir, ["diff", "--name-only", "--diff-filter=U", "-z"])).split("\0").filter(Boolean);
      if (!conflicts.length) throw err;
      return { changed: true, conflicts };
    }
  }
  async abortMerge(dir: string): Promise<void> { await this.wt(dir, ["merge", "--abort"]); }

  /** Move the shared work branch forward to a checked commit. Fails if anything else moved it first. */
  async advanceWork(dir: string): Promise<void> {
    const old = (await this.sha(this.work))!;
    const head = (await this.wt(dir, ["rev-parse", "HEAD"])).trim();
    if (!(await this.contains(head, old))) throw new GitError("the shared work moved; combine and test again");
    await git(["update-ref", `refs/heads/${this.work}`, head, old], this.path);
  }

  /**
   * Take a merged change back out of main. The result is built and tested in
   * a scratch folder first, so main only moves if everything still works.
   */
  async undoMerge(sha: string, message: string, scratch: string, check: (dir: string) => Promise<void>): Promise<string> {
    const onMain = (await git(["rev-parse", "--abbrev-ref", "HEAD"], this.path)).trim() === this.main;
    if (onMain && (await this.unsaved())) {
      throw new Error(`your ${this.main} branch has uncommitted changes; commit or stash them, then undo again`);
    }
    if (!(await this.contains(this.main, sha))) throw new Error("that change is not on main any more");
    const old = (await this.sha(this.main))!;
    await this.removeWorktree(scratch);
    await git(["worktree", "add", "--detach", scratch, this.main], this.path);
    try {
      const merge = (await git(["rev-list", "--parents", "-n", "1", sha], this.path)).trim().split(" ").length > 2;
      try { await this.wt(scratch, ["revert", "--no-edit", ...(merge ? ["-m", "1"] : []), sha]); }
      catch { throw new Error("later changes build on this one, so it cannot be undone by itself; undo the newer ones first, or ask the team to remove it"); }
      await this.wt(scratch, ["commit", "--amend", "--no-verify", "-m", message]);
      await check(scratch);
      const head = (await this.wt(scratch, ["rev-parse", "HEAD"])).trim();
      if (onMain) await git(["merge", "--ff-only", "--no-verify", head], this.path);
      else await git(["update-ref", `refs/heads/${this.main}`, head, old], this.path);
      return head;
    } finally { await this.removeWorktree(scratch); }
  }

  /** Whether the owner has changes that are not saved in git yet. Goes by what files say, not by dates or line endings. */
  async unsaved(): Promise<boolean> {
    if (!(await git(["status", "--porcelain", "-uno"], this.path)).trim()) return false;
    if ((await git(["diff", "--name-only", "HEAD"], this.path)).trim() || (await git(["diff", "--name-only", "--cached"], this.path)).trim()) return true;
    // Only the line endings differ, for example after saving in a Windows editor. Let git take note, or it would refuse to merge.
    await git(["add", "-u"], this.path);
    return false;
  }

  async mainMoved(): Promise<boolean> { return !(await this.contains(this.work, this.main)); }

  /** Merge the approved work into main. Never touches a main that has unsaved changes. */
  async mergeToMain(message: string, scratch: string, from = this.work): Promise<string> {
    const head = (await git(["rev-parse", "--abbrev-ref", "HEAD"], this.path)).trim();
    if (head === this.main) {
      if (await this.unsaved()) {
        throw new Error(`your ${this.main} branch has uncommitted changes; commit or stash them, then approve again`);
      }
      try { await git(["merge", "--no-ff", "--no-verify", "-m", message, from], this.path); }
      catch (err) { await git(["merge", "--abort"], this.path).catch(() => {}); throw err; }
    } else {
      await this.removeWorktree(scratch);
      await git(["worktree", "add", scratch, this.main], this.path);
      try { await this.wt(scratch, ["merge", "--no-ff", "--no-verify", "-m", message, from]); }
      finally { await this.removeWorktree(scratch); }
    }
    return (await this.sha(this.main))!;
  }
}
