/* 星图移动的几何校验：位置必须落在折线上、朝向必须指向前进方向。
   纯函数部分（track.ts）+ 贴图清单的一致性（ship-sprites.json ↔ ships.ts），不碰 DOM。 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  buildTrack,
  easeAngleDeg,
  headingDeg,
  headingWorldDeg,
  sampleTrack,
  shortestDeltaDeg,
  type Point2,
} from "../src/core/track.ts";
import { DEFAULT_SHIP_ID, SHIPS, getShip, spriteOf } from "../src/data/ships.ts";

const MANIFEST_PATH = new URL("../src/data/ship-sprites.json", import.meta.url);
const MANIFEST = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as Record<
  string,
  Record<"idle" | "active", { w: number; h: number; anchor: [number, number]; hullLen: number; file: string }>
>;

const near = (actual: number, expected: number, tolerance = 1e-6, message = "") =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message} 期望 ${expected}，实际 ${actual}`);

/** 点到折线的最短距离，用来验证「舰身中心贴合航线」。 */
function distanceToPolyline(point: Point2, points: Point2[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq));
    best = Math.min(best, Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t)));
  }
  return best;
}

const CORNER: Point2[] = [
  { x: 100, y: 100 },
  { x: 200, y: 100 },
  { x: 200, y: 220 },
  { x: 120, y: 260 },
];

test("headingDeg：0° 是舰头朝上，顺时针为正", () => {
  near(headingDeg({ x: 0, y: 0 }, { x: 0, y: -10 }), 0, 1e-9, "正北（画布上方）");
  near(headingDeg({ x: 0, y: 0 }, { x: 10, y: 0 }), 90, 1e-9, "正东");
  near(headingDeg({ x: 0, y: 0 }, { x: 0, y: 10 }), 180, 1e-9, "正南");
  near(headingDeg({ x: 0, y: 0 }, { x: -10, y: 0 }), 270, 1e-9, "正西");
});

test("headingWorldDeg：世界 y 向上时，正北为 0°", () => {
  near(headingWorldDeg({ x: 0, y: 0 }, { x: 0, y: 10 }), 0, 1e-9, "正北");
  near(headingWorldDeg({ x: 0, y: 0 }, { x: 10, y: 0 }), 90, 1e-9, "正东");
  near(headingWorldDeg({ x: 0, y: 0 }, { x: 0, y: -10 }), 180, 1e-9, "正南");
  near(headingWorldDeg({ x: 0, y: 0 }, { x: -10, y: 0 }), 270, 1e-9, "正西");
  near(headingWorldDeg({ x: 0, y: 0 }, { x: 10, y: 10 }), 45, 1e-9, "东北");
  near(headingWorldDeg({ x: 0, y: 0 }, { x: 10, y: -10 }), 135, 1e-9, "东南");
  near(headingWorldDeg({ x: 0, y: 0 }, { x: -10, y: -10 }), 225, 1e-9, "西南");
  near(headingWorldDeg({ x: 0, y: 0 }, { x: -10, y: 10 }), 315, 1e-9, "西北");
});

test("buildTrack：点数不足或零长度返回 null", () => {
  assert.equal(buildTrack([]), null);
  assert.equal(buildTrack([{ x: 3, y: 4 }]), null);
  assert.equal(
    buildTrack([
      { x: 5, y: 5 },
      { x: 5, y: 5 },
    ]),
    null,
    "两个重合点没有方向",
  );
});

test("buildTrack：段长与总长", () => {
  const track = buildTrack(CORNER);
  assert.ok(track);
  assert.deepEqual(track.lengths, [100, 120, Math.hypot(80, 40)]);
  near(track.totalLength, 100 + 120 + Math.hypot(80, 40));
  assert.equal(track.points.length, CORNER.length);
  // 顶点是拷贝，外部改动不影响轨迹
  CORNER[0].x = -999;
  near(track.points[0].x, 100);
  CORNER[0].x = 100;
});

test("sampleTrack：起点、终点与夹紧", () => {
  const track = buildTrack(CORNER);
  assert.ok(track);

  const start = sampleTrack(track, 0);
  assert.ok(start);
  near(start.x, 100);
  near(start.y, 100);
  near(start.headingDeg, 90, 1e-9, "第一段朝东");
  assert.equal(start.leg, 0);

  for (const progress of [1, 1.5]) {
    const end = sampleTrack(track, progress);
    assert.ok(end);
    near(end.x, 120, 1e-9, `progress=${progress} 必须停在终点`);
    near(end.y, 260, 1e-9, `progress=${progress} 必须停在终点`);
    assert.equal(end.leg, 2);
  }

  // 非有限进度按 0 处理（NaN / Infinity 都不该让舰船飞出画面）
  const weird = sampleTrack(track, Number.POSITIVE_INFINITY);
  assert.ok(weird);
  near(weird.x, 100);
  near(weird.y, 100);

  const back = sampleTrack(track, -1);
  assert.ok(back);
  near(back.x, 100);
  near(back.y, 100);
});

