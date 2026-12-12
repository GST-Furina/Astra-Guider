/* 航段朝向（8C1 二次修复）：
   首段是折跃/虫洞时，出发预览帧与首帧必须直接用首段自身的朝向，
   不能因为没有「上一航段」而停在默认 0°；任何阶段都不返回 null。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { headingForLeg, type HeadingLeg } from "../src/core/heading.ts";

/** 世界坐标 y 向上：东 +x，南 -y，西 -x。 */
const EAST = { from: { x: 0, y: 0 }, to: { x: 1, y: 0 } };
const SOUTH = { from: { x: 0, y: 0 }, to: { x: 0, y: -1 } };
const WEST = { from: { x: 0, y: 0 }, to: { x: -1, y: 0 } };
const NORTH = { from: { x: 0, y: 0 }, to: { x: 0, y: 1 } };

function leg(type: string, dir: { from: { x: number; y: number }; to: { x: number; y: number } }): HeadingLeg {
  return { type, from: dir.from, to: dir.to };
}

test("首段朝东/南/西：首帧朝向为 90° / 180° / 270°", () => {
  for (const [dir, expected] of [[EAST, 90], [SOUTH, 180], [WEST, 270], [NORTH, 0]] as const) {
    // 巡航
    assert.equal(headingForLeg([leg("cruise", dir)], 0, false, 0), expected);
    // 折跃：转场中也要用首段自己的朝向
    assert.equal(headingForLeg([leg("fold", dir)], 0, false, 0), expected);
    // 虫洞
    assert.equal(headingForLeg([leg("wormhole", dir)], 0, false, 0), expected);
  }
});

test("首段是折跃/虫洞时不会回落到 fallback", () => {
  const fallback = 123;
  assert.equal(headingForLeg([leg("fold", EAST)], 0, false, fallback), 90);
  assert.equal(headingForLeg([leg("wormhole", SOUTH)], 0, false, fallback), 180);
  // atTo 之后朝下一段
  const legs = [leg("fold", EAST), leg("cruise", WEST)];
  assert.equal(headingForLeg(legs, 0, true, fallback), 270);
});

test("中途折跃/虫洞：转场中保持进入前朝向，转场结束转下一段", () => {
  const fallback = 42;
  const legs = [leg("cruise", EAST), leg("fold", SOUTH), leg("cruise", WEST)];
  assert.equal(headingForLeg(legs, 1, false, fallback), fallback);
  assert.equal(headingForLeg(legs, 1, true, fallback), 270);
  // 普通段永远朝本段
  assert.equal(headingForLeg(legs, 2, false, fallback), 270);
});

test("缺失航段或退化输入也不返回 null/NaN", () => {
  assert.equal(headingForLeg([], 0, false, 7), 7);
  assert.equal(headingForLeg([leg("cruise", EAST)], 3, false, 7), 7);
  const zero = { from: { x: 1, y: 1 }, to: { x: 1, y: 1 } };
  const result = headingForLeg([leg("cruise", zero)], 0, false, 7);
  assert.ok(Number.isFinite(result), `退化航段返回了 ${result}`);
});
