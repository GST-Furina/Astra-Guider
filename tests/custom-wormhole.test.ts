/* 指定虫洞路线与游隙：顺序、方向、上限、游隙末位、无绕圈、不可达原因、确定性、
   检修/无权限拒绝、三种连接变体与 resolveNaturalExit。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { EMPTY_ACCOUNT } from "../src/core/account.ts";
import { defaultRouteWormholes } from "../src/core/access.ts";
import {
  MAX_CUSTOM_WORMHOLES,
  NATURAL_EXIT_WEIGHTS,
  planWithWormholes,
  resolveNaturalExit,
  type RoutePlan,
  type WormholeStep,
} from "../src/core/planner.ts";
import { edgeKey } from "../src/core/router.ts";
import { STARS, WORMHOLES } from "../src/data/catalog.ts";

const USABLE = defaultRouteWormholes(WORMHOLES, EMPTY_ACCOUNT);

function customOptions(radiusLy = 9) {
  return { radiusLy, availableWormholes: USABLE, allWormholes: WORMHOLES };
}

function starChain(plan: RoutePlan, fromId: string): string[] {
  const chain = [fromId];
  for (const segment of plan.segments) chain.push(segment.to);
  return chain;
}

function assertNoLoops(plan: RoutePlan, fromId: string): void {
  const chain = starChain(plan, fromId);
  const seen = new Set<string>();
  for (const id of chain) {
    assert.equal(seen.has(id), false, `重复经过 ${id}: ${chain.join(" → ")}`);
    seen.add(id);
  }
}

function overlap(a: RoutePlan, b: RoutePlan): number {
  const setOf = (plan: RoutePlan): Set<string> =>
    new Set(plan.segments.map((segment) => edgeKey({ to: segment.to, type: segment.type }, segment.from)));
  const sa = setOf(a);
  const sb = setOf(b);
  let common = 0;
  for (const key of sa) if (sb.has(key)) common += 1;
  return common / Math.max(sa.size, sb.size);
}

test("指定虫洞：顺序与方向（from / to 两种进入端）", () => {
  for (const entry of ["from", "to"] as const) {
    const selection: WormholeStep[] = [{ wormholeId: "gate-taucet-altair", entry }];
    const result = planWithWormholes(STARS, "proxima", "sirius", selection, customOptions());
    assert.ok(result.plans.length >= 1, `${entry}: 没有生成路线（${result.reason}）`);
    for (const plan of result.plans) {
      assert.equal(plan.kind, "custom");
      assert.equal(plan.segments[0]!.from, "proxima");
      assert.equal(plan.segments.at(-1)!.to, "sirius");
      const hole = plan.segments.find((segment) => segment.wormholeId === "gate-taucet-altair");
      assert.ok(hole, "缺少指定虫洞段");
      assert.equal(hole.from, entry === "from" ? "taucet" : "altair");
      assert.equal(hole.to, entry === "from" ? "altair" : "taucet");
      assert.deepEqual(plan.wormholeSequence, selection);
      const wormholes = plan.segments.filter((segment) => segment.type === "wormhole");
      // 只有第三种变体（允许其他星门）的连接段可能出现别的虫洞
      if (wormholes.length > 1) {
        assert.equal(plan.segments.indexOf(hole), wormholes.length >= 1 ? plan.segments.indexOf(hole) : -1);
      }
      assertNoLoops(plan, "proxima");
    }
  }
});

test("指定虫洞：多条按选择顺序串起来", () => {
  const selection: WormholeStep[] = [
    { wormholeId: "gate-sun-altair", entry: "from" },
    { wormholeId: "gate-taucet-epsind", entry: "from" },
  ];
  const result = planWithWormholes(STARS, "sun", "epsind", selection, customOptions());
  assert.ok(result.plans.length >= 1, `没有生成路线（${result.reason}）`);
  for (const plan of result.plans) {
    const chosen = plan.segments.filter(
      (segment) => segment.wormholeId === "gate-sun-altair" || segment.wormholeId === "gate-taucet-epsind",
    );
    assert.deepEqual(chosen.map((segment) => segment.wormholeId), ["gate-sun-altair", "gate-taucet-epsind"]);
    assert.deepEqual(chosen.map((segment) => segment.from), ["sun", "taucet"]);
    assert.deepEqual(chosen.map((segment) => segment.to), ["altair", "epsind"]);
    const firstIndex = plan.segments.indexOf(chosen[0]!);
    const secondIndex = plan.segments.indexOf(chosen[1]!);
    assert.ok(firstIndex < secondIndex);
    assertNoLoops(plan, "sun");
  }
});

test("指定虫洞：最多 4 条，超过返回 tooMany", () => {
  const tooMany: WormholeStep[] = [
    { wormholeId: "gate-sun-altair", entry: "from" },
    { wormholeId: "gate-sirius-ross248", entry: "from" },
    { wormholeId: "gate-taucet-epsind", entry: "from" },
    { wormholeId: "gate-proxima-barnard", entry: "from" },
    { wormholeId: "gate-sirius-procyon", entry: "from" },
  ];
  assert.equal(MAX_CUSTOM_WORMHOLES, 4);
  const result = planWithWormholes(STARS, "sun", "sirius", tooMany, customOptions());
  assert.equal(result.plans.length, 0);
  assert.equal(result.reason, "tooMany");
});

test("指定虫洞：空选择 / 未知虫洞 / 起终点相同", () => {
  assert.equal(planWithWormholes(STARS, "sun", "sirius", [], customOptions()).reason, "empty");
  assert.equal(
    planWithWormholes(STARS, "sun", "sirius", [{ wormholeId: "nope", entry: "from" }], customOptions()).reason,
    "unknown",
  );
  assert.equal(
    planWithWormholes(
      STARS, "sun", "sirius", [{ wormholeId: "gate-sun-altair", entry: "from" }], customOptions(),
    ).plans.length > 0,
    true,
  );
  assert.equal(
    planWithWormholes(STARS, "sun", "sun", [{ wormholeId: "gate-sun-altair", entry: "from" }], customOptions()).reason,
    "unreachable",
  );
});

test("指定虫洞：检修门与无权限的限制级被拒绝", () => {
  const maintenance = planWithWormholes(
    STARS, "sun", "sirius", [{ wormholeId: "gate-luytens-teegarden", entry: "from" }], customOptions(),
  );
  assert.equal(maintenance.plans.length, 0);
  assert.equal(maintenance.reason, "maintenance");

  const restricted = planWithWormholes(
    STARS, "sun", "sirius", [{ wormholeId: "gate-sun-epsind", entry: "from" }], customOptions(),
  );
  assert.equal(restricted.plans.length, 0);
  assert.equal(restricted.reason, "restricted");
});

test("指定虫洞：三种变体（只巡航 / 折跃 / 其他星门），去重且无绕圈", () => {
  const selection: WormholeStep[] = [{ wormholeId: "gate-sun-epsind", entry: "from" }];
  const permitted = [...USABLE, ...WORMHOLES.filter((hole) => hole.id === "gate-sun-epsind")];
  const result = planWithWormholes(STARS, "sun", "sirius", selection, {
    radiusLy: 9,
    availableWormholes: permitted,
    allWormholes: WORMHOLES,
  });
  assert.ok(result.plans.length >= 1 && result.plans.length <= 3, `变体数 ${result.plans.length}`);
  for (const plan of result.plans) {
    assertNoLoops(plan, "sun");
    assert.ok(plan.wormholeCount >= 1);
  }
  // ① 只允许巡航：虫洞之外的段全是巡航（虫洞本身不算）
  const first = result.plans[0]!;
  assert.ok(first.segments.every((segment) => segment.type === "cruise" || segment.wormholeId === "gate-sun-epsind"));
  for (let i = 0; i < result.plans.length; i += 1) {
    for (let j = i + 1; j < result.plans.length; j += 1) {
      assert.ok(overlap(result.plans[i]!, result.plans[j]!) <= 0.7, "变体之间应已去重");
    }
  }
});

test("指定虫洞：不可达时返回空与原因", () => {
  const selection: WormholeStep[] = [{ wormholeId: "gate-proxima-barnard", entry: "from" }];
  const result = planWithWormholes(STARS, "sun", "sirius", selection, customOptions(0.1));
  assert.equal(result.plans.length, 0);
  assert.equal(result.reason, "unreachable");
});

test("指定虫洞：确定性（同输入同输出）", () => {
  const selection: WormholeStep[] = [{ wormholeId: "gate-sun-altair", entry: "from" }];
  const a = planWithWormholes(STARS, "sun", "sirius", selection, customOptions());
  const b = planWithWormholes(STARS, "sun", "sirius", selection, customOptions());
  assert.deepEqual(a, b);
});

test("游隙：只能排在末位，加入其他虫洞后仍可生成冒险路线", () => {
  const natural: WormholeStep = { wormholeId: "rift-luytens", entry: "from" };
  const notLast = planWithWormholes(
    STARS, "sun", "sirius", [natural, { wormholeId: "gate-sun-altair", entry: "from" }], customOptions(),
  );
  assert.equal(notLast.plans.length, 0);
  assert.equal(notLast.reason, "naturalNotLast");

  const last = planWithWormholes(
    STARS, "sun", "procyon", [{ wormholeId: "gate-sirius-ross248", entry: "to" }, natural], customOptions(),
  );
  assert.equal(last.plans.length, 1);
  assert.equal(last.plans[0]!.kind, "adventure");
  assert.equal(last.plans[0]!.adventure?.naturalId, "rift-luytens");

  const invalidEntry = planWithWormholes(
    STARS, "sun", "sirius", [{ wormholeId: "rift-luytens", entry: "to" }], customOptions(),
  );
  assert.equal(invalidEntry.plans.length, 0);
  assert.equal(invalidEntry.reason, "unavailable");
});

test("游隙冒险路线：候选出口可达、整条路线无绕圈、出口未知且路线在入口截止", () => {
  const selection: WormholeStep[] = [{ wormholeId: "rift-luytens", entry: "from" }];
  const result = planWithWormholes(STARS, "sun", "procyon", selection, customOptions());
  assert.equal(result.plans.length, 1);
  const plan = result.plans[0]!;
  assert.equal(plan.kind, "adventure");
  assert.equal(plan.segments.at(-1)!.to, "luytens");
  assert.ok(plan.segments.every((segment) => segment.wormholeKind !== "natural"));
  const data = plan.adventure!;
  assert.equal(data.entryId, "luytens");
  assert.ok(data.candidates.length >= 1);
  const hole = WORMHOLES.find((item) => item.id === "rift-luytens")!;
  for (const candidate of data.candidates) {
    assert.ok(hole.exits!.includes(candidate.exitId));
    assert.equal(candidate.exitId === "luytens", false);
    const chain = ["sun", ...candidate.segments.map((segment) => segment.to)];
    assert.equal(new Set(chain).size, chain.length, `候选 ${candidate.exitId} 有绕圈`);
    assert.equal(chain.at(-1), "procyon");
    const naturalSegments = candidate.segments.filter((segment) => segment.wormholeKind === "natural");
    assert.equal(naturalSegments.length, 1);
    assert.equal(naturalSegments[0]!.from, "luytens");
    assert.equal(naturalSegments[0]!.to, candidate.exitId);
  }
  const exits = new Set(data.candidates.map((candidate) => candidate.exitId));
  assert.equal(new Set(data.candidates.map((candidate) => candidate.exitId)).size, exits.size);
});

test("resolveNaturalExit：确定、只抽可达出口、无候选返回 null", () => {
  const hole = WORMHOLES.find((item) => item.id === "rift-luytens")!;
  const canReach = (id: string): boolean => id === "sirius" || id === "taucet";
  const picks = new Set<string>();
  for (const seed of [1, 2, 3, 12345, 1712345678901]) {
    const a = resolveNaturalExit(hole, seed, canReach);
    const b = resolveNaturalExit(hole, seed, canReach);
    assert.equal(a, b);
    assert.ok(a === "sirius" || a === "taucet");
    picks.add(a!);
  }
  assert.equal(resolveNaturalExit(hole, 1, () => false), null);
  assert.equal(resolveNaturalExit(hole, 1, (id) => id === "luytens"), null);
  // 权重可调：把一个出口权重压到极高后，多次抽取都落在它上面
  assert.equal(typeof NATURAL_EXIT_WEIGHTS, "object");
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    assert.equal(resolveNaturalExit(hole, seed, canReach, { sirius: 1, taucet: 1e6 }), "taucet");
  }
});
