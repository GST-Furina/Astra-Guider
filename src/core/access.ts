/* 虫洞权限占位（第 10 步）。等级系统与官方舰队还没有实现，
   所以：
   - stable / natural：任何人都能用；
   - maintenance：维护中，谁都不能用；
   - restricted：需要 U 级执舰资格或官方舰队 —— 目前两个判断恒为 false，一律不可用。
   hasGradeU / isOfficialFleet 是明确的占位函数，第 12 步接入真正的等级/舰队系统后替换。

   仅开发环境（import.meta.env.DEV）允许 localStorage 的 astra:dev-grade === "U" 模拟 U 级，
   方便手工测试；正式构建里这段代码会被 Vite 折叠掉，不读 localStorage。 */

import type { AccountState } from "./account.ts";
import type { Wormhole, WormholeKind } from "./router.ts";

export const DEV_GRADE_KEY = "astra:dev-grade";

export interface AccessResult {
  ok: boolean;
  /** 不可用原因（中文原文，界面用 t() 出双语） */
  reason?: "维护中" | "需要 U 级执舰资格" | "暂不可用";
}

/** 只有 Vite 开发构建里才为 true；Node 测试里 import.meta.env 不存在，同样为 false。 */
const DEV = typeof import.meta.env !== "undefined" && import.meta.env.DEV === true;

/**
 * 占位：是否拥有 U 级执舰资格。
 * 等级系统还没做，普通路径恒为 false；开发环境可用 localStorage 模拟（正式构建不含此分支）。
 */
export function hasGradeU(_account: AccountState | null | undefined): boolean {
  if (!DEV) return false;
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(DEV_GRADE_KEY) === "U";
  } catch {
    return false;
  }
}

/** 占位：是否属于官方舰队。官方舰队系统还没有，恒为 false。 */
export function isOfficialFleet(_account: AccountState | null | undefined): boolean {
  return false;
}

/** 判断当前账号能否使用某种类型的虫洞。 */
export function canUseWormhole(
  kind: WormholeKind,
  account: AccountState | null | undefined,
): AccessResult {
  if (kind === "stable" || kind === "natural") return { ok: true };
  if (kind === "maintenance") return { ok: false, reason: "维护中" };
  if (kind === "restricted") {
    if (hasGradeU(account) || isOfficialFleet(account)) return { ok: true };
    return { ok: false, reason: "需要 U 级执舰资格" };
  }
  return { ok: false, reason: "暂不可用" };
}

/**
 * 默认方案可用的虫洞：stable，以及有权限时的 restricted。
 * maintenance 与 natural（游隙没有固定出口）不进默认方案。
 */
export function defaultRouteWormholes(
  wormholes: readonly Wormhole[],
  account: AccountState | null | undefined,
): Wormhole[] {
  return wormholes.filter((hole) => {
    if (hole.kind === "stable" || hole.kind === "restricted") {
      return canUseWormhole(hole.kind, account).ok;
    }
    return false;
  });
}
