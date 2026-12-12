/* 航段朝向：把「这一帧该朝哪」从 UI 里拆出来，便于单测。
 * 规则：
 * - 普通航段（巡航）朝本段方向；
 * - 折跃/虫洞的转场过程中保持进入前的朝向（fallback），转场结束（atTo）才转向下一段；
 * - 首段没有「上一航段」可保持，出发预览帧与首帧直接朝首段自身方向 —— 否则舰头会停在默认 0°；
 * - 任何情况下都返回一个有限角度，不返回 null。 */

import { headingWorldDeg, type Point2 } from "./track.ts";

export interface HeadingLeg {
  type: string;
  from: Point2;
  to: Point2;
}

/** 某一帧应朝向的角度（北 0°、东 90°、南 180°、西 270°，y 向上）。 */
export function headingForLeg(
  legs: readonly HeadingLeg[],
  legIndex: number,
  atTo: boolean,
  fallback: number,
): number {
  const segment = legs[legIndex];
  if (!segment) return fallback;

  const transition = segment.type === "fold" || segment.type === "wormhole";
  // 中途的折跃/虫洞：保持进入前的朝向
  if (transition && !atTo && legIndex > 0) return fallback;

  // 首段的转场用本段自身的朝向；atTo 之后一律朝下一段
  const target = transition && atTo ? legs[legIndex + 1] ?? segment : segment;
  const deg = headingWorldDeg(target.from, target.to);
  return Number.isFinite(deg) ? deg : fallback;
}
