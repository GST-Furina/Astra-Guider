/* 极小的本地存储封装：读不出来就当作没有（无 localStorage、隐私模式、被禁用都不炸）。 */

const PREFIX = "astra:";

export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(PREFIX + key, value);
  } catch {
    // 存不了就算了，界面照常用
  }
}

/** 读一个「只允许若干取值」的设置：值不在白名单里（老版本存的、手改过的）就退回默认值。 */
export function readStoredChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const stored = readStored(key);
  return stored !== null && (allowed as readonly string[]).includes(stored) ? (stored as T) : fallback;
}
