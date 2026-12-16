/* 游隙冒险的界面文案：揭晓前只展示前缀 + 出口未知，揭晓后按“前缀 + 抽中的出口及其后续路线”
   计算；覆盖候选数量为 1–5 的路线，并检查 HUD 的 1/?。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { EMPTY_ACCOUNT } from "../src/core/account.ts";
import { defaultRouteWormholes } from "../src/core/access.ts";
import { projectTopDown } from "../src/core/coords.ts";
import { routeCamera } from "../src/ui/starmap.ts";
import { advance, initialState, frameOf, hudSpeedC, buildFlight } from "../src/core/flight.ts";
import { planWithWormholes, type RoutePlan } from "../src/core/planner.ts";
import type { Segment } from "../src/core/router.ts";
import { formatDistance } from "../src/core/units.ts";
import { STARS, WORMHOLES } from "../src/data/catalog.ts";
import {
  crossedRift, departureFlight, revealedState, remainingText,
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

const points = new Map(STARS.map(star => [star.id, projectTopDown(star)]));
const view = { w: 960, h: 640 };
function framePlans() {
  const gate = planWithWormholes(STARS, "sirius", "uvcet",
    ["gate-sirius-procyon", "rift-luytens"].map(wormholeId => ({ wormholeId, entry: "from" })),
    { radiusLy: 9, availableWormholes: USABLE, allWormholes: WORMHOLES }).plans[0]!;
  assert.equal(gate.segments[0]?.type, "wormhole");
  return [...["luytens", "sirius", "sun"].map(from => adventurePlan("rift-luytens", from, "uvcet")), gate];
}

test("M1 逐帧：仅在游隙 worm-switch 后首帧揭晓，前缀 0/1/2 和其他星门", () => {
  const plans = framePlans();
  assert.deepEqual(plans.map(plan => plan.adventure!.naturalLegIndex), [0,1,2,2]);
  for (const plan of plans) for (const candidate of plan.adventure!.candidates) {
    let state = initialState(buildFlight(candidate.segments, 11));
    let crossed = false;
    let previous = "";
    while (!state.arrived) {
      const frame = frameOf(state);
      if (frame.wormholeKind === "natural" && frame.phase === "worm-exit" && !crossed) {
        assert.equal(previous, "worm-switch");
        crossed = true;
      }
      assert.equal(crossedRift(plan, frame), crossed, "leg " + frame.legIndex + " " + frame.phase);
      previous = frame.phase;
      state = advance(state, 1/60);
    }
    assert.ok(crossed);
  }
});

test("M2 逐帧：同前缀的 HUD、速度、进度、跟随目标和出发取景一致", () => {
  for (const plan of framePlans()) {
    const adv = plan.adventure!;
    const expected = buildFlight(plan.segments, 1);
    const camera = routeCamera(plan.segments, adv.entryId, points, view, 80);
    if (!plan.segments.length) assert.equal(camera.cx, points.get(adv.entryId)!.x);
    let reference: unknown[] | undefined;
    for (const [i, candidate] of adv.candidates.entries()) {
      const variant = { ...plan, adventure: { ...adv, candidates: [candidate] } };
      let state = initialState(departureFlight(variant, 10+i));
      const samples: unknown[] = [];
      assert.equal(frameOf(state).remainingLy, expected.travelDistanceLy, "首帧必须只到入口");
      assert.deepEqual(routeCamera(variant.segments, adv.entryId, points, view, 80), camera);
      while (!crossedRift(plan, frameOf(state))) {
        assert.ok(!state.arrived);
        const f = frameOf(state);
        const hud = remainingText(f, true);
        assert.match(hud, /到游隙入口|To Rift entrance/);
        if (f.wormholeKind === "natural") {
          assert.equal(f.to, adv.entryId);
          assert.equal(f.remainingLy, 0);
        }
        samples.push([hud, hudLegText(f.legIndex, state.flight.legs.length, true),
          hudSpeedC(f), f.phase, f.overall, f.from, f.to, f.pathT]);
        state = advance(state, 1/60);
      }
      reference ??= samples;
      assert.deepEqual(samples, reference);
      const full = revealedState(plan, candidate.segments, state.flight.seed, false);
      const frame = frameOf(full);
      assert.equal(frame.phase, "worm-exit");
      assert.equal(frame.to, candidate.exitId);
      const suffix = candidate.segments.slice(adv.naturalLegIndex+1);
      assert.equal(remainingText(frame, false), formatDistance(buildFlight(suffix, 1).travelDistanceLy, getUnit()));
      assert.equal(hudLegText(frame.legIndex, full.flight.legs.length, false),
        (adv.naturalLegIndex+1) + "/" + candidate.segments.length);
      assert.ok(revealedState(plan, candidate.segments, 1, true).arrived);
    }
  }
});

test("S5 空前缀出口帧：折跃、星门后缀与卡片、统计、info、HUD 同步", () => {
  const plan = framePlans()[0]!;
  const candidate = plan.adventure!.candidates[0]!;
  for (const type of ["fold", "wormhole"] as const) {
    const segments = [candidate.segments[0]!, {
      from: candidate.exitId, to: "sun", type, distanceLy: type === "fold" ? 7 : 0, spanLy: 7, cost: 1,
    }];
    const state = revealedState(plan, segments, 1, false);
    const f = frameOf(state);
    assert.equal(f.phase, "worm-exit");
    assert.equal(remainingText(f, false), formatDistance(7, getUnit()));
    assert.ok(routeInfoText(1, segments, false).includes(formatDistance(segments[1]!.distanceLy, getUnit())));
    assert.ok(planStatsText(plan, segments).includes(formatDistance(segments[1]!.distanceLy, getUnit())));
    assert.ok(adventureDetailText(plan, { ...candidate, segments })[1]!.includes(fmtDur(state.flight.duration)));
  }
});
