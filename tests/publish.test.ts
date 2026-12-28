import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Repo } from "../server/core/git.ts";
import { decide, publicPage } from "../server/core/policy.ts";
import { sourceProblem } from "../server/core/kinds.ts";
import { getNewer, look, publish } from "../server/project/publish.ts";
import { project, sh, simple, startApp, task } from "./helpers.ts";

const commit = (repo: string, name: string, text: string, message = "change") => { writeFileSync(join(repo, name), text); sh(repo, "add", "-A"); sh(repo, "-c", "user.name=t", "-c", "user.email=t@t.test", "commit", "-qm", message); };
async function withOther(t: TestContext) {
  const { projects } = await startApp(t, simple()), other = join(projects, "other.git"), path = project(join(projects, "mine"));
  sh(projects, "init", "-q", "--bare", "-b", "main", other);
  sh(path, "remote", "add", "origin", other);
  return { path, other, projects, repo: await Repo.open(path) };
}

test("publishing sends exactly what was shown, only main, and only after looking", async (t) => {
  const { path, other, repo } = await withOther(t);
  const first = await look(repo);
  assert.deepEqual([first.total, first.behind, first.findings, first.problem, first.remote!.web], [1, 0, [], "", ""]);
  sh(path, "branch", "jech/work");
  commit(path, "late.txt", "x");
  await assert.rejects(publish(repo, { sha: first.sha, seen: first.seen, accepted: false }), /something changed since you looked/);
  const now = await look(repo);
  assert.equal((await publish(repo, { sha: now.sha, seen: now.seen, accepted: false })).sent, 2);
  assert.equal(sh(other, "branch", "--format=%(refname:short)"), "main", "work in progress stays here");
  assert.equal(sh(other, "rev-parse", "main"), now.sha);
  await assert.rejects(async () => { const s = await look(repo); await publish(repo, { sha: s.sha, seen: s.seen, accepted: true }); }, /published already/);
});

test("a password stops a publish, even one that was deleted again later", async (t) => {
  const { path, other, repo } = await withOther(t);
  commit(path, "config.js", `const password = "${"correct"}-horse-9";\n`);
  commit(path, "config.js", "const password = process.env.PASSWORD;\n");
  commit(path, ".env", "SHOP_TOKEN=abcdef123456\n");
  commit(path, "team.md", "Write to zoe.miller@proton.me or info@shop.example. Password: \"your-password\"\n");
  const s = await look(repo);
  assert.deepEqual(s.findings.map((f) => [f.level, f.where]).sort(), [["look", "team.md"], ["stop", ".env"], ["stop", ".env"], ["stop", "config.js"]]);
  assert.ok(s.findings.every((f) => !f.sample.includes("horse")), "the page never shows the password itself");
  await assert.rejects(publish(repo, { sha: s.sha, seen: s.seen, accepted: false }), /look at the warnings/);
  assert.equal(sh(other, "branch"), "", "nothing was sent");
  await publish(repo, { sha: s.sha, seen: s.seen, accepted: true });
  assert.equal(sh(other, "rev-parse", "main"), s.sha);
});

test("newer work on the other side is never overwritten, and can be fetched", async (t) => {
  const { path, other, projects, repo } = await withOther(t);
  let s = await look(repo);
  await publish(repo, { sha: s.sha, seen: s.seen, accepted: false });
  sh(projects, "clone", "-q", other, join(projects, "friend"));
  commit(join(projects, "friend"), "theirs.txt", "hi"); sh(join(projects, "friend"), "push", "-q");
  const theirs = sh(other, "rev-parse", "main");
  s = await look(repo);
  assert.deepEqual([s.total, s.behind], [0, 1]);
  assert.equal(await getNewer(repo), 1);
  assert.equal(readFileSync(join(path, "theirs.txt"), "utf8"), "hi");
  commit(join(projects, "friend"), "theirs.txt", "more"); sh(join(projects, "friend"), "push", "-q");
  commit(path, "mine.txt", "mine");
  s = await look(repo);
  await assert.rejects(publish(repo, { sha: s.sha, seen: s.seen, accepted: true }), /newer changes that this computer does not have[\s\S]*git -C/);
  await assert.rejects(getNewer(repo), /newer changes/);
  assert.notEqual(sh(other, "rev-parse", "main"), theirs);
  sh(path, "remote", "set-url", "origin", join(projects, "gone.git"));
  assert.match((await look(repo)).problem, /could not be reached/);
});

