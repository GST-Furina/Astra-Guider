/* 航程订单（Voyage order）：纯逻辑，不碰 DOM，也不碰钱包里的订阅记录与演示订单。
 * 同一时刻最多一个「进行中」订单（waiting / flying）；到站与停止都进历史，每类历史最多 30 条、新的在前。
 * 等待中的订单被新的叫船请求替换时直接丢弃，不进历史。
 * 状态全部落在 core/store 的 "orders" 键下；坏数据按空处理，存不了也不报错。 */

import { profileOf, type Profile } from "./solar-course.ts";
import { loadAccount } from "./account.ts";
import { recordArrival } from "./navigation.ts";
import { readStored, writeStored } from "./store.ts";

export type OrderStatus = "waiting" | "flying" | "arrived" | "cancelled";

/** 订单里的方案种类；与 core/planner 的 PlanKind 同名同值，这里用字符串避免循环依赖。 */
export type OrderPlanKind = string;

export type VoyageMode = "official" | "simulation";

export interface VoyageOrder {
  course?: Profile;
  /** 无标记的旧订单保留原样。 */
  mode?: VoyageMode;
  waypoints?: string[];
  legIndex?: number;
  redirect?: string;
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
  course?: Profile;
  owner?: string;
  waypoints?: string[];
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
  if (Array.isArray(input.waypoints) && input.waypoints.length && input.waypoints.length <= 12 && input.waypoints.every(trimText)) {
    order.waypoints = input.waypoints.map(trimText);
  }
  if (order.mode !== "official" && trimText(input.owner)) order.owner = trimText(input.owner);
  if (order.mode === "official" && trimText(input.owner)) {
    if (order.planKind === "solar" && input.course && typeof input.course === "object") {
      order.course = profileOf(input.course, createdAt);
    }
    const leg = input.legIndex;
    if (typeof leg === "number" && Number.isInteger(leg) && leg >= 0 && leg <= (order.waypoints?.length ?? 0)) order.legIndex = leg;
    if (trimText(input.redirect)) order.redirect = trimText(input.redirect);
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
  const counts = new Map<string, number>();
  return history.filter(order => {
    const key = JSON.stringify([order.owner, order.mode]);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= HISTORY_LIMIT;
  });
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
function readBook(): OrderBook {
  const raw = readStored(STORE_KEY);
  if (raw === null) return emptyBook();
  try {
    return sanitizeBook(JSON.parse(raw));
  } catch {
    return emptyBook();
  }
}

export function belongsHere(order: VoyageOrder): boolean {
  return !!order.owner && order.owner === (loadAccount().accountNo || "guest");
}

export function loadBook(): OrderBook {
  const book = readBook();
  return { current: book.current?.owner ? book.current : null, history: book.history.filter(o=>!o.owner || belongsHere(o)) };
}

// An arrival and its replay marker are one localStorage write. If the window
// closes before the dock is mirrored, replay the same destination on startup.
export function recoverArrival(): boolean {
  const raw = readStored(STORE_KEY);
  if (!raw) return true;
  try {
    const data = JSON.parse(raw);
    if (!data.pendingArrival) return true;
    const done = sanitizeOrder(data.history?.[0]);
    if (!done || done.id !== data.pendingArrival || !done.owner || data.current ||
        !recordArrival(done)) return false;
    delete data.pendingArrival;
    const clean = JSON.stringify(data);
    writeStored(STORE_KEY, clean);
    return readStored(STORE_KEY) === clean;
  } catch { return false; }
}

export function saveBook(book: OrderBook): OrderBook {
  if (!recoverArrival()) return loadBook();
  const old = readBook();
  if ((old.current?.owner && !belongsHere(old.current)) || (book.current && !belongsHere(book.current))) return loadBook();
  const safe = sanitizeBook(book);
  // Preserve shared records verbatim. Never accept a newly assigned owner for a legacy ID.
  const shared=old.history.filter(o=>!o.owner);
  if(old.current&&!old.current.owner) shared.unshift(old.current);
  if(safe.current && shared.some(x=>x.id===safe.current!.id)) return loadBook();
  const history = [...safe.history.filter(o=>(!o.owner||belongsHere(o))&&!shared.some(x=>x.id===o.id)),
    ...old.history.filter(o => o.owner&&!belongsHere(o)), ...shared];
  const done = history[0];
  const arriving = !safe.current && old.current?.status === "flying" && done?.status === "arrived"
    && done.id === old.current.id && done.mode && done.owner && belongsHere(done);
  const data = JSON.stringify({ current: safe.current, history, ...(arriving ? {pendingArrival: done.id} : {}) });
  writeStored(STORE_KEY, data);
  if (arriving && readStored(STORE_KEY) === data) recoverArrival();
  return loadBook();
}

function routeOf(
  route: VoyageRoute,
): VoyageRoute {
  const out: VoyageRoute = {
    fromId: route.fromId,
    toId: route.toId,
    planKind: route.planKind.trim() === "" ? "recommended" : route.planKind,
  };
  if (route.mode === "official" && route.planKind === "solar" && route.course) out.course = profileOf(route.course);
  if (route.waypoints?.length) out.waypoints = [...route.waypoints];
  if (route.mode) out.mode = route.mode;
  if (route.owner) out.owner = route.owner;
  // Stamp newly created classic orders only. Never infer ownership on restore.
  else if (!route.mode) out.owner=loadAccount().accountNo||"guest";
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
