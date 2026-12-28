import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { basename } from "node:path";
import { promisify } from "node:util";
import { git, GitError, type Repo } from "../core/git.ts";

// Sending a project to GitHub. Only the owner can start this, from a page that
// shows exactly what goes out. Agents have no way to reach it.

const run = promisify(execFile);
const NETWORK_MS = 120_000;

export interface Finding { id: string; level: "stop" | "look"; what: string; where: string; sample: string }
export interface PublishState {
  /** The GitHub name this computer is signed in with, or empty. */
  account: string;
  remote: { name: string; address: string; web: string } | null;
  branch: string; sha: string;
  /** Changes that would be sent, newest first, and how many are only on GitHub. */
  commits: { sha: string; title: string; when: number }[]; total: number; files: number; behind: number;
  findings: Finding[]; /** What the owner agrees to when they publish anyway. */ seen: string;
  suggestedName: string; problem: string; path: string;
}

async function gh(args: string[]): Promise<string> {
  try { return (await run("gh", args, { timeout: NETWORK_MS, env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" } })).stdout.trim(); }
  catch (err: any) {
    if (err.code === "ENOENT") throw new Error("GitHub's program is not installed. Install it with: sudo apt-get install gh");
    throw new Error(String(err.stderr || err.message).trim().split("\n")[0]!.slice(0, 300));
  }
}
let account: { name: string; at: number } | undefined;
async function signedIn(): Promise<string> {
  if (account && Date.now() - account.at < 5 * 60_000) return account.name;
  try { const name = await gh(["api", "user", "--jq", ".login"]); account = { name, at: Date.now() }; return name; } catch { return ""; }
}
/** GitHub addresses use this computer's GitHub sign-in. Everything else keeps the owner's own setup. */
const online = (address: string): string[] => /^https:\/\/github\.com\//i.test(address) ? ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"] : [];
const webOf = (address: string): string => { const m = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(address); return m ? `https://github.com/${m[1]}/${m[2]}` : ""; };
const clean = (address: string) => address.replace(/\/\/[^@/]+@/, "//");

async function remoteOf(repo: Repo): Promise<PublishState["remote"]> {
  const names = (await git(["remote"], repo.path)).split("\n").filter(Boolean);
  const own = await git(["config", `branch.${repo.main}.remote`], repo.path).then((s) => s.trim(), () => "");
  const name = names.includes(own) ? own : names.includes("origin") ? "origin" : names[0];
  if (!name) return null;
  const address = (await git(["remote", "get-url", "--push", name], repo.path)).trim();
  return { name, address, web: webOf(address) };
}

/** Everything the owner should see before deciding. Asks the other side for news, but sends nothing. */
export async function look(repo: Repo): Promise<PublishState> {
  const sha = (await git(["rev-parse", `refs/heads/${repo.main}`], repo.path)).trim(), remote = await remoteOf(repo);
  let theirs = "", problem = "";
  if (remote) {
    try {
      await git([...online(remote.address), "fetch", "--quiet", "--no-tags", remote.name, `+refs/heads/${repo.main}:refs/jech/published/${repo.main}`], repo.path);
      theirs = (await git(["rev-parse", `refs/jech/published/${repo.main}`], repo.path)).trim();
    } catch (err) {
      // An empty project on the other side is fine: this will be the first version there.
      if (!/couldn't find remote ref|could not find remote ref/i.test(String(err))) problem = `${remote.web ? "GitHub" : "The other side"} could not be reached. ${reason(err)}`;
    }
  }
  const range = theirs ? [`${theirs}..${sha}`] : [sha];
  const log = (await git(["log", "-z", "--format=%H%x09%ct%x09%s", ...range], repo.path)).split("\0").filter(Boolean).map((l) => { const [h, t, ...s] = l.split("\t"); return { sha: h!, when: Number(t) * 1000, title: s.join("\t") }; });
  const behind = theirs ? Number((await git(["rev-list", "--count", `${sha}..${theirs}`], repo.path)).trim()) : 0;
  const files = theirs ? (await git(["diff", "--name-only", "-z", theirs, sha], repo.path)).split("\0").filter(Boolean).length : (await git(["ls-tree", "-r", "--name-only", "-z", sha], repo.path)).split("\0").filter(Boolean).length;
  const findings = log.length ? await scan(repo, range).catch((): Finding[] => [{ id: "too-large", level: "look", what: "This project is too large to check completely", where: "Look through it yourself", sample: "" }]) : [];
  return {
    account: await signedIn(), remote: remote && { ...remote, address: clean(remote.address) }, branch: repo.main, sha, commits: log.slice(0, 30), total: log.length, files, behind, findings,
    seen: createHash("sha256").update(`${sha}\n${findings.map((f) => f.id).join("\n")}`).digest("hex").slice(0, 24),
    suggestedName: basename(repo.path).replace(/[^\w.-]+/g, "-"), problem, path: repo.path,
  };
}
const reason = (err: unknown) => {
  const text = err instanceof GitError ? err.message.replace(/^git \w+: /, "") : String(err);
  if (/could not resolve host|unable to access|timed out/i.test(text)) return "Check your internet connection.";
  if (/authentication|could not read username|permission denied|403|not found/i.test(text)) return "This computer's sign-in does not open that project. Run: gh auth login";
  return text.split("\n")[0]!.slice(0, 200);
};

export async function publish(repo: Repo, o: { sha: string; seen: string; accepted: boolean; create?: { name: string; visibility: string; about: string } }): Promise<{ web: string; sent: number }> {
  let state = await look(repo);
  if (state.problem) throw new Error(state.problem);
  if (state.sha !== o.sha || state.seen !== o.seen) throw new Error("something changed since you looked; check it again before you publish");
  if (state.findings.length && !o.accepted) throw new Error("nothing was sent: look at the warnings first");
  if (state.behind) throw new Error(newer(state));
  if (!state.remote) {
    const name = o.create?.name.trim() ?? "";
    if (!state.account) throw new Error("this computer is not signed in to GitHub; run: gh auth login");
    if (!/^[A-Za-z0-9][\w.-]{0,99}$/.test(name)) throw new Error("a GitHub name uses letters, numbers, dots and dashes");
    const open = o.create!.visibility === "public";
    await gh(["repo", "create", `${state.account}/${name}`, open ? "--public" : "--private", ...(o.create!.about.trim() ? ["--description", o.create!.about.trim().slice(0, 300)] : [])])
      .catch((err) => { throw new Error(/already exists/i.test(err.message) ? `you already have a project called "${name}" on GitHub; choose another name` : `GitHub did not create the project. ${err.message}`); });
    await git(["remote", "add", "origin", `https://github.com/${state.account}/${name}.git`], repo.path);
    state = { ...state, remote: await remoteOf(repo) };
  }
  const remote = (await remoteOf(repo))!;
  if (!state.total) throw new Error("everything is published already");
  // Exactly the version that was shown, only the main branch, and never by force.
  try { await git([...online(remote.address), "push", "--porcelain", "--no-follow-tags", remote.name, `${o.sha}:refs/heads/${repo.main}`], repo.path); }
  catch (err) { throw new Error(/rejected|fetch first|non-fast-forward/i.test(String(err)) ? newer(state) : `Nothing was sent. ${reason(err)}`); }
  await git(["update-ref", `refs/jech/published/${repo.main}`, o.sha], repo.path);
  return { web: remote.web, sent: state.total };
}
const newer = (s: PublishState) => `Nothing was sent, because the version on ${s.remote?.web ? "GitHub" : "the other side"} has newer changes that this computer does not have. ${s.total ? `Bring them here first. In a terminal, run: git -C "${s.path}" pull --no-rebase` : "Get them first, then publish again."}`;

/** Bring in newer work from the other side, when there is nothing here that it could clash with. */
export async function getNewer(repo: Repo): Promise<number> {
  const state = await look(repo);
  if (state.problem) throw new Error(state.problem);
  if (!state.behind) throw new Error("there is nothing newer to get");
  if (state.total) throw new Error(newer(state));
  const onMain = (await git(["rev-parse", "--abbrev-ref", "HEAD"], repo.path)).trim() === repo.main, ref = `refs/jech/published/${repo.main}`;
  if (onMain) {
    if ((await git(["status", "--porcelain", "-uno"], repo.path)).trim()) throw new Error(`your ${repo.main} branch has uncommitted changes; commit or stash them first`);
    await git(["merge", "--ff-only", "--no-verify", ref], repo.path);
  } else await git(["update-ref", `refs/heads/${repo.main}`, ref, state.sha], repo.path);
  return state.behind;
}

// ---- What should not go out ----

const keys: [string, RegExp][] = [
  ["A GitHub key", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/], ["A Claude key", /\bsk-ant-[\w-]{20,}/], ["A secret key", /\b(?:sk|rk)[-_](?:live|test|proj)[-_][\w-]{16,}/], ["An Amazon key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["A Google key", /\bAIza[\w-]{35}\b/], ["A Slack key", /\bxox[abprs]-[\w-]{10,}/], ["A GitLab key", /\bglpat-[\w-]{20,}/], ["An npm key", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["A private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/], ["A sign-in token", /\beyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{10,}/], ["A password in a web address", /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"']+:(?!\/\/)[^\s@/"'${}<>]{3,}@/i],
];
const named = /(?:pass(?:word|wd|phrase|code)?|pwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|token|credentials?)["'\]]?\s*(?:[:=]|=>|:=)\s*(?:"([^"\n]{6,})"|'([^'\n]{6,})'|`([^`$\n]{6,})`)/i;
const plain = /^\s*(?:export\s+)?[A-Z0-9_]*(?:PASS(?:WORD|WD)?|SECRET|TOKEN|API_?KEY)[A-Z0-9_]*\s*=\s*([^\s"'$<{][^\s]{5,})\s*$/;
const notReal = /^(?:x+|\*+|\.+|<.*>|\{.*\}|%.*%|your[-_ ].*|.*(?:example|placeholder|changeme|change-me|dummy|redacted).*|process\.env.*|password|passwort|secret|token|current-password|new-password|off|undefined|required.*|enter .*|please .*)$/i;
const riskyFile = /(^|\/)(\.env(?!\.example|\.sample|\.template)[^/]*|[^/]+\.(?:pem|pfx|p12|key|keystore|jks|kdbx)|id_(?:rsa|dsa|ecdsa|ed25519)|\.npmrc|\.netrc|\.pgpass|credentials(?:\.json)?|service-account[^/]*\.json)$/i;
const mail = /\b[A-Za-z0-9][\w.+-]*@(?!example\.|test\.|localhost|users\.noreply\.github)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/;
const fine = /^(?:no-?reply|git|npm|hello|info|support|contact|admin|user|name|you|me|someone|jane|john|jo|test|a|b)@|@(?:anthropic\.com|types|[\w-]+\.(?:example|test|invalid))$/i;
const mask = (s: string) => s.length <= 6 ? "••••" : `${s.slice(0, 3)}••••${s.slice(-2)}`;

/** Look through every line that would be sent, including lines a later change took out again: those stay in the history. */
export async function scan(repo: Repo, range: string[]): Promise<Finding[]> {
  const out = new Map<string, Finding>();
  const add = (level: Finding["level"], what: string, where: string, value: string) => {
    const id = createHash("sha256").update(`${what}\n${where}\n${value}`).digest("hex").slice(0, 16);
    if (out.size < 60 && ![...out.values()].some((f) => f.what === what && f.where === where)) out.set(id, { id, level, what, where, sample: value ? mask(value) : "" });
  };
  const patch = await git(["log", "-p", "-m", "--first-parent", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--unified=0", "--format=", ...range], repo.path);
  const everything = patch + await git(["log", "-p", "--no-merges", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--unified=0", "--format=", ...range], repo.path);
  const home = homedir().split("/").pop()!;
  let file = "";
  for (const line of everything.split("\n")) {
    if (line.startsWith("+++ ")) { file = line.slice(4).replace(/^"?b\//, "").replace(/"$/, ""); if (file !== "/dev/null" && riskyFile.test(file)) add("stop", "A file that usually holds secrets", file, ""); continue; }
    if (!line.startsWith("+") || line.length > 5000 || /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(file)) continue;
    const text = line.slice(1);
    for (const [what, pattern] of keys) { const m = pattern.exec(text); if (m) add("stop", what, file, m[0]); }
    const m = named.exec(text), secret = m?.[1] ?? m?.[2] ?? m?.[3] ?? plain.exec(text)?.[1];
    // A real password has no spaces and is not a sentence or a selector.
    if (secret && !/\s/.test(secret) && !notReal.test(secret) && !/^[#.[/]/.test(secret)) add("stop", "What looks like a password or key", file, secret);
    const address = mail.exec(text)?.[0];
    if (address && !fine.test(address)) add("look", "An email address", file, address);
    if (home.length > 2 && new RegExp(`(?:/home/|/Users/|\\\\Users\\\\{1,2})${home.replace(/[^\w]/g, "\\$&")}\\b`, "i").test(text)) add("look", "A folder name with your user name", file, home);
  }
  const authors = new Set((await git(["log", "--format=%ae%n%ce", ...range], repo.path)).split("\n").filter((a) => mail.test(a) && !fine.test(a)));
  for (const a of authors) add("look", "Your email address, attached to changes you saved yourself", "history", a);
  return [...out.values()].sort((a, b) => a.level.localeCompare(b.level) * -1);
}
