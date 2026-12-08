/* 寻路的单测：多跳、不可达、虫洞开关、起终点相同都用小型假数据（沿 +x 轴排布，
   星间距离正好等于差值），另附两条真实星表的冒烟用例。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Star } from "../src/core/coords.ts";
import { findRoute } from "../src/core/router.ts";
import { STARS } from "../src/data/catalog.ts";

/** 造一颗在赤道 +x 方向上、距离太阳 d 光年的星。 */
function at(id: string, d: number): Star {
  return { id, nameZh: id, nameEn: id, raDeg: 0, decDeg: 0, distanceLy: d, source: "test" };
}

// 0 — 5 — 9.5 — 12（间距 5 / 4.5 / 2.5）
const FAKE: Star[] = [at("s0", 0), at("s1", 5), at("s2", 9.5), at("s3", 12)];
const WARP = [{ from: "s0", to: "s3", cost: 0.1 }];

test("多跳：半径 6 时 s0 到 s3 要经过 s1、s2", () => {
  const route = findRoute(FAKE, "s0", "s3", { radiusLy: 6 });

  assert.ok(route);
  assert.deepEqual(
    route.segments.map((s) => `${s.from}>${s.to}`),
    ["s0>s1", "s1>s2", "s2>s3"],
  );
  assert.equal(route.segments.every((s) => s.type === "jump"), true);
  assert.ok(Math.abs(route.totalDistanceLy - 12) < 1e-9);
});

test("直达优先：半径 13 时 s0 到 s3 只有一段", () => {
  const route = findRoute(FAKE, "s0", "s3", { radiusLy: 13 });

  assert.ok(route);
  assert.equal(route.segments.length, 1);
  assert.equal(route.segments[0].from, "s0");
  assert.equal(route.segments[0].to, "s3");
  assert.ok(Math.abs(route.totalCost - 12) < 1e-9);
});

test("不可达返回 null：半径 4 时任何一颗都够不着", () => {
  assert.equal(findRoute(FAKE, "s0", "s3", { radiusLy: 4 }), null);
});

test("虫洞开关：关闭时不可达，开启时一段直达", () => {
  const off = findRoute(FAKE, "s0", "s3", { radiusLy: 4, wormholes: null });
  const on = findRoute(FAKE, "s0", "s3", { radiusLy: 4, wormholes: WARP });

  assert.equal(off, null);
  assert.ok(on);
  assert.equal(on.segments.length, 1);
  assert.equal(on.segments[0].type, "wormhole");
  assert.equal(on.segments[0].distanceLy, 0);
  assert.ok(Math.abs(on.totalCost - 0.1) < 1e-9);
  assert.equal(on.totalDistanceLy, 0);
});

test("虫洞双向可用", () => {
  const route = findRoute(FAKE, "s3", "s0", { radiusLy: 4, wormholes: WARP });

  assert.ok(route);
  assert.deepEqual(route.segments.map((s) => `${s.from}>${s.to}`), ["s3>s0"]);
});

test("起终点相同：空航段、总距离 0", () => {
  const same = findRoute(FAKE, "s2", "s2", { radiusLy: 6 });

  assert.ok(same);
  assert.deepEqual(same.segments, []);
  assert.equal(same.totalDistanceLy, 0);
  assert.equal(same.totalCost, 0);
});

test("星表里没有的 id 返回 null", () => {
  assert.equal(findRoute(FAKE, "s0", "nope", { radiusLy: 6 }), null);
});

test("真实星表：半径 9 时太阳到南河三要中转（南河三 11.46 光年）", () => {
  const route = findRoute(STARS, "sun", "procyon", { radiusLy: 9 });

  assert.ok(route);
  assert.ok(route.segments.length >= 2);
  assert.equal(route.segments[0].from, "sun");
  assert.equal(route.segments.at(-1)?.to, "procyon");
});

test("真实星表：半径 9 时太阳到牛郎星不可达，开虫洞后一段直达", () => {
  const wormholes = [{ from: "sun", to: "altair", cost: 0.1 }];

  assert.equal(findRoute(STARS, "sun", "altair", { radiusLy: 9 }), null);

  const viaWormhole = findRoute(STARS, "sun", "altair", { radiusLy: 9, wormholes });
  assert.ok(viaWormhole);
  assert.equal(viaWormhole.segments.length, 1);
  assert.equal(viaWormhole.segments[0].type, "wormhole");
});
