import { execFile, spawnSync } from "node:child_process";
import { closeSync, constants, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { CommandOptions, CommandResult } from "../core/sandbox.ts";

const run = promisify(execFile);
const root = join(process.env.JECH_HOME ?? join(homedir(), ".jech"), "browser");
const libs = join(root, "libs", "usr", "lib", "x86_64-linux-gnu");
const VERSION = "1.66.1";

/** Sizes people really use. `part` is how much of a long page fits in one picture that agents can still read. */
export const SIZES = [{ id: "desktop", w: 1280, h: 800, part: 1100 }, { id: "phone", w: 390, h: 844, part: 1400 }] as const;
const PARTS = 4;
export interface Picture {
  page: string; size: (typeof SIZES)[number]["id"]; /** The whole page. */ png: Buffer;
  /** The same from top to bottom, when it is too long for one readable picture. */
  parts?: Buffer[];
}
/** `errors` are what the page itself reported, such as a script that failed. */
export type Shooter = (folder: string, o: ShootOptions) => Promise<{ pictures: Picture[]; problem: string; errors?: string[] }>;
export interface ShootOptions { gitDir: string; startCommand: string; pages: string[]; signal?: AbortSignal; run: (command: string, o: CommandOptions) => Promise<CommandResult> }

function program(): string | null {
  const dir = existsSync(root) ? readdirSync(root).filter((n) => n.startsWith("chromium_headless_shell-")).sort().at(-1) : undefined;
  if (!dir) return null;
  const at = join(root, dir, "chrome-headless-shell-linux64", "chrome-headless-shell");
  return existsSync(at) ? at : null;
}
let ready = false, tried = 0;
/** Whether pictures can be taken on this computer. */
export function canTakePictures(again = false): boolean {
  // Starting it is slow, so a browser that does not work is only tried now and then.
  if (ready || Date.now() - tried < 60_000 && !again) return ready;
  const at = program();
  if (at) tried = Date.now();
  return (ready = !!at && spawnSync(at, ["--version"], { env: { ...process.env, LD_LIBRARY_PATH: libs }, timeout: 15_000 }).status === 0);
}

// What the browser needs beyond a plain Linux. Unpacked into our own folder, so nothing on the system changes.
const packages = ["libnspr4", "libnss3", "libatk1.0-0t64", "libatk-bridge2.0-0t64", "libatspi2.0-0t64", "libxcomposite1", "libxdamage1", "libxfixes3", "libxrandr2", "libgbm1", "libxkbcommon0", "libasound2t64", "libx11-6", "libxcb1", "libxext6", "libxi6", "libxrender1", "libxau6", "libxdmcp6", "libcups2t64", "libcairo2", "libpango-1.0-0", "libdrm2", "libdbus-1-3", "libexpat1", "libglib2.0-0t64", "libfontconfig1", "libfreetype6"];

/** Download a small browser into our own folder. Needs internet once, and no administrator rights. */
export async function installBrowser(say: (text: string) => void): Promise<void> {
  if (canTakePictures(true)) return;
  mkdirSync(root, { recursive: true });
  say("Downloading the browser, about 120 MB…");
  await run("npx", ["--yes", `playwright@${VERSION}`, "install", "chromium-headless-shell"], { env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: root }, timeout: 15 * 60_000, maxBuffer: 32 << 20, cwd: tmpdir() });
  const at = program();
  if (!at) throw new Error("the browser was downloaded but could not be found");
  if (!canTakePictures(true)) {
    say("Getting the parts it needs…");
    const dir = mkdtempSync(join(tmpdir(), "jech-debs-"));
    try {
      // One at a time: names differ between Linux versions, and what is missing here may already be installed.
      for (const p of packages) await run("apt-get", ["download", p], { cwd: dir, timeout: 120_000 }).catch(() => run("apt-get", ["download", p.replace(/t64$/, "")], { cwd: dir, timeout: 120_000 }).catch(() => {}));
      for (const deb of readdirSync(dir).filter((n) => n.endsWith(".deb"))) await run("dpkg", ["-x", join(dir, deb), join(root, "libs")]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  if (!canTakePictures(true)) {
    const missing = spawnSync("ldd", [at], { encoding: "utf8", env: { ...process.env, LD_LIBRARY_PATH: libs } }).stdout?.split("\n").filter((l) => l.includes("not found")).map((l) => l.trim().split(" ")[0]).join(", ");
    throw new Error(`the browser does not start on this computer yet${missing ? `; it needs ${missing}` : ""}. Try: sudo npx playwright@${VERSION} install-deps chromium-headless-shell`);
  }
}

/** What runs inside the sandbox, next to the project. */
const inside = join(import.meta.dirname, "inside");

/** The project's code can write to this folder too, so never follow a link it may have left there. */
function readPicture(file: string): Buffer | null {
  let fd: number;
  try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch { return null; }
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || info.size > 12 << 20) return null;
    const png = readFileSync(fd);
    return png.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? png : null;
  } finally { closeSync(fd); }
}

// Opens each page in the browser over its control pipe, and saves pictures. Runs inside the sandbox.
const shoot = `const{spawn}=require("child_process"),f=require("fs");const[bin,jobs,out]=[process.argv[1],JSON.parse(process.argv[2]),"/tmp/pictures/"];
const b=spawn(bin,["--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--hide-scrollbars","--remote-debugging-pipe"],{stdio:["ignore","ignore","ignore","pipe","pipe"]});
let n=0,buf="";const wait=new Map,on=new Set;b.stdio[4].on("data",d=>{buf+=d;let i;while((i=buf.indexOf("\\0"))>=0){const m=JSON.parse(buf.slice(0,i));buf=buf.slice(i+1);if(m.id){const w=wait.get(m.id);wait.delete(m.id);m.error?w?.[1](Error(m.error.message)):w?.[0](m.result)}else for(const l of on)l(m)}});
b.on("exit",()=>process.exit(3));const send=(method,params={},sessionId)=>new Promise((a,c)=>{const id=++n;wait.set(id,[a,c]);b.stdio[3].write(JSON.stringify({id,method,params,sessionId})+"\\0")});const nap=t=>new Promise(r=>setTimeout(r,t));
const said=new Set;(async()=>{for(const j of jobs)try{const{targetId}=await send("Target.createTarget",{url:"about:blank"}),{sessionId:s}=await send("Target.attachToTarget",{targetId,flatten:true}),go=(m,p)=>send(m,p,s);
let loaded;const ready=new Promise(r=>loaded=r),hear=m=>{if(m.sessionId!==s)return;if(m.method==="Page.loadEventFired")loaded();let t=m.method==="Runtime.exceptionThrown"?m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text:m.method==="Log.entryAdded"&&m.params.entry.level==="error"?m.params.entry.text+" "+(m.params.entry.url??""):m.method==="Runtime.consoleAPICalled"&&m.params.type==="error"?m.params.args.map(a=>a.value??a.description??"").join(" "):"";t=t.replace(/http:\\/\\/127\\.0\\.0\\.1:4173/g,"").replace(/\\s+/g," ").trim().slice(0,300);if(t&&!t.includes("/favicon.ico"))said.add((j.page||"the page")+": "+t)};on.add(hear);
await go("Page.enable");await go("Runtime.enable");await go("Log.enable");await go("Emulation.setDeviceMetricsOverride",{width:j.w,height:j.h,deviceScaleFactor:1,mobile:j.w<600});await go("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
await go("Page.navigate",{url:j.url});await Promise.race([ready,nap(20000)]);await nap(700);
const{cssContentSize:c}=await go("Page.getLayoutMetrics"),w=j.w,h=Math.max(j.h,Math.min(Math.ceil(c.height),j.part*j.parts)),take=async(y,h,name)=>f.writeFileSync(out+name,Buffer.from((await go("Page.captureScreenshot",{format:"png",captureBeyondViewport:true,clip:{x:0,y,width:w,height:h,scale:1}})).data,"base64"));
await take(0,h,j.file+".png");if(h>j.part*1.15)for(let i=0;i*j.part<h;i++)await take(i*j.part,Math.min(j.part,h-i*j.part),j.file+"-"+(i+1)+".png");on.delete(hear);await send("Target.closeTarget",{targetId})}catch(e){console.log("could not open "+(j.page||"the page")+": "+e.message)}
for(const e of[...said].slice(0,8))console.log("PAGE ERROR "+e);b.kill();process.exit(0)})()`;

/** Pages of a plain website worth a picture: the front page, and others that changed. */
export function pagesOf(folder: string, changed: string[] = []): string[] {
  const place = ["", "public", "dist", "build", "docs", "www", "site"].find((d) => existsSync(join(folder, d, "index.html")));
  if (place === undefined) return [];
  const inside = changed.filter((f) => /\.html?$/i.test(f) && (place === "" || f.startsWith(`${place}/`)) && existsSync(join(folder, f))).map((f) => f.slice(place ? place.length + 1 : 0));
  return [...new Set(["index.html", ...inside])].slice(0, 3);
}
/** Whether a change can be seen on a page at all. */
export const isVisible = (files: string[]): boolean => files.some((f) => !/(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[^/]+$/.test(f) && /\.(html?|css|scss|less|[mc]?[jt]sx?|vue|svelte|astro|svg|png|jpe?g|gif|webp|json|csv|woff2?)$/i.test(f));

export const takePictures: Shooter = async (folder, o) => {
  const at = program();
  if (!at || !canTakePictures()) return { pictures: [], problem: "The browser for pictures is not installed." };
  const pages = o.startCommand ? [""] : o.pages.length ? o.pages : pagesOf(folder);
  if (!pages.length) return { pictures: [], problem: "" };
  const out = mkdtempSync(join(tmpdir(), "jech-pictures-"));
  const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
  const shots = pages.flatMap((page, i) => SIZES.map((s) => ({ name: page || "the page", size: s.id, file: `${i}-${s.id}`, w: s.w, h: s.h, part: s.part, parts: PARTS, url: `http://127.0.0.1:4173/${page.split("/").map(encodeURIComponent).join("/")}` })));
  const script = [`export PORT=4173 HOST=127.0.0.1`, o.startCommand ? `(${o.startCommand}) >/tmp/start.log 2>&1 &` : `node ${quote(join(inside, "serve.mjs"))} >/tmp/start.log 2>&1 &`,
    `for i in $(seq 1 150); do (exec 3<>/dev/tcp/127.0.0.1/$PORT) 2>/dev/null && break; [ $i -gt 5 ] && [ -z "$(jobs -r)" ] && break; sleep 0.2; done`,
    `(exec 3<>/dev/tcp/127.0.0.1/$PORT) 2>/dev/null || { echo "The page did not start."; tail -c 1500 /tmp/start.log; exit 7; }`,
    `timeout 110 node ${quote(join(inside, "shoot.mjs"))} ${quote(at)} ${quote(JSON.stringify(shots))} /tmp/pictures`, `exit 0`].join("\n");
  try {
    const r = await o.run(script, { cwd: folder, gitDir: o.gitDir, timeoutMs: 150_000, signal: o.signal, shared: { from: out, to: "/tmp/pictures" }, readOnly: [root, inside], env: { LD_LIBRARY_PATH: libs } });
    const pictures = shots.flatMap((s): Picture[] => { const png = readPicture(join(out, `${s.file}.png`)); if (!png) return []; const parts = Array.from({ length: PARTS }, (_, i) => readPicture(join(out, `${s.file}-${i + 1}.png`))).filter((p) => p !== null); return [{ page: s.name, size: s.size, png, ...(parts.length ? { parts } : {}) }]; });
    const errors = r.output.split("\n").filter((l) => l.startsWith("PAGE ERROR ")).map((l) => l.slice(11));
    return { pictures, errors, problem: pictures.length ? "" : r.output.slice(-1500) || "No picture could be taken." };
  } finally { rmSync(out, { recursive: true, force: true }); }
};
