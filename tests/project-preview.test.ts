import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { request, type IncomingHttpHeaders } from "node:http";
import { connect, createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { App } from "../server/app.ts";
import { WORK_BRANCH } from "../server/core/git.ts";
import { runSandboxed, toolFolders } from "../server/core/sandbox.ts";
import { ProjectRoom } from "../server/project/room.ts";
import type { PreviewInfo, TryIt, Version } from "../server/project/types.ts";
import { setup, sh, until } from "./helpers.ts";

const commit = (repo: string, message = "More") => { sh(repo, "add", "-A"); sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", message); };
/** fetch() refuses to send a cookie or another host, and tidies paths first. */
function ask(url: string, path = "/", headers: IncomingHttpHeaders = {}, body?: string): Promise<{ status: number; headers: IncomingHttpHeaders; text: string }> {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(url);
    request({ hostname, port, path, headers, method: body === undefined ? "GET" : "POST" }, (res) => {
      let text = "";
      res.on("data", (d) => { text += d; }).on("end", () => resolve({ status: res.statusCode!, headers: res.headers, text }));
    }).on("error", reject).end(body);
  });
}
async function open(t: TestContext, files: Record<string, string>, floor: { start_command?: string; setup_command?: string } = {}) {
  const ctx = await setup(t, async () => {});
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(ctx.repo, name, ".."), { recursive: true }); writeFileSync(join(ctx.repo, name), text); }
  if (Object.keys(files).length) commit(ctx.repo);
  ctx.store.updateFloor(ctx.floor.id, floor);
  const room = new ProjectRoom(ctx.store);
  t.after(() => room.close());
  const info = async (id: Version = "main") => ((await room.get("preview", new URLSearchParams(), ctx.floor)) as TryIt).versions.find((v) => v.id === id)?.preview ?? null;
  const start = async (version: Version = "main", want: PreviewInfo["state"] = "running") => {
    await room.post("preview/start", { version }, ctx.floor);
    for (let i = 0; i < 200; i++) {
      const p = await info(version);
      if (p?.state === want) return p;
      if (p?.state !== "starting") throw new Error(`the preview is ${p?.state}: ${p?.message}\n${p?.output}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("the preview never got there");
  };
  const stop = (version: Version = "main") => room.post("preview/stop", { version }, ctx.floor);
  const leftovers = () => [...readdirSync(ctx.deps.workRoot), ...sh(ctx.repo, "worktree", "list").split("\n").slice(1)];
  return { ...ctx, room, info, start, stop, leftovers };
}
// A tiny server that says what it was sent.
const echo = `const http = require("http");
const server = http.createServer((req, res) => { let body = ""; req.on("data", (d) => body += d).on("end", () => {
  res.setHeader("set-cookie", ["a=1", "b=2"]); res.end(JSON.stringify({ url: req.url, method: req.method, headers: req.headers, body })); }); });
server.on("upgrade", (req, socket) => { socket.write("HTTP/1.1 101 Switching Protocols\\r\\nupgrade: websocket\\r\\nconnection: upgrade\\r\\n\\r\\nhello " + (req.headers.cookie || "nobody") + ";"); socket.on("data", (d) => socket.write("back " + d)); });
server.listen(process.env.PORT, () => console.log("\\x1b[32mready\\x1b[0m on http://localhost:" + process.env.PORT));
`;

test("a plain web page is served from its own copy, and nothing outside it", async (t) => {
  const p = await open(t, { "index.html": "<h1>Hi</h1>", "app.mjs": "export {};", "pic.svg": "<svg/>", "sub/index.html": "sub", ".env": "SECRET=1", "a b.txt": "spaced" });
  writeFileSync(join(p.dir, "secret.txt"), "TOP SECRET");
  symlinkSync(join(p.dir, "secret.txt"), join(p.repo, "out.txt"));
  symlinkSync("../../..", join(p.repo, "up"));
  symlinkSync("app.mjs", join(p.repo, "in.mjs"));
  symlinkSync(".git", join(p.repo, "sneaky"));
  commit(p.repo);
  const { url } = await p.start(), get = (path: string) => ask(url, path);
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  const home = await get("/?x=1");
  assert.deepEqual([home.status, home.text, home.headers["content-type"], home.headers["x-content-type-options"]], [200, "<h1>Hi</h1>", "text/html; charset=utf-8", "nosniff"]);
  assert.equal((await get("/app.mjs")).headers["content-type"], "text/javascript; charset=utf-8");
  assert.equal((await get("/pic.svg")).headers["content-type"], "image/svg+xml");
  assert.deepEqual([(await get("/sub")).headers.location, (await get("/sub/")).text, (await get("/a%20b.txt")).text, (await get("/in.mjs")).status], ["/sub/", "sub", "spaced", 200]);
  for (const path of ["/out.txt", "/up/secret.txt", "/up/", "/../secret.txt", "/..%2fsecret.txt", "/sub/../../secret.txt", "/%2e%2e/%2e%2e/secret.txt", "/.env", "/.git", "/sneaky", "/%00", "/%", "//etc/passwd", "/..\\secret.txt", "/nope"]) {
    const r = await get(path);
    assert.deepEqual([path, r.status, r.text.includes("SECRET")], [path, 404, false]);
  }
  assert.equal((await ask(url, "/", {}, "x")).status, 405);

  assert.equal(p.leftovers().length, 2);
  await p.stop();
  assert.deepEqual([p.leftovers(), await p.info()], [[], null]);
  await assert.rejects(get("/"), /ECONNREFUSED/);
});

test("the project's code never sees the app's login", async (t) => {
  const p = await open(t, { "server.js": echo }, { start_command: "node server.js" });
  // The real app, to see what a browser is given when the owner signs in.
  const app = new App(p.deps, "the-key", join(p.dir, "dist"));
  const port = await app.start(0);
  t.after(() => app.close());
  const signIn = await ask(`http://127.0.0.1:${port}`, "/?key=the-key", { host: `localhost:${port}` });
  const cookie = signIn.headers["set-cookie"]![0]!;
  assert.match(cookie, /^jech_key=the-key; HttpOnly; SameSite=Strict; Path=\//);
  assert.ok(!/domain=/i.test(cookie), "the cookie stays with the name it was set on");

  const { url } = await p.start(), own = Number(new URL(url).port);
  assert.equal(new URL(url).hostname, "127.0.0.1", "previews never use the app's name, localhost");
  // On localhost a browser would attach the login, so the project must not answer there.
  const lost = await ask(url, "/page?x=1", { host: `localhost:${own}`, cookie: "jech_key=the-key" });
  assert.deepEqual([lost.status, lost.headers.location, lost.text], [302, `http://127.0.0.1:${own}/page?x=1`, ""]);
  assert.equal((await ask(url, "/", { host: `evil.example:${own}` })).status, 403);
  // Even if the owner signed in through 127.0.0.1, the login is taken out.
  const seen = JSON.parse((await ask(url, "/a?b", { cookie: "theme=dark; jech_key=the-key; x=1; jech_key=again" }, "sent")).text);
  assert.deepEqual([seen.url, seen.method, seen.body, seen.headers.cookie, seen.headers.host], ["/a?b", "POST", "sent", "theme=dark; x=1", `127.0.0.1:${own}`]);
  assert.ok(!JSON.stringify(JSON.parse((await ask(url, "/", { cookie: "jech_key=the-key" })).text)).includes("the-key"));
  assert.deepEqual((await ask(url)).headers["set-cookie"], ["a=1", "b=2"]);

  const socket = (origin: string) => new Promise<string>((resolve) => {
    let text = "";
    const s = connect(own, "127.0.0.1", () => s.write(`GET / HTTP/1.1\r\nhost: 127.0.0.1:${own}\r\norigin: ${origin}\r\ncookie: jech_key=the-key\r\nconnection: upgrade\r\nupgrade: websocket\r\n\r\n`));
    s.on("data", (d) => { text += d; if (text.endsWith(";")) s.write("ping;"); if (text.includes("back")) s.destroy(); }).on("error", () => {}).on("close", () => resolve(text));
  });
  assert.match(await socket(`http://127.0.0.1:${own}`), /^HTTP\/1\.1 101 [^]*hello nobody;back ping;$/);
  assert.equal(await socket("http://evil.example"), "");
});

test("a project with a start command runs with no internet, home folder or way out", async (t) => {
  const p = await open(t, { "server.js": `
    const net = require("net"), fs = require("fs"), out = {};
    const reach = (name, port, host) => new Promise((r) => net.connect(port, host).on("connect", () => { out[name] = true; r(); }).on("error", () => { out[name] = false; r(); }));
    const read = (name, path) => { try { fs.readFileSync(path); out[name] = true; } catch { out[name] = false; } };
    const write = (name, path) => { try { fs.writeFileSync(path, "x"); out[name] = true; } catch { out[name] = false; } };
    (async () => {
      await reach("internet", 443, "1.1.1.1"); await reach("app", Number(process.env.APP), "127.0.0.1");
      read("login", ${JSON.stringify(join(homedir(), ".claude", ".credentials.json"))}); out.home = fs.readdirSync(${JSON.stringify(homedir())}); write("history", process.env.REPO + "/.git/x"); write("own", "x");
      try { fs.writeFileSync(process.env.REPO + "/x", "x"); } catch {} // May land in a throwaway copy; checked from outside.
      require("http").createServer((q, s) => s.end(JSON.stringify(out))).listen(process.env.PORT, "127.0.0.1");
    })();` });
  const host = createServer((s) => s.end()).listen(0, "127.0.0.1");
  await new Promise((r) => host.once("listening", r));
  t.after(() => host.close());
  p.store.updateFloor(p.floor.id, { start_command: `APP=${(host.address() as { port: number }).port} REPO=${p.repo} node server.js` });
  const { url } = await p.start();
  const { home, ...rest } = JSON.parse((await ask(url)).text);
  assert.deepEqual(rest, { internet: false, app: false, login: false, history: false, own: true });
  // Only developer tools, and the empty folders that lead to the project's own copy, are visible at home.
  const allowed = new Set([".jech", ...toolFolders().map((f) => f.slice(homedir().length + 1).split("/")[0]), ...home.filter((f: string) => [".claude", ".claude.json", ".ssh", ".aws", ".gnupg", ".config", ".docker", ".npmrc", ".git-credentials", ".netrc", ".bash_history"].includes(f))]);
  assert.deepEqual(home.filter((f: string) => !allowed.has(f)), []);
  assert.deepEqual([existsSync(join(p.repo, "x")), existsSync(join(p.repo, ".git", "x"))], [false, false]);
});

test("the project cannot point the preview at another program's socket", async (t) => {
  const p = await open(t, { "index.html": "x" });
  let visits = 0;
  const other = createServer((s) => { visits++; s.end("HTTP/1.1 200 OK\r\n\r\n"); }).listen(join(p.dir, "other.sock"));
  t.after(() => other.close());
  p.store.updateFloor(p.floor.id, { start_command: `rm -f /tmp/jech/web.sock; ln -s ${join(p.dir, "other.sock")} /tmp/jech/web.sock; ls /tmp/jech; sleep 60` });
  await p.room.post("preview/start", {}, p.floor);
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual([(await p.info())?.state, visits], ["starting", 0]);
  await p.stop();
  assert.deepEqual([p.leftovers(), visits], [[], 0]);
});

test("problems are explained, with what the project printed", async (t) => {
  const p = await open(t, { "index.html": "x", "server.js": echo });
  const set = (start_command: string, setup_command = "") => p.store.updateFloor(p.floor.id, { start_command, setup_command });
  set("echo oh no >&2; exit 3");
  const failed = await p.start("main", "failed");
  assert.match(failed.message, /stopped before it was ready/);
  assert.equal(failed.output, "oh no\n");
  assert.deepEqual([p.leftovers(), failed.url], [[], ""]);
  set("echo all done");
  assert.deepEqual([(await p.start("main", "finished")).output, p.leftovers()], ["all done\n", []]);
  set("", "echo no such package; exit 1");
  const setupFailed = await p.start("main", "failed");
  assert.match(setupFailed.message, /setup command failed/);
  assert.match(setupFailed.output, /no such package/);
  // Setup runs first, so what it makes is there when the project starts.
  set("cat made.txt && node server.js", "echo made it > made.txt");
  assert.match((await p.start()).output, /^made it\nready on http:\/\/localhost:\d+\n$/);
  await p.stop();
});

test("a project that dies while running says so", async (t) => {
  const p = await open(t, { "server.js": `${echo}\nsetTimeout(() => { console.log("bang"); process.exit(1); }, 900);` }, { start_command: "node server.js" });
  const { url } = await p.start();
  let last = await p.info();
  while (last?.state === "running") { await new Promise((r) => setTimeout(r, 50)); last = await p.info(); }
  assert.equal(last?.state, "failed");
  assert.match(`${last?.message} ${last?.output}`, /stopped unexpectedly.*bang/s);
  assert.deepEqual([last?.url, p.leftovers()], ["", []]);
  await assert.rejects(ask(url), /ECONNREFUSED/);
});

test("unapproved work can be tried next to main, until it is merged", async (t) => {
  const p = await open(t, { "index.html": "old" });
  sh(p.repo, "checkout", "-q", "-b", WORK_BRANCH); writeFileSync(join(p.repo, "index.html"), "new"); commit(p.repo); sh(p.repo, "checkout", "-q", "main");
  const [main, work] = [await p.start("main"), await p.start("work")];
  assert.deepEqual([(await ask(main.url)).text, (await ask(work.url)).text, main.outdated], ["old", "new", false]);
  sh(p.repo, "merge", "-q", "--ff-only", WORK_BRANCH);
  assert.deepEqual([(await p.info("main"))?.outdated, await p.info("work"), p.leftovers().length], [true, null, 2]);
  await assert.rejects(ask(work.url), /ECONNREFUSED/);
  await assert.rejects(p.room.post("preview/start", { version: "work" }, p.floor), /no unapproved work/);
  assert.equal((await ask((await p.start("main")).url)).text, "new");
});

test("previews never pile up, and closing leaves nothing behind", async (t) => {
  const p = await open(t, { "server.js": echo }, { start_command: `node server.js jech-test-${process.pid}` });
  // Left over from an app that was closed by force: no process has this number.
  const old = join(p.deps.workRoot, `floor-${p.floor.id}-preview-4194305-1`);
  await p.floor.repo.addWorktree(old, null, "main");
  await Promise.all([1, 2, 3].map(() => p.room.post("preview/start", {}, p.floor)));
  const { url } = await p.start();
  assert.ok(!existsSync(old));
  assert.equal(p.leftovers().length, 3);
  const processes = () => readdirSync("/proc").filter((d) => /^\d+$/.test(d)).filter((d) => { try { return readFileSync(`/proc/${d}/cmdline`, "utf8").includes(`jech-test-${process.pid}`); } catch { return false; } });
  assert.ok(processes().length > 0);
  await p.room.close();
  assert.deepEqual(p.leftovers(), []);
  await until("the project's programs to end", () => processes().length === 0, 3000);
  await assert.rejects(ask(url), /ECONNREFUSED/);
});

test("a command stopped in its first moments really stops", async (t) => {
  const { dir, repo } = await setup(t, async () => {});
  for (let i = 0; i < 24; i++) {
    const stop = new AbortController(), began = Date.now();
    setTimeout(() => stop.abort(), i % 8);
    await runSandboxed("sleep 5", { cwd: dir, gitDir: join(repo, ".git"), signal: stop.signal });
    assert.ok(Date.now() - began < 2000, `stopped after ${i % 8} ms`);
  }
});

test("a library is not offered as something to look at", async (t) => {
  const p = await open(t, {}), look = async () => (await p.room.get("preview", new URLSearchParams(), p.floor)) as TryIt;
  assert.deepEqual(await look(), { startCommand: "", suggestion: "", versions: [{ id: "main", viewable: false, preview: null }] });
  writeFileSync(join(p.repo, "package.json"), JSON.stringify({ scripts: { dev: "vite" } })); commit(p.repo);
  assert.equal((await look()).suggestion, "npm run dev -- --port $PORT");
  p.store.updateFloor(p.floor.id, { start_command: "node x.js" });
  assert.equal((await look()).versions[0]?.viewable, true);
});
