/* 航段朝向（8C1 二次修复）：
   首段是折跃/虫洞时，出发预览帧与首帧必须直接用首段自身的朝向，
   不能因为没有「上一航段」而停在默认 0°；任何阶段都不返回 null。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { buildHeadingLegs, facingLeg, headingOf, headingForLeg, type HeadingLeg } from "../src/core/heading.ts";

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

/** 星表的三颗星：a 在东、b 在南、c 在西（世界坐标 y 向上）。 */
const POINTS: Record<string, { x: number; y: number }> = {
  a: { x: 1, y: 0 },
  b: { x: 0, y: -1 },
  c: { x: -1, y: 0 },
};
const pointOf = (id: string): { x: number; y: number } | null => POINTS[id] ?? null;

test("buildHeadingLegs：找不到的星保留占位项，下标不错位", () => {
  const legs = buildHeadingLegs(
    [
      { type: "cruise", from: "a", to: "b" },
      { type: "cruise", from: "b", to: "ghost" },
      { type: "cruise", from: "ghost", to: "c" },
    ],
    pointOf,
  );

  assert.equal(legs.length, 3, "航段数必须与方案一致");
  assert.deepEqual(legs.map((entry) => entry.from), [POINTS.a, null, null]);
});

test("未知星 id：后续航段朝向不取错，占位段回落到上一帧朝向", () => {
  const legs = buildHeadingLegs(
    [
      { type: "cruise", from: "a", to: "b" },        // 东 → 南：东南 225°
      { type: "cruise", from: "b", to: "ghost" },    // 未知
      { type: "cruise", from: "ghost", to: "c" },    // 未知
      { type: "cruise", from: "c", to: "a" },        // 西 → 东
    ],
    pointOf,
  );

  const fallback = 135;
  assert.equal(headingForLeg(legs, 0, false, fallback), 225, "首段是东南");
  assert.equal(headingForLeg(legs, 1, false, fallback), fallback, "未知段不能借到别的段");
  assert.equal(headingForLeg(legs, 2, false, fallback), fallback);
  // 关键：第 3 段是 c→a（东），若数组被压缩，这里会拿到 ghost 段或越界
  assert.equal(headingForLeg(legs, 3, false, fallback), 90);

  // 折跃 atTo 之后要转向下一段；下一段是占位项时回落，不能给出别的方向
  const foldFirst = buildHeadingLegs(
    [
      { type: "fold", from: "a", to: "b" },
      { type: "cruise", from: "b", to: "ghost" },
      { type: "cruise", from: "c", to: "a" },
    ],
    pointOf,
  );
  assert.equal(headingForLeg(foldFirst, 0, true, fallback), fallback);
});

test("buildHeadingLegs：起终点都在星表里时与直接投影一致", () => {
  const legs = buildHeadingLegs([{ type: "cruise", from: "a", to: "c" }], pointOf);
  assert.equal(legs.length, 1);
  assert.equal(headingForLeg(legs, 0, false, 0), 270);
});

test("转场时以当前投影重算进入方向，出站后朝向下一段，重合点沿用旧朝向",()=>{
  const legs=[leg("cruise",WEST),leg("wormhole",NORTH),leg("cruise",SOUTH)];
  assert.equal(headingOf(legs[facingLeg(legs,1,false)],34),270);
  assert.equal(headingOf(legs[facingLeg(legs,1,true)],34),180);
  assert.equal(headingOf(leg("cruise",{from:EAST.from,to:EAST.from}),34),34);
});
