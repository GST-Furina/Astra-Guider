/* 演示账户状态：只持久化白名单里的字段。
 * 允许存：认证状态、Astra 账户号、姓名、国籍、身份类型、订阅状态、执舰资格。
 * 登舰资格只在本次运行内有效（见 core/boarding.ts），不写进来。
 * 卡号、税号、证件、电话、生物信息、支付密码一律只在内存，刷新即失效。 */

import { readStored, writeStored } from "./store.ts";

export type Role = "user" | "captain";

export interface AccountState {
  verified: boolean;
  accountNo: string | null;
  name: string;
  nationality: string;
  role: Role | null;
  planId: string | null;
  command: boolean;
}

export const EMPTY_ACCOUNT: AccountState = {
  verified: false,
  accountNo: null,
  name: "",
  nationality: "",
  role: null,
  planId: null,
  command: false,
};

const STORE_KEY = "account";
const KEYS: (keyof AccountState)[] = [
  "verified",
  "accountNo",
  "name",
  "nationality",
  "role",
  "planId",
  "command",
];

export function loadAccount(): AccountState {
  const raw = readStored(STORE_KEY);
  if (!raw) return { ...EMPTY_ACCOUNT };
  try {
    const parsed = JSON.parse(raw) as Partial<AccountState>;
    return sanitize(parsed);
  } catch {
    return { ...EMPTY_ACCOUNT };
  }
}

/** 只拷贝白名单字段：任何多余键（卡号、税号、电话……）都不会落盘 */
export function sanitize(input: Partial<AccountState> & Record<string, unknown>): AccountState {
  const out = { ...EMPTY_ACCOUNT };
  for (const key of KEYS) {
    const value = input[key];
    if (value === undefined) continue;
    if (key === "verified" || key === "command") out[key] = Boolean(value);
    else if (key === "role") out.role = value === "captain" || value === "user" ? value : null;
    else if (value === null || typeof value === "string") (out as Record<string, unknown>)[key] = value;
  }
  return out;
}

export function saveAccount(patch: Partial<AccountState>): AccountState {
  const next = sanitize({ ...loadAccount(), ...patch });
  writeStored(STORE_KEY, JSON.stringify(next));
  return next;
}

/** 重置演示数据：账户、订阅、资格与内存中的凭证/密码 */
export function resetDemo(): void {
  writeStored(STORE_KEY, JSON.stringify(EMPTY_ACCOUNT));
}
