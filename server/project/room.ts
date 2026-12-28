import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Floor } from "../core/floor.ts";
import { git } from "../core/git.ts";
import type { Store } from "../core/store.ts";
import type { FloorRow, GoalRow } from "../core/types.ts";
import { hasExplorer, openInExplorer } from "./explorer.ts";
import { History, type Entry, type Merge } from "./history.ts";
import { Previews } from "./preview.ts";
import type { Change, Comparison, FileList, FileView, Mark, Overview, TryIt, Version } from "./types.ts";

const RECENT = 5, MAX_FILES = 5000;
const plain = (e: Entry) => ({ path: e.path, ...(e.from ? { from: e.from } : {}), change: e.change, added: e.added, removed: e.removed, binary: e.binary });
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Everything the Project tab shows. App sends it requests under /api/project/. */
export class ProjectRoom {
  private readonly store: Store;
  private readonly previews = new Previews();
  private open?: { floor: Floor; history: History };
  constructor(store: Store) { this.store = store; }

  async get(path: string, query: URLSearchParams, floor: Floor): Promise<unknown> {
    if (path === "overview") return this.overview(floor);
    if (path === "change") return this.compare(floor, query.get("id") ?? "", query.get("file") ?? "");
    if (path === "files") return this.files(floor);
    if (path === "file") return this.file(floor, query.get("path") ?? "");
    if (path === "preview") return this.tryIt(floor);
    throw new Error(`unknown request ${path}`);
  }
  async post(path: string, body: Record<string, unknown>, floor: Floor): Promise<unknown> {
    if (path === "open") { await openInExplorer(floor.repo.path); return { ok: true }; }
    const version: Version = body.version === "work" ? "work" : "main";
    if (path === "preview/start") {
      const sha = (await this.versions(floor))[version];
      if (!sha) throw new Error("there is no unapproved work to look at right now");
      await this.previews.start({ repo: floor.repo, version, sha, row: this.store.floor(floor.id), workRoot: dirname(floor.taskFolder(0)) });
    } else if (path === "preview/stop") await this.previews.stop(version);
    else throw new Error(`unknown request ${path}`);
    return this.tryIt(floor);
  }
  /** Stop anything still running, such as previews. Called when the app closes or the floor changes. */
  async close(): Promise<void> { await this.previews.stop(); this.open = undefined; }

  private history(floor: Floor): History {
    if (this.open?.floor !== floor) this.open = { floor, history: new History(floor.repo) };
    return this.open.history;
  }
  private async main(floor: Floor): Promise<string> {
    const sha = await this.history(floor).branch(floor.repo.main);
    if (!sha) throw new Error(`the ${floor.repo.main} branch is gone; put it back to see the project`);
    return sha;
  }

  // ---- What changed ----

  private goals(goals: GoalRow[]): Pick<Change, "goals" | "builtBy"> {
    const list = goals.map((g) => ({
      id: g.id, text: g.text, summary: g.summary,
      tasks: this.store.tasks(g.id).filter((t) => t.status === "done").map((t) => ({ title: t.title, summary: t.summary ?? "", worker: t.worker })),
    }));
    return { goals: list, builtBy: [...new Set(list.flatMap((g) => g.tasks.map((t) => t.worker)).filter((w) => w !== null))] };
  }

  /** Merged goals, newest first, with where each one is in git. Goals merged together are one change. */
  private async merged(floor: Floor): Promise<{ change: Change; merge: Merge | null }[]> {
    const groups = new Map<string, { goals: GoalRow[]; merge: Merge | null }>();
    for (const g of this.store.goals(floor.id).filter((g) => g.status === "complete" && g.merge_sha !== "")) {
      // Older history has short ids, none at all, or ids of commits that are gone.
      const merge = /^[0-9a-f]{7,64}$/.test(g.merge_sha ?? "") ? await this.history(floor).merge(g.merge_sha!) : null;
      const key = merge?.to ?? g.merge_sha ?? `goal ${g.id}`;
      const group = groups.get(key) ?? { goals: [], merge };
      group.goals.push(g);
      groups.set(key, group);
    }
    const when = (goals: GoalRow[]) => goals[0]!.merged_at ?? goals[0]!.created_at;
    return [...groups.values()].sort((a, b) => when(b.goals) - when(a.goals) || b.goals[0]!.id - a.goals[0]!.id).map(({ goals, merge }) => ({ merge, change: {
      id: goals[0]!.id, commit: merge?.to ?? "", ...this.goals(goals), mergedAt: goals[0]!.merged_at, undone: goals.every((g) => g.undone === 1),
      missing: merge ? "" : goals[0]!.merge_sha ? "gone" : "unrecorded", files: (merge?.entries ?? []).map(plain),
    } }));
  }

