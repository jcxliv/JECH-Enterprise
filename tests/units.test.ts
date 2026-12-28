import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { claudeArgs, claudeEnv, parseClaudeLine } from "../server/agents/claude.ts";
import { runSandboxed, toolFolders } from "../server/core/sandbox.ts";
import { Store } from "../server/core/store.ts";
import { assertTransition, validatePlan } from "../server/core/tasks.ts";
import { task } from "./helpers.ts";

test("bad plans are refused", () => {
  assert.throws(() => validatePlan([]), /at least one/);
  assert.throws(() => validatePlan([task("a"), task("a")]), /unique/);
  assert.throws(() => validatePlan([task("a", ["z"])]), /unknown task/);
  assert.throws(() => validatePlan([task("a", ["b"]), task("b", ["a"])]), /loop/);
  assert.throws(() => validatePlan([{ ...task("a"), done_when: " " }]), /done_when/);
  assert.throws(() => validatePlan(Array.from({ length: 13 }, (_, i) => task(`t${i}`))), /limit/);
  assert.equal(validatePlan([task("a"), task("b", ["a"])]).length, 2);
});

test("a task cannot skip testing or review", () => {
  assert.throws(() => assertTransition("building", "done"));
  assert.throws(() => assertTransition("building", "merging"));
  assert.throws(() => assertTransition("testing", "done"));
  assert.throws(() => assertTransition("done", "building"));
  assertTransition("merging", "done");
});

test("Claude is launched on the subscription, with no token in its arguments", () => {
  const o = { cwd: "/", prompt: "hi", platform: { url: "http://127.0.0.1:1/mcp", token: "secret-token" } };
  const args = claudeArgs(o, "id");
  assert.ok(!args.includes("--bare"));
  assert.ok(!args.join(" ").includes("secret-token"));
  const env = claudeEnv(o, { PATH: "/bin", ANTHROPIC_API_KEY: "k", CLAUDECODE: "1" });
  assert.deepEqual([env.PATH, env.ANTHROPIC_API_KEY, env.CLAUDECODE, env.JECH_AGENT_TOKEN], ["/bin", undefined, undefined, "secret-token"]);
});

test("unknown or broken stream lines are ignored", () => {
  assert.deepEqual(parseClaudeLine("not json"), []);
  assert.deepEqual(parseClaudeLine('{"type":"brand_new"}'), []);
  assert.deepEqual(parseClaudeLine('{"type":"result","is_error":false,"result":"ok","num_turns":2}'), [{ type: "turn_done", ok: true, result: "ok", turns: 2 }]);
});

