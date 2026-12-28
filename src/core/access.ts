import type { State } from "./operations.ts";
import type { AccountState } from "./account.ts";
import type { Wormhole, WormholeKind } from "./router.ts";

type Clearance=Pick<State,"owner"|"rank"|"active"|"cards"|"lockedCards">;
type RouteAccount=AccountState & {clearance?:Clearance};
export function activeU(s?:Clearance) {
  return !!s && s.rank===8 && s.active===8 && s.cards.includes(8) && !s.lockedCards?.includes(8);
}

export const DEV_GRADE_KEY = "astra:dev-grade";

export interface AccessResult {
  ok: boolean;
  /** 不可用原因（中文原文，界面用 t() 出双语） */
  reason?: "维护中" | "需要 U 级执舰资格" | "暂不可用";
}

/** 只有 Vite 开发构建里才为 true；Node 测试里 import.meta.env 不存在，同样为 false。 */
const DEV = typeof import.meta.env !== "undefined" && import.meta.env.DEV === true;

// The planner only receives the current profile's clearance, never lab data.
export function hasGradeU(account: RouteAccount | null | undefined): boolean {
  if(account?.verified && account.accountNo && account.accountNo===account.clearance?.owner &&
     activeU(account.clearance)) return true;
  if (!DEV) return false;
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(DEV_GRADE_KEY) === "U";
  } catch {
    return false;
  }
}

/** 占位：是否属于官方舰队。官方舰队系统还没有，恒为 false。 */
export function isOfficialFleet(_account: RouteAccount | null | undefined): boolean {
  return false;
}

/** 判断当前账号能否使用某种类型的虫洞。 */
export function canUseWormhole(
  kind: WormholeKind,
  account: RouteAccount | null | undefined,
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
  account: RouteAccount | null | undefined,
): Wormhole[] {
  return wormholes.filter((hole) => {
    if (hole.kind === "stable" || hole.kind === "restricted") {
      return canUseWormhole(hole.kind, account).ok;
    }
    return false;
  });
}
