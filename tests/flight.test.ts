/* 飞行模型：全部起终点/方案的时长、速度形状、转场可见性、种子确定性、
   暂停/跳过的退化输入，以及 2×/4× 的时间比例。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Segment } from "../src/core/router.ts";
import {
  HUD_MIN_SPEED_C,
  MAX_FLIGHT_SECONDS,
  MIN_FLIGHT_SECONDS,
  SIM_YEARS_PER_SECOND,
  WORM_APPROACH_SECONDS,
  WORM_SWITCH_SECONDS,
  advance,
  buildFlight,
  frameOf,
  hudSpeedC,
  initialState,
  skipToEnd,
} from "../src/core/flight.ts";
import { planRoutes } from "../src/core/planner.ts";
import { STARS, WORMHOLES } from "../src/data/catalog.ts";
import { SYSTEMS } from "../src/data/systems.ts";

const SUPPLY = new Set(SYSTEMS.filter((s) => s.kind === "supply" || s.kind === "station").map((s) => s.starId));
const PLANETS = new Set(SYSTEMS.filter((s) => s.kind === "planet").map((s) => s.starId));
const OPTIONS = { radiusLy: 9, wormholes: null, supplyStars: SUPPLY, planetStars: PLANETS };

function cruise(distanceLy: number): Segment {
  return { from: "a", to: "b", type: "cruise", distanceLy, spanLy: 0, cost: distanceLy };
}

function segments(types: string[]): Segment[] {
  return types.map((type, index) => ({
    from: `s${index}`,
    to: `s${index + 1}`,
    type: type as Segment["type"],
    distanceLy: type === "wormhole" ? 0 : 4,
    spanLy: type === "wormhole" ? 12 : 0,
    cost: 0,
  }));
}

test("全部起终点与方案：含巡航段 15–60 秒，纯折跃/虫洞方案可短于 15 秒", () => {
  let count = 0;
  let cruiseMin = Infinity;
  let cruiseMax = 0;
  let shortMin = Infinity;
  let shortMax = 0;
  const outside: string[] = [];

  for (const wormholes of [null, WORMHOLES]) {
    for (const from of STARS) {
      for (const to of STARS) {
        if (from.id === to.id) continue;
        const plans = planRoutes(STARS, from.id, to.id, { ...OPTIONS, wormholes });
        for (const plan of plans) {
          const flight = buildFlight(plan.segments, 7);
          count += 1;
          const hasCruise = plan.segments.some((segment) => segment.type === "cruise");
          if (hasCruise) {
            cruiseMin = Math.min(cruiseMin, flight.duration);
            cruiseMax = Math.max(cruiseMax, flight.duration);
            if (flight.duration < MIN_FLIGHT_SECONDS - 1e-9) {
              outside.push(`${from.id}→${to.id} ${plan.kind} ${flight.duration}`);
            }
          } else {
            // 纯折跃/虫洞：只受上限约束，且不短于自身的固定阶段之和
            shortMin = Math.min(shortMin, flight.duration);
            shortMax = Math.max(shortMax, flight.duration);
          }
          if (flight.duration > MAX_FLIGHT_SECONDS + 1e-9) {
            outside.push(`${from.id}→${to.id} ${plan.kind} ${flight.duration}`);
          }
        }
      }
    }
  }

  assert.ok(count > 4000, `方案太少：${count}`);
  assert.deepEqual(outside, []);
  assert.ok(cruiseMin >= MIN_FLIGHT_SECONDS);
  assert.ok(cruiseMax <= MAX_FLIGHT_SECONDS);
  assert.ok(shortMin > 0 && shortMax <= MAX_FLIGHT_SECONDS);
  assert.ok(Number.isFinite(cruiseMin) && Number.isFinite(shortMin));
});

test("纯虫洞方案短于 15 秒但没有被压成 0（太阳→牛郎星）", () => {
  const plans = planRoutes(STARS, "sun", "altair", { ...OPTIONS, wormholes: WORMHOLES });
  assert.ok(plans.length > 0);
  const pure = plans.find((plan) => plan.segments.every((segment) => segment.type === "wormhole"));
  assert.ok(pure, "没有纯虫洞方案");
  const flight = buildFlight(pure.segments, 3);
  // 每段固定阶段 = 等待放行 1.2 + 入口 1.0 + 穿越 1.2 + 出口 1.0 = 4.4，外加可伸缩的稳定段
  const fixedPerLeg = WORM_APPROACH_SECONDS + 1.0 + WORM_SWITCH_SECONDS + 1.0;
  assert.ok(Math.abs(fixedPerLeg - 4.4) < 1e-9);
  assert.ok(flight.duration <= MAX_FLIGHT_SECONDS);
  assert.ok(flight.duration < MIN_FLIGHT_SECONDS, `纯虫洞仍被拉到 ${flight.duration}s`);
  assert.ok(flight.duration >= fixedPerLeg * pure.segments.length - 1e-9);
  // 被虫洞跳过的空间仍应计入剩余距离，不能一路显示 0 ly
  assert.ok(frameOf(initialState(flight)).remainingLy > 0);
});

test("同一 seed 结果一致，不同 seed 的起伏不同", () => {
  const plan = [cruise(8.6)];
  const a = buildFlight(plan, 42);
  const b = buildFlight(plan, 42);
  assert.equal(a.duration, b.duration);
  assert.equal(a.legs[0].shapePhase, b.legs[0].shapePhase);

  const sa = initialState(a);
  const sb = initialState(b);
  const fa = frameOf(advance(sa, 0.05, 1));
  const fb = frameOf(advance(sb, 0.05, 1));
  assert.equal(fa.speedLyPerSec, fb.speedLyPerSec);

  const c = buildFlight(plan, 43);
  assert.notEqual(a.legs[0].shapePhase, c.legs[0].shapePhase);
});

test("巡航：起点/终点速度归零，末端不超过峰值 15%，位置单调且落在航段长度上", () => {
  const flight = buildFlight([cruise(12)], 11);
  let state = initialState(flight);
  let peak = 0;
  let previousRemaining = flight.travelDistanceLy;

  for (let i = 0; i < 4000 && !state.arrived; i += 1) {
    state = advance(state, 0.02, 1);
    const frame = frameOf(state);
    peak = Math.max(peak, frame.speedLyPerSec);
    assert.ok(frame.remainingLy <= previousRemaining + 1e-9, "剩余距离回退");
    previousRemaining = frame.remainingLy;
  }

  const end = frameOf(state);
  assert.ok(state.arrived);
  assert.equal(end.remainingLy, 0);
  assert.equal(end.overall, 1);
  assert.ok(peak > 0);

  const startSpeed = frameOf(initialState(flight)).speedLyPerSec;
  assert.equal(startSpeed, 0);

  // 在航段 99% 处采样，速度应低于峰值的 15%
  const beforeEnd = frameOf({ t: flight.duration * 0.99, arrived: false, flight });
  assert.ok(beforeEnd.speedLyPerSec <= peak * 0.15, `末端 ${beforeEnd.speedLyPerSec} > ${peak * 0.15}`);
});

test("折跃/虫洞：转场中不可见，切换后位置在终点，入口与末端速度合规", () => {
  for (const type of ["fold", "wormhole"] as const) {
    const flight = buildFlight(segments([type]), 5);
    let state = initialState(flight);
    let sawHidden = false;
    let sawAtTo = false;
    let peak = 0;
    let sawApproachStill = false;

    for (let i = 0; i < 2000 && !state.arrived; i += 1) {
      state = advance(state, 0.02, 1);
      const frame = frameOf(state);
      if (!frame.visible) sawHidden = true;
      if (frame.atTo) sawAtTo = true;
      peak = Math.max(peak, frame.speedLyPerSec);
      if (type === "wormhole" && frame.phase === "worm-approach") {
        // 等待放行：原地不动、速度为 0，任何位移都会被看成「往后退」
        assert.equal(frame.pathT, 0, "等待放行阶段不应推进路径");
        assert.equal(frame.speedLyPerSec, 0, "等待放行阶段不应有速度");
        sawApproachStill = true;
      }
      if (!frame.visible || frame.atTo) {
        assert.equal(frame.speedLyPerSec, 0, `${type} 隐藏/切换阶段不应有速度`);
      }
    }

    const end = frameOf(state);
    assert.ok(sawHidden, `${type} 没有隐藏阶段`);
    assert.ok(sawAtTo, `${type} 没有切到终点`);
    assert.equal(end.pathT, 1);
    assert.equal(end.remainingLy, 0);
    assert.ok(end.speedLyPerSec <= peak * 0.15, `${type} 末端速度超限`);
    if (type === "wormhole") assert.ok(sawApproachStill, "虫洞应有等待放行阶段");
  }
});

test("等待放行：位置完全不动，剩余距离单调不增，阶段时长固定 1.2 秒", () => {
  const flight = buildFlight(segments(["cruise", "wormhole", "cruise"]), 11);
  const leg = flight.legs.find((entry) => entry.type === "wormhole");
  assert.ok(leg, "没有虫洞段");
  const approach = leg.phases.find((entry) => entry.phase === "worm-approach");
  assert.ok(approach, "没有等待放行阶段");
  assert.ok(Math.abs(approach.duration - WORM_APPROACH_SECONDS) < 1e-9, `等待放行 ${approach.duration}s`);

  let state = initialState(flight);
  let lastRemaining = Infinity;
  let lastPathT = 0;
  let sawApproach = false;
  for (let i = 0; i < 4000 && !state.arrived; i += 1) {
    state = advance(state, 1 / 60, 1);
    const frame = frameOf(state);
    assert.ok(frame.remainingLy <= lastRemaining + 1e-9, "剩余距离回退了");
    lastRemaining = frame.remainingLy;
    if (frame.legIndex === leg.index) {
      if (frame.phase === "worm-approach") {
        sawApproach = true;
        assert.equal(frame.pathT, 0);
        assert.equal(frame.legT <= approach.duration / leg.duration + 2e-3, true);
      }
      if (frame.phase === "worm-approach" || frame.phase === "worm-entry") {
        assert.equal(frame.pathT, 0, "入口前路径不应推进");
      }
      lastPathT = frame.pathT;
    }
  }
  assert.ok(sawApproach, "没有经过等待放行");
  assert.equal(lastPathT, 1);
});

test("HUD 速度：飞行中不低于显示下限，抵达后才是 0", () => {
  const flight = buildFlight(segments(["wormhole"]), 4);
  let state = initialState(flight);
  for (let i = 0; i < 2000 && !state.arrived; i += 1) {
    state = advance(state, 1 / 60, 1);
    const frame = frameOf(state);
    if (!frame.arrived) {
      assert.ok(hudSpeedC(frame) >= HUD_MIN_SPEED_C - 1e-12, `速度显示 ${hudSpeedC(frame)}`);
    }
  }
  const end = frameOf(state);
  assert.equal(end.arrived, true);
  assert.equal(hudSpeedC(end), 0);
  // 真实速度高于下限时不被抬高
  const cruiseFlight = buildFlight([cruise(40)], 2);
  const fast = frameOf({ t: 20, arrived: false, flight: cruiseFlight });
  assert.ok(hudSpeedC(fast) > HUD_MIN_SPEED_C);
  assert.equal(hudSpeedC(fast), fast.speedLyPerSec / SIM_YEARS_PER_SECOND);
});

test("暂停与退化 dt：0、负数、NaN 都不推进", () => {
  const flight = buildFlight([cruise(9)], 1);
  const state = initialState(flight);
  assert.equal(advance(state, 0).t, 0);
  assert.equal(advance(state, -1).t, 0);
  assert.equal(advance(state, Number.NaN).t, 0);
  assert.equal(advance(state, 0.5).t > 0, true);
});

test("极大 dt 被截断，不会一帧跳到终点", () => {
  const flight = buildFlight([cruise(9)], 1);
  const state = advance(initialState(flight), 1e9, 1);
  assert.ok(!state.arrived);
  assert.ok(state.t <= 0.1 + 1e-9);
});

test("2×/4×：总时长按比例缩短", () => {
  const flight = buildFlight([cruise(10)], 9);
  const measure = (scale: number): number => {
    let state = initialState(flight);
    let elapsed = 0;
    for (let i = 0; i < 100000 && !state.arrived; i += 1) {
      state = advance(state, 1 / 60, scale);
      elapsed += 1 / 60;
    }
    assert.ok(state.arrived);
    return elapsed;
  };

  const one = measure(1);
  const two = measure(2);
  const four = measure(4);
  assert.ok(Math.abs(two - one / 2) < 0.2, `2× ${two} vs ${one / 2}`);
  assert.ok(Math.abs(four - one / 4) < 0.2, `4× ${four} vs ${one / 4}`);
});

test("跳过：直接抵达，剩余 0、进度 1", () => {
  const flight = buildFlight(segments(["cruise", "wormhole", "fold"]), 2);
  const ended = skipToEnd(initialState(flight));
  const frame = frameOf(ended);
  assert.ok(ended.arrived);
  assert.equal(frame.arrived, true);
  assert.equal(frame.remainingLy, 0);
  assert.equal(frame.overall, 1);
});

test("速度换算：0.1 ly/s 记为 1c", () => {
  assert.equal(SIM_YEARS_PER_SECOND, 0.1);
  const flight = buildFlight([cruise(8)], 8);
  const frame = frameOf({ t: flight.duration / 2, arrived: false, flight });
  const c = frame.speedLyPerSec / SIM_YEARS_PER_SECOND;
  assert.ok(c > 0 && Number.isFinite(c));
});

/* 阶段边界回归：真实方案、真实折跃/虫洞段，三种步长逐帧推进。
   这是 8C1 审查里“1197/1524 卡死”的防线：只要 dt>0，t 必须严格增加。 */
