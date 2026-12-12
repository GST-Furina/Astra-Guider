/* 设置页：距离单位与深浅色。
   单位状态放在这里，路线页只读取，不反向依赖设置页的 DOM。 */

import { readStored, readStoredChoice, writeStored } from "../core/store.ts";
import type { DistanceUnit } from "../core/units";

export interface SettingsHooks {
  /** 距离单位变化后需要刷新文案的地方（路线页状态行）。 */
  onUnitChange: (unit: DistanceUnit) => void;
  /** 星舰大小变化；参数是舰身像素长度。 */
  onShipSizeChange?: (px: number) => void;
}

const UNIT_KEY = "unit";
const THEME_KEY = "theme";
const SHIP_SIZE_KEY = "shipSize";

export type ShipSize = "small" | "medium" | "large";

/** 舰身像素长度：小 36 / 中 48 / 大 64。 */
export const SHIP_SIZE_PX: Record<ShipSize, number> = { small: 36, medium: 48, large: 64 };

let unit: DistanceUnit = readStoredChoice(UNIT_KEY, ["ly", "km"] as const, "ly");
let shipSize: ShipSize = readStoredChoice(SHIP_SIZE_KEY, ["small", "medium", "large"] as const, "medium");

/** 当前距离单位。 */
export function getUnit(): DistanceUnit {
  return unit;
}

/** 当前星舰大小档位。 */
export function getShipSize(): ShipSize {
  return shipSize;
}

/** 当前舰身像素长度；坏数据已由 readStoredChoice 挡掉。 */
export function getShipPx(): number {
  return SHIP_SIZE_PX[shipSize];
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

  const sizeSelect = document.querySelector<HTMLSelectElement>("#ship-size");
  if (sizeSelect) {
    sizeSelect.value = shipSize;
    hooks.onShipSizeChange?.(getShipPx());
    sizeSelect.addEventListener("change", () => {
      const picked = sizeSelect.value;
      if (picked === "small" || picked === "medium" || picked === "large") {
        shipSize = picked;
        writeStored(SHIP_SIZE_KEY, picked);
        hooks.onShipSizeChange?.(getShipPx());
      } else {
        sizeSelect.value = shipSize;
      }
    });
  }

  document.querySelector("#theme")?.addEventListener("click", toggleTheme);
}
