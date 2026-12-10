/* 设置页：距离单位与深浅色。
   单位状态放在这里，路线页只读取，不反向依赖设置页的 DOM。 */

import { readStored, readStoredChoice, writeStored } from "../core/store.ts";
import type { DistanceUnit } from "../core/units";

export interface SettingsHooks {
  /** 距离单位变化后需要刷新文案的地方（路线页状态行）。 */
  onUnitChange: (unit: DistanceUnit) => void;
}

const UNIT_KEY = "unit";
const THEME_KEY = "theme";

let unit: DistanceUnit = readStoredChoice(UNIT_KEY, ["ly", "km"] as const, "ly");

/** 当前选中的距离单位。 */
export function getUnit(): DistanceUnit {
  return unit;
}

function toggleTheme(): void {
  const root = document.documentElement;
  const isDark = root.dataset.theme
    ? root.dataset.theme === "dark"
    : window.matchMedia("(prefers-color-scheme: dark)").matches;

  const next = isDark ? "light" : "dark";
  root.dataset.theme = next;
  writeStored(THEME_KEY, next);
}

export function initSettings(hooks: SettingsHooks): void {
  // 坏数据/老版本存的值一律忽略，回落到默认（单位 ly、主题跟随系统）。
  const storedTheme = readStored(THEME_KEY);
  if (storedTheme === "dark" || storedTheme === "light") {
    document.documentElement.dataset.theme = storedTheme;
  }

  const select = document.querySelector<HTMLSelectElement>("#unit");
  if (select) {
    select.value = unit;
    select.addEventListener("change", () => {
      unit = select.value === "km" ? "km" : "ly";
      writeStored(UNIT_KEY, unit);
      hooks.onUnitChange(unit);
    });
  }

  // 页面初始化时也要把读到的单位同步给路线页（路线页先于本模块装配）。
  hooks.onUnitChange(unit);

  document.querySelector("#theme")?.addEventListener("click", toggleTheme);
}
