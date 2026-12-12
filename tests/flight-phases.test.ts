/* 阶段切换回归（8C1 二次修复）：
   1) 逐帧推进时，每个时长 ≥ 0.2 秒的阶段都必须至少出现一帧，顺序正确，不能被整段跳过；
   2) t 贴在阶段边界上（含 0、-1e-10、-1e-12）时，推进一帧最多进入下一个阶段，
      不能借用下一阶段的终点一步跨过去；
   3) frameOf 与 advance 对同一个 t 得出同一个阶段。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  advance,
  buildFlight,
  frameOf,
  initialState,
  type Flight,
} from "../src/core/flight.ts";
import { planRoutes } from "../src/core/planner.ts";
import { STARS, WORMHOLES } from "../src/data/catalog.ts";
import { SYSTEMS } from "../src/data/systems.ts";

const SUPPLY = new Set(SYSTEMS.filter((s) => s.kind === "supply" || s.kind === "station").map((s) => s.starId));
const PLANETS = new Set(SYSTEMS.filter((s) => s.kind === "planet").map((s) => s.starId));
const OPTIONS = { radiusLy: 9, wormholes: null, supplyStars: SUPPLY, planetStars: PLANETS };

/** 所有起终点 × 虫洞开/关 × 全部方案 */
function* allFlights(seed = 20261210) {
  for (const wormholes of [null, WORMHOLES]) {
    for (const from of STARS) {
      for (const to of STARS) {
        if (from.id === to.id) continue;
        const plans = planRoutes(STARS, from.id, to.id, { ...OPTIONS, wormholes });
        for (const plan of plans) {
          yield {
            key: `${from.id}→${to.id} ${plan.kind}`,
            flight: buildFlight(plan.segments, seed),
          };
        }
      }
    }
  }
}

interface Span {
  legIndex: number;
  phaseIndex: number;
  phase: string;
  /** 相对整条航线的绝对起止 */
  start: number;
  end: number;
  duration: number;
}

/** 把航段里的阶段摊平成绝对时间线，[start, end) 语义，最后一个阶段吃掉航段尾巴。 */
function timeline(flight: Flight): Span[] {
  const spans: Span[] = [];
  flight.legs.forEach((leg, legIndex) => {
    leg.phases.forEach((span, phaseIndex) => {
      const last = phaseIndex === leg.phases.length - 1;
      const start = leg.start + span.start;
      const end = last ? leg.start + leg.duration : start + span.duration;
      spans.push({
        legIndex,
        phaseIndex,
        phase: span.phase,
        start,
        end,
        duration: end - start,
      });
    });
  });
  return spans;
}

/** t 落在哪个阶段下标；恰好在边界上算下一阶段。 */
function spanIndexAt(spans: Span[], t: number): number {
  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i];
    if (t < span.end) return i;
  }
  return spans.length - 1;
}

function dedupe(names: string[]): string[] {
  const out: string[] = [];
  for (const name of names) {
    if (out[out.length - 1] !== name) out.push(name);
  }
  return out;
}

const MIN_VISIBLE_PHASE = 0.2;

