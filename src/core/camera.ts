/* 星图相机：世界坐标（光年）与屏幕像素之间的换算。
   纯粹数学，不碰 DOM，也不持有状态。

   世界坐标沿用 coords.ts 的俯视投影：x 指向春分点，y 补齐右手系。
   屏幕坐标以视口左上角为原点、y 轴向下，所以世界 y 轴在换算时取反。 */

import type { Vec2 } from "./coords.ts";

export interface Camera {
  /** 视口中心对应的世界坐标（光年） */
  cx: number;
  cy: number;
  /** 缩放：像素 / 光年 */
  scale: number;
  /** Clockwise yaw and inclination, in radians. Missing values keep the original overhead projection. */
  angle?: number;
  tilt?: number;
}

export interface ViewSize {
  w: number;
  h: number;
}

export interface ZoomLimits {
  min: number;
  max: number;
}

/** 缩放的下限：视口为 0 时也保持正数，换算里不会出现 NaN / Infinity。 */
export const MIN_SCALE = 1e-6;

const num = (value: number, fallback: number): number => (Number.isFinite(value) ? value : fallback);

const safeScale = (scale: number): number => Math.max(MIN_SCALE, num(scale, MIN_SCALE));

function basis(camera: Camera) {
  const angle = num(camera.angle ?? 0, 0);
  const tilt = Math.min(Math.PI / 3, Math.max(0, num(camera.tilt ?? 0, 0)));
  return { c: Math.cos(angle), s: Math.sin(angle), v: Math.cos(tilt) };
}

export function turnCamera(camera: Camera, dx: number, dy: number): Camera {
  const a = (camera.angle ?? 0) + dx * 0.006;
  return { ...camera, angle: Math.atan2(Math.sin(a), Math.cos(a)),
    tilt: Math.max(0, Math.min(Math.PI / 3, (camera.tilt ?? 0) - dy * 0.005)) };
}

/** 世界坐标 → 屏幕像素。 */
export function worldToScreen(camera: Camera, view: ViewSize, point: Vec2): Vec2 {
  const w = Math.max(0, num(view.w, 0));
  const h = Math.max(0, num(view.h, 0));
  const scale = safeScale(camera.scale);

  const { c, s, v } = basis(camera);
  const dx = (num(point.x, 0) - num(camera.cx, 0)) * scale;
  const dy = (num(camera.cy, 0) - num(point.y, 0)) * scale;
  return { x: w / 2 + c * dx - s * dy, y: h / 2 + (s * dx + c * dy) * v };
}

/** 屏幕像素 → 世界坐标。 */
export function screenToWorld(camera: Camera, view: ViewSize, point: Vec2): Vec2 {
  const w = Math.max(0, num(view.w, 0));
  const h = Math.max(0, num(view.h, 0));
  const scale = safeScale(camera.scale);

  const { c, s, v } = basis(camera);
  const dx = (num(point.x, 0) - w / 2) / scale;
  const dy = (num(point.y, 0) - h / 2) / (scale * v);
  return { x: num(camera.cx, 0) + c * dx + s * dy, y: num(camera.cy, 0) + s * dx - c * dy };
}

/** 以屏幕上某点为中心缩放：缩放前后，该点下面的世界坐标保持不动。 */
export function zoomAt(
  camera: Camera,
  view: ViewSize,
  screenPoint: Vec2,
  factor: number,
  limits: ZoomLimits,
): Camera {
  const scale = safeScale(camera.scale);
  if (!Number.isFinite(factor) || factor <= 0) {
    return { ...camera, cx: num(camera.cx, 0), cy: num(camera.cy, 0), scale };
  }

  const min = Math.max(MIN_SCALE, Math.min(limits.min, limits.max));
  const max = Math.max(min, Math.max(limits.min, limits.max));
  const next = Math.min(max, Math.max(min, scale * factor));

  const world = screenToWorld(camera, view, screenPoint);
  const offset = screenToWorld({ ...camera, scale: next, cx: 0, cy: 0 }, view, screenPoint);
  return { ...camera, cx: world.x - offset.x, cy: world.y - offset.y, scale: next };
}

/** 拖动平移：把画面内容移动 (dxPx, dyPx) 像素（屏幕方向）。 */
export function panBy(camera: Camera, dxPx: number, dyPx: number): Camera {
  const scale = safeScale(camera.scale);

  const center = screenToWorld(camera, {w: 0, h: 0}, {x: -dxPx, y: -dyPx});
  return { ...camera, cx: center.x, cy: center.y, scale };
}

/**
 * 让所有点落在视口内（四周留 padding 像素），返回对应的相机。
 * 空列表、只有一个点或视口为 0 时也返回有限值。
 */
