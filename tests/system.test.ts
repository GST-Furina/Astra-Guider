/* 系内布局与系内飞行模型（第八步C2）：
   - 布局是纯几何：确定性、全部落在视口内、轨道圈互不相交、可见标签不重叠；
   - 系内飞行只有一段巡航，时长 6–20 秒，末端速度与抵达速度和星际段同一套约束；
   - 十颗有条目的恒星，每个目标都要能生成合法布局。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { STARS } from "../src/data/catalog.ts";
import { SYSTEMS, targetsFor, type SystemKind, type SystemTarget } from "../src/data/systems.ts";
import {
  LABEL_HEIGHT,
  entryPoint,
  estimateLabelWidth,
  initialAngle,
  layoutSystem,
  type SystemLayout,
  type SystemViewport,
} from "../src/core/system.ts";
import {
  SYSTEM_MAX_SECONDS,
  SYSTEM_MIN_SECONDS,
  advance,
  buildSystemFlight,
  frameOf,
  initialState,
  skipToEnd,
} from "../src/core/flight.ts";
import { AU_IN_KM, formatSystemDistance } from "../src/core/units.ts";

const VIEW: SystemViewport = { width: 900, height: 620 };

function body(
  id: string,
  kind: SystemKind,
  extra: { orbitAu?: number; parentId?: string; fictional?: boolean } = {},
): SystemTarget {
  return {
    id,
    starId: "sun",
    kind,
    nameZh: id,
    nameEn: id,
    fictional: extra.fictional ?? false,
    source: "https://example.com",
    ...(extra.orbitAu !== undefined ? { orbitAu: extra.orbitAu } : {}),
    ...(extra.parentId !== undefined ? { parentId: extra.parentId } : {}),
  };
}

/** 布局必须满足的硬约束。 */
function assertLegal(layout: SystemLayout, view: SystemViewport, selectedId?: string): void {
  const { width, height } = view;
  const halfMin = Math.min(width, height) / 2;

  assert.ok(Number.isFinite(layout.maxRadius) && layout.maxRadius > 0, "maxRadius 应为正");
  assert.ok(layout.maxRadius <= halfMin, "最外轨道不能超出视口");

  // 轨道圈严格递增 => 同心圆互不相交
  for (let i = 1; i < layout.orbits.length; i += 1) {
    assert.ok(
      layout.orbits[i] > layout.orbits[i - 1],
      `轨道半径没有严格递增：${layout.orbits[i - 1]} → ${layout.orbits[i]}`,
    );
  }

  const boxes: { left: number; right: number; top: number; bottom: number; id: string }[] = [];

  for (const entry of layout.bodies) {
    assert.ok(Number.isFinite(entry.x) && Number.isFinite(entry.y), `${entry.id} 坐标不是有限数`);
    assert.ok(Number.isFinite(entry.au) && entry.au >= 0, `${entry.id} 的 AU 不合法`);
    assert.ok(entry.x >= 0 && entry.x <= width, `${entry.id} 的 x 超出视口：${entry.x}`);
    assert.ok(entry.y >= 0 && entry.y <= height, `${entry.id} 的 y 超出视口：${entry.y}`);

    if (entry.orbitRadius !== null) {
      const distance = Math.hypot(entry.x - layout.center.x, entry.y - layout.center.y);
      assert.ok(
        Math.abs(distance - entry.orbitRadius) < 1e-6,
        `${entry.id} 不在自己的轨道圈上：${distance} vs ${entry.orbitRadius}`,
      );
      assert.ok(entry.orbitRadius <= layout.maxRadius + 1e-9, `${entry.id} 的轨道超出上限`);
    }

    if (entry.labelVisible) {
      const target = SYSTEMS.find((item) => item.id === entry.id);
      const labelWidth = estimateLabelWidth(target ? target.nameZh : entry.id);
      boxes.push({
        id: entry.id,
        left: entry.labelX - labelWidth / 2,
        right: entry.labelX + labelWidth / 2,
        top: entry.labelY - LABEL_HEIGHT / 2,
        bottom: entry.labelY + LABEL_HEIGHT / 2,
      });
    }
  }

  // 可见标签两两不重叠（选中目标允许压住别人：任务书要求它始终显示）
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.id === selectedId || b.id === selectedId) continue;
      const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      assert.ok(apart, `标签重叠：${a.id} × ${b.id}`);
    }
  }

  if (selectedId) {
    const selected = layout.bodies.find((entry) => entry.id === selectedId);
    assert.ok(selected, `选中目标 ${selectedId} 不在布局里`);
    assert.ok(selected.labelVisible, "选中目标的标签必须显示");
  }
}

