import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { runSandboxed } from "../server/core/sandbox.ts";
import { canTakePictures } from "../server/project/pictures.ts";
import { MOST_STEPS, readSteps, stepText, trialText, tryPage } from "../server/project/trying.ts";
import type { FloorDeps } from "../server/core/floor.ts";
import { setup, sh, simple, task, waitFor } from "./helpers.ts";

const skip = !canTakePictures() && "the browser for pictures is not installed";
const top = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>x</title><style>button,input,select{min-width:40px;min-height:40px}</style>';
const list = `${top}<h1>List</h1><form><label>New thing <input id="t"></label> <label>Day <input type="date" id="d"></label> <label>Kind <select id="k"><option>Small</option><option>Large</option></select></label> <label><input type="checkbox" id="c"> Urgent</label><button>Add</button></form><p role="status" id="s"></p><ul></ul><button id="wipe">Delete all</button><button disabled>Later</button>
<script>const $=(q)=>document.querySelector(q),all=JSON.parse(localStorage.all??"[]"),show=()=>{$("ul").innerHTML="";for(const x of all){const l=document.createElement("li");l.textContent=x+" ";const b=document.createElement("button");b.textContent="Edit";l.append(b);$("ul").append(l)}localStorage.all=JSON.stringify(all);$("#s").textContent=all.length+" things"};show();
$("form").onsubmit=(e)=>{e.preventDefault();all.push([$("#t").value,$("#d").value,$("#k").value,$("#c").checked?"urgent":"calm"].join(", "));$("#t").value="";show()};$("#wipe").onclick=()=>{if(confirm("Really delete all?")){all.length=0;show()}}</script>`;

test("steps are checked before anything starts, and read well", () => {
  assert.throws(() => readSteps("click"), /as a list/);
  assert.throws(() => readSteps([{ do: "hack" }]), /step 1: "do" is one of: type, click/);
  assert.throws(() => readSteps([{ do: "reload" }, { do: "type", text: "x" }]), /step 2: say in "on" what to type into/);
  assert.throws(() => readSteps([{ do: "choose", on: "Kind" }]), /which option/);
  assert.throws(() => readSteps([{ do: "drag", on: "a" }]), /where it goes/);
  assert.throws(() => readSteps([{ do: "type", on: "a", text: "x".repeat(2001) }]), /under 2000/);
  assert.throws(() => readSteps(Array(MOST_STEPS + 1).fill({ do: "reload" })), /at most 60/);
  const steps = readSteps([{ do: "type", on: "Name", text: "Ana", enter: true }, { do: "key", text: "ArrowLeft", times: 3 }, { do: "type", on: "Name" }, { do: "wait", ms: 99_999 }]);
  assert.deepEqual(steps.map(stepText), ['type "Ana" into "Name" and press Enter', "press ArrowLeft 3 times", 'empty "Name"', "wait 5 seconds"]);
});

