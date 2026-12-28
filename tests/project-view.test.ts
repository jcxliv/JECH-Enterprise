import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hasExplorer, openInExplorer } from "../server/project/explorer.ts";
import { difference, stack, toBlocks, toRows } from "../web/src/project/compare.ts";
import { ago, kindOf, quote, tally } from "../web/src/project/words.ts";

test("removed and added lines are paired, and numbered on their own side", () => {
  const rows = toRows([" a", "-b", "-c", "+B", " d", "+e"]);
  assert.deepEqual(rows.map((r) => [r.left?.text, r.left?.before, r.right?.text, r.right?.after]), [["a", 1, "a", 1], ["b", 2, "B", 2], ["c", 3, undefined, undefined], ["d", 4, "d", 3], [undefined, undefined, "e", 4]]);
  assert.deepEqual(stack(rows).map((l) => `${l.kind} ${l.text}`), ["same a", "del b", "del c", "add B", "same d", "add e"]);
});

test("long unchanged parts are folded, and nothing is lost", () => {
  const same = (n: number) => Array.from({ length: n }, (_, i) => ` ${i}`);
  const rows = toRows([...same(20), "-x", "+y", ...same(8), "+z", ...same(30)]), blocks = toBlocks(rows);
  assert.deepEqual(blocks.map((b) => [b.fold, b.rows.length]), [[true, 17], [false, 16], [true, 27]]);
  assert.deepEqual(blocks.flatMap((b) => b.rows), rows);
  assert.deepEqual(toBlocks(toRows(same(3))).map((b) => b.fold), [false]);
  assert.deepEqual(toBlocks([]), []);
});

test("the part of a line that changed is found, unless little is shared", () => {
  const [a, b] = ["const notes = book.list();", "const notes = book.search(text);"], [from, to] = difference(b, a)!;
  assert.equal(b.slice(from, to), "search(text");
  assert.equal(difference("completely new", "nothing alike"), null);
  assert.deepEqual(difference("aaaa", "aaaaa"), [4, 4]);
});

test("changes are described in plain words", () => {
  const file = (path: string, change: "added" | "changed" | "removed") => ({ path, change, added: 1, removed: 0, binary: false });
  assert.equal(tally([file("a", "added"), file("b", "changed"), file("c", "changed")]), "3 files: 1 new, 2 changed");
  assert.deepEqual([tally([file("a", "changed")]), tally([file("a", "added"), file("b", "added")])], ["1 file changed", "2 new files"]);
  assert.deepEqual(["index.html", "a/style.css", "app.js", "test/app.js", "x.test.ts", "README.md", "package.json", "Makefile"].map(kindOf), ["page", "styling", "code", "test", "test", "text", "settings", "file"]);
  const now = Date.UTC(2026, 0, 10);
  assert.deepEqual([0, 5, 60 * 3, 60 * 24 * 2].map((m) => ago(now - m * 60_000, now)), ["just now", "5 minutes ago", "3 hours ago", "2 days ago"]);
  assert.equal(quote("Add search.\nMore detail"), '"Add search"');
});

test("Windows Explorer gets the folder as one plain argument", async (t) => {
  const dir = mkdtempSync(join(homedir(), ".jech", "tests", "ex-")), bin = join(dir, "bin"), log = join(dir, "log"), path = process.env.PATH;
  t.after(() => { process.env.PATH = path; rmSync(dir, { recursive: true, force: true }); });
  mkdirSync(bin);
  // Stand-ins, so the test never opens a real window. Explorer reports failure even when it works.
  writeFileSync(join(bin, "wslpath"), `#!/bin/sh\n[ "$1" = -w ] && printf 'W:%s\\n' "$2"\n`); writeFileSync(join(bin, "explorer.exe"), `#!/bin/sh\nprintf '%s|' "$#" "$@" > ${log}\nexit 1\n`);
  for (const f of ["wslpath", "explorer.exe"]) chmodSync(join(bin, f), 0o755);
  process.env.PATH = `${bin}:${path}`;
  assert.ok(hasExplorer());
  await openInExplorer("/home/me/my $(touch oops) 'project'");
  assert.equal(readFileSync(log, "utf8"), "1|W:/home/me/my $(touch oops) 'project'|");
});