test("系内布局：同一输入永远得到同一份输出", () => {
  const bodies = targetsFor("sun");
  const a = layoutSystem("sun", bodies, VIEW);
  const b = layoutSystem("sun", [...bodies], VIEW);

  assert.deepEqual(a, b);
  assert.equal(a.bodies.length, bodies.length);

  // 初始角度只取决于 (恒星, 天体) 的散列
  assert.equal(initialAngle("sun", "earth"), initialAngle("sun", "earth"));
  assert.notEqual(initialAngle("sun", "earth"), initialAngle("sun", "mars"));
});

test("系内布局：太阳系全部目标都在视口内、轨道不相交", () => {
  const layout = layoutSystem("sun", targetsFor("sun"), VIEW);
  assert.equal(layout.bodies.length, targetsFor("sun").length);
  assert.equal(layout.orbits.length, 8 + 3, "行星 8 条轨道 + 3 个虚构设施");
  assertLegal(layout, VIEW);
});

test("系内布局：轨道半径随半长轴单调增大，内圈压缩后仍分得开", () => {
  const layout = layoutSystem("sun", targetsFor("sun"), VIEW);
  const au = (id: string): number => layout.bodies.find((entry) => entry.id === id)?.orbitRadius ?? -1;

  const order = ["mercury", "venus", "earth", "mars", "jupiter", "saturn", "uranus", "neptune"];
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(au(order[i]) > au(order[i - 1]), `${order[i]} 应在 ${order[i - 1]} 外侧`);
  }

  // 线性映射下水星只占 0.387/30.07 ≈ 1.3% 的半径；对数压缩后它应稳稳离开恒星贴图
  assert.ok(au("mercury") >= layout.maxRadius * 0.1, `水星被挤到恒星边上：${au("mercury")}`);
  // 地球/水星 的像素比也要明显小于半长轴比 1.000/0.387
  assert.ok(au("earth") / au("mercury") < 1.0 / 0.387, "内圈没有压缩到位");
});

test("系内布局：卫星画在所属行星旁边", () => {
  const layout = layoutSystem("sun", targetsFor("sun"), VIEW);
  const of = (id: string) => layout.bodies.find((entry) => entry.id === id);

  for (const [moonId, parentId] of [
    ["moon", "earth"],
    ["io", "jupiter"],
    ["europa", "jupiter"],
    ["ganymede", "jupiter"],
    ["callisto", "jupiter"],
    ["titan", "saturn"],
  ] as const) {
    const moon = of(moonId);
    const parent = of(parentId);
    assert.ok(moon && parent, `${moonId} / ${parentId} 缺失`);
    assert.equal(moon.parentId, parentId);
    assert.equal(moon.orbitRadius, null, "卫星没有自己的轨道圈");
    const distance = Math.hypot(moon.x - parent.x, moon.y - parent.y);
    assert.ok(distance > 0 && distance <= 20, `${moonId} 离 ${parentId} 太远：${distance}`);
  }
});

test("系内布局：没有 orbitAu 的条目等距排在外侧，且有估算 AU", () => {
  const bodies = [
    body("a", "planet", { orbitAu: 1 }),
    body("b", "planet", { orbitAu: 4 }),
    body("x", "station", { fictional: true }),
    body("y", "supply", { fictional: true }),
  ];
  const layout = layoutSystem("test", bodies, VIEW);
  const of = (id: string) => layout.bodies.find((entry) => entry.id === id);

  const a = of("a");
  const b = of("b");
  const x = of("x");
  const y = of("y");
  assert.ok(a && b && x && y);
  assert.ok((a.orbitRadius ?? 0) < (b.orbitRadius ?? 0));
  assert.ok((b.orbitRadius ?? 0) < (x.orbitRadius ?? 0));
  assert.ok((x.orbitRadius ?? 0) < (y.orbitRadius ?? 0));
  assert.equal(a.au, 1);
  assert.equal(b.au, 4);
  assert.ok(x.au > b.au && y.au > x.au, "无 orbitAu 的条目 AU 按同一映射反推");
  assertLegal(layout, VIEW);
});

