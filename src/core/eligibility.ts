/* 资格前置条件：纯函数，界面只负责展示缺少哪几项。 */

import type { AccountState } from "./account.ts";
import type { DemoCredentials } from "./credentials.ts";

export type MissingCode = "identity" | "ecard" | "ticket" | "plan" | "driver" | "starship";

export interface EligibilityInput {
  verified: boolean;
  planId: string | null;
  ecard: boolean;
  ticket: boolean;
  driverLicense: boolean;
  starshipLicense: boolean;
}

export function eligibilityInput(account: AccountState, creds: DemoCredentials): EligibilityInput {
  return {
    verified: account.verified,
    planId: account.planId,
    ecard: creds.ecard,
    ticket: creds.ticket,
    driverLicense: creds.driverLicense,
    starshipLicense: creds.starshipLicense,
  };
}

/** 登舰：身份认证 + 电子信息卡 + 本次票据 + 订阅 */
export function boardingMissing(input: EligibilityInput): MissingCode[] {
  const missing: MissingCode[] = [];
  if (!input.verified) missing.push("identity");
  if (!input.ecard) missing.push("ecard");
  if (!input.ticket) missing.push("ticket");
  if (!input.planId) missing.push("plan");
  return missing;
}

/** 执舰：身份认证 + 电子信息卡 + 终身驾照 + 星舰驾驶资格卡（不需要票据） */
export function commandMissing(input: EligibilityInput): MissingCode[] {
  const missing: MissingCode[] = [];
  if (!input.verified) missing.push("identity");
  if (!input.ecard) missing.push("ecard");
  if (!input.driverLicense) missing.push("driver");
  if (!input.starshipLicense) missing.push("starship");
  return missing;
}
