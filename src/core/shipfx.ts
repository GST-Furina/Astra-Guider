/* 舰载特效状态：尾焰强度/配色与护盾。
   只读飞行帧，不碰 DOM、不看时间，方便直接测。
   折跃与虫洞是星舰自带的能力：效果只出现在舰上，不留固定图标。 */

import type { FlightFrame } from "./flight.ts";

export type TailColor = "normal" | "fold" | "worm";
export type ShieldKind = "fold" | "worm" | null;

export interface ShipFx {
  /** 尾焰强度 0–1 */
  tail: number;
  tailColor: TailColor;
  /** 护盾：折跃蓄能到折跃出现是 fold，虫洞接近到出口稳定是 worm */
  shield: ShieldKind;
}

const FOLD_SHIELD = new Set<FlightFrame["phase"]>([
  "fold-charge",
  "fold-vanish",
  "fold-appear",
]);

const WORM_SHIELD = new Set<FlightFrame["phase"]>([
  "worm-approach",
  "worm-entry",
  "worm-switch",
  "worm-exit",
  "worm-settle",
]);

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * 一帧的舰载特效。
 * @param peakSpeed 本趟的峰值速度，用来把尾焰归一化到 0–1；缺省 1 时按绝对值截断
 * @param active 是否还在飞（暂停/停止/抵达后传 false，尾焰归零、护盾收起）
 */
export function shipFxOf(frame: FlightFrame, peakSpeed = 1, active = true): ShipFx {
  const shield = FOLD_SHIELD.has(frame.phase)
    ? "fold"
    : WORM_SHIELD.has(frame.phase) ? "worm" : null;

  const tailColor: TailColor = frame.type === "fold"
    ? "fold"
    : frame.type === "wormhole" ? "worm" : "normal";

  // 停飞时护盾也收起；只是这一帧不可见（折跃消失、虫洞穿越）则护盾保持
  if (!active) return { tail: 0, tailColor, shield: null };
  if (!frame.visible) return { tail: 0, tailColor, shield };

  if (frame.phase === "fold-charge") {
    // 蓄能时脉动增强，和橙环同拍
    return { tail: clamp01(0.55 + 0.45 * (0.5 + 0.5 * Math.sin(frame.phaseT * Math.PI * 4))), tailColor, shield };
  }
  if (frame.phase === "fold-appear" || frame.phase === "fold-settle") {
    return { tail: 0.22, tailColor, shield };
  }

  const peak = Math.max(Math.abs(peakSpeed), 1e-9);
  return { tail: clamp01((frame.speedLyPerSec / peak) * 0.9), tailColor, shield };
}
