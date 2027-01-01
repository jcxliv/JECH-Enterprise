// Runs inside the sandbox: starts the browser and talks to it over its control pipe.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

export const nap = (ms) => new Promise((r) => setTimeout(r, ms));

/** Start the browser. `patience` is how long one request may take, for pages that freeze. */
export function startBrowser(program, patience = 60_000) {
  const browser = spawn(program, ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars", "--remote-debugging-pipe"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  browser.on("exit", () => { console.log("The browser stopped."); process.exit(3); });
  const waiting = new Map(), listeners = new Set();
  let count = 0, text = "";
  browser.stdio[4].on("data", (d) => {
    text += d;
    for (let end; (end = text.indexOf("\0")) >= 0; text = text.slice(end + 1)) {
      const m = JSON.parse(text.slice(0, end)), asked = waiting.get(m.id);
      if (!asked) { for (const l of listeners) l(m); continue; }
      waiting.delete(m.id); clearTimeout(asked.timer);
      if (m.error) asked.reject(new Error(m.error.message)); else asked.resolve(m.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++count, timer = setTimeout(() => { waiting.delete(id); reject(new Error("the page stopped responding")); }, patience);
    waiting.set(id, { resolve, reject, timer });
    browser.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
  return { send, listeners, stop() { browser.removeAllListeners("exit"); browser.kill(); } };
}

const errorOf = ({ method, params }) => {
  if (method === "Runtime.exceptionThrown") return params.exceptionDetails.exception?.description ?? params.exceptionDetails.text;
  if (method === "Log.entryAdded" && params.entry.level === "error") return `${params.entry.text} ${params.entry.url ?? ""}`;
  if (method === "Runtime.consoleAPICalled" && params.type === "error") return params.args.map((a) => a.value ?? a.description ?? "").join(" ");
  return "";
};

/** Open an empty tab of a size people use. `onError` hears what goes wrong on the page, `onEvent` everything. */
export async function openTab({ send, listeners }, { url, w, h }, onError, onEvent = () => {}) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  const listen = (m) => {
    if (m.sessionId !== sessionId) return;
    onEvent(m);
    const error = errorOf(m).replaceAll(new URL(url).origin, "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (error && !error.includes("/favicon.ico")) onError(error);
  };
  listeners.add(listen);
  for (const area of ["Page", "Runtime", "Log"]) await page(`${area}.enable`);
  await page("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
  await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  return { page, close: async () => { listeners.delete(listen); await send("Target.closeTarget", { targetId }); } };
}

/** Go to an address and wait until the page has filled itself in. */
export async function visit({ page, loaded }, url) {
  const done = loaded();
  await page("Page.navigate", { url });
  await Promise.race([done, nap(20_000)]); await nap(700);
}

/** Save the whole page, and in readable parts when it is long. Returns how wide it is if that is too wide, and the files. */
export async function saveWhole(page, { w, h, part, parts, to }) {
  const { cssContentSize: whole } = await page("Page.getLayoutMetrics"), width = Math.min(Math.max(w, Math.ceil(whole.width)), 3000), scale = w / width;
  // Like a phone does, a page that is too wide is shown smaller.
  const height = Math.max(h, Math.min(Math.ceil(whole.height * scale), part * parts));
  const save = async (y, tall, file) => {
    const { data } = await page("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: y / scale, width, height: tall / scale, scale } });
    writeFileSync(file, Buffer.from(data, "base64"));
  };
  await save(0, height, `${to}.png`);
  if (height > part * 1.15) for (let i = 0; i * part < height; i++) await save(i * part, Math.min(part, height - i * part), `${to}-${i + 1}.png`);
  return { tooWide: width > w + 1 ? width : 0, screens: whole.height * scale / h };
}
