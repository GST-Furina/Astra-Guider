/* 寻路的单测：多跳、不可达、虫洞开关、起终点相同都用小型假数据（沿 +x 轴排布，
   星间距离正好等于差值），另附两条真实星表的冒烟用例。
   边界与并列：距离恰好等于半径、等代价路径的取舍、起点未知、虫洞代价为 0、跃迁+虫洞混合。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Star } from "../src/core/coords.ts";
import { FOLD_MAX_LY, findRoute } from "../src/core/router.ts";
import { STARS } from "../src/data/catalog.ts";

/** 造一颗在赤道 +x 方向上、距离太阳 d 光年的星。 */
function at(id: string, d: number): Star {
  return { id, nameZh: id, nameEn: id, raDeg: 0, decDeg: 0, distanceLy: d, source: "test" };
}

/** 在赤道面上按极坐标造星：x = r·cos(ra)，y = r·sin(ra)，用来摆出等距的菱形。 */
function atPolar(id: string, r: number, raDeg: number): Star {
  return { id, nameZh: id, nameEn: id, raDeg, decDeg: 0, distanceLy: r, source: "test" };
}

/** 浮点比较：坐标换算是三角函数，不能用 === 断言。 */
function near(actual: number, expected: number, tolerance = 1e-9): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `期望 ${expected}，实际 ${actual}`);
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
  assert.equal(route.segments.every((s) => s.type === "cruise"), true);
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

test("半径边界：距离恰好等于半径可达，略小于半径仍可达，超出则断开", () => {
  // s2–s3 正好 2.5 光年
  const exact = findRoute(FAKE, "s2", "s3", { radiusLy: 2.5 });
  assert.ok(exact);
  assert.equal(exact.segments.length, 1);
  near(exact.segments[0].distanceLy, 2.5);
  assert.equal(exact.segments[0].type, "cruise");

  // 半径比 2.5 差一点点，巡航边不存在了；但折跃上限是 5 光年，仍可折跃过去
  const folded = findRoute(FAKE, "s2", "s3", { radiusLy: 2.499 });
  assert.ok(folded);
  assert.equal(folded.segments[0].type, "fold");

  // 12 光年的直达边同样在「恰好」时可用
  const direct = findRoute(FAKE, "s0", "s3", { radiusLy: 12 });
  assert.ok(direct);
  assert.equal(direct.segments.length, 1);
  near(direct.totalDistanceLy, 12);
});

test("等代价路径：两条同样长，按星表顺序取先出现的中间点，结果可复现", () => {
  // a 在原点，b=(5,0)、c=(0,5)，d=(5,5)：a→b→d 与 a→c→d 都是 10 光年，
  // 而 a→d 是 7.07 光年（半径 5.1 时不允许直达）。
  const diamond: Star[] = [atPolar("a", 0, 0), atPolar("b", 5, 0), atPolar("c", 5, 90), atPolar("d", 5 * Math.SQRT2, 45)];

  const route = findRoute(diamond, "a", "d", { radiusLy: 5.1 });
  assert.ok(route);
  assert.deepEqual(
    route.segments.map((segment) => `${segment.from}>${segment.to}`),
    ["a>b", "b>d"],
  );
  near(route.totalCost, 10);

  // 再多跑几次：同样的输入必须给同样的路径，不能靠遍历顺序碰运气
  for (let i = 0; i < 3; i += 1) {
    const again = findRoute(diamond, "a", "d", { radiusLy: 5.1 });
    assert.ok(again);
    assert.deepEqual(
      again.segments.map((segment) => `${segment.from}>${segment.to}`),
      ["a>b", "b>d"],
    );
  }

  // 中间点换序后，选择也跟着换 —— 说明取舍确实来自星表顺序，而不是硬编码
  const flipped = [diamond[0], diamond[2], diamond[1], diamond[3]];
  const other = findRoute(flipped, "a", "d", { radiusLy: 5.1 });
  assert.ok(other);
  assert.deepEqual(
    other.segments.map((segment) => `${segment.from}>${segment.to}`),
    ["a>c", "c>d"],
  );
});

