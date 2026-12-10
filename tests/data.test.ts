/* 静态数据校验：星表与虫洞是手写 JSON，最容易出的错是重复 id、
   虫洞写了个不存在的端点、代价写成负数。这些错不会在运行时立刻报，
   只会让寻路悄悄少一条边，所以放在测试里卡住。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { distanceLy } from "../src/core/coords.ts";
import { STARS, WORMHOLES } from "../src/data/catalog.ts";

test("星 id 唯一", () => {
  const ids = STARS.map((star) => star.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("虫洞两个端点都能在星表里找到", () => {
  const ids = new Set(STARS.map((star) => star.id));
  for (const hole of WORMHOLES) {
    assert.ok(ids.has(hole.from), `虫洞端点不在星表里：${hole.from}`);
    assert.ok(ids.has(hole.to), `虫洞端点不在星表里：${hole.to}`);
    assert.notEqual(hole.from, hole.to, `虫洞两端是同一颗星：${hole.from}`);
  }
});

test("虫洞代价不为负", () => {
  for (const hole of WORMHOLES) {
    assert.ok(Number.isFinite(hole.cost), `虫洞代价不是数字：${hole.from} → ${hole.to}`);
    assert.ok(hole.cost >= 0, `虫洞代价为负：${hole.from} → ${hole.to} = ${hole.cost}`);
  }
});

test("虫洞两侧是真正遥远的两颗星，不是相邻星凑数", () => {
  const byId = new Map(STARS.map((star) => [star.id, star]));
  for (const hole of WORMHOLES) {
    const a = byId.get(hole.from);
    const b = byId.get(hole.to);
    assert.ok(a && b);
    assert.ok(distanceLy(a, b) > 1, `虫洞两端太近：${hole.from} → ${hole.to}`);
  }
});

test("天狼星那条虫洞的另一端换成 12 光年以上的星（罗斯248，实测约 15.78 光年）", () => {
  const sirius = STARS.find((star) => star.id === "sirius");
  assert.ok(sirius);

  const hole = WORMHOLES.find((item) => item.from === "sirius" || item.to === "sirius");
  assert.ok(hole, "天狼星应该有一条虫洞");

  const otherId = hole.from === "sirius" ? hole.to : hole.from;
  const other = STARS.find((star) => star.id === otherId);
  assert.ok(other);

  assert.ok(distanceLy(sirius, other) > 12, `天狼星到 ${other.id} 不到 12 光年`);
});