test("agents can use developer tools in the home folder, but nothing private", (t) => {
  const home = realpathSync(mkdtempSync(join(homedir(), ".jech", "tests", "home-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  for (const d of [".local/bin", ".local/opt/node-v1/bin", ".local/opt/node-v1/lib/node_modules/npm/bin", ".nvm/versions/node/v2/bin", ".claude/guard", ".ssh", "secret"]) mkdirSync(join(home, d), { recursive: true });
  writeFileSync(join(home, ".local/opt/node-v1/bin/node"), ""); writeFileSync(join(home, ".local/opt/node-v1/lib/node_modules/npm/bin/npm.js"), ""); writeFileSync(join(home, ".ssh/key"), "");
  symlinkSync(join(home, ".local/opt/node-v1/bin/node"), join(home, ".local/bin/node"));
  symlinkSync(join(home, ".local/opt/node-v1/lib/node_modules/npm/bin/npm.js"), join(home, ".local/bin/npm"));
  symlinkSync(join(home, ".ssh/key"), join(home, ".local/bin/odd"));
  symlinkSync("/usr/bin/env", join(home, ".local/bin/env"));
  const path = [join(home, ".local/bin"), join(home, ".nvm/versions/node/v2/bin"), join(home, ".claude/guard"), home, "/usr/bin"].join(":");
  assert.deepEqual(toolFolders(path, home), [".local/bin", ".local/opt/node-v1", ".nvm/versions/node/v2"].map((d) => join(home, d)));
});

test("test commands are isolated from the home folder, Windows drives and network", async (t) => {
  const dir = mkdtempSync(join(homedir(), ".jech", "tests", "sb-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "work"), gitDir = join(dir, "git"), outside = join(dir, "outside.txt");
  mkdirSync(cwd); mkdirSync(gitDir); writeFileSync(join(gitDir, "HEAD"), "x");
  const run = (c: string, timeoutMs?: number) => runSandboxed(c, { cwd, gitDir, timeoutMs });
  assert.ok((await run("echo hi > made.txt")).ok && existsSync(join(cwd, "made.txt")));
  const priv = join(homedir(), `.jech-test-${process.pid}`);
  writeFileSync(priv, "private words");
  t.after(() => rmSync(priv, { force: true }));
  for (const network of [false, true]) {
    const seen = await runSandboxed(`cat ${priv} 2>/dev/null; ls -A ${homedir()}; node --version`, { cwd, gitDir, network });
    assert.match(seen.output, /v\d+/, "tools still work");
    assert.doesNotMatch(seen.output, /private words|jech-test-|\.bashrc|\.gitconfig|\.ssh|\.claude/m, "nothing in the home folder shows");
  }
  await run(`echo no > ${outside}; echo no > ${gitDir}/HEAD; echo no > ${homedir()}/jech-escape.txt`);
  assert.ok(!existsSync(outside) && !existsSync(join(homedir(), "jech-escape.txt")));
  assert.equal((await run(`cat ${homedir()}/.claude/.credentials.json || ls -A /mnt | grep -v wsl`)).ok, false);
  assert.equal((await run("node -e \"require('net').connect(443,'1.1.1.1').on('error',()=>process.exit(1)).on('connect',()=>process.exit(0))\"")).ok, false);
  assert.match((await run("sleep 5", 300)).output, /Stopped/);
});

test("history from the first version is upgraded, including where its merges are", (t) => {
  const dir = mkdtempSync(join(homedir(), ".jech", "tests", "db-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "old.db"), old = new DatabaseSync(file);
  old.exec(`
    CREATE TABLE floors (id INTEGER PRIMARY KEY, name TEXT NOT NULL, repo TEXT NOT NULL, main_branch TEXT NOT NULL, test_command TEXT NOT NULL, setup_command TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT 'sonnet', paused INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE goals (id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL REFERENCES floors(id), text TEXT NOT NULL, status TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', manager_session TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE tasks (id INTEGER PRIMARY KEY, goal_id INTEGER NOT NULL REFERENCES goals(id), key TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, done_when TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, worker TEXT, session_id TEXT, feedback TEXT, summary TEXT, test_changes TEXT NOT NULL DEFAULT '', deps TEXT NOT NULL, UNIQUE (goal_id, key));
    CREATE TABLE events (id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL, task_id INTEGER, ts INTEGER NOT NULL, actor TEXT NOT NULL, type TEXT NOT NULL, text TEXT NOT NULL);
    INSERT INTO floors (name, repo, main_branch, test_command) VALUES ('f', '/r', 'main', 'x');
    INSERT INTO goals (floor_id, text, status, created_at) VALUES (1, 'stopped one', 'stopped', 1), (1, 'merged one', 'complete', 2);
    INSERT INTO tasks (goal_id, key, title, description, done_when, status, deps) VALUES (2, 'k', 't', 'd', 'w', 'done', '[]');
    INSERT INTO events (floor_id, task_id, ts, actor, type, text) VALUES (1, 1, 40, 'Robin', 'finished', 't'), (1, NULL, 50, 'You', 'merged', 'Approved the goal. main is now at 1234abcd.');
  `);
  old.close();
  const store = new Store(file);
  assert.deepEqual([store.goal(2).merge_sha, store.goal(2).merged_at, store.goal(1).merge_sha, store.task(1).done_at], ["1234abcd", 50, null, 40]);
  assert.equal(store.floor(1).start_command, "");
  store.close();
  new Store(file).close();
});
