/* 设置页：距离单位与深浅色。
   单位状态放在这里，路线页只读取，不反向依赖设置页的 DOM。 */

import type { DistanceUnit } from "../core/units";

export interface SettingsHooks {
  /** 距离单位变化后需要刷新文案的地方（路线页状态行）。 */
  onUnitChange: (unit: DistanceUnit) => void;
}

let unit: DistanceUnit = "ly";

/** 当前选中的距离单位。 */
export function getUnit(): DistanceUnit {
  return unit;
}

function toggleTheme(): void {
  const root = document.documentElement;
  const isDark = root.dataset.theme
    ? root.dataset.theme === "dark"
    : window.matchMedia("(prefers-color-scheme: dark)").matches;

  root.dataset.theme = isDark ? "light" : "dark";
}

export function initSettings(hooks: SettingsHooks): void {
  const select = document.querySelector<HTMLSelectElement>("#unit");

  select?.addEventListener("change", () => {
    unit = select.value === "km" ? "km" : "ly";
    hooks.onUnitChange(unit);
  });

  document.querySelector("#theme")?.addEventListener("click", toggleTheme);
}
