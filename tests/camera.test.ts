/* 相机换算的硬约束：往返一致、鼠标下的世界点缩放时不动、缩放范围、退化输入不出 NaN。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MIN_SCALE,
  fitPoints,
  followEase,
  followStep,
  panBy,
  turnCamera,
  screenToWorld,
  slideCamera,
  slideEase,
  worldToScreen,
  zoomAt,
  zoomLimits,
  type Camera,
  type ViewSize,
} from "../src/core/camera.ts";

const near = (actual: number, expected: number, tolerance = 1e-9, message = "") =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message} 期望 ${expected}，实际 ${actual}`);

const VIEW: ViewSize = { w: 800, h: 600 };
const CAM: Camera = { cx: 3, cy: -2, scale: 12 };

test("世界坐标与屏幕坐标往返一致", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 5.5, y: -3.25 },
    { x: -12, y: 8 },
    { x: 0.001, y: 0.001 },
  ];

  for (const point of points) {
    const screen = worldToScreen(CAM, VIEW, point);
    const back = screenToWorld(CAM, VIEW, screen);
    near(back.x, point.x, 1e-9, "x 往返");
    near(back.y, point.y, 1e-9, "y 往返");
  }
});

test("屏幕 y 轴向下：世界 y 更大的点画在更上面", () => {
  const low = worldToScreen(CAM, VIEW, { x: 0, y: 0 });
  const high = worldToScreen(CAM, VIEW, { x: 0, y: 1 });

  near(low.x, high.x, 1e-9, "同一世界 x → 同一屏幕 x");
  assert.ok(high.y < low.y, "世界 y 增大时屏幕 y 减小");
});

test("zoomAt：鼠标下的世界点保持不动，缩放按倍数相乘", () => {
  const limits = { min: 2, max: 200 };
  const cursor = { x: 123, y: 456 };
  const before = screenToWorld(CAM, VIEW, cursor);
  const zoomed = zoomAt(CAM, VIEW, cursor, 1.7, limits);
  const after = screenToWorld(zoomed, VIEW, cursor);

  near(zoomed.scale, CAM.scale * 1.7, 1e-9, "缩放倍数");
  near(after.x, before.x, 1e-9, "鼠标下世界 x");
  near(after.y, before.y, 1e-9, "鼠标下世界 y");
  near(worldToScreen(zoomed, VIEW, before).x, cursor.x, 1e-9, "世界点仍落在鼠标处 x");
  near(worldToScreen(zoomed, VIEW, before).y, cursor.y, 1e-9, "世界点仍落在鼠标处 y");
});

test("zoomAt：缩放上下限", () => {
  const limits = { min: 2, max: 200 };

  const maxed = zoomAt(CAM, VIEW, { x: 400, y: 300 }, 1e9, limits);
  near(maxed.scale, 200, 1e-9, "放大封顶");

  const minned = zoomAt(CAM, VIEW, { x: 400, y: 300 }, 1e-9, limits);
  near(minned.scale, 2, 1e-9, "缩小到底");

  const bad = zoomAt(CAM, VIEW, { x: 400, y: 300 }, Number.NaN, limits);
  near(bad.scale, CAM.scale, 1e-9, "非法倍数不动");
  near(bad.cx, CAM.cx, 1e-9);
  near(bad.cy, CAM.cy, 1e-9);
});

test("zoomLimits：适配全图的 0.05 倍到 160 倍", () => {
  const limits = zoomLimits({ cx: 0, cy: 0, scale: 10 });

  near(limits.min, 0.5);
  near(limits.max, 1600);
});

test("旋转、倾斜后仍锚定光标，可拖动和跟随", () => {
  const camera = turnCamera(CAM, 256, -999);
  near(camera.tilt!, Math.PI / 3);
  const cursor = { x: 35, y: 400 };
  const world = screenToWorld(camera, VIEW, cursor);
  const zoomed = zoomAt(camera, VIEW, cursor, 15, zoomLimits(CAM));
  const point = worldToScreen(panBy(zoomed, 80, -20), VIEW, world);
  near(point.x, cursor.x + 80);
  near(point.y, cursor.y - 20);
  const tracked = followEase(zoomed, VIEW, {x: 500, y: 200}, 1);
  near(tracked.angle!, camera.angle!);
  near(tracked.tilt!, camera.tilt!);
});

test("panBy：屏幕内容跟着指针移动同样的像素", () => {
  const world = { x: 4, y: -1 };
  const before = worldToScreen(CAM, VIEW, world);
  const moved = panBy(CAM, 25, -14);
  const after = worldToScreen(moved, VIEW, world);

  near(after.x - before.x, 25, 1e-9, "x 位移");
  near(after.y - before.y, -14, 1e-9, "y 位移");
});

test("fitPoints：所有点落在留白之内，画面居中", () => {
  const points = [
    { x: -10, y: -5 },
    { x: 12, y: 6 },
    { x: 0, y: 0 },
    { x: 3, y: -8 },
  ];
  const padding = 40;
  const camera = fitPoints(points, VIEW, padding);

  near(camera.cx, 1);
  near(camera.cy, -1);

  for (const point of points) {
    const screen = worldToScreen(camera, VIEW, point);
    assert.ok(screen.x >= padding - 1e-9 && screen.x <= VIEW.w - padding + 1e-9, `x 在留白内：${screen.x}`);
    assert.ok(screen.y >= padding - 1e-9 && screen.y <= VIEW.h - padding + 1e-9, `y 在留白内：${screen.y}`);
  }
});

test("退化输入：空点集、单点、零视口都不出 NaN / Infinity", () => {
  const finiteCamera = (camera: Camera): void => {
    assert.ok(Number.isFinite(camera.cx), "cx 有限");
    assert.ok(Number.isFinite(camera.cy), "cy 有限");
    assert.ok(Number.isFinite(camera.scale) && camera.scale > 0, "scale 有限且为正");
  };

  const empty = fitPoints([], VIEW, 40);
  finiteCamera(empty);

  const single = fitPoints([{ x: 5, y: -7 }], VIEW, 40);
  finiteCamera(single);
  near(single.cx, 5);
  near(single.cy, -7);

  const zeroView = fitPoints([{ x: 0, y: 0 }, { x: 10, y: 4 }], { w: 0, h: 0 }, 40);
  finiteCamera(zeroView);
  assert.ok(zeroView.scale >= MIN_SCALE);

  const zeroScreen = worldToScreen(zeroView, { w: 0, h: 0 }, { x: 1, y: 2 });
  assert.ok(Number.isFinite(zeroScreen.x) && Number.isFinite(zeroScreen.y), "零视口屏幕坐标有限");

  const zeroWorld = screenToWorld(zeroView, { w: 0, h: 0 }, { x: 0, y: 0 });
  assert.ok(Number.isFinite(zeroWorld.x) && Number.isFinite(zeroWorld.y), "零视口世界坐标有限");

  const zoomed = zoomAt(zeroView, { w: 0, h: 0 }, { x: 0, y: 0 }, 2, zoomLimits(zeroView));
  finiteCamera(zoomed);
});

test("followStep：目标在内侧安全框内不动", () => {
  const target = { x: CAM.cx + 2, y: CAM.cy - 1 };
  const next = followStep(CAM, VIEW, target, 0.3);
  near(next.cx, CAM.cx);
  near(next.cy, CAM.cy);
  near(next.scale, CAM.scale);
});

test("followStep：目标出右侧后刚好回到内侧边界", () => {
  const margin = 0.3;
  const screenX = VIEW.w + 120;
  const target = {
    x: CAM.cx + (screenX - VIEW.w / 2) / CAM.scale,
    y: CAM.cy,
  };
  const next = followStep(CAM, VIEW, target, margin);
  const after = worldToScreen(next, VIEW, target);
  near(after.x, VIEW.w * (1 - margin), 1e-9, "右边界");
  near(after.y, VIEW.h / 2, 1e-9, "y 不动");
  near(next.scale, CAM.scale);
});

test("followStep：目标出上边界后刚好回到内侧边界", () => {
  const margin = 0.3;
  const screenY = -80;
  const target = {
    x: CAM.cx,
    y: CAM.cy - (screenY - VIEW.h / 2) / CAM.scale,
  };
  const next = followStep(CAM, VIEW, target, margin);
  const after = worldToScreen(next, VIEW, target);
  near(after.y, VIEW.h * margin, 1e-9, "上边界");
  near(after.x, VIEW.w / 2, 1e-9, "x 不动");
});

test("followStep：视口为 0 原样返回，不产生 NaN", () => {
  const next = followStep(CAM, { w: 0, h: 0 }, { x: 100, y: 100 }, 0.3);
  near(next.cx, CAM.cx);
  near(next.cy, CAM.cy);
  near(next.scale, CAM.scale);
  assert.ok(Number.isFinite(next.cx) && Number.isFinite(next.cy));
});

test("followEase：目标在内侧不动，视口为 0 / dt 退化时原样返回", () => {
  const inside = { x: CAM.cx + 1, y: CAM.cy + 1 };
  const same = followEase(CAM, VIEW, inside, 1 / 60);
  near(same.cx, CAM.cx);
  near(same.cy, CAM.cy);

  const zeroView = followEase(CAM, { w: 0, h: 0 }, { x: 100, y: 100 }, 1 / 60);
  near(zeroView.cx, CAM.cx);
  near(zeroView.cy, CAM.cy);

  for (const dt of [0, -0.1, Number.NaN]) {
    const paused = followEase(CAM, VIEW, { x: 1e6, y: 1e6 }, dt);
    near(paused.cx, CAM.cx);
    near(paused.cy, CAM.cy);
  }
});

test("followEase：出界后平滑逼近，多帧后进入安全框", () => {
  const target = { x: CAM.cx + 200, y: CAM.cy };
  const first = followEase(CAM, VIEW, target, 1 / 60, { timeConstant: 0.25 });
  assert.ok(first.cx > CAM.cx, "第一帧开始向目标平移");
  assert.ok(first.cx < followStep(CAM, VIEW, target).cx, "第一帧不能直接跳到目标相机");

  let camera = CAM;
  for (let i = 0; i < 120; i += 1) camera = followEase(camera, VIEW, target, 1 / 60, { timeConstant: 0.25 });
  const screen = worldToScreen(camera, VIEW, target);
  assert.ok(screen.x >= VIEW.w * 0.3 - 1e-6 && screen.x <= VIEW.w * 0.7 + 1e-6, `目标进入安全框：${screen.x}`);
  near(camera.scale, CAM.scale);
});

test("穿越滑动：结束后出口星正好落在视口正中（多缩放 × 多视口 × 多距离）", () => {
  const views: ViewSize[] = [
    { w: 900, h: 640 },
    { w: 1280, h: 720 },
    { w: 390, h: 844 },
    { w: 1920, h: 1080 },
  ];
  const scales = [0.6, 2.5, 6, 18, 120];
  const shifts = [
    { start: { cx: 0, cy: 0 }, to: { x: 1.2, y: -0.8 } },
    { start: { cx: -13.5, cy: 9.25 }, to: { x: 41.5, y: 36.5 } },
    { start: { cx: 2, cy: -2 }, to: { x: 2.001, y: -1.999 } },
    { start: { cx: -40, cy: -40 }, to: { x: 40, y: 40 } },
  ];

  for (const view of views) {
    for (const scale of scales) {
      for (const shift of shifts) {
        const start: Camera = { cx: shift.start.cx, cy: shift.start.cy, scale };
        const end = slideCamera(start, shift.to, 1);
        const screen = worldToScreen(end, view, shift.to);
        near(screen.x, view.w / 2, 1e-9, `x ${view.w}×${view.h} scale=${scale}`);
        near(screen.y, view.h / 2, 1e-9, `y ${view.w}×${view.h} scale=${scale}`);
        near(end.scale, scale, 1e-12, "滑动不改缩放");
      }
    }
  }
});

test("穿越滑动：progress 边界、退化输入与单调性", () => {
  const start: Camera = { cx: 3, cy: -2, scale: 12 };
  const to = { x: 7, y: 5 };

  near(slideCamera(start, to, 0).cx, start.cx, 1e-12, "0 在起点");
  near(slideCamera(start, to, 0).cy, start.cy, 1e-12, "0 在起点");
  near(slideCamera(start, to, 1).cx, to.x, 1e-12, "1 在终点");
  near(slideCamera(start, to, 1).cy, to.y, 1e-12, "1 在终点");
  near(slideCamera(start, to, -3).cx, start.cx, 1e-12, "负进度夹到 0");
  near(slideCamera(start, to, 4).cx, to.x, 1e-12, "超界进度夹到 1");
  near(slideCamera(start, to, Number.NaN).cx, start.cx, 1e-12, "NaN 当 0");
  near(slideEase(0.5), 0.5, 1e-12, "中点缓动为 0.5");
  near(slideEase(0), 0, 1e-12);
  near(slideEase(1), 1, 1e-12);

  // 越接近结尾，离出口星越近（不会来回摆）
  let previous = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= 40; i += 1) {
    const camera = slideCamera(start, to, i / 40);
    const distance = Math.hypot(camera.cx - to.x, camera.cy - to.y);
    assert.ok(distance <= previous + 1e-12, `progress=${i / 40} 距离变大：${distance} > ${previous}`);
    previous = distance;
  }
});
