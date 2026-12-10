/* 收藏点的存储卫生：坏数据回空、上限 50、俯视最近恒星。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_PINS, addPin, nearestStar, parsePins, type Pin } from "../src/core/pins.ts";
import { projectTopDown } from "../src/core/coords.ts";
import { STARS } from "../src/data/catalog.ts";

const pin = (id: string): Pin => ({ id, x: 1, y: 2 });

test("parsePins：坏数据、非数组、非法条目都按空或丢弃处理", () => {
  assert.deepEqual(parsePins(null), []);
  assert.deepEqual(parsePins(""), []);
  assert.deepEqual(parsePins("{"), []);
  assert.deepEqual(parsePins("{}"), []);
  assert.deepEqual(parsePins("null"), []);
  assert.deepEqual(parsePins('[{"id":"a","x":1,"y":2},{"id":3},{"x":0,"y":0},{"id":"b","x":"1","y":2}]'), [
    { id: "a", x: 1, y: 2 },
  ]);
});

test("parsePins：重复 id 只留第一个，超出上限保留最新的", () => {
  const duplicated = JSON.stringify([pin("a"), pin("a"), pin("b")]);
  assert.deepEqual(parsePins(duplicated).map((entry) => entry.id), ["a", "b"]);

  const many = JSON.stringify(Array.from({ length: MAX_PINS + 10 }, (_, index) => pin(`p${index}`)));
  const pins = parsePins(many);
  assert.equal(pins.length, MAX_PINS);
  assert.equal(pins[0].id, "p10");
  assert.equal(pins[pins.length - 1].id, `p${MAX_PINS + 9}`);
});

test("addPin：追加、覆盖同 id、丢最早的", () => {
  assert.deepEqual(addPin([], pin("a")), [pin("a")]);
  assert.deepEqual(addPin([pin("a")], pin("a")), [pin("a")]);

  const full = Array.from({ length: MAX_PINS }, (_, index) => pin(`p${index}`));
  const next = addPin(full, pin("new"));
  assert.equal(next.length, MAX_PINS);
  assert.equal(next[0].id, "p1");
  assert.equal(next[next.length - 1].id, "new");
});

test("nearestStar：按俯视平面找最近的恒星", () => {
  const sirius = STARS.find((star) => star.id === "sirius");
  assert.ok(sirius);

  const projected = projectTopDown(sirius);
  const near = nearestStar({ x: projected.x + 0.05, y: projected.y - 0.05 }, STARS);
  assert.equal(near?.id, "sirius");

  const sun = nearestStar({ x: 0, y: 0 }, STARS);
  assert.equal(sun?.id, "sun");

  assert.equal(nearestStar({ x: 0, y: 0 }, []), null);
});
