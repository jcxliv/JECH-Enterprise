import { closeSync, constants, existsSync, fstatSync, mkdirSync, openSync, readdirSync, rmSync } from "node:fs";
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import type { Repo } from "../core/git.ts";
import { runSandboxed, sandboxTools, startSandboxed } from "../core/sandbox.ts";
import type { FloorRow } from "../core/types.ts";
import { hasPage, servePage } from "./page.ts";
import type { PreviewInfo, Version } from "./types.ts";

const READY_MS = 90_000, INSIDE = "/tmp/jech", DOOR = "web.sock";
/** Opens a file only to point at it. Node does not name this Linux flag. */
const O_PATH = 0o10000000;

export interface PreviewStart { repo: Repo; version: Version; sha: string; row: FloorRow; workRoot: string }

class Problem extends Error {
  readonly output: string;
  constructor(message: string, output = "") { super(message); this.output = output; }
}
class Stopped extends Error {}

/** The running previews: at most one for main and one for unapproved work. */
export class Previews {
  private readonly running = new Map<Version, Preview>();
  private line: Promise<unknown> = Promise.resolve();
  private count = 0;
  static hasPage = hasPage;

  // One at a time, so a double click cannot leave a second copy running.
  private inOrder<T>(work: () => Promise<T>): Promise<T> {
    const next = this.line.then(work);
    this.line = next.catch(() => {});
    return next;
  }
  start(o: PreviewStart): Promise<void> {
    return this.inOrder(async () => {
      await this.running.get(o.version)?.stop();
      const prefix = `floor-${o.row.id}-preview-`;
      await this.sweep(o, prefix);
      this.running.set(o.version, new Preview(o, join(o.workRoot, `${prefix}${process.pid}-${++this.count}`)));
    });
  }
  stop(version?: Version): Promise<void> {
    return this.inOrder(async () => {
      const list = [...this.running].filter(([v]) => !version || v === version);
      await Promise.all(list.map(([, p]) => p.stop()));
      for (const [v] of list) this.running.delete(v);
    });
  }
  info(version: Version, sha: string, row: FloorRow): PreviewInfo | null {
    const p = this.running.get(version);
    return p ? p.info(sha, row) : null;
  }

  /** Remove folders left behind if the app was closed by force. */
  private async sweep(o: PreviewStart, prefix: string): Promise<void> {
    for (const name of existsSync(o.workRoot) ? readdirSync(o.workRoot) : []) {
      const pid = name.startsWith(prefix) ? Number(/^\d+/.exec(name.slice(prefix.length))?.[0]) : 0;
      if (!pid || pid === process.pid) continue;
      try { process.kill(pid, 0); } catch { await o.repo.removeWorktree(join(o.workRoot, name)).catch(() => {}); }
    }
  }
}

/** One copy of the project, running where it can do no harm. */
class Preview {
  private state: PreviewInfo["state"] = "starting";
  private message = "Getting the files ready…";
  private output = "";
  private url = "";
  private port = 0;
  private server?: Server;
  private door?: number;
  private readonly from: PreviewStart;
  private readonly dir: string;
  private readonly link: string;
  private readonly signal = new AbortController();
  private readonly stopped = new Promise<unknown>((resolve) => this.signal.signal.addEventListener("abort", resolve, { once: true }));
  private readonly work: Promise<void>;

  constructor(from: PreviewStart, dir: string) {
    this.from = from; this.dir = dir; this.link = `${dir}-link`;
    this.work = this.run().catch((err) => {
      if (this.signal.signal.aborted) return;
      this.state = "failed"; this.url = "";
      this.message = err instanceof Error ? err.message : String(err);
      if (err instanceof Problem && err.output) this.output = err.output;
    }).finally(() => this.clean());
  }

