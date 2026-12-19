/* 航程订单（Voyage order）：纯逻辑，不碰 DOM，也不碰钱包里的订阅记录与演示订单。
 * 同一时刻最多一个「进行中」订单（waiting / flying）；到站与停止都进历史，每类历史最多 30 条、新的在前。
 * 等待中的订单被新的叫船请求替换时直接丢弃，不进历史。
 * 状态全部落在 core/store 的 "orders" 键下；坏数据按空处理，存不了也不报错。 */

import { readStored, writeStored } from "./store.ts";

export type OrderStatus = "waiting" | "flying" | "arrived" | "cancelled";

/** 订单里的方案种类；与 core/planner 的 PlanKind 同名同值，这里用字符串避免循环依赖。 */
export type OrderPlanKind = string;

export type VoyageMode = "official" | "simulation";

export interface VoyageOrder {
  /** 无标记的旧订单保留原样。 */
  mode?: VoyageMode;
  owner?: string;
  elapsed?: number;
  id: string;
  fromId: string;
  toId: string;
  subId?: string;
  planKind: OrderPlanKind;
  /** 冒险路线出发时抽到的实际落点（游隙出口）；旧数据没有这个字段 */
  landedAt?: string;
  status: OrderStatus;
  createdAt: number;
  updatedAt: number;
}

/** 下单需要的起终点；subId 只在系内目标时有值。 */
export interface VoyageRoute {
  mode?: VoyageMode;
  fromId: string;
  toId: string;
  subId?: string;
  planKind: OrderPlanKind;
  /** 冒险路线抽签得到的实际落点 */
  landedAt?: string;
}

export interface OrderBook {
  /** 进行中的订单（waiting / flying）；没有就是 null */
  current: VoyageOrder | null;
  /** 已结束的历史，新的在前 */
  history: VoyageOrder[];
}

export const HISTORY_LIMIT = 30;
const STORE_KEY = "orders";
const STATUSES: OrderStatus[] = ["waiting", "flying", "arrived", "cancelled"];

/** 进行中的状态：这两个状态同一时刻只允许有一条。 */
export function isLive(order: VoyageOrder | null): order is VoyageOrder {
  return order !== null && (order.status === "waiting" || order.status === "flying");
}

export function emptyBook(): OrderBook {
  return { current: null, history: [] };
}

let seq = 0;

function nextId(now: number): string {
  seq += 1;
  return `ord-${Math.floor(now).toString(36)}-${seq}`;
}