test("no agent can publish or see how", async (t) => {
  const { Floor } = await import("../server/core/floor.ts");
  assert.ok(!Floor.tools().some((x) => /publish|github|push/i.test(`${x.name} ${x.description}`)));
  const { projects, post, get } = await startApp(t, simple());
  await post("floors", { mode: "existing", path: project(join(projects, "p")), check: "command", testCommand: "node --test" });
  const s = await get("publish");
  assert.deepEqual([s.remote, s.total, s.suggestedName], [null, 1, "p"]);
  assert.match((await post("publish", { sha: s.sha, seen: s.seen, accepted: true })).error, /signed in|GitHub name/);
});

// ---- Research ----

const good = `# Heat pumps

In short: small ones are enough for a flat [1].

They cost between two and five thousand euros [2].

## Sources

[1] Energy agency, https://energy.example.org/guide, read 1 December 2026
[2] Prices, https://prices.example.org/2026, read 1 December 2026
`;
test("a report must name its sources", () => {
  assert.equal(sourceProblem("r", good), null);
  assert.match(sourceProblem("r", "# x\n\nTrue.")!, /no "Sources" heading/);
  assert.match(sourceProblem("r", good.replace("[2].", "[7]."))!, /source \[7\]/);
  assert.match(sourceProblem("r", good.replace(" [2].", "."))!, /never uses it/);
  assert.match(sourceProblem("r", good.replace("https://prices.example.org/2026", "a shop"))!, /no web address/);
  assert.match(sourceProblem("r", good.replace("\n## Sources", `\n${"Many people say this is so and it is widely known. ".repeat(6)}\n\n## Sources`))!, /no source: "Many people/);
});
test("only research floors reach the web, and only public pages", () => {
  const dir = process.cwd(), ask = (role: any, tool: string, input: object, web: boolean) => decide(role, dir, tool, input, web);
  assert.equal(ask("builder", "WebSearch", { query: "x" }, true), "allow");
  assert.equal(ask("builder", "WebSearch", { query: "x" }, false), "ask");
  assert.notEqual(ask("reviewer", "WebFetch", { url: "https://a.org" }, false), "allow");
  assert.notEqual(ask("manager", "WebFetch", { url: "https://a.org" }, true), "allow");
  for (const url of ["https://en.wikipedia.org/wiki/Heat_pump?action=raw", "http://a.org/"]) assert.ok(publicPage(url), url);
  for (const url of ["http://localhost:4747/", "https://127.0.0.1/", "http://192.168.1.1/admin", "http://[::1]/", "https://router.local/", "http://2130706433/", "file:///etc/passwd", "https://me:pw@a.org/", "https://a.org:8443/", "http://intranet/", `https://a.org/?q=${"x".repeat(800)}`, ""]) assert.ok(!publicPage(url), url);
});
test("a research floor answers with a report, checks the sources, and has no command line", async (t) => {
  let rounds = 0, tools: string[] = [], checker = "", checkerTools: string[] = [];
  const { projects, post, approve, when, state } = await startApp(t, simple({
    builder: async (b) => {
      tools = b.options.tools!;
      assert.equal(JSON.parse((await b.call("approve", { tool_name: "Bash", input: { command: "ls" } })).text).behavior, "deny");
      b.write("reports/heat-pumps.md", ++rounds === 1 ? "# x\n\nTrue." : good); await b.call("report_done", { summary: "Small ones are enough." });
    },
    reviewer: async (r) => { checker = r.options.instructions!; checkerTools = r.options.tools!; await r.call("review", { approved: true, notes: "Both sources say so." }); },
  }));
  await post("floors", { mode: "new", name: "Heat pumps", kind: "research", idea: "Which heat pump fits a flat?", firstGoal: "Which heat pump fits a flat?" });
  await approve("plan", 1);
  const card = await when("merge", (s) => s.approvals.find((a: any) => a.kind === "merge"), 1);
  assert.deepEqual([rounds, card.payload.checked], [2, "sources"]);
  assert.deepEqual([tools.includes("Bash"), tools.includes("WebFetch"), tools.includes("WebSearch"), checkerTools.includes("WebFetch"), checkerTools.includes("Write")], [false, true, true, true, false]);
  assert.match(checker, /Open every source/);
  await approve("merge", 1);
  assert.equal(readFileSync(join(projects, "heat-pumps", "reports", "heat-pumps.md"), "utf8"), good);
  assert.match((await state(1)).floor.brief, /fits a flat/);
});