export function fitPoints(points: readonly Vec2[], view: ViewSize, padding: number): Camera {
  const w = Math.max(0, num(view.w, 0));
  const h = Math.max(0, num(view.h, 0));
  const pad = Math.max(0, num(padding, 0));
  const availW = Math.max(0, w - pad * 2);
  const availH = Math.max(0, h - pad * 2);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const point of points) {
    const x = num(point.x, NaN);
    const y = num(point.y, NaN);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }

  if (!Number.isFinite(minX)) {
    return { cx: 0, cy: 0, scale: 1 };
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const scaleX = spanX > 0 ? availW / spanX : Infinity;
  const scaleY = spanY > 0 ? availH / spanY : Infinity;
  let scale = Math.min(scaleX, scaleY);

  // 所有点重合、或点连成一条竖线/横线时，min 里会混进 Infinity
  if (!Number.isFinite(scale)) scale = 1;

  return {
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    scale: Math.max(MIN_SCALE, scale),
  };
}

/** 由全图相机推导缩放范围：适配全图的 0.05 倍到 160 倍。 */
export function zoomLimits(fit: Camera): ZoomLimits {
  const scale = safeScale(fit.scale);
  return { min: scale * 0.05, max: scale * 160 };
}

/**
 * 跟随星舰：目标仍在内侧安全框（四边各留 marginRatio）时相机不动；
 * 一旦出界，就平移到目标刚好落回对应边界。视口为 0 时原样返回。
 * 返回的是新相机，不修改传入对象。
 */
export function followStep(
  camera: Camera,
  view: ViewSize,
  targetWorld: Vec2,
  marginRatio = 0.3,
): Camera {
  const safe: Camera = {
    ...camera,
    cx: num(camera.cx, 0),
    cy: num(camera.cy, 0),
    scale: safeScale(camera.scale),
  };
  const w = Math.max(0, num(view.w, 0));
  const h = Math.max(0, num(view.h, 0));
  if (w <= 0 || h <= 0) return safe;

  const ratio = Math.min(0.45, Math.max(0, num(marginRatio, 0.3)));
  const screen = worldToScreen(safe, { w, h }, { x: num(targetWorld.x, 0), y: num(targetWorld.y, 0) });
  const marginX = w * ratio;
  const marginY = h * ratio;

  let dx = 0;
  let dy = 0;
  if (screen.x < marginX) dx = marginX - screen.x;
  else if (screen.x > w - marginX) dx = (w - marginX) - screen.x;
  if (screen.y < marginY) dy = marginY - screen.y;
  else if (screen.y > h - marginY) dy = (h - marginY) - screen.y;

  if (dx === 0 && dy === 0) return safe;
  return panBy(safe, dx, dy);
}

export interface FollowEaseOptions {
  /** 四边安全区比例，默认 0.3 */
  marginRatio?: number;
  /** 指数平滑时间常数（秒），默认 0.25 */
  timeConstant?: number;
}

/**
 * 平滑跟随：目标在安全框内不动；出界后按指数平滑逼近 followStep 的目标相机。
 * dtSec 为 0、负数或 NaN 时原样返回；视口为 0 时原样返回。
 * 返回新相机，不修改传入对象。
 */
export function followEase(
  camera: Camera,
  view: ViewSize,
  targetWorld: Vec2,
  dtSec: number,
  options: FollowEaseOptions = {},
): Camera {
  const safe: Camera = {
    ...camera,
    cx: num(camera.cx, 0),
    cy: num(camera.cy, 0),
    scale: safeScale(camera.scale),
  };
  const dt = num(dtSec, 0);
  if (dt <= 0) return safe;

  const goal = followStep(safe, view, targetWorld, options.marginRatio ?? 0.3);
  if (goal.cx === safe.cx && goal.cy === safe.cy) return safe;

  const tau = Math.max(1e-4, num(options.timeConstant ?? 0.25, 0.25));
  // 亚像素级差距直接落位，避免每帧都做无意义的微小平移
  if (Math.hypot((goal.cx - safe.cx) * safe.scale, (goal.cy - safe.cy) * safe.scale) < 1.5) return goal;
  const alpha = Math.min(1, 1 - Math.exp(-dt / tau));
  return {
    ...safe,
    cx: safe.cx + (goal.cx - safe.cx) * alpha,
    cy: safe.cy + (goal.cy - safe.cy) * alpha,
    scale: safe.scale,
  };
}

/**
 * 虫洞穿越滑动用的缓动：三次 in-out，进出都慢、中间快。
 * progress 先夹到 0–1，退化输入（NaN）按 0 处理，不会给出 NaN 的镜头。
 */
export function slideEase(progress: number): number {
  const p = Math.min(1, Math.max(0, num(progress, 0)));
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

/**
 * 穿越滑动的镜头：只平移，缩放不动。
 *
 * 落点约定（滑动结束时出口星必须在视口正中）：progress = 1 时
 * 镜头中心正好等于出口星的世界坐标，于是 worldToScreen 给出的屏幕坐标
 * 就是 (w/2, h/2)。这条换算被 tests/camera.test.ts 逐点断言，
 * 任何把终点写成「出口星附近」而不是「出口星本身」的改动都会在那里报错。
 */
export function slideCamera(start: Camera, to: Vec2, progress: number): Camera {
  const eased = slideEase(progress);
  const cx = num(start.cx, 0);
  const cy = num(start.cy, 0);
  return {
    ...start,
    cx: cx + (num(to.x, 0) - cx) * eased,
    cy: cy + (num(to.y, 0) - cy) * eased,
    scale: safeScale(start.scale),
  };
}