test("系内布局：标签过密时隐藏次要标签，选中目标始终显示", () => {
  const crowded = Array.from({ length: 24 }, (_, index) =>
    body(`p${index}`, "planet", { orbitAu: 0.4 + index * 0.05 }));
  const layout = layoutSystem("test", crowded, VIEW, { selectedId: "p23" });
  assertLegal(layout, VIEW, "p23");

  const visible = layout.bodies.filter((entry) => entry.labelVisible);
  assert.ok(visible.length < layout.bodies.length, "过密时应有标签被隐藏");
  assert.ok(visible.some((entry) => entry.id === "p23"));
});

test("系内布局：小视口也不越界", () => {
  for (const view of [{ width: 320, height: 240 }, { width: 1400, height: 900 }, { width: 200, height: 700 }]) {
    const layout = layoutSystem("sun", targetsFor("sun"), view, { selectedId: "mars" });
    assertLegal(layout, view, "mars");
  }
});

const STAR_IDS = [...new Set(SYSTEMS.map((target) => target.starId))];

test("系内布局：所有有条目的恒星的全部目标都能生成合法布局", () => {
  // 任务书说 10 颗，实际数据是 14 颗：太阳 + 9 个真实恒星系 + 4 颗只有虚构设施的恒星
  assert.equal(STAR_IDS.length, 14, `有条目的恒星数：${STAR_IDS.length}`);
  const known = new Set(STARS.map((star) => star.id));

  let checked = 0;
  for (const starId of STAR_IDS) {
    assert.ok(known.has(starId), `${starId} 不在星表里`);
    const bodies = targetsFor(starId);
    assert.ok(bodies.length > 0);

    const plain = layoutSystem(starId, bodies, VIEW);
    assertLegal(plain, VIEW);

    for (const target of bodies) {
      const layout = layoutSystem(starId, bodies, VIEW, { selectedId: target.id });
      assertLegal(layout, VIEW, target.id);
      checked += 1;
    }
  }

  assert.equal(checked, SYSTEMS.length, "每个目标都要作为选中目标验一遍");
});

test("出发点：同星起终点取恒星中心，跨星取来路方向的边缘", () => {
  const layout = layoutSystem("sun", targetsFor("sun"), VIEW);

  const same = entryPoint(layout, { from: { x: 10, y: 20 }, to: { x: 10, y: 20 }, sameStar: true });
  assert.deepEqual(same, layout.center);

  // 来路在正北（世界 y 向上）：屏幕上看是上方，入口应在屏幕上方
  const north = entryPoint(layout, { from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, sameStar: false });
  assert.ok(Math.abs(north.x - layout.center.x) < 1e-6);
  assert.ok(north.y < layout.center.y, "来路在北，入口应在屏幕上方（y 向下）");
  assert.ok(Math.abs(north.y - (layout.center.y - layout.maxRadius)) < 1e-6);

  const east = entryPoint(layout, { from: { x: 5, y: 0 }, to: { x: 0, y: 0 }, sameStar: false });
  assert.ok(east.x > layout.center.x, "来路在东，入口应在屏幕右侧");
});