test("sampleTrack：舰身中心落在航线插值点上，朝向等于当前航段方向", () => {
  const track = buildTrack(CORNER);
  assert.ok(track);
  const total = track.totalLength;

  for (let i = 0; i <= 400; i += 1) {
    const progress = i / 400;
    const sample = sampleTrack(track, progress);
    assert.ok(sample);
    near(distanceToPolyline(sample, CORNER), 0, 1e-6, `progress=${progress} 偏离航线`);

    const a = CORNER[sample.leg];
    const b = CORNER[sample.leg + 1];
    near(sample.headingDeg, headingDeg(a, b), 1e-9, `progress=${progress} 朝向与航段不一致`);
  }

  // 进度与弧长成正比：半程 = 总长一半，此时已离开第一段（100）进入竖直段
  const half = sampleTrack(track, 0.5);
  assert.ok(half);
  near(half.x, 200, 1e-9, "半程应落在竖直段上");
  near(half.y, total / 2, 1e-9, "沿航线累计长度应为总长一半");
  assert.equal(half.leg, 1);
});

test("sampleTrack：多段切换不跳位、不突然反向", () => {
  const track = buildTrack(CORNER);
  assert.ok(track);

  const steps = 600;
  const maxPositionJump = (track.totalLength / steps) * 1.01 + 1e-6;
  let previous = sampleTrack(track, 0);
  assert.ok(previous);

  for (let i = 1; i <= steps; i += 1) {
    const sample = sampleTrack(track, i / steps);
    assert.ok(sample);
    const jump = Math.hypot(sample.x - previous.x, sample.y - previous.y);
    assert.ok(jump <= maxPositionJump, `第 ${i} 步位置跳了 ${jump}`);

    // 未平滑的原始朝向每步最多转 90°（折线拐角），但绝不能出现 180° 反向
    const turn = Math.abs(shortestDeltaDeg(previous.headingDeg, sample.headingDeg));
    assert.ok(turn < 90 + 1e-6, `第 ${i} 步朝向反转了 ${turn}°`);

    previous = sample;
  }
});

test("easeAngleDeg：走最短弧、factor=1 直接对齐、factor=0 不动", () => {
  near(easeAngleDeg(350, 10, 1), 370, 1e-9, "跨 0° 时应往上走（350→370），不是 350→10");
  near(easeAngleDeg(10, 350, 1), -10, 1e-9, "反方向同理");
  near(easeAngleDeg(42, 300, 0), 42);
  near(easeAngleDeg(0, 90, 0.5), 45);
  near(shortestDeltaDeg(10, 370), 0);
  // 正对面取 -180（范围 [-180, 180)）
  assert.equal(shortestDeltaDeg(0, 180), -180);
  assert.equal(shortestDeltaDeg(0, -180), -180);
});

test("贴图清单：两态同尺寸同锚点，舰身长度有效", () => {
  for (const ship of SHIPS) {
    const entry = MANIFEST[ship.id];
    assert.ok(entry, `${ship.id} 缺少贴图清单条目`);

    const idle = entry.idle;
    const active = entry.active;
    assert.equal(active.w, idle.w, `${ship.id} 两态宽度不一致，切换状态会跳位`);
    assert.equal(active.h, idle.h, `${ship.id} 两态高度不一致，切换状态会跳位`);
    assert.deepEqual(idle.anchor, [0.5, 0.5], `${ship.id} 待机图锚点应为画布中心`);
    assert.deepEqual(active.anchor, [0.5, 0.5], `${ship.id} 启动图锚点应为画布中心`);
    assert.ok(idle.hullLen > 0, `${ship.id} 舰身长度无效`);
    assert.ok(idle.h > idle.hullLen * 0.5, `${ship.id} 舰身不该被画布裁掉`);

    assert.equal(spriteOf(ship.id, "idle").w, idle.w);
    assert.equal(spriteOf(ship.id, "idle").url, `/ships/${idle.file}`);
    assert.equal(spriteOf(ship.id, "active").url, `/ships/${active.file}`);
  }
});

test("默认舰船是 Furina-G，且在舰船库里", () => {
  assert.equal(DEFAULT_SHIP_ID, "furina-g");
  const ship = getShip(DEFAULT_SHIP_ID);
  assert.equal(ship.name, "Furina");
  assert.deepEqual(ship.type, ["shuttle-omni", "cruiser"]);
  assert.equal(spriteOf(ship.id, "idle").url, "/ships/furina-g-idle.png");
});
