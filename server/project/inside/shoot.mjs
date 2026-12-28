// Runs inside the sandbox: opens pages in the browser over its control pipe,
// saves pictures of them, and prints the errors the pages report.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const [, , program, jobs, out] = process.argv;
const browser = spawn(program, ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars", "--remote-debugging-pipe"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
browser.on("exit", () => { console.log("The browser stopped."); process.exit(3); });

const waiting = new Map(), listeners = new Set(), nap = (ms) => new Promise((r) => setTimeout(r, ms));
let count = 0, text = "";
browser.stdio[4].on("data", (d) => {
  text += d;
  for (let end; (end = text.indexOf("\0")) >= 0; text = text.slice(end + 1)) {
    const m = JSON.parse(text.slice(0, end)), asked = waiting.get(m.id);
    if (!asked) { for (const l of listeners) l(m); continue; }
    waiting.delete(m.id);
    if (m.error) asked.reject(new Error(m.error.message)); else asked.resolve(m.result);
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const id = ++count; waiting.set(id, { resolve, reject }); browser.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`); });

const errorOf = ({ method, params }) => {
  if (method === "Runtime.exceptionThrown") return params.exceptionDetails.exception?.description ?? params.exceptionDetails.text;
  if (method === "Log.entryAdded" && params.entry.level === "error") return `${params.entry.text} ${params.entry.url ?? ""}`;
  if (method === "Runtime.consoleAPICalled" && params.type === "error") return params.args.map((a) => a.value ?? a.description ?? "").join(" ");
  return "";
};
const errors = new Set();

async function shoot({ name, url, file, w, h, part, parts }) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  const loaded = new Promise((resolve) => listeners.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Page.loadEventFired") resolve();
    const error = errorOf(m).replaceAll(new URL(url).origin, "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (error && !error.includes("/favicon.ico")) errors.add(`${name}: ${error}`);
  }));
  for (const area of ["Page", "Runtime", "Log"]) await page(`${area}.enable`);
  await page("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
  await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await page("Page.navigate", { url });
  // Pages often fill themselves in just after loading.
  await Promise.race([loaded, nap(20_000)]); await nap(700);
  const { cssContentSize: whole } = await page("Page.getLayoutMetrics"), width = Math.min(Math.max(w, Math.ceil(whole.width)), 3000), scale = w / width;
  // Like a phone does, a page that is too wide is shown smaller.
  const height = Math.max(h, Math.min(Math.ceil(whole.height * scale), part * parts));
  if (width > w + 1) errors.add(`${name}: it is ${width} pixels wide on a screen of ${w}, so people have to zoom or scroll sideways`);
  const save = async (y, tall, to) => {
    const { data } = await page("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: y / scale, width, height: tall / scale, scale } });
    writeFileSync(`${out}/${to}.png`, Buffer.from(data, "base64"));
  };
  await save(0, height, file);
  if (height > part * 1.15) for (let i = 0; i * part < height; i++) await save(i * part, Math.min(part, height - i * part), `${file}-${i + 1}`);
  await send("Target.closeTarget", { targetId });
}

for (const job of JSON.parse(jobs)) await shoot(job).catch((err) => console.log(`Could not open ${job.name}: ${err.message}`));
for (const error of [...errors].slice(0, 8)) console.log(`PAGE ERROR ${error}`);
browser.removeAllListeners("exit");
browser.kill();
process.exit(0);