test("起点不在星表里：返回 null（与终点未知一致）", () => {
  assert.equal(findRoute(FAKE, "nope", "s2", { radiusLy: 6 }), null);
  assert.equal(findRoute(FAKE, "nope", "also-nope", { radiusLy: 6 }), null);
});

test("虫洞代价为 0：不需要额外代价，仍然算一条可用航段", () => {
  const route = findRoute(FAKE, "s0", "s3", { radiusLy: 4, wormholes: [{ from: "s0", to: "s3", cost: 0 }] });

  assert.ok(route);
  assert.equal(route.segments.length, 1);
  assert.equal(route.segments[0].type, "wormhole");
  assert.equal(route.segments[0].cost, 0);
  assert.equal(route.segments[0].distanceLy, 0);
  near(route.segments[0].spanLy, 12, 1e-9);
  assert.equal(route.totalCost, 0);
  assert.equal(route.totalDistanceLy, 0);
});

test("跃迁 + 虫洞混合：总距离只算跃迁，总代价含虫洞", () => {
  // s4 在 40 光年外，只有 s1↔s4 这条虫洞能到
  const stars: Star[] = [...FAKE, at("s4", 40)];
  const wormholes = [{ from: "s1", to: "s4", cost: 0.1 }];

  const route = findRoute(stars, "s0", "s4", { radiusLy: 6, wormholes });
  assert.ok(route);
  assert.deepEqual(
    route.segments.map((segment) => segment.type),
    ["cruise", "wormhole"],
  );

  const [jump, warp] = route.segments;
  near(jump.distanceLy, 5);
  near(jump.spanLy, 5);
  near(warp.distanceLy, 0);
  near(warp.spanLy, 35);

  // 总距离 = 5（只算跃迁）；总代价 = 5 + 0.1
  near(route.totalDistanceLy, 5);
  near(route.totalCost, 5.1, 1e-9);
});

test("折跃上限：5 光年可达，5.1 光年不可达", () => {
  const edge = [at("a", 0), at("b", FOLD_MAX_LY)];
  const tooFar = [at("a", 0), at("b", FOLD_MAX_LY + 0.1)];

  const ok = findRoute(edge, "a", "b", { radiusLy: 1 });
  assert.ok(ok);
  assert.equal(ok.segments[0].type, "fold");

  assert.equal(findRoute(tooFar, "a", "b", { radiusLy: 1 }), null);
});

test("折跃不能连续两段：0→4→8 需要两次折跃，半径 1 时无路", () => {
  const chain = [at("a", 0), at("b", 4), at("c", 8)];

  assert.equal(findRoute(chain, "a", "c", { radiusLy: 1 }), null);

  // 加一段可巡航的中间点后，折跃—巡航—折跃是允许的
  const withPort = [at("a", 0), at("b", 4), at("m", 5), at("c", 8)];
  const route = findRoute(withPort, "a", "c", { radiusLy: 1 });
  assert.ok(route);
  assert.deepEqual(route.segments.map((segment) => segment.type), ["fold", "cruise", "fold"]);
});

test("默认权重：巡航够得着时不折跃", () => {
  const route = findRoute(FAKE, "s2", "s3", { radiusLy: 3 });
  assert.ok(route);
  assert.equal(route.segments.length, 1);
  assert.equal(route.segments[0].type, "cruise");
});

test("结果字段：巡航/折跃距离、次数分开统计", () => {
  // 0→4（折跃）、4→6（巡航 2）、6→10（折跃），半径 2，5 光年上限内
  const stars = [at("a", 0), at("b", 4), at("c", 6), at("d", 10)];
  const route = findRoute(stars, "a", "d", { radiusLy: 2 });
  assert.ok(route);
  assert.equal(route.foldCount, 2);
  assert.equal(route.wormholeCount, 0);
  near(route.foldDistanceLy, 8);
  near(route.cruiseDistanceLy, 2);
  near(route.totalDistanceLy, 10);
});
