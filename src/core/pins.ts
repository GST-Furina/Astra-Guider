/* 收藏点：星图空白处右键留下的标记。
   只有俯视平面的坐标（没有深度），所以「导航到这里」只能落到俯视图里最近的恒星。
   存储损坏一律按空列表处理；最多 50 个，超出时丢最早的。 */

import { projectTopDown, type Star, type Vec2 } from "./coords.ts";
import { readStored, writeStored } from "./store.ts";

export interface Pin {
  id: string;
  /** 世界坐标（光年，俯视平面） */
  x: number;
  y: number;
}

export const MAX_PINS = 50;

const KEY = "pins";

function isPin(value: unknown): value is Pin {
  if (!value || typeof value !== "object") return false;
  const pin = value as Record<string, unknown>;
  return typeof pin.id === "string" && pin.id.length > 0 && Number.isFinite(pin.x) && Number.isFinite(pin.y);
}

/** 解析存储里的收藏点；坏数据、重复 id、超量都就地收干净。 */
export function parsePins(raw: string | null): Pin[] {
  if (!raw) return [];

  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];

    const seen = new Set<string>();
    const pins: Pin[] = [];

    for (const item of data) {
      if (!isPin(item) || seen.has(item.id)) continue;
      seen.add(item.id);
      pins.push({ id: item.id, x: item.x, y: item.y });
    }

    return pins.slice(-MAX_PINS);
  } catch {
    return [];
  }
}

/** 追加一个收藏点；同 id 覆盖，最多保留最新的 50 个。 */
export function addPin(pins: readonly Pin[], pin: Pin): Pin[] {
  return [...pins.filter((entry) => entry.id !== pin.id), pin].slice(-MAX_PINS);
}

export function loadPins(schematic = false): Pin[] {
  return parsePins(readStored(schematic ? "pins:schematic" : KEY));
}

export function savePins(pins: readonly Pin[], schematic = false): void {
  writeStored(schematic ? "pins:schematic" : KEY, JSON.stringify(pins.slice(-MAX_PINS)));
}

/** 俯视平面上最近的恒星；星表为空时返回 null。 */
export function nearestStar(point: Vec2, stars: readonly Star[], points?: ReadonlyMap<string, Vec2>): Star | null {
  let best: Star | null = null;
  let bestDistance = Infinity;

  for (const star of stars) {
    const projected = points?.get(star.id) ?? projectTopDown(star);
    const distance = Math.hypot(projected.x - point.x, projected.y - point.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = star;
    }
  }

  return best;
}
