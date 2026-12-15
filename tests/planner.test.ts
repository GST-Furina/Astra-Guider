/* 多航线规划：方案顺序、标签与实际结果、去重、绕圈、折跃冷却、可用星门列表、已避开提示与确定性。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Star } from "../src/core/coords.ts";
import { PLAN_OVERLAP_LIMIT, planRoutes, type RoutePlan } from "../src/core/planner.ts";
import { FOLD_MAX_LY, edgeKey } from "../src/core/router.ts";
import { EMPTY_ACCOUNT } from "../src/core/account.ts";
import { defaultRouteWormholes } from "../src/core/access.ts";
import { STARS, WORMHOLES } from "../src/data/catalog.ts";
import { SYSTEMS } from "../src/data/systems.ts";

const SUPPLY = new Set(SYSTEMS.filter((s) => s.kind === "supply" || s.kind === "station").map((s) => s.starId));
const PLANETS = new Set(SYSTEMS.filter((s) => s.kind === "planet").map((s) => s.starId));

function at(id: string, d: number): Star {
  return { id, nameZh: id, nameEn: id, raDeg: 0, decDeg: 0, distanceLy: d, source: "test" };
}

/** 默认方案可用虫洞 = access.ts 过滤后的 stable（restricted 无权限） */
const USABLE = defaultRouteWormholes(WORMHOLES, EMPTY_ACCOUNT);

function options(radiusLy: number, wormholes = true) {
  return { radiusLy, wormholes: wormholes ? USABLE : null, supplyStars: SUPPLY, planetStars: PLANETS };
}

function signatures(plans: RoutePlan[]): Set<string>[] {
  return plans.map((plan) => new Set(
    plan.segments.map((segment) => edgeKey({ to: segment.to, type: segment.type }, segment.from)),
  ));
}

function overlap(a: Set<string>, b: Set<string>): number {
  let common = 0;
  for (const key of a) if (b.has(key)) common += 1;
  return common / Math.max(a.size, b.size);
}

test("方案条数：太阳→天狼星（半径 9、有星门）至少有 3 条，且不超过 7 条", () => {
  const plans = planRoutes(STARS, "sun", "sirius", options(9));

  assert.ok(plans.length >= 3, `只找到 ${plans.length} 条`);
  assert.ok(plans.length <= 7);
  assert.equal(plans[0].kind, "recommended");
  assert.equal(plans[0].segments[0].from, "sun");
  assert.equal(plans.at(-1)?.segments.at(-1)?.to, "sirius");
});

test("标签与结果相符：巡航最短全是巡航，虫洞/折跃方案真的用了对应方式", () => {
  const plans = planRoutes(STARS, "sun", "sirius", options(9));
  const byKind = new Map(plans.map((plan) => [plan.kind, plan]));

  const cruise = byKind.get("cruise-shortest");
  if (cruise) assert.ok(cruise.segments.every((segment) => segment.type === "cruise"));

  const wormhole = byKind.get("wormhole");
  if (wormhole) assert.ok(wormhole.wormholeCount > 0);

  const fold = byKind.get("fold");
  if (fold) assert.ok(fold.foldCount > 0);

  const supply = byKind.get("supply");
  if (supply) assert.ok(supply.via.some((id) => SUPPLY.has(id)));

  const sight = byKind.get("sightseeing");
  if (sight) assert.ok(sight.via.some((id) => PLANETS.has(id)));
});

test("推荐只有一张；补足的方案标为备选（alternative）", () => {
  const plans = planRoutes(STARS, "barnard", "sirius", options(9, false));
  assert.equal(plans.filter((plan) => plan.kind === "recommended").length, 1);
  for (const plan of plans.slice(1)) assert.notEqual(plan.kind, "recommended");
  assert.ok(plans.some((plan) => plan.kind === "alternative"), "没有生成备选方案");
});

test("去重：任意两条方案的边重合不超过 70%", () => {
  for (const [from, to] of [["sun", "sirius"], ["sun", "procyon"], ["altair", "barnard"], ["sun", "altair"]] as const) {
    const plans = planRoutes(STARS, from, to, options(9));
    const sets = signatures(plans);

    for (let i = 0; i < sets.length; i++) {
      for (let j = i + 1; j < sets.length; j++) {
        assert.ok(overlap(sets[i], sets[j]) <= PLAN_OVERLAP_LIMIT, `${from}→${to} 方案 ${i}/${j} 太像`);
      }
    }
  }
});

