/* 登舰资格：只在本次运行内有效，不写入 localStorage，重启即失效。
 * 老版本曾把 boarding 写进 astra:account，启动时用 clearLegacyBoarding 清掉。 */

import { readStored, writeStored } from "./store.ts";

let active = false;

export function boardingActive(): boolean {
  return active;
}

export function startBoarding(): void {
  active = true;
}

/** 「结束本次行程」：立刻失效，本次行程的票据已用完，需要重新生成 */
export function endBoarding(): void {
  active = false;
}

export function clearLegacyBoarding(): void {
  const raw = readStored("account");
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || !("boarding" in parsed)) return;
    delete parsed.boarding;
    writeStored("account", JSON.stringify(parsed));
  } catch {
    // 坏数据交给 account.ts 的加载逻辑回退，这里不动
  }
}
