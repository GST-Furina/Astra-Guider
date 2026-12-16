/* 游隙冒险的界面文案：揭晓前只展示前缀 + 出口未知，揭晓后按“前缀 + 抽中的出口及其后续路线”
   计算；覆盖候选数量为 1–5 的路线，并检查 HUD 的 1/?。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { EMPTY_ACCOUNT } from "../src/core/account.ts";
import { defaultRouteWormholes } from "../src/core/access.ts";
import { buildFlight } from "../src/core/flight.ts";
import { planWithWormholes, type RoutePlan } from "../src/core/planner.ts";
import type { Segment } from "../src/core/router.ts";
import { formatDistance } from "../src/core/units.ts";
import { STARS, WORMHOLES } from "../src/data/catalog.ts";
import {
  adventureDetailText,
  hudLegText,
  planStatsText,
  routeInfoText,
} from "../src/ui/route.ts";
import { getUnit } from "../src/ui/settings.ts";

const USABLE = defaultRouteWormholes(WORMHOLES, EMPTY_ACCOUNT);

const CASES: { naturalId: string; from: string; to: string; candidates: number }[] = [
  { naturalId: "rift-luytens", from: "sun", to: "wolf359", candidates: 1 },
  { naturalId: "rift-luytens", from: "sun", to: "uvcet", candidates: 2 },
  { naturalId: "rift-luytens", from: "alfcent", to: "lalande", candidates: 3 },
  { naturalId: "rift-luytens", from: "alfcent", to: "sun", candidates: 4 },
  { naturalId: "rift-luytens", from: "luytens", to: "sun", candidates: 5 },
];

function adventurePlan(naturalId: string, from: string, to: string): RoutePlan {
  const result = planWithWormholes(
    STARS,
    from,
    to,
    [{ wormholeId: naturalId, entry: "from" }],
    { radiusLy: 9, availableWormholes: USABLE, allWormholes: WORMHOLES },
  );
  const plan = result.plans[0];
  assert.ok(plan, `${from}→${to} 没有生成冒险方案`);
  assert.equal(plan.kind, "adventure");
  return plan;
}

function statsOf(segments: readonly Segment[]): {
  cruise: number;
  fold: number;
  folds: number;
  wormholes: number;
} {
  let cruise = 0;
  let fold = 0;
  let folds = 0;
  let wormholes = 0;
  for (const segment of segments) {
    if (segment.type === "cruise") cruise += segment.distanceLy;
    else if (segment.type === "fold") {
      fold += segment.distanceLy;
      folds += 1;
    } else if (segment.type === "wormhole") wormholes += 1;
  }
  return { cruise, fold, folds, wormholes };
}

function fmtDur(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total}s`;
  return `${Math.floor(total / 60)}m ${total % 60}s`;
}

test("游隙揭晓前：卡片、统计行、#info 只出现前缀数据与出口未知", () => {
  const seenCounts = new Set<number>();
  for (const item of CASES) {
    const plan = adventurePlan(item.naturalId, item.from, item.to);
    assert.ok(plan.adventure);
    assert.equal(plan.adventure.candidates.length, item.candidates);
    seenCounts.add(plan.adventure.candidates.length);

    const prefix = statsOf(plan.segments);
    const unit = getUnit();
    const text = planStatsText(plan);
    assert.ok(text.includes(formatDistance(prefix.cruise, unit)), text);
    assert.ok(text.includes(formatDistance(prefix.fold, unit)), text);
    assert.ok(text.includes(String(prefix.wormholes)), text);

    // 候选全程里独有的数字（与前缀的巡航/折跃/总距离都不同）不能出现在卡片统计行里
    const prefixNumbers = new Set([
      formatDistance(prefix.cruise, unit),
      formatDistance(prefix.fold, unit),
      formatDistance(prefix.cruise + prefix.fold, unit),
    ]);
    for (const candidate of plan.adventure.candidates) {
      const stats = statsOf(candidate.segments);
      const candidateTotal = formatDistance(stats.cruise + stats.fold, unit);
      const candidateCruise = formatDistance(stats.cruise, unit);
      const candidateFold = formatDistance(stats.fold, unit);
      for (const value of [candidateTotal, candidateCruise, candidateFold]) {
        if (prefixNumbers.has(value)) continue;
        assert.equal(text.includes(value), false, `候选 ${candidate.exitId} 的独有数字 ${value} 泄露到卡片: ${text}`);
      }
    }

    const detail = adventureDetailText(plan, null);
    assert.equal(detail.length, 2);
    assert.match(detail[0]!, /(未知|unknown)/);
    assert.ok(detail[0]!.includes(String(plan.adventure.candidates.length)), detail[0]);
    const durations = plan.adventure.candidates.map((c) => buildFlight(c.segments, 1).duration);
    const min = Math.min(...durations);
    const max = Math.max(...durations);
    assert.ok(detail[1]!.includes(fmtDur(min)), detail[1]);
    assert.ok(detail[1]!.includes(fmtDur(max)), detail[1]);
    assert.ok(detail[1]!.includes("–") || detail[1]!.includes("-"), detail[1]);

    const info = routeInfoText(7, plan.segments, true);
    assert.ok(info.includes(formatDistance(prefix.cruise + prefix.fold, unit)), info);
    assert.match(info, /(未知|unknown)/);
    for (const candidate of plan.adventure.candidates) {
      const stats = statsOf(candidate.segments);
      const candidateTotal = formatDistance(stats.cruise + stats.fold, unit);
      if (prefixNumbers.has(candidateTotal)) continue;
      assert.equal(info.includes(candidateTotal), false, `候选 ${candidate.exitId} 的总距离泄露到 #info: ${info}`);
    }
  }
  assert.deepEqual([...seenCounts].sort(), [1, 2, 3, 4, 5]);
});

test("游隙揭晓后：卡片、统计行、#info 都按前缀 + 抽中出口的完整路线计算", () => {
  for (const item of CASES) {
    const plan = adventurePlan(item.naturalId, item.from, item.to);
    const adv = plan.adventure!;
    for (const candidate of adv.candidates) {
      const segments = candidate.segments;
      const stats = statsOf(segments);
      const unit = getUnit();
      const text = planStatsText(plan, segments);
      assert.ok(text.includes(formatDistance(stats.cruise, unit)), text);
      assert.ok(text.includes(formatDistance(stats.fold, unit)), text);
      assert.ok(text.includes(`（${stats.folds} 次）`) || text.includes(`(${stats.folds})`), text);
      if (stats.wormholes > 0) assert.ok(text.includes(`虫洞 ${stats.wormholes} 次`) || text.includes(`wormholes ${stats.wormholes}`), text);

      const info = routeInfoText(7, segments, false);
      assert.ok(info.includes(formatDistance(stats.cruise + stats.fold, unit)), info);
      assert.ok(info.includes(String(segments.length)), info);
      assert.equal(/(未知|unknown)/.test(info), false, info);

      const reveal = { exitId: candidate.exitId, segments };
      const detail = adventureDetailText(plan, reveal);
      assert.equal(detail.length, 2);
      assert.ok(detail[1]!.includes(fmtDur(buildFlight(segments, 1).duration)), detail[1]);
      assert.equal(/(未知|unknown)/.test(detail[0]!), false, detail[0]);
    }
  }
});

test("HUD 段数：游隙未揭晓显示 1/?，揭晓后显示真实 n/N（中英文一致）", () => {
  assert.equal(hudLegText(0, 2, true), "1/?");
  assert.equal(hudLegText(0, 3, true, " · 折跃（舰载）"), "1/? · 折跃（舰载）");
  assert.equal(hudLegText(0, 2, false), "1/2");
  assert.equal(hudLegText(1, 4, false), "2/4");
});
