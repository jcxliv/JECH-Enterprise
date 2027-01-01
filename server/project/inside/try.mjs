// Runs inside the sandbox: uses a page the way a person does, one step after
// another, and writes down what happened, what is on the screen and pictures.
// Controls are found by the name people see or hear, never by their code.
import { readFileSync, writeFileSync } from "node:fs";
import { nap, openTab, saveWhole, startBrowser, visit } from "./browser.mjs";

const [, , program, out] = process.argv, job = JSON.parse(readFileSync(`${out}/job.json`, "utf8")), touch = job.w < 600, until = Date.now() + job.seconds * 1000;
const browser = startBrowser(program, 12_000), errors = new Set(), pictures = [], steps = [];
let loads = 0, onLoad = () => {}, loading = false, asked = [], answer, dragged = null;

const tab = await openTab(browser, job, (e) => errors.add(e), ({ method, params }) => {
  if (method === "Page.loadEventFired") { loads++; loading = false; onLoad(); }
  if (method === "Page.frameStartedLoading") loading = true;
  if (method === "Page.frameStoppedLoading") loading = false;
  if (method === "Input.dragIntercepted") dragged = params.data;
  if (method === "Page.javascriptDialogOpening") {
    // Questions the page asks hold everything up until someone answers.
    const no = /^(no|cancel)$/i.test(answer ?? "");
    asked.push(`${params.message.slice(0, 300)}${params.type === "alert" ? "" : no ? " (answered no)" : " (answered yes)"}`);
    void page("Page.handleJavaScriptDialog", { accept: !no, ...(params.type === "prompt" ? { promptText: answer ?? params.defaultPrompt } : {}) }).catch(() => {});
  }
});
const { page } = tab, loaded = () => new Promise((r) => { onLoad = r; });
const run = async (code) => (await page("Runtime.evaluate", { expression: code, returnByValue: true, awaitPromise: true })).result.value;
/** Call a function with an element as `this`. */
const on = async (id, fn, ...args) => {
  const { object } = await page("DOM.resolveNode", { backendNodeId: id }), r = await page("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: String(fn), arguments: args.map((value) => ({ value })), returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split("\n")[0] ?? "the page refused this");
  return r.result.value;
};
const settle = async () => { await nap(200); for (let i = 0; loading && i < 50; i++) await nap(200); await nap(80); };

// ---- What is on the page ----

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim(), plain = (s) => clean(s).toLowerCase().replace(/[\s:*…]+$/, "");
const TYPING = ["textbox", "searchbox", "spinbutton", "Date", "DateTime", "InputTime", "ColorWell", "slider"];
const CONTROLS = new Set([...TYPING, "button", "link", "combobox", "listbox", "checkbox", "radio", "switch", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "DisclosureTriangle", "treeitem"]);
const spoken = { DisclosureTriangle: "fold-out", combobox: "choice", Date: "date", DateTime: "date and time", InputTime: "time", ColorWell: "colour", spinbutton: "number", searchbox: "search box", textbox: "text box" };

/** Everything people can see or hear, in order, as the browser tells it to screen readers. */
async function look() {
  const { nodes } = await page("Accessibility.getFullAXTree"), byId = new Map(nodes.map((n) => [n.nodeId, n])), seen = [];
  const walk = (n, within) => {
    if (!n) return;
    const role = n.role?.value, name = clean(n.name?.value), value = clean(n.value?.value), prop = (p) => n.properties?.find((x) => x.name === p)?.value?.value;
    const control = CONTROLS.has(role) || role !== "RootWebArea" && prop("focusable") === true && !["document", "generic", "dialog", "region"].includes(role) && !!name;
    if (!n.ignored && role !== "InlineTextBox" && n.backendDOMNodeId && (control || ["heading", "StaticText", "image", "img", "alert", "status"].includes(role)) && !(within && role === "StaticText"))
      seen.push({ id: n.backendDOMNodeId, role, name, value, control, level: prop("level"), ticked: prop("checked"), pressed: prop("pressed"), open: prop("expanded"), off: prop("disabled") === true, wrong: prop("invalid") && prop("invalid") !== "false" });
    // The options of a closed list are not on the screen.
    if (role === "combobox" && !n.ignored) return;
    // A control's own text is its name already.
    for (const c of n.childIds ?? []) walk(byId.get(c), within || !n.ignored && (control && role !== "listbox" || role === "heading" || role === "image"));
  };
  walk(nodes.find((n) => !n.parentId));
  return seen.filter((x) => x.control || x.name);
}

const wants = { type: (x) => TYPING.includes(x.role) || x.role === "combobox", choose: (x) => ["combobox", "listbox"].includes(x.role) };
/** The control someone means. Their own words come first, then the start of a name, then any part of it. */
async function find(name, kind, nth = 1) {
  if (name.startsWith("css=")) {
    const { result } = await page("Runtime.evaluate", { expression: `document.querySelectorAll(${JSON.stringify(name.slice(4))})[${nth - 1}]` });
    if (!result.objectId) throw new Error(`nothing on the page matches ${name}`);
    return { id: (await page("DOM.describeNode", { objectId: result.objectId })).node.backendNodeId, name, note: "" };
  }
  const all = await look(), want = plain(name), fits = [(s) => s === want, (s) => s.startsWith(want), (s) => s.includes(want)];
  const groups = [all.filter((x) => x.control && (wants[kind]?.(x) ?? true)), ...(wants[kind] ? [] : [all.filter((x) => !x.control)])];
  // "Edit" means the button, even where the word stands alone elsewhere. A place to drop something on or scroll to is rarely a button.
  const order = kind === "drag" || kind === "scroll" ? fits.flatMap((fit) => groups.map((group) => [group, fit])) : groups.flatMap((group) => fits.map((fit) => [group, fit]));
  for (const [group, fit] of order) {
    const found = group.filter((x) => fit(plain(x.name)));
    if (!found.length) continue;
    if (!found[nth - 1]) throw new Error(`there are only ${found.length} called "${name}"`);
    return { ...found[nth - 1], note: found.length > 1 ? `${found.length} have this name, used number ${nth}` : "" };
  }
  const near = [...new Set(groups[0].map((x) => x.name).filter(Boolean))].slice(0, 25);
  throw new Error(`nothing here is called "${name}"${near.length ? `. There is: ${near.join(" | ").slice(0, 700)}` : ""}`);
}

// ---- Doing things ----

/** Where a finger would land on something, after bringing it into view. */
async function spot(x) {
  if (x.off) throw new Error(`"${x.name}" is switched off right now`);
  await page("DOM.scrollIntoViewIfNeeded", { backendNodeId: x.id }).catch(() => {});
  await nap(60);
  const at = await on(x.id, function () {
    const el = this.nodeType === 1 ? this : this.parentElement, hit = (x, y) => el.getRootNode().elementFromPoint?.(x, y) ?? document.elementFromPoint(x, y);
    const boxes = [el, ...(el.labels ?? [])].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
    let over = "";
    for (const r of boxes) {
      const x = r.left + r.width / 2, y = r.top + r.height / 2, top = hit(x, y);
      if (top && (el.contains(top) || top.contains(el) && top.matches("a,button,label,summary") || [...(el.labels ?? [])].some((l) => l.contains(top)))) return { x, y };
      over ||= top ? `${top.tagName.toLowerCase()}${top.id ? `#${top.id}` : ""} "${(top.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 50)}"` : "";
    }
    return { problem: !boxes.length ? "it has no size on the screen" : over ? `something else lies over it: ${over}` : "it cannot be brought onto the screen" };
  });
  if (at.problem) throw new Error(`"${x.name}" cannot be pressed: ${at.problem}`);
  return at;
}
const finger = (type, p) => page("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: p.x, y: p.y }] });
const mouse = (type, p, more = {}) => page("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: type === "mouseMoved" && !more.buttons ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1, ...more });
async function press(p) {
  if (touch) { await finger("touchStart", p); await finger("touchEnd", p); return; }
  await mouse("mouseMoved", p); await mouse("mousePressed", p); await mouse("mouseReleased", p);
}

const KEYS = { enter: [13, "Enter", "\r"], tab: [9, "Tab"], escape: [27, "Escape"], backspace: [8, "Backspace"], delete: [46, "Delete"], space: [32, " ", " "], arrowleft: [37, "ArrowLeft"], arrowup: [38, "ArrowUp"], arrowright: [39, "ArrowRight"], arrowdown: [40, "ArrowDown"], pageup: [33, "PageUp"], pagedown: [34, "PageDown"], end: [35, "End"], home: [36, "Home"] };
async function key(combo) {
  const parts = combo.length > 1 ? combo.split("+") : [combo], end = parts.pop() || "+", mods = parts.map((m) => m.toLowerCase());
  const modifiers = (mods.includes("alt") ? 1 : 0) | (mods.includes("ctrl") ? 2 : 0) | (mods.some((m) => m === "cmd" || m === "meta") ? 4 : 0) | (mods.includes("shift") ? 8 : 0);
  // Ctrl+Z is pressed without Shift, however it is written.
  const last = modifiers & 7 && !(modifiers & 8) && end.length === 1 ? end.toLowerCase() : end, known = KEYS[last.toLowerCase()];
  if (!known && [...last].length !== 1) throw new Error(`there is no key called "${last}"`);
  const [code, name, typed] = known ?? [/^[a-z0-9]$/i.test(last) ? last.toUpperCase().charCodeAt(0) : 0, modifiers & 8 ? last.toUpperCase() : last, modifiers & 8 ? last.toUpperCase() : last];
  const text = modifiers & 7 ? undefined : typed, same = { modifiers, key: name, code: known ? (name === " " ? "Space" : name) : /^[a-z]$/i.test(last) ? `Key${last.toUpperCase()}` : /^\d$/.test(last) ? `Digit${last}` : "", windowsVirtualKeyCode: code };
  await page("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...same, ...(text ? { text } : {}) });
  await page("Input.dispatchKeyEvent", { type: "keyUp", ...same });
}

const doing = {
  async click(s) { const x = await find(s.on, "click", s.nth); await press(await spot(x)); return x.note; },
  async type(s) {
    const x = await find(s.on, "type", s.nth);
    await press(await spot(x));
    // Pickers for dates, colours and the like cannot be typed into from here, so fill them in as if picked.
    const ready = await on(x.id, function (text) {
      const el = this;
      if (el.readOnly || el.disabled) return "cannot be changed";
      if (/^(date|time|datetime-local|month|week|color|range)$/.test(el.type)) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, text);
        if (text && !el.value) return `does not take "${text}"; use the form 2027-01-31 for a date and 15:30 for a time`;
        for (const e of ["input", "change"]) el.dispatchEvent(new Event(e, { bubbles: true }));
        return "picked";
      }
      el.focus();
      if (el.select) el.select(); else if (el.isContentEditable) getSelection().selectAllChildren(el);
      return "";
    }, s.text);
    if (ready && ready !== "picked") throw new Error(`"${x.name}" ${ready}`);
    if (!ready) {
      if (!s.text) await key("Backspace");
      else if (s.text.length > 80 || s.text.includes("\n")) await page("Input.insertText", { text: s.text });
      else for (const c of s.text) /[a-z0-9 ]/i.test(c) ? await key(c === " " ? "Space" : c) : await page("Input.insertText", { text: c });
    }
    if (s.enter) await key("Enter");
    return x.note;
  },
  async choose(s) {
    const x = await find(s.on, "choose", s.nth);
    const missing = await on(x.id, function (text) {
      if (this.disabled) return "is switched off right now";
      if (!this.options) return "is not an ordinary list; click it and then the option instead";
      const tidy = (t) => t.replace(/\s+/g, " ").trim().toLowerCase(), o = [...this.options].find((o) => tidy(o.label) === tidy(text)) ?? [...this.options].find((o) => tidy(o.label).includes(tidy(text)));
      if (!o || o.disabled) return `has no option "${text}". There is: ${[...this.options].map((o) => o.label.trim()).join(" | ").slice(0, 400)}`;
      this.focus(); o.selected = true;
      for (const e of ["input", "change"]) this.dispatchEvent(new Event(e, { bubbles: true }));
      return "";
    }, s.text);
    if (missing) throw new Error(`"${x.name}" ${missing}`);
    return x.note;
  },
  async key(s) { for (let i = 0; i < (s.times ?? 1); i++) { await key(s.text); await nap(30); } return ""; },
  async drag(s) {
    const a = await find(s.on, "drag", s.nth), b = await find(s.to, "drag"), middle = function () { const r = (this.nodeType === 1 ? this : this.parentElement).getBoundingClientRect(); return r.top + r.height / 2; };
    // Both ends have to be on the screen at once, so put the point between them in the middle.
    const apart = [await on(a.id, middle), await on(b.id, middle)];
    if (Math.abs(apart[0] - apart[1]) < job.h * 0.9) { await run(`scrollBy(0, ${(apart[0] + apart[1]) / 2 - job.h / 2})`); await nap(60); }
    const from = await spot(a);
    const to = await on(b.id, function () { const r = (this.nodeType === 1 ? this : this.parentElement).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    if (to.x < 0 || to.y < 0 || to.x > job.w || to.y > job.h) throw new Error(`"${s.to}" is too far from "${s.on}" to be on the screen together`);
    const way = Array.from({ length: 12 }, (_, i) => ({ x: from.x + (to.x - from.x) * (i + 1) / 12, y: from.y + (to.y - from.y) * (i + 1) / 12 }));
    dragged = null;
    if (touch) { await finger("touchStart", from); await nap(350); for (const p of way) { await finger("touchMove", p); await nap(16); } await nap(80); await finger("touchEnd", to); return a.note; }
    await page("Input.setInterceptDrags", { enabled: true });
    await mouse("mouseMoved", from); await mouse("mousePressed", from);
    for (const p of way) { await mouse("mouseMoved", p, { buttons: 1 }); await nap(16); if (dragged) break; }
    if (dragged) for (const type of ["dragEnter", "dragOver", "drop"]) await page("Input.dispatchDragEvent", { type, ...to, data: dragged });
    await nap(80); await mouse("mouseReleased", to); await page("Input.setInterceptDrags", { enabled: false });
    return a.note;
  },
  async scroll(s) {
    if (s.on) { await page("DOM.scrollIntoViewIfNeeded", { backendNodeId: (await find(s.on, "scroll", s.nth)).id }); return ""; }
    await run({ up: "scrollBy(0, -innerHeight * 0.85)", top: "scrollTo(0, 0)", bottom: "scrollTo(0, document.documentElement.scrollHeight)" }[s.text] ?? "scrollBy(0, innerHeight * 0.85)");
    return "";
  },
  async wait(s) { await nap(s.ms); return ""; },
  async reload() { const done = loaded(); await page("Page.reload"); await Promise.race([done, nap(15_000)]); await nap(500); return ""; },
  async offline() { await page("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); return ""; },
  async online() { await page("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); return ""; },
  async picture(s, i) { await shot(`step-${i + 1}`); return ""; },
};
async function shot(name) { writeFileSync(`${out}/${name}.png`, Buffer.from((await page("Page.captureScreenshot", { format: "png" })).data, "base64")); pictures.push(name); }
const SAYS = `[...document.querySelectorAll('[role=alert],[role=status],[role=log],[aria-live]:not([aria-live=off]),output')].map((e) => e.innerText?.replace(/\\s+/g, " ").trim()).filter(Boolean)`;

// ---- The visit ----

let stopped = "", result = {};
const finish = () => writeFileSync(`${out}/result.json`, JSON.stringify({ steps, stopped, errors: [...errors].slice(0, 8), pictures, ...result }));
try {
  await page("DOM.enable"); await page("Accessibility.enable"); await page("Network.enable");
  if (touch) await page("Emulation.setTouchEmulationEnabled", { enabled: true });
  await visit({ page, loaded }, job.url);
  let said = await run(SAYS) ?? [];
  for (const [i, s] of job.steps.entries()) {
    if (Date.now() > until) { stopped = `Time was up after step ${i}.`; break; }
    const before = errors.size;
    asked = []; answer = s.answer;
    let note = "", problem = "";
    try { note = await doing[s.do](s, i) ?? ""; await settle(); } catch (err) { problem = err.message; }
    const now = problem ? said : await run(SAYS).catch((err) => { problem = `afterwards ${err.message}`; return said; }) ?? [];
    steps.push({ ok: !problem, note: problem || note, asked, said: now.filter((x) => !said.includes(x)).map((x) => x.slice(0, 200)).slice(0, 3), errors: [...errors].slice(before) });
    said = now;
    // Like a person, do not go on when something cannot be done: the rest would mean something else.
    if (problem) { stopped = `Stopped at step ${i + 1}, because it could not be done.`; break; }
  }
  finish();
  if (!/stopped responding/.test(steps.at(-1)?.note ?? "")) result = await describe();
} catch (err) { stopped ||= `The page could not be used: ${err.message}.`; }
finish();
browser.stop();
process.exit(0);

/** The page as it is at the end: what is on each screen, and what a person would stumble over. */
async function describe() {
  await shot("end");
  const all = (await look()).slice(0, 600), top = await run("scrollY"), lines = [], small = [], unnamed = [];
  let screen = 1, text = "", left = 140;
  const say = (line) => { if (left-- > 0) lines.push(line.slice(0, 160)); };
  // A label that only repeats the name of the control beside it says nothing new.
  let named = "";
  const flush = (next = "") => { if (next && text.endsWith(next)) text = text.slice(0, -next.length).trim(); if (text && text !== named) say(text); text = ""; named = ""; };
  for (const x of all) {
    const box = await on(x.id, function () {
      const el = this.nodeType === 1 ? this : this.parentElement;
      let r; if (this.nodeType === 1) r = this.getBoundingClientRect(); else { const range = document.createRange(); range.selectNode(this); r = range.getBoundingClientRect(); }
      const label = [...(el.labels ?? [])].map((l) => l.getBoundingClientRect()).find((l) => l.width > r.width);
      return { y: r.top, w: Math.max(r.width, label?.width ?? 0), h: Math.max(r.height, label?.height ?? 0), inline: getComputedStyle(el).display === "inline" && !!el.closest("p,li,td") };
    }).catch(() => null);
    // Texts only for screen readers are one pixel large.
    if (!box || box.w <= 1 || box.h <= 1) continue;
    const here = Math.floor((box.y + top + 4) / job.h) + 1;
    if (here > screen) { flush(); screen = here; say(`--- screen ${screen}: people scroll to see this ---`); }
    if (!x.control) {
      if (x.role === "StaticText") { if (!text && x.name === named) continue; text = text ? `${text} ${x.name}`.slice(0, 400) : x.name; if (text.length > 100) flush(); }
      else { flush(); say(x.role === "heading" ? `${"#".repeat(x.level ?? 2)} ${x.name}` : `(${x.role}) ${x.name}`); }
      continue;
    }
    flush(x.name); named = x.name;
    if (!x.name) unnamed.push(spoken[x.role] ?? x.role); else if (!box.inline && (box.w < 24 || box.h < 24)) small.push(`${x.name} (${Math.round(box.w)}×${Math.round(box.h)})`);
    const is = [x.off && "switched off", x.ticked === "true" && "ticked", x.ticked === "false" && "not ticked", x.pressed === "true" && "pressed", x.open === true && "open", x.open === false && "closed", x.wrong && "marked wrong"].filter(Boolean);
    say(`[${spoken[x.role] ?? x.role}${is.length ? `, ${is.join(", ")}` : ""}] ${x.name || "(no name)"}${x.value && x.value !== x.name ? ` = "${x.value.slice(0, 60)}"` : ""}`);
  }
  flush();
  const { tooWide, screens } = await saveWhole(page, { ...job, to: `${out}/whole` });
  const notes = [tooWide && `The page is ${tooWide} pixels wide on a screen of ${job.w}, so people have to zoom or scroll sideways.`,
    unnamed.length && `${unnamed.length} control${unnamed.length === 1 ? " has" : "s have"} no name, so a screen reader cannot say what ${unnamed.length === 1 ? "it is" : "they are"}: ${[...new Set(unnamed)].join(", ")}.`,
    small.length && `${small.length === 1 ? "This is" : "These are"} smaller than 24 pixels and hard to hit: ${small.slice(0, 6).join(", ")}${small.length > 6 ? ` and ${small.length - 6} more` : ""}.`].filter(Boolean);
  return { outline: lines, more: Math.max(0, -left), screens: Math.round(screens * 10) / 10, notes, loads };
}
