/* 航段朝向：把「这一帧该朝哪」从 UI 里拆出来，便于单测。
 * 规则：
 * - 普通航段（巡航）朝本段方向；
 * - 折跃/虫洞的转场过程中保持进入前的朝向（fallback），转场结束（atTo）才转向下一段；
 * - 首段没有「上一航段」可保持，出发预览帧与首帧直接朝首段自身方向 —— 否则舰头会停在默认 0°；
 * - 星表里找不到的星不能让数组缩水：下标必须与 frame.legIndex 一一对应，
 *   这类航段留成占位项（from/to 为 null），朝向一律回落到上一帧朝向；
 * - 任何情况下都返回一个有限角度，不返回 null。 */

import { headingWorldDeg, type Point2 } from "./track.ts";

export interface HeadingLeg {
  type: string;
  /** 未知天体为 null：这一帧没有方向可算 */
  from: Point2 | null;
  to: Point2 | null;
}

/** 方案航段（只用到 type 与两端 id）。 */
export interface HeadingSegment {
  type: string;
  from: string;
  to: string;
}

/** 方案航段 → 朝向表。找不到的天体保留占位项，下标与 legIndex 严格对齐。 */
export function buildHeadingLegs(
  segments: readonly HeadingSegment[],
  pointOf: (id: string) => Point2 | null,
): HeadingLeg[] {
  return segments.map((segment) => {
    const a = pointOf(segment.from);
    const b = pointOf(segment.to);
    if (!a || !b) return { type: segment.type, from: null, to: null };
    return { type: segment.type, from: a, to: b };
  });
}

/** 某一帧应朝向的角度（北 0°、东 90°、南 180°、西 270°，y 向上）。 */
export function headingForLeg(
  legs: readonly HeadingLeg[],
  legIndex: number,
  atTo: boolean,
  fallback: number,
): number {
  const segment = legs[legIndex];
  if (!segment || !segment.from || !segment.to) return fallback;

  const transition = segment.type === "fold" || segment.type === "wormhole";
  // 中途的折跃/虫洞：保持进入前的朝向
  if (transition && !atTo && legIndex > 0) return fallback;

  // 首段的转场用本段自身的朝向；atTo 之后一律朝下一段
  const target = transition && atTo ? legs[legIndex + 1] ?? segment : segment;
  return headingOf(target, fallback);
}

export function headingOf(target: HeadingLeg | undefined, fallback: number): number {
  if (!target?.from || !target.to) return fallback;

  if (target.from.x === target.to.x && target.from.y === target.to.y) return fallback;
  const deg = headingWorldDeg(target.from, target.to);
  return Number.isFinite(deg) ? deg : fallback;
}

/** Reproject the approach at each frame while a gate holds the vessel.
 * A screen angle cached before a camera turn no longer points down that course. */
export function facingLeg(legs: readonly HeadingLeg[], index: number, atTo: boolean): number {
  const leg = legs[index];
  if (!leg || (leg.type !== "wormhole" && leg.type !== "fold")) return index;
  if (atTo) return legs[index+1] ? index+1 : index;
  return Math.max(0,index-1);
}