function trimText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function sanitizeOrder(raw: unknown): VoyageOrder | null {
  if (raw === null || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const id = trimText(input.id);
  const fromId = trimText(input.fromId);
  const toId = trimText(input.toId);
  const status = trimText(input.status) as OrderStatus;
  const createdAt = Number(input.createdAt);
  const updatedAt = Number(input.updatedAt);
  if (id === "" || fromId === "" || toId === "" || !STATUSES.includes(status)) return null;
  if (!Number.isFinite(createdAt) || !Number.isFinite(updatedAt)) return null;

  const order: VoyageOrder = {
    id,
    fromId,
    toId,
    planKind: trimText(input.planKind) || "recommended",
    status,
    createdAt,
    updatedAt,
  };
  if (input.mode === "official" || input.mode === "simulation") order.mode = input.mode;
  if (order.mode === "official" && trimText(input.owner)) {
    order.owner = trimText(input.owner);
    if (typeof input.elapsed === "number" && Number.isFinite(input.elapsed) && input.elapsed >= 0) order.elapsed = input.elapsed;
  }
  const subId = trimText(input.subId);
  if (subId !== "") order.subId = subId;
  const landedAt = trimText(input.landedAt);
  if (landedAt !== "") order.landedAt = landedAt;
  return order;
}

/** 历史截到上限：新的在前。 */
export function clampHistory(history: VoyageOrder[]): VoyageOrder[] {
  const counts = { official: 0, simulation: 0, legacy: 0 };
  return history.filter(order => ++counts[order.mode ?? "legacy"] <= HISTORY_LIMIT);
}

export function sanitizeBook(raw: unknown): OrderBook {
  if (raw === null || typeof raw !== "object") return emptyBook();
  const input = raw as Record<string, unknown>;
  const current = sanitizeOrder(input.current);
  const historyRaw = Array.isArray(input.history) ? input.history : [];
  const history: VoyageOrder[] = [];
  for (const entry of historyRaw) {
    const order = sanitizeOrder(entry);
    if (order) history.push(order);
  }
  return {
    // 只有 waiting / flying 能算「进行中」；拿一条已结束的当 current 视为损坏数据
    current: isLive(current) ? current : null,
    history: clampHistory(history),
  };
}

/** 读盘：没有、坏了、存不了都当空。 */
export function loadBook(): OrderBook {
  const raw = readStored(STORE_KEY);
  if (raw === null) return emptyBook();
  try {
    return sanitizeBook(JSON.parse(raw));
  } catch {
    return emptyBook();
  }
}

export function saveBook(book: OrderBook): OrderBook {
  const safe = sanitizeBook(book);
  writeStored(STORE_KEY, JSON.stringify(safe));
  return safe;
}

function routeOf(
  route: VoyageRoute,
): VoyageRoute {
  const out: VoyageRoute = {
    fromId: route.fromId,
    toId: route.toId,
    planKind: route.planKind.trim() === "" ? "recommended" : route.planKind,
  };
  if (route.mode) out.mode = route.mode;
  const subId = route.subId?.trim() ?? "";
  if (subId !== "") out.subId = subId;
  const landedAt = route.landedAt?.trim() ?? "";
  if (landedAt !== "") out.landedAt = landedAt;
  return out;
}

/** 叫船：没有进行中的订单就新建一条 waiting；已有 waiting 就原地换成新的起终点。 */
export function requestPickup(book: OrderBook, route: VoyageRoute, now: number): OrderBook {
  const live = book.current;

  // 飞行途中叫船不改订单：船已经在路上了
  if (live && live.status === "flying") return book;

  if (live && live.status === "waiting") {
    const updated: VoyageOrder = {
      id: live.id,
      ...routeOf(route),
      status: "waiting",
      createdAt: live.createdAt,
      updatedAt: now,
    };
    return { current: updated, history: book.history };
  }

  const order: VoyageOrder = {
    id: nextId(now),
    ...routeOf(route),
    status: "waiting",
    createdAt: now,
    updatedAt: now,
  };
  return { current: order, history: book.history };
}

/** 开始：没有订单就顺手建一条，然后进 flying。 */
export function startVoyage(book: OrderBook, route: VoyageRoute, now: number): OrderBook {
  const live = book.current;
  if (live && live.status === "flying") return book;

  if (live) {
    const flying: VoyageOrder = {
      id: live.id,
      ...routeOf(route),
      status: "flying",
      createdAt: live.createdAt,
      updatedAt: now,
    };
    return { current: flying, history: book.history };
  }

  const order: VoyageOrder = {
    id: nextId(now),
    ...routeOf(route),
    status: "flying",
    createdAt: now,
    updatedAt: now,
  };
  return { current: order, history: book.history };
}

/** 到站：进行中的订单转 arrived 并进历史。 */
export function arriveVoyage(book: OrderBook, now: number): OrderBook {
  const live = book.current;
  if (!live) return book;
  const done: VoyageOrder = { ...live, status: "arrived", updatedAt: now };
  return { current: null, history: clampHistory([done, ...book.history]) };
}

/** 停止 / 重规划复位：进行中的订单转 cancelled 并进历史；本来就没有就什么都不做。 */
export function cancelVoyage(book: OrderBook, now: number): OrderBook {
  const live = book.current;
  if (!live) return book;
  const done: VoyageOrder = { ...live, status: "cancelled", updatedAt: now };
  return { current: null, history: clampHistory([done, ...book.history]) };
}

export function clearSimulationHistory(book: OrderBook): OrderBook {
  return { current: book.current, history: book.history.filter(o => o.mode !== "simulation") };
}

export function clearHistory(book: OrderBook): OrderBook {
  return { current: book.current, history: [] };
}

/** 重规划：用户改了起点 / 终点 / 细分目标 / 方案 / 半径 / 虫洞开关。
 *  等待中的预约视为取消——直接丢弃，不进历史（还没出发，没有可回看的一趟）；
 *  飞行中的订单仍走 cancelVoyage，记 cancelled 进历史（与「停止」一致）。
 *  首页订单卡里点「当前订单」只是换选，不是重规划，调用方不要调这个函数。 */
export function replanVoyageOrder(book: OrderBook, now: number): OrderBook {
  const live = book.current;
  if (!live) return book;
  if (live.status === "waiting") return { current: null, history: book.history };
  return cancelVoyage(book, now);
}
