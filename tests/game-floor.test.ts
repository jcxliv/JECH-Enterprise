import assert from "node:assert/strict";
import { test } from "node:test";
import { layouts, route, type Spot } from "../web/src/floor/layout.ts";

for (const [kind, layout] of Object.entries(layouts)) {
  const spotsOf = (name: string) => [layout.desks, layout.table, layout.sofa, layout.party].map((g) => g[name]).filter((s): s is Spot => !!s);
  const same = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x === b.x && a.y === b.y;
  const inCorridor = (p: { y: number }) => Math.abs(p.y - layout.corridor) <= 12;

  test(`${kind} floor: everyone can walk between all their places`, () => {
    for (const name of ["Morgan", "Robin", "Sam", "Quinn"]) for (const a of spotsOf(name)) for (const b of spotsOf(name)) if (a !== b) {
      const steps = route(a, a.way.length, b);
      assert.ok(same(steps.at(-1)!, b), `${name} arrives`);
      for (const s of steps) assert.ok(s.x > 0 && s.x < layout.w && s.y > 0 && s.y < layout.h, `${name} stays on the floor`);
      if (a.way.length) assert.deepEqual([steps[0]!.x, steps[0]!.y], a.way.at(-1), `${name} leaves the way they came`);
    }
  });
  test(`${kind} floor: someone called away halfway turns around instead of cutting through a wall`, () => {
    for (const name of ["Morgan", "Robin", "Sam", "Quinn"]) for (const a of spotsOf(name)) for (const b of spotsOf(name)) for (const c of spotsOf(name)) if (a !== b && b !== c) {
      const steps = route(a, a.way.length, b);
      steps.forEach((next, i) => {
        const before = i ? steps[i - 1]! : a, turned = route(next.spot, next.depth + (next.spot !== b ? 1 : 0), c)[0]!;
        assert.ok(same(turned, before) || same(turned, next) || (inCorridor(turned) && inCorridor(before)), `${name}: from (${before.x},${before.y}) heading (${next.x},${next.y}) went to (${turned.x},${turned.y})`);
      });
    }
  });
}
