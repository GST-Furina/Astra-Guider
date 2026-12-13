/* 飞行特效的轮次判断：停止后再起飞，第一个虫洞口的绽开不能被上一轮吞掉，
   而停止后残留的那一帧（上一轮的帧）又不能再点亮图标。不读挂钟，纯状态机。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FX_IDLE,
  beginFxRun,
  endFxRun,
  pulseFor,
  resumeFxRun,
  type FxPulseFrame,
} from "../src/core/flight-fx.ts";

const APPROACH: FxPulseFrame = { legIndex: 0, phase: "worm-approach", from: "sun", to: "altair" };

test("停止后立刻重开（50ms 内），第一个虫洞口的绽开仍然出现", () => {
  // 起飞：换轮
  let state = beginFxRun(FX_IDLE);
  assert.deepEqual(pulseFor(state, APPROACH)?.ids, ["sun"], "本轮第一个虫洞口应该亮入口");

  // 用户按停止：resetFlightFx 关轮
  state = endFxRun(state);
  assert.equal(pulseFor(state, APPROACH), null, "关轮后上一轮的残留帧不许点亮图标");

  // 50ms 内重新开始：beginFlight 里的 resetFlightFx + startFlightFx
  state = endFxRun(state);
  state = beginFxRun(state);
  assert.deepEqual(pulseFor(state, APPROACH)?.ids, ["sun"], "新一轮的第一个虫洞口必须重新绽开");
  assert.equal(state.run, 2, "每次起飞递增一个轮次号");
});

test("轮次号：起飞递增，关轮与续飞只改开关", () => {
  let state = beginFxRun(FX_IDLE);
  assert.equal(state.run, 1);
  state = beginFxRun(state);
  assert.equal(state.run, 2);

  const ended = endFxRun(state);
  assert.equal(ended.run, 2, "关轮保留轮次号");
  assert.equal(ended.open, false);
  assert.equal(endFxRun(ended), ended, "重复关轮是幂等操作");

  const resumed = resumeFxRun(ended);
  assert.equal(resumed.run, 2, "续飞仍属同一轮");
  assert.equal(resumed.open, true);
  assert.deepEqual(pulseFor(resumed, APPROACH)?.ids, ["sun"]);
});

test("停着的轮次对所有虫洞阶段都不亮", () => {
  const closed = endFxRun(beginFxRun(FX_IDLE));
  for (const phase of ["worm-approach", "worm-entry", "worm-exit", "worm-switch", "cruise"]) {
    assert.equal(pulseFor(closed, { ...APPROACH, phase }), null, `${phase} 不该亮`);
  }
});

test("阶段映射：进洞前亮入口、进洞时两端、出洞亮出口", () => {
  const state = beginFxRun(FX_IDLE);
  assert.deepEqual(pulseFor(state, { ...APPROACH, phase: "worm-approach" }), {
    key: "0:approach",
    ids: ["sun"],
  });
  assert.deepEqual(pulseFor(state, { ...APPROACH, phase: "worm-entry" }), {
    key: "0:entry",
    ids: ["sun", "altair"],
  });
  assert.deepEqual(pulseFor(state, { ...APPROACH, phase: "worm-exit" }), {
    key: "0:exit-bloom",
    ids: ["altair"],
  });
  // 穿越中段（worm-switch）不额外点亮，避免滑动时图标一直闪
  assert.equal(pulseFor(state, { ...APPROACH, phase: "worm-switch" }), null);
  assert.equal(pulseFor(state, { ...APPROACH, phase: "cruise" }), null);
});

test("换航段得到不同的键：同一阶段的重复帧不会重复点亮", () => {
  const state = beginFxRun(FX_IDLE);
  const first = pulseFor(state, { ...APPROACH, legIndex: 0 });
  const again = pulseFor(state, { ...APPROACH, legIndex: 0 });
  const nextLeg = pulseFor(state, { ...APPROACH, legIndex: 1 });
  assert.equal(first?.key, again?.key, "同一段同一阶段键不变（调用方据此跳过重复点亮）");
  assert.notEqual(first?.key, nextLeg?.key, "换段必须是新键");
});