  /** Finished work on the shared branch that main does not have. */
  private async waiting(floor: Floor): Promise<{ change: Change; work: string; entries: Entry[] } | null> {
    const history = this.history(floor), main = await this.main(floor), work = await history.branch(floor.repo.work);
    const base = work && (await history.startOf(work, main));
    if (!work || !base) return null;
    const entries = await history.changes(base, work);
    if (!entries.length) return null;
    // The branch says which goals these are: their tasks' titles are on its commits. A newer goal wins a shared title.
    const titles = new Set((await history.commits(base, work)).map((c) => squash(c.subject)));
    const all = this.store.goals(floor.id).filter((g) => g.status !== "complete");
    const mine = all.toReversed().filter((g) => this.store.tasks(g.id).filter((t) => t.status === "done" && titles.delete(squash(t.title))).length).reverse();
    const goals = mine.length ? mine : all.slice(-1);
    const busy = this.store.activeGoal(floor.id) || this.store.activeMission(floor.id);
    const stage = this.store.pending(floor.id).some((a) => a.kind === "merge") ? "ready" : busy ? "building" : "stopped";
    return { work, entries, change: { id: "waiting", commit: work, ...this.goals(goals), mergedAt: null, undone: false, missing: "", files: entries.map(plain), stage } };
  }

  private async overview(floor: Floor): Promise<Overview> {
    const history = this.history(floor), files = await history.files(await this.main(floor)), readme = files.find((f) => isReadme(f.path));
    const [waiting, merged] = [await this.waiting(floor), await this.merged(floor)];
    return {
      folder: floor.repo.path, explorer: hasExplorer(), about: firstParagraph((readme && (await history.text(readme.blob))) ?? ""),
      files: files.length, waiting: waiting?.change ?? null, changes: merged.map((m) => m.change),
    };
  }

  private async compare(floor: Floor, id: string, file: string): Promise<Comparison> {
    const entries = id === "waiting" ? (await this.waiting(floor))?.entries : (await this.merged(floor)).find((m) => String(m.change.id) === id)?.merge?.entries;
    const entry = entries?.find((e) => e.path === file);
    if (!entry) throw new Error("that change is not here any more; refresh the page");
    return this.history(floor).compare(entry);
  }

  // ---- What the project is ----

  private async files(floor: Floor): Promise<FileList> {
    const commit = await this.main(floor), files = await this.history(floor).files(commit);
    return {
      commit,
      files: files.slice(0, MAX_FILES).map(({ path, size }) => ({ path, size })), total: files.length,
      readme: files.find((f) => isReadme(f.path))?.path ?? null,
      recent: await this.recent(floor), now: await this.now(floor, new Set(files.map((f) => f.path))),
    };
  }
  private async file(floor: Floor, path: string): Promise<FileView> {
    const history = this.history(floor), file = (await history.files(await this.main(floor))).find((f) => f.path === path);
    if (!file) throw new Error("that file is not in the project any more");
    return history.view(file);
  }

  /** Who last changed each file, for the latest few merges. */
  private async recent(floor: Floor): Promise<Mark[]> {
    const marks = new Map<string, Mark>();
    for (const { change, merge } of (await this.merged(floor)).filter((m) => !m.change.undone).slice(0, RECENT)) {
      if (!merge) continue;
      const commits = await this.history(floor).commits(merge.from, merge.to).catch(() => []);
      const tasks = change.goals.flatMap((g) => g.tasks.map((t) => ({ ...t, goal: g.text })));
      for (const { path } of merge.entries.filter((e) => e.new && !marks.has(e.path))) {
        // A task's commit is titled after the task, which is how a file leads back to its builder.
        const titles = new Set(commits.filter((c) => c.files.includes(path)).map((c) => squash(c.subject)));
        const mine = tasks.filter((t) => titles.has(squash(t.title)));
        const who = [...new Set(mine.map((t) => t.worker).filter((w) => w !== null))];
        marks.set(path, { path, who: who.length ? who : change.builtBy, goal: mine[0]?.goal ?? change.goals[0]!.text, change: Number(change.id), at: change.mergedAt });
      }
    }
    return [...marks.values()];
  }