test("系内飞行：时长落在 6–20 秒，与距离同向增长", () => {
  let previous = 0;
  for (const distance of [0, 0.1, 0.387, 1, 5.2, 9.5, 19.2, 30.07, 120]) {
    const flight = buildSystemFlight(distance, 7);
    assert.equal(flight.legs.length, 1, "只有一段巡航");
    assert.equal(flight.legs[0].type, "cruise");
    assert.ok(
      flight.duration >= SYSTEM_MIN_SECONDS - 1e-9 && flight.duration <= SYSTEM_MAX_SECONDS + 1e-9,
      `时长越界：${flight.duration}`,
    );
    assert.ok(flight.duration >= previous, "距离更远时长不该更短");
    previous = flight.duration;
  }

  assert.equal(buildSystemFlight(0, 1).duration, SYSTEM_MIN_SECONDS);
  assert.equal(buildSystemFlight(200, 1).duration, SYSTEM_MAX_SECONDS);
});

test("系内飞行：末端速度 ≤ 峰值 15%，抵达时归零", () => {
  const flight = buildSystemFlight(9.5, 42);
  let peak = 0;
  const samples: { t: number; speed: number; pathT: number }[] = [];

  for (let i = 0; i <= 400; i += 1) {
    const t = (i / 400) * flight.duration;
    const frame = frameOf({ t, arrived: false, flight });
    peak = Math.max(peak, frame.speedLyPerSec);
    samples.push({ t, speed: frame.speedLyPerSec, pathT: frame.pathT });
  }

  assert.ok(peak > 0, "峰值速度应大于 0");

  const nearEnd = frameOf({ t: flight.duration * 0.97, arrived: false, flight });
  assert.ok(nearEnd.speedLyPerSec <= peak * 0.15, `末端速度 ${nearEnd.speedLyPerSec} 超过峰值 15%`);

  // 起点速度同样归零
  const start = frameOf({ t: 0, arrived: false, flight });
  assert.ok(start.speedLyPerSec <= peak * 0.03 + 1e-12, "起始速度应接近 0");

  // 位置单调不减，抵达时到 1
  for (let i = 1; i < samples.length; i += 1) {
    assert.ok(samples[i].pathT >= samples[i - 1].pathT - 1e-12, "位置不能回退");
  }
  assert.ok(samples[samples.length - 1].pathT <= 1 + 1e-12);
  assert.equal(frameOf({ t: flight.duration, arrived: false, flight }).pathT, 1);
});

test("系内飞行：暂停不动、倍速按比例推进、跳过直达终点", () => {
  const flight = buildSystemFlight(5.203, 3);
  const start = initialState(flight);

  assert.equal(advance(start, 0).t, 0, "dt=0 不动，相当于暂停");
  assert.equal(advance(start, 0, 4).t, 0);

  const one = advance(start, 0.1, 1);
  const double = advance(start, 0.1, 2);
  const quad = advance(start, 0.1, 4);
  assert.ok(Math.abs(one.t - 0.1) < 1e-9);
  assert.ok(Math.abs(double.t - 0.2) < 1e-9);
  assert.ok(Math.abs(quad.t - 0.4) < 1e-9);

  // 同一 seed 同一条时间线
  assert.deepEqual(buildSystemFlight(5.203, 3), flight);

  const done = skipToEnd(start);
  assert.equal(done.arrived, true);
  assert.equal(done.t, flight.duration);
  const frame = frameOf(done);
  assert.equal(frame.arrived, true);
  assert.equal(frame.pathT, 1);
  assert.equal(frame.remainingLy, 0);
});

test("系内距离文案：AU 与 km 两种单位", () => {
  assert.equal(formatSystemDistance(1, "ly"), "1 AU");
  assert.equal(formatSystemDistance(0.387, "ly"), "0.39 AU");
  assert.equal(formatSystemDistance(30.07, "ly"), "30.1 AU");
  assert.equal(formatSystemDistance(Number.NaN, "ly"), "0 AU");
  assert.equal(formatSystemDistance(-2, "ly"), "0 AU");
  // km 不再用指数记数法：上亿公里要能一眼读出来
  assert.equal(formatSystemDistance(1, "km"), "149,597,871 km");
  assert.equal(formatSystemDistance(0.01, "km"), "1,495,979 km");
  assert.equal(formatSystemDistance(0.00000001, "km"), "1.5 km");
  assert.equal(formatSystemDistance(9.537, "km"), "1,426,714,893 km");
  assert.equal(formatSystemDistance(Number.NaN, "km"), "0.0 km");
});
