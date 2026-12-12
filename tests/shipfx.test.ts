import { test } from "node:test";
import assert from "node:assert/strict";

import type { Segment } from "../src/core/router.ts";
import { buildFlight, advance, frameOf, initialState } from "../src/core/flight.ts";
import { shipFxOf } from "../src/core/shipfx.ts";

function seg(type: Segment["type"], distanceLy: number, spanLy = 0): Segment {
  return { from: "a", to: "b", type, distanceLy, spanLy, cost: distanceLy };
}

function firstFrameWith(flight: ReturnType<typeof buildFlight>, phase: string) {
  let state = initialState(flight);
  for (let i = 0; i < 20000; i += 1) {
    const frame = frameOf(state);
    if (frame.phase === phase) return frame;
    state = advance(state, 0.02);
    if (state.done) break;
  }
  return null;
}

test("shipFxOf：折跃蓄能到出现带 fold 护盾，尾焰偏橙", () => {
  const flight = buildFlight([seg("cruise", 6), seg("fold", 1.2)], 7);
  for (const phase of ["fold-charge", "fold-vanish", "fold-appear"]) {
    const frame = firstFrameWith(flight, phase);
    assert.ok(frame, `缺少阶段 ${phase}`);
    const fx = shipFxOf(frame);
    assert.equal(fx.shield, "fold");
    assert.equal(fx.tailColor, "fold");
  }
});

test("shipFxOf：虫洞接近到出口稳定带 worm 护盾，尾焰偏紫", () => {
  const flight = buildFlight([seg("cruise", 6), seg("wormhole", 0, 8)], 7);
  for (const phase of ["worm-approach", "worm-entry", "worm-exit", "worm-settle"]) {
    const frame = firstFrameWith(flight, phase);
    assert.ok(frame, `缺少阶段 ${phase}`);
    const fx = shipFxOf(frame);
    assert.equal(fx.shield, "worm");
    assert.equal(fx.tailColor, "worm");
  }
});

test("shipFxOf：巡航段没有护盾，尾焰随速度变化", () => {
  let state = initialState(buildFlight([seg("cruise", 9)], 3));
  const flight = buildFlight([seg("cruise", 9)], 3);
  state = initialState(flight);
  let peak = 0;
  let sawSlow = false;
  for (let i = 0; i < 4000; i += 1) {
    const frame = frameOf(state);
    const fx = shipFxOf(frame, 1);
    if (frame.phase === "cruise") {
      peak = Math.max(peak, fx.tail);
      assert.equal(fx.shield, null);
      assert.equal(fx.tailColor, "normal");
      if (fx.tail < 0.2) sawSlow = true;
    }
    assert.ok(fx.tail >= 0 && fx.tail <= 1, "尾焰必须在 0–1");
    state = advance(state, 0.05);
    if (state.done) break;
  }
  assert.ok(peak > 0.3, "巡航中段尾焰应明显");
  assert.ok(sawSlow, "起步/收尾应接近熄灭");
});

test("shipFxOf：不可见或不飞时尾焰归零、护盾收起", () => {
  const flight = buildFlight([seg("cruise", 6), seg("fold", 1.2)], 7);
  const frame = firstFrameWith(flight, "fold-vanish");
  assert.ok(frame);
  const hidden = { ...frame, visible: false };
  assert.equal(shipFxOf(hidden).tail, 0);
  assert.equal(shipFxOf(hidden).shield, "fold");
  const idle = shipFxOf(frame, 1, false);
  assert.equal(idle.tail, 0);
  assert.equal(idle.shield, null);
});