function checkPhases(flight: Flight, nextDt: () => number, maxSteps: number, key: string): void {
  const spans = timeline(flight);
  const expected = dedupe(
    spans.filter((span) => span.duration >= MIN_VISIBLE_PHASE - 1e-9).map((span) => span.phase),
  );
  const observed: string[] = [];
  let state = initialState(flight);
  let steps = 0;

  let mismatches = 0;
  let firstMismatch = "";
  while (!state.arrived && steps < maxSteps) {
    const frame = frameOf(state);
    observed.push(frame.phase);
    // frameOf 对这一帧 t 报的阶段，必须等于时间线里 t 真正所属的阶段：
    // 旧实现的 PHASE_EPS 会让每个边界前后约 1 帧报成隔壁阶段（60fps 下每边界 1 帧）。
    if (state.t < flight.duration) {
      const truth = spans[spanIndexAt(spans, state.t)].phase;
      if (truth !== frame.phase) {
        mismatches += 1;
        if (!firstMismatch) firstMismatch = `t=${state.t} 报 ${frame.phase}，应为 ${truth}`;
      }
    }
    state = advance(state, nextDt(), 1);
    steps += 1;
  }
  assert.equal(mismatches, 0, `${key}: ${mismatches} 帧阶段与时间线不一致（首个：${firstMismatch}）`);
  assert.ok(state.arrived, `${key}: 未到达，停在 ${state.t}/${flight.duration}`);

  const seen = dedupe(observed);

  // 顺序正确 + 没有被整段跳过：expected 必须是 seen 的有序子序列
  let cursor = 0;
  for (const name of seen) {
    if (cursor < expected.length && name === expected[cursor]) cursor += 1;
  }
  const missing = expected.filter((name) => !seen.includes(name));
  assert.deepEqual(
    missing,
    [],
    `${key}: 阶段被整段跳过（缺少 ${missing.join("/")}，实际 ${seen.join("→")}，期望 ${expected.join("→")}）`,
  );
  assert.equal(
    cursor,
    expected.length,
    `${key}: 阶段顺序不对（实际 ${seen.join("→")}，期望 ${expected.join("→")}）`,
  );
}

test("全部起终点×方案：≥0.2s 的阶段在 60/144fps 与随机 dt 下都不被跳过", () => {
  let flights = 0;
  let spans = 0;
  for (const { key, flight } of allFlights()) {
    flights += 1;
    spans += timeline(flight).length;

    checkPhases(flight, () => 1 / 60, Math.ceil(flight.duration * 60) + 40, `${key} 60fps`);
    checkPhases(flight, () => 1 / 144, Math.ceil(flight.duration * 144) + 40, `${key} 144fps`);

    let seed = 24681357;
    const random = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return 0.001 + (seed / 4294967296) * 0.049;
    };
    checkPhases(flight, random, Math.ceil(flight.duration / 0.001) + 40, `${key} random`);
  }
  assert.ok(flights > 4000, `方案太少：${flights}`);
  assert.ok(spans > flights, `阶段太少：${spans}`);
});

test("贴边推进：t 距边界 0 / 1e-10 / 1e-12 时一帧最多进入下一阶段", () => {
  let checked = 0;
  for (const { key, flight } of allFlights(31415926)) {
    const spans = timeline(flight);
    for (const span of spans) {
      for (const eps of [0, 1e-10, 1e-12, -1e-10, -1e-12]) {
        const t = Math.max(0, span.end + eps);
        const state = { t, arrived: false, flight };
        const before = spanIndexAt(spans, t);
        // frameOf 与边界模型必须一致
        assert.equal(
          frameOf(state).phase,
          spans[before].phase,
          `${key}: t=${t} 时 frameOf 的阶段与边界模型不一致`,
        );
        // 5 秒相当于一次长卡顿 / 后台标签页回前台：仍然最多进一个阶段，不能一步跨过整段。
        // 0.1s×4 是「4× 加速 + 慢帧」的最坏有效步长（0.4s），旧实现会在这里漏掉 0.2s 的
        // fold-vanish（实测 61908 个边界样本里 1915 次跨了整段）。
        for (const [dt, scale] of [[1 / 60, 1], [1 / 144, 1], [5, 1], [0.1, 4]] as const) {
          const next = advance(state, dt, scale);
          if (t >= flight.duration) {
            // 已经到终点：只允许直接到达，不允许再往回走
            assert.ok(next.arrived && next.t === flight.duration, `${key}: t=${t} 已到终点却未到达`);
            continue;
          }
          assert.ok(next.t > t, `${key}: t=${t} dt=${dt}×${scale} 未前进`);
          const after = spanIndexAt(spans, next.t);
          assert.ok(
            after <= before + 1,
            `${key}: t=${t} dt=${dt}×${scale} 从阶段 ${spans[before].phase} 直接跳到 ${spans[after].phase}`,
          );
          checked += 1;
        }
      }
    }
  }
  assert.ok(checked > 100000, `边界样本太少：${checked}`);
});
