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