  /** Files the builders are changing at this moment, saved to git or not. */
  private async now(floor: Floor, onMain: Set<string>): Promise<FileList["now"]> {
    const goal = this.store.activeGoal(floor.id), out: FileList["now"] = [];
    for (const task of goal ? this.store.tasks(goal.id) : []) {
      if (!["building", "testing", "reviewing", "merging"].includes(task.status) || !task.worker) continue;
      const dir = floor.taskFolder(task.id), gitDir = join(floor.repo.gitDir, "worktrees", basename(dir));
      if (!existsSync(dir) || !existsSync(gitDir)) continue;
      // The folder's own .git file and any nested repository are agent-writable, so neither is used.
      // Without locks, looking can never get in the way of the platform's own commits.
      const look = (...args: string[]) => git(["--no-optional-locks", `--git-dir=${gitDir}`, `--work-tree=${dir}`, ...args], dir);
      try {
        const base = (await look("merge-base", "HEAD", floor.repo.work)).trim();
        const changed = await look("diff", "--no-ext-diff", "--no-textconv", "--ignore-submodules=all", "--name-only", "-z", base);
        const fresh = await look("ls-files", "--others", "--exclude-standard", "-z");
        for (const path of new Set(`${changed}${fresh}`.split("\0").filter((p) => p && !p.endsWith("/")))) out.push({ path, who: task.worker, task: task.title, isNew: !onMain.has(path) });
      } catch { /* The task finished and its folder was removed while we looked. */ }
    }
    return out.slice(0, 200);
  }

  // ---- Trying it ----

  private async versions(floor: Floor): Promise<Partial<Record<Version, string>>> {
    const waiting = await this.waiting(floor);
    return { main: await this.main(floor), ...(waiting ? { work: waiting.work } : {}) };
  }
  private async tryIt(floor: Floor): Promise<TryIt> {
    const history = this.history(floor), row: FloorRow = this.store.floor(floor.id), versions = await this.versions(floor);
    // Merged or dropped work has nothing left to preview.
    if (!versions.work) await this.previews.stop("work");
    const scripts = await this.scripts(history, versions.main!);
    return {
      startCommand: row.start_command, suggestion: scripts,
      versions: await Promise.all((Object.entries(versions) as [Version, string][]).map(async ([id, sha]) => ({
        id, viewable: !!row.start_command || Previews.hasPage((await history.files(sha)).map((f) => f.path)), preview: this.previews.info(id, sha, row),
      }))),
    };
  }
  /** Guess a start command from package.json, for the owner to accept or change. */
  private async scripts(history: History, sha: string): Promise<string> {
    const file = (await history.files(sha)).find((f) => f.path === "package.json");
    try {
      const { scripts = {} } = JSON.parse((file && (await history.text(file.blob))) ?? "{}");
      return typeof scripts.start === "string" ? "npm start" : typeof scripts.dev === "string" ? `npm run dev${/\bvite\b/.test(scripts.dev) ? " -- --port $PORT" : ""}` : "";
    } catch { return ""; }
  }
}

const isReadme = (path: string) => /^readme(\.(md|markdown|txt))?$/i.test(path);

/** The first ordinary paragraph of a README, without its markup. */
export function firstParagraph(readme: string): string {
  const block = readme.slice(0, 20_000).replace(/\r/g, "").replace(/^(```|~~~)[^]*?^\1.*$/gm, "").split(/\n\s*\n/).map((b) => b.trim())
    .find((b) => b && !/^(#|!\[|\[!|\[[^\]]*\]:|<|\||>|[-*+] |\d+\. |[-=*_]{3,}$)/.test(b)) ?? "";
  const text = squash(block.split(/\n#/)[0]!.replace(/<\/?[a-z][^>]*>/gi, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]{1,3}(\S(?:.*?\S)?)[*_`]{1,3}/g, "$1"));
  return text.length > 260 ? `${text.slice(0, 257).replace(/\s+\S*$/, "")}...` : text;
}
