/* 坐标换算的实数据校验：距离取自真实的 SIMBAD 数据，容差 0.1 光年。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { distanceLy, projectTopDown, toCartesian } from "../src/core/coords.ts";
import { STARS } from "../src/data/catalog.ts";

const byId = new Map(STARS.map((star) => [star.id, star]));

function star(id: string) {
  const found = byId.get(id);
  assert.ok(found, `星表里缺少 ${id}`);
  return found;
}

test("太阳在坐标原点", () => {
  const sun = toCartesian(star("sun"));

  assert.equal(sun.x, 0);
  assert.equal(sun.y, 0);
  assert.equal(sun.z, 0);
});

test("太阳到天狼星约 8.6 光年", () => {
  const d = distanceLy(star("sun"), star("sirius"));

  assert.ok(Math.abs(d - 8.6) <= 0.1, `实际 ${d.toFixed(3)} ly`);
});

test("天狼星到南河三约 5.2 光年", () => {
  const d = distanceLy(star("sirius"), star("procyon"));

  assert.ok(Math.abs(d - 5.2) <= 0.1, `实际 ${d.toFixed(3)} ly`);
});

test("距离与方向无关", () => {
  const a = distanceLy(star("sun"), star("kapteyn"));
  const b = distanceLy(star("kapteyn"), star("sun"));

  assert.equal(a, b);
});

test("星表里都 20 光年内，且必含指定的五颗", () => {
  for (const id of ["alfcent", "proxima", "barnard", "sirius", "procyon"]) {
    star(id);
  }

  for (const item of STARS) {
    assert.ok(item.distanceLy >= 0 && item.distanceLy < 20, `${item.id} 距离异常`);
    assert.ok(item.raDeg >= 0 && item.raDeg < 360, `${item.id} 赤经异常`);
    assert.ok(item.decDeg >= -90 && item.decDeg <= 90, `${item.id} 赤纬异常`);
    assert.ok(item.source.length > 0, `${item.id} 缺来源`);
  }
});

test("俯视投影等于直角坐标的 x/y", () => {
  const sirius = star("sirius");
  const v = toCartesian(sirius);
  const p = projectTopDown(sirius);

  assert.equal(p.x, v.x);
  assert.equal(p.y, v.y);
});