test("不绕圈：全部 650 个起终点、有/无星门，节点序列都不重复（终点不例外）", () => {
  for (const wormholes of [false, true]) {
    for (const from of STARS) {
      for (const to of STARS) {
        if (from.id === to.id) continue;
        const plans = planRoutes(STARS, from.id, to.id, options(9, wormholes));
        assert.ok(
          plans.filter((plan) => plan.kind === "recommended").length <= 1,
          `${from.id}→${to.id} 出现多张推荐`,
        );
        for (const plan of plans) {
          const nodes = [from.id, ...plan.segments.map((segment) => segment.to)];
          assert.equal(
            new Set(nodes).size,
            nodes.length,
            `${from.id}→${to.id}（星门${wormholes ? "有" : "无"}）绕圈：${nodes.join(">")}`,
          );
          assert.equal(nodes[0], from.id);
          assert.equal(nodes.at(-1), to.id);
        }
      }
    }
  }
});

test("全部方案都守住单段半径与折跃上限，且没有连续折跃", () => {
  const planOptions = options(9);
  for (let i = 0; i < STARS.length; i++) {
    for (let j = 0; j < STARS.length; j++) {
      if (i === j) continue;
      for (const plan of planRoutes(STARS, STARS[i].id, STARS[j].id, planOptions)) {
        let lastFold = false;
        for (const segment of plan.segments) {
          if (segment.type === "cruise") assert.ok(segment.distanceLy <= 9 + 1e-9);
          if (segment.type === "fold") {
            assert.ok(segment.distanceLy <= FOLD_MAX_LY + 1e-9);
            assert.equal(lastFold, false, "连续两段折跃");
          }
          lastFold = segment.type === "fold";
        }
      }
    }
  }
});

test("回归：太阳→天狼星、不传可用虫洞，方案非空且都没有虫洞段", () => {
  const plans = planRoutes(STARS, "sun", "sirius", options(9, false));
  assert.ok(plans.length > 0);
  assert.ok(plans.every((plan) => plan.wormholeCount === 0));
});

test("已避开不可用虫洞：起终点间有更便宜的被排除虫洞时计数", () => {
  const excluded = WORMHOLES.filter((hole) => hole.kind === "restricted");
  const plans = planRoutes(STARS, "sun", "epsind", {
    ...options(9),
    excludedWormholes: excluded,
  });
  assert.ok(plans.length > 0);
  for (const plan of plans) {
    assert.ok(plan.totalCost > 0.12, "不经过限制级虫洞的方案成本应高于虫洞成本");
    assert.ok(plan.avoidedWormholes >= 1, `${plan.kind} 没有标出已避开`);
  }

  // 限制级虫洞可用时不进 excluded，也不应算作「已避开」
  const allowed = planRoutes(STARS, "sun", "epsind", options(9));
  for (const plan of allowed) {
    if (plan.kind === "wormhole") continue;
    assert.equal(plan.avoidedWormholes, 0);
  }
});

test("检修门不在可用列表：默认方案不用它", () => {
  const usable = defaultRouteWormholes(WORMHOLES, EMPTY_ACCOUNT);
  assert.equal(usable.some((hole) => hole.kind === "maintenance"), false);
  const plans = planRoutes(STARS, "luytens", "teegarden", options(9));
  for (const plan of plans) {
    for (const segment of plan.segments) {
      if (segment.type === "wormhole") {
        assert.ok(
          usable.some(
            (hole) =>
              (hole.from === segment.from && hole.to === segment.to) ||
              (hole.from === segment.to && hole.to === segment.from),
          ),
          "默认方案用了不在可用列表里的虫洞",
        );
      }
    }
  }
});

test("起终点相同或未知：返回空数组", () => {
  assert.deepEqual(planRoutes(STARS, "sun", "sun", options(9)), []);
  assert.deepEqual(planRoutes(STARS, "sun", "nope", options(9)), []);
});

test("不可达：三颗相距 100 光年的星、半径 1、无虫洞，返回 0 条", () => {
  const far = [at("a", 0), at("b", 100), at("c", 200)];
  assert.deepEqual(planRoutes(far, "a", "c", { radiusLy: 1 }), []);
});

test("确定性：同样输入两次，方案顺序与边完全一致", () => {
  const first = planRoutes(STARS, "sun", "altair", options(9));
  const second = planRoutes(STARS, "sun", "altair", options(9));

  assert.deepEqual(
    first.map((plan) => [plan.kind, plan.segments.map((s) => `${s.from}>${s.to}:${s.type}`)]),
    second.map((plan) => [plan.kind, plan.segments.map((s) => `${s.from}>${s.to}:${s.type}`)]),
  );
});

test("假星表：半径 1 时靠折跃跨越 4 光年，且折跃距离不超过 5", () => {
  const stars = [at("a", 0), at("b", 4), at("c", 8)];
  const plans = planRoutes(stars, "a", "b", { radiusLy: 1 });
  const plan = plans[0];

  assert.ok(plan);
  assert.equal(plan.segments[0].type, "fold");
  assert.ok(plan.segments[0].distanceLy <= FOLD_MAX_LY);

  // a→c 需要两次折跃，没有巡航段可冷却 → 没有方案
  assert.deepEqual(planRoutes(stars, "a", "c", { radiusLy: 1 }), []);
});