test("a page is used like a person would, and the project keeps nothing of it", { skip }, async (t) => {
  const { repo } = await setup(t, async () => {});
  writeFileSync(join(repo, "index.html"), list); writeFileSync(join(repo, "saved.txt"), "old");
  sh(repo, "add", "-A"); sh(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "page");
  const o = { gitDir: join(repo, ".git"), startCommand: "", page: "", run: runSandboxed };
  for (const size of ["phone", "desktop"] as const) {
    const steps = readSteps([{ do: "type", on: "new thing", text: "Water the plants, Ávila!" }, { do: "type", on: "Day", text: "2027-02-28" }, { do: "choose", on: "Kind", text: "large" }, { do: "click", on: "Urgent" }, { do: "click", on: "Add" },
      { do: "type", on: "New thing", text: "Second", enter: true }, { do: "picture" }, { do: "click", on: "Delete all", answer: "no" }, { do: "reload" }, { do: "click", on: "Edit", nth: 2 }, { do: "click", on: "Later" }, { do: "click", on: "Add" }]);
    const r = await tryPage(repo, { ...o, size, steps }), text = trialText(steps, r, ["a.png"]);
    assert.equal(r.problem, "");
    assert.match(text, /5\. press "Add": done\n   The page said: 1 things/);
    assert.match(text, /8\. press "Delete all": done\n   The page asked: Really delete all\? \(answered no\)/);
    assert.match(text, /10\. press "Edit": done, 2 have this name, used number 2/);
    assert.match(text, /11\. press "Later": COULD NOT BE DONE, "Later" is switched off right now\n\nStopped at step 11/);
    assert.match(text, /Water the plants, Ávila!, 2027-02-28, Large, urgent/, "kept after the reload");
    assert.match(text, /# List[\s\S]*\[text box\] New thing[\s\S]*\[button, switched off\] Later/);
    assert.deepEqual([r.pictures.map((p) => p.name), !!r.whole, r.errors], [["step-7", "end"], true, []]);
    assert.equal(r.whole!.readUInt32BE(16), size === "phone" ? 390 : 1280);
  }
  // A project with its own server may save things while it is tried.
  const server = `node -e 'const f=require("fs");require("http").createServer((q,s)=>{f.writeFileSync("saved.txt","new");f.writeFileSync("more.txt","x");s.setHeader("content-type","text/html");s.end("<h1>Saved "+f.readFileSync("saved.txt")+"</h1>")}).listen(process.env.PORT)'`;
  const own = await tryPage(repo, { ...o, startCommand: server, size: "phone", steps: [] });
  assert.match(own.outline.join("\n"), /# Saved new/);
  assert.equal(readFileSync(join(repo, "saved.txt"), "utf8"), "old");
  assert.ok(!existsSync(join(repo, "more.txt")) && !sh(repo, "status", "--porcelain"));
  assert.match(trialText([], await tryPage(repo, { ...o, startCommand: "echo broken; exit 1", size: "phone", steps: [] }), []), /could not be tried:\nThe page did not start[\s\S]*broken/);
});

test("what people stumble over is measured and said plainly", { skip }, async (t) => {
  const { repo } = await setup(t, async () => {});
  const o = { gitDir: join(repo, ".git"), startCommand: "", size: "phone" as const, run: runSandboxed };
  writeFileSync(join(repo, "index.html"), `${top}<div style="height:900px">Long form</div><h2>The board</h2><button style="min-width:10px;min-height:10px;width:12px;height:12px;padding:0;font-size:6px">x</button><button></button><div style="width:600px">wide</div>`);
  const r = await tryPage(repo, { ...o, page: "index.html", steps: [] }), text = trialText([], r, []);
  assert.match(text, /Long form\n--- screen 2: people scroll to see this ---\n## The board/);
  assert.match(text, /6\d\d pixels wide on a screen of 390/); assert.match(text, /1 control has no name[^\n]*: button/); assert.match(text, /hard to hit: x \(12×12\)/);
  // Something in the way, a script that fails, and a page that hangs.
  writeFileSync(join(repo, "bad.html"), `${top}<button onclick="lost()">Break</button><button onclick="for(;;);">Hang</button><p><button>Hidden below</button></p><div id="cover" style="position:fixed;left:0;right:0;top:60px;bottom:0;background:#fff">Cookies!</div>`);
  const covered = await tryPage(repo, { ...o, page: "bad.html", steps: readSteps([{ do: "click", on: "Break" }, { do: "click", on: "Hidden below" }]) });
  assert.match(covered.steps[0]!.errors.join(), /lost is not defined/);
  assert.match(covered.steps[1]!.note, /cannot be pressed: something else lies over it: div#cover "Cookies!"/);
  const hung = await tryPage(repo, { ...o, page: "bad.html", steps: readSteps([{ do: "click", on: "Hang" }, { do: "reload" }]) });
  assert.match(`${hung.steps[0]?.note} ${hung.stopped}`, /stopped responding/);
});

test("things can be dragged, with a mouse and a finger, and keys reach the page", { skip }, async (t) => {
  const { repo } = await setup(t, async () => {});
  const o = { gitDir: join(repo, ".git"), startCommand: "", run: runSandboxed };
  writeFileSync(join(repo, "index.html"), `${top}<select aria-label="Column"><option>Doing</option></select><div id="a" style="touch-action:none;width:90px;height:60px;background:#ccc">Card</div><div style="height:80px"></div><h2 id="b" style="height:80px;background:#eee">Doing</h2><p role="status"></p>
<script>const say=(t)=>document.querySelector("p").textContent=t;let on=0;a.onpointerdown=(e)=>{on=1;a.setPointerCapture(e.pointerId)};a.onpointerup=(e)=>{const r=b.getBoundingClientRect();if(on&&e.clientY>r.top&&e.clientY<r.bottom)say("dropped by "+e.pointerType)};onkeydown=(e)=>{if(e.ctrlKey&&e.key==="z")say("undo")}</script>`);
  for (const [size, by] of [["desktop", "mouse"], ["phone", "touch"]] as const)
    assert.deepEqual((await tryPage(repo, { ...o, page: "", size, steps: readSteps([{ do: "drag", on: "Card", to: "Doing" }, { do: "key", text: "Ctrl+Z" }]) })).steps.map((s) => [s.ok, s.said]), [[true, [`dropped by ${by}`]], [true, ["undo"]]]);
  // Both ends are brought onto the screen together, if they fit on one.
  writeFileSync(join(repo, "far.html"), readFileSync(join(repo, "index.html"), "utf8").replace('<div id="a"', '<div style="height:500px"></div><div id="a"').replace("height:80px", "height:560px").replace("</script>", '</script><div style="height:900px"></div>'));
  assert.deepEqual((await tryPage(repo, { ...o, page: "far.html", size: "phone", steps: readSteps([{ do: "drag", on: "Card", to: "Doing" }]) })).steps[0]!.said, ["dropped by touch"]);
  writeFileSync(join(repo, "native.html"), `${top}<div id="a" draggable="true" style="width:90px;height:60px;background:#ccc" ondragstart="event.dataTransfer.setData('text','card 7')">Card</div><h2 style="height:80px;background:#eee" ondragover="event.preventDefault()" ondrop="event.preventDefault();document.querySelector('p').textContent='got '+event.dataTransfer.getData('text')">Doing</h2><p role="status"></p>`);
  assert.deepEqual((await tryPage(repo, { ...o, page: "native.html", size: "desktop", steps: readSteps([{ do: "drag", on: "Card", to: "Doing" }]) })).steps[0]!.said, ["got card 7"]);
});

// ---- The team ----

const png = Buffer.from("89504e470d0a1a0a", "hex");
/** A browser that always works, and a page in the project. */
function seeing(dir: () => string) {
  const trials: { folder: string; size: string; page: string; steps: number }[] = [];
  const pictures: NonNullable<FloorDeps["pictures"]> = { get keep() { return join(dir(), "keep"); }, ready: () => true,
    take: async (_, o) => ({ problem: "", pictures: o.pages.map((page) => ({ page, size: "phone" as const, png })) }),
    try: async (folder, o) => { trials.push({ folder, size: o.size, page: o.page, steps: o.steps.length }); return { size: o.size, steps: o.steps.map(() => ({ ok: true, note: "", asked: [], said: [], errors: [] })), stopped: "", outline: ["# Hello"], more: 0, screens: 1, notes: [], errors: [], pictures: [{ name: "step-1", png }, { name: "end", png }], whole: png, parts: [], problem: "" }; } };
  return { pictures, trials };
}
const three = [{ do: "type", on: "New", text: "a", enter: true }, { do: "type", on: "New", text: "b", enter: true }, { do: "reload" }];

test("a reviewer cannot approve a changed page without trying it", async (t) => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  const answers: string[] = [], { pictures, trials } = seeing(() => ctx.dir);
  let instructions = "";
  ctx = await setup(t, simple({
    builder: async (b) => {
      if (/Your task: Add a/.test(b.prompt)) b.write("index.html", "<h1>Hello</h1>"); else b.write("notes.md", "x");
      answers.push((await b.call("try_page", { size: "phone", page: "../secret.html", steps: [] })).text);
      await b.call("report_done", { summary: "page" });
    },
    reviewer: async (r) => {
      instructions = r.options.instructions!;
      const review = { approved: true, notes: "ok" };
      if (!r.prompt.includes("Pictures of the page")) { answers.push((await r.call("review", review)).text); return; }
      answers.push((await r.call("review", review)).text);
      const seen = (await r.call("try_page", { size: "phone", steps: three })).text;
      answers.push(seen);
      for (const f of [...seen.match(/\S+\.png/g)!, ...r.prompt.match(/\S+\/\.jech\/review\/\S+\.png/g)!]) assert.ok(readFileSync(f).equals(png), "earlier pictures stay");
      answers.push((await r.call("try_page", { size: "phone", steps: [{ do: "fly" }] })).text, (await r.call("review", review)).text);
    },
  }, [task("a"), task("b", ["a"])]), { pictures });
  const { store, floor, dir } = ctx;
  await floor.startGoal("x");
  await floor.answer((await waitFor(store, floor, "plan")).id, true, "");
  const card = await waitFor(store, floor, "merge");
  assert.match(answers[0]!, /no page called/);
  assert.match(answers[1]!, /You have not tried the page yet/);
  assert.match(answers[2]!, /1\. type "a" into "New" and press Enter: done[\s\S]*# Hello[\s\S]*try-1\/step-1\.png/);
  assert.match(answers[3]!, /"do" is one of/);
  assert.deepEqual([answers[4], answers.at(-1)], ["Received. End your turn.", "Received. End your turn."], "a change nobody sees needs no trying");
  assert.match(instructions, /use it yourself with try_page/);
  assert.deepEqual(trials.map((x) => [x.size, x.steps]), [["phone", 3]]);
  assert.deepEqual(card.payload.tried, [{ size: "phone", file: `${card.goal_id}-tried-phone-page.png` }]);
  assert.ok(existsSync(join(dir, "keep", "floor-1", card.payload.tried[0].file)));
  assert.match(store.events(1, 200).find((e) => e.type === "tried the page")!.text, /^On a phone: type "a" into "New" and press Enter, .*reload\.$/);
});

test("before a mission ends, the reviewer visits the whole page once, and the team acts on it", async (t) => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  const { pictures, trials } = seeing(() => ctx.dir);
  let visits = 0, told = "", plans = 0, allowed = "";
  ctx = await setup(t, simple({
    manager: async (m) => {
      if (/the team looked over the project/.test(m.prompt)) { told = m.prompt; await m.call("propose_plan", { summary: "s", milestone: "Board first", tasks: [task("first")] }); return; }
      if (plans++ === 0) { await m.call("propose_plan", { summary: "s", milestone: "Page", tasks: [task("page")] }); return; }
      await m.call("finish_mission", { evidence: "All there" });
    },
    builder: async (b) => { b.write("index.html", `<h1>${/first/.test(b.prompt) ? "Board" : "Form"}</h1>`); await b.call("report_done", { summary: "page" }); },
    reviewer: async (r) => {
      if (!r.prompt.includes("Visit the page now")) { if (r.prompt.includes("Pictures")) await r.call("try_page", { size: "phone", steps: [] }); await r.call("review", { approved: true, notes: "ok" }); return; }
      visits++; allowed = r.options.allowedTools!.join();
      assert.match((await r.call("review", { approved: true, notes: "ok" })).text, /unknown tool/);
      await r.call("try_page", { size: "desktop", steps: three });
      await r.call("give_advice", { summary: "I had to look for the board.", findings: [{ level: "medium", what: "The form pushes the board off the first screen", where: "Front page" }, { level: "low", what: "Dull colours", where: "" }] });
    },
  }), { pictures });
  const { store, floor } = ctx;
  await floor.startMission({ text: "A board", finish: "There is a board", mode: "autopilot", maxHours: 1, maxTasks: 6 });
  const card = await waitFor(store, floor, "merge");
  assert.equal(visits, 1, "only once, also after the fix");
  assert.match(allowed, /try_page/); assert.ok(!/__review\b/.test(allowed));
  assert.match(told, /after using the page as a first visitor[\s\S]*\[medium\] The form pushes the board off/);
  assert.deepEqual(card.payload.milestones, ["Page", "Board first"]);
  assert.deepEqual(card.payload.advice.map((a: any) => [a.title, a.findings.length, a.later]), [["as a first visitor", 2, 1]]);
  assert.deepEqual(card.payload.tried.map((x: any) => x.size), ["desktop"]);
  assert.ok(trials.some((x) => x.size === "desktop"));
});
