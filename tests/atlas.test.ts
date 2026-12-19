import assert from "node:assert/strict";
import test from "node:test";
import { STARS } from "../src/data/catalog.ts";
import { schematicPoints } from "../src/core/atlas.ts";
import { nearestStar, savePins, loadPins } from "../src/core/pins.ts";
import { projectTopDown } from "../src/core/coords.ts";

test("示意排布对齐 C06，所有星点可识别，原始星表不变", () => {
  const before = structuredClone(STARS);
  const points = schematicPoints(STARS);
  assert.equal(points.size, STARS.length);
  assert.deepEqual(points, schematicPoints(STARS));
  for (const s of STARS) {
    const p = points.get(s.id)!;
    assert.ok(Math.abs(p.x) < 16 && Math.abs(p.y) < 9);
    assert.equal(nearestStar(p, STARS, points)?.id, s.id);
    assert.equal(nearestStar(projectTopDown(s), STARS)?.id, s.id);
  }
  assert.deepEqual(STARS, before);
});

test("两种投影的收藏点互不覆盖", () => {
  const data = new Map();
  Object.assign(globalThis, { window: { localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  } } });
  const pin = { id: "p", x: 3, y: 4 };
  savePins([pin]);
  assert.deepEqual(loadPins(true), []);
  savePins([{...pin, x: 8}], true);
  assert.deepEqual(loadPins(), [pin]);
  assert.equal(loadPins(true)[0].x, 8);
});