function* allFlights() {
  for (const wormholes of [null, WORMHOLES]) {
    for (const from of STARS) {
      for (const to of STARS) {
        if (from.id === to.id) continue;
        const plans = planRoutes(STARS, from.id, to.id, { ...OPTIONS, wormholes });
        for (const plan of plans) {
          yield buildFlight(plan.segments, 20261210);
        }
      }
    }
  }
}

function assertAdvances(flight: ReturnType<typeof buildFlight>, nextDt: () => number, maxSteps: number): void {
  let state = initialState(flight);
  let frames = 0;
  while (!state.arrived && frames < maxSteps) {
    const before = state.t;
    const next = advance(state, nextDt(), 1);
    assert.ok(next.t > before, `t 未严格增加：${before} → ${next.t}`);
    state = next;
    frames += 1;
  }
  assert.ok(state.arrived, `未到达，停在 ${state.t}/${flight.duration}`);
  assert.ok(frames <= maxSteps, `帧数 ${frames} 超过上限 ${maxSteps}`);
}

test("全部起终点×方案：固定 60/144fps 与随机 dt 都不卡死", () => {
  const phases = (flight: ReturnType<typeof buildFlight>): number =>
    flight.legs.reduce((sum, leg) => sum + leg.phases.length, 0);

  for (const flight of allFlights()) {
    const span = phases(flight);
    assertAdvances(flight, () => 1 / 60, Math.ceil(flight.duration * 60) + span + 20);
    assertAdvances(flight, () => 1 / 144, Math.ceil(flight.duration * 144) + span + 20);

    let seed = 987654321;
    const random = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return 0.001 + (seed / 4294967296) * 0.049;
    };
    assertAdvances(flight, random, Math.ceil(flight.duration / 0.001) + span + 20);
  }
});