  info(sha: string, row: FloorRow): PreviewInfo {
    const { state, message, url, from } = this;
    const outdated = from.sha !== sha || from.row.start_command !== row.start_command || from.row.setup_command !== row.setup_command;
    // Programs colour their output for terminals, which reads as noise here.
    return { state, message, url, outdated, output: this.output.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|[^\P{Cc}\n\t]/gu, "") };
  }
  async stop(): Promise<void> { this.signal.abort(); await this.work; }

  /** Lasts as long as the preview does, and cleans up however it ends. */
  private async run(): Promise<void> {
    const { repo, sha, row } = this.from, { signal } = this.signal;
    await repo.addWorktree(this.dir, null, sha);
    if (signal.aborted) throw new Stopped();
    if (row.setup_command) {
      this.message = "Running the setup command. This can take a minute…";
      const r = await runSandboxed(row.setup_command, { cwd: this.dir, gitDir: repo.gitDir, network: true, hideHome: true, signal });
      if (signal.aborted) throw new Stopped();
      if (!r.ok) throw new Problem("The setup command failed, so the project could not start.", r.output);
    }
    this.message = "Starting it…";
    if (row.start_command) return this.program(row.start_command);
    const page = servePage(this.dir);
    if (!page) throw new Problem("There is no index.html to show.");
    await this.listen(page);
    this.ready();
    await this.stopped;
  }
  private ready(): void {
    this.url = `http://127.0.0.1:${this.port}/`; this.state = "running"; this.message = "";
  }

  /**
   * Previews live on 127.0.0.1 while the app and its login cookie live on
   * localhost. Browsers share cookies between ports but not between those two
   * names, so the project's code never meets the cookie. That only holds if
   * nothing of the project is ever answered under another name.
   */
  private async listen(answer: (req: IncomingMessage, res: ServerResponse) => void): Promise<void> {
    this.server = createServer((req, res) => {
      res.on("error", () => {});
      try {
        if (this.known(req)) return answer(req, res);
        const lost = req.headers.host === `localhost:${this.port}` && req.url?.startsWith("/");
        if (lost) res.writeHead(302, { location: `http://127.0.0.1:${this.port}${req.url}` }).end();
        else res.writeHead(403, { "content-type": "text/plain" }).end("unknown host");
      } catch { res.destroy(); }
    });
    await new Promise<void>((resolve, reject) => this.server!.once("error", reject).listen(0, "127.0.0.1", resolve));
    this.port = (this.server.address() as AddressInfo).port;
  }
  private known(req: IncomingMessage): boolean { return req.headers.host === `127.0.0.1:${this.port}`; }

  /**
   * Run the start command with no network at all. The home folder is hidden
   * too, because the page it serves is open in a browser that does have
   * internet, and could send on whatever the project can read. socat inside the sandbox
   * passes requests from a socket file to the project, and the listener here
   * is the only thing that uses the file.
   */
  private async program(command: string): Promise<void> {
    if (!sandboxTools().socat) throw new Problem("Running a project needs socat. Install it with: sudo apt-get install socat");
    await this.listen((req, res) => this.forward(req, res));
    this.server!.on("upgrade", (req, socket, head) => this.upgrade(req, socket, head));
    mkdirSync(this.link, { mode: 0o700 });
    // The sandbox has its own network, so the same port number is free inside it too.
    const script = `socat UNIX-LISTEN:${INSIDE}/${DOOR},fork TCP4:127.0.0.1:${this.port} 2>/dev/null &\nexport PORT=${this.port} HOST=127.0.0.1\n${command}`;
    const { child, kill } = startSandboxed(script, { cwd: this.dir, gitDir: this.from.repo.gitDir, shared: { from: this.link, to: INSIDE }, hideHome: true });
    const add = (d: Buffer) => { this.output = (this.output + d).slice(-20_000); };
    child.stdout!.on("data", add);
    child.stderr!.on("data", add);
    let over = false;
    const ended = new Promise<number | null>((resolve) => { child.on("error", (err) => { add(Buffer.from(err.message)); resolve(null); }); child.on("close", resolve); }).finally(() => { over = true; });
    void this.stopped.then(kill);

    const started = Date.now();
    while (!over && this.state === "starting") {
      if (await this.answers()) this.ready();
      else if (Date.now() - started > READY_MS) { kill(); await ended; throw new Problem(this.silent(), this.output); }
      else await new Promise((r) => setTimeout(r, 200));
    }
    const code = await ended;
    if (this.signal.signal.aborted) return;
    const wasRunning = this.state === "running";
    this.url = "";
    if (code !== 0) throw new Problem(wasRunning ? "The project stopped unexpectedly." : "The project stopped before it was ready.");
    this.state = "finished"; this.message = "It ran and finished. This is what it printed.";
  }
  private silent(): string {
    const other = [...this.output.matchAll(/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)/g)].map((m) => m[1]).find((p) => p !== String(this.port));
    return other ? `The project started on port ${other}, not the one it was given. Add $PORT to the command, for example: npm run dev -- --port $PORT`
      : "The project started, but nothing answered. Check that it uses the port given in $PORT.";
  }

  /**
   * The project's code can reach the socket file, so it could swap in a link
   * to some other program's socket on this computer. Holding on to the file
   * itself, and never to a link, rules that out.
   */
  private get socketPath(): string | null {
    if (this.door === undefined) {
      let fd: number;
      try { fd = openSync(join(this.link, DOOR), O_PATH | constants.O_NOFOLLOW); } catch { return null; }
      if (!fstatSync(fd).isSocket()) { closeSync(fd); return null; }
      this.door = fd;
    }
    return `/proc/self/fd/${this.door}`;
  }
  private answers(): Promise<boolean> {
    const socketPath = this.socketPath;
    if (!socketPath) return Promise.resolve(false);
    return new Promise((resolve) => {
      const probe = request({ socketPath, path: "/", headers: { host: `127.0.0.1:${this.port}`, connection: "close" }, timeout: 15_000 });
      probe.on("response", (r) => { r.on("error", () => {}); r.destroy(); resolve(true); });
      probe.on("timeout", () => probe.destroy());
      probe.on("error", () => resolve(false));
      probe.on("close", () => resolve(false));
      probe.end();
    });
  }

  private forward(req: IncomingMessage, res: ServerResponse): void {
    const socketPath = this.state === "running" ? this.socketPath : null;
    const sorry = () => { if (res.headersSent) res.destroy(); else res.writeHead(502, { "content-type": "text/plain" }).end("The project did not answer."); };
    if (!socketPath) return sorry();
    const out = request({ socketPath, method: req.method, path: req.url, headers: { ...withoutLogin(req.headers), connection: "close" } });
    out.on("error", sorry);
    out.on("response", (r) => {
      r.on("error", () => res.destroy());
      // The project writes these headers, so bad ones must not throw past here.
      try { res.writeHead(r.statusCode!, r.headers); r.pipe(res); } catch { res.destroy(); }
    });
    req.on("error", () => out.destroy());
    res.on("close", () => out.destroy());
    req.pipe(out);
  }
  /** WebSockets, which development servers use to refresh the page. */
  private upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on("error", () => {});
    const socketPath = this.state === "running" ? this.socketPath : null;
    // Another website could open one of these; only the preview's own page may.
    if (!socketPath || !this.known(req) || req.headers.origin !== `http://127.0.0.1:${this.port}`) return void socket.destroy();
    try {
      const out = request({ socketPath, method: req.method, path: req.url, headers: withoutLogin(req.headers) });
      out.on("error", () => socket.destroy());
      out.on("response", () => socket.destroy());
      out.on("upgrade", (r, inner, first) => {
        inner.on("error", () => socket.destroy());
        inner.on("close", () => socket.destroy());
        socket.on("close", () => inner.destroy());
        const lines = r.rawHeaders.flatMap((name, i) => (i % 2 ? [] : [`${name}: ${r.rawHeaders[i + 1]}`]));
        socket.write([`HTTP/1.1 101 Switching Protocols`, ...lines, "", ""].join("\r\n"), "latin1");
        inner.write(head); socket.write(first);
        inner.pipe(socket).pipe(inner);
      });
      out.end();
    } catch { socket.destroy(); }
  }

  private async clean(): Promise<void> {
    this.server?.closeAllConnections();
    this.server?.close();
    if (this.door !== undefined) { closeSync(this.door); this.door = undefined; }
    try { rmSync(this.link, { recursive: true, force: true }); } catch { /* The project locked it. The folder is ours, but harmless. */ }
    await this.from.repo.removeWorktree(this.dir).catch(() => {});
  }
}

/**
 * The app also answers on 127.0.0.1 if someone types that in, which would put
 * its cookie where previews live. So take it out of anything passed along.
 */
function withoutLogin(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const { cookie, ...rest } = headers;
  const kept = cookie?.split(";").map((c) => c.trim()).filter((c) => !/^jech_key\s*(=|$)/.test(c)).join("; ");
  return kept ? { ...rest, cookie: kept } : rest;
}
