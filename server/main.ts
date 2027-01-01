import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claudeEngine } from "./agents/claude.ts";
import { App } from "./app.ts";
import { Awake } from "./core/awake.ts";
import { Chief } from "./core/chief.ts";
import { Floor } from "./core/floor.ts";
import { Office } from "./core/office.ts";
import { runSandboxed, sandboxTools } from "./core/sandbox.ts";
import { Store } from "./core/store.ts";
import { PlatformMcp } from "./mcp/server.ts";
import { canTakePictures, installBrowser, takePictures } from "./project/pictures.ts";
import { tryPage } from "./project/trying.ts";

const home = process.env.JECH_HOME ?? join(homedir(), ".jech");
const secret = join(home, "private");
mkdirSync(secret, { recursive: true, mode: 0o700 });
mkdirSync(join(home, "work"), { recursive: true });

const tools = sandboxTools();
if (!tools.bubblewrap) { console.error("JECH Enterprise needs bubblewrap to run tests safely.\nInstall it with: sudo apt-get install bubblewrap socat"); process.exit(1); }
if (spawnSync("claude", ["--version"]).status !== 0) { console.error("Claude Code was not found. Install it and sign in with: claude"); process.exit(1); }
if (!tools.socat) console.warn("Note: socat is not installed, so agents will ask you before every shell command.\n      Fix: sudo apt-get install socat\n");

const keyFile = join(secret, "key");
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(24).toString("base64url"), { mode: 0o600 });
const key = readFileSync(keyFile, "utf8").trim();

const store = new Store(join(secret, "jech.db"));
const mcp = new PlatformMcp<any>([...Floor.tools(), ...Chief.tools()]);
await mcp.listen();
const app = new App({ store, office: new Office(store), engine: claudeEngine, mcp, runCommand: runSandboxed, workRoot: join(home, "work"), sandboxed: tools.socat, pictures: { take: takePictures, try: tryPage, ready: canTakePictures, keep: join(home, "pictures") } },
  key, join(import.meta.dirname, "..", "dist"), { awake: new Awake(), installBrowser });
const port = await app.start(Number(process.env.JECH_PORT ?? 4747));
console.log(`JECH Enterprise is open. Visit:\n\n  http://localhost:${port}/?key=${key}\n\nPress Ctrl+C to close. Work in progress is kept.`);

let closing = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, async () => {
  if (closing) process.exit(1);
  closing = true;
  console.log("\nClosing the building...");
  await app.close(); await mcp.close(); store.close();
  process.exit(0);
});
