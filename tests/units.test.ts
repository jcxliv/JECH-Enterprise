import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claudeArgs, claudeEnv, parseClaudeLine } from "../server/agents/claude.ts";
import { runSandboxed, toolFolders } from "../server/core/sandbox.ts";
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
  await run(`echo no > ${outside}; echo no > ${gitDir}/HEAD; echo no > ${homedir()}/jech-escape.txt`);
  assert.ok(!existsSync(outside) && !existsSync(join(homedir(), "jech-escape.txt")));
  assert.equal((await run(`cat ${homedir()}/.claude/.credentials.json || ls -A /mnt | grep -v wsl`)).ok, false);
  assert.equal((await run("node -e \"require('net').connect(443,'1.1.1.1').on('error',()=>process.exit(1)).on('connect',()=>process.exit(0))\"")).ok, false);
  assert.match((await run("sleep 5", 300)).output, /Stopped/);
});
