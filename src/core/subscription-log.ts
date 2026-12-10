/* 订阅记录：只存演示订单的最小字段（档位、时间、订单号、金额占位）。
 * 不存卡号、税号、电话等任何支付资料；记录上限 50 条，最新的在前。 */

import { readStored, writeStored } from "./store.ts";

export interface SubscribeRecord {
  planId: string;
  planName: string;
  /** ISO 时间串 */
  at: string;
  orderNo: string;
  /** 费用仍是「待补充」，这里保留 null 以便以后有价格时补上 */
  amount: number | null;
}

const STORE_KEY = "subscribe-log";
const LIMIT = 50;

export function loadLog(): SubscribeRecord[] {
  const raw = readStored(STORE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as SubscribeRecord[];
    return Array.isArray(parsed) ? parsed.filter(isRecord).map((item) => sanitize(item)).slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

function isRecord(value: unknown): value is SubscribeRecord {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.planId === "string" &&
    typeof item.planName === "string" &&
    typeof item.at === "string" &&
    typeof item.orderNo === "string" &&
    (item.amount === null || typeof item.amount === "number")
  );
}

/** 只保留白名单字段：调用方多传的卡号/税号之类不会被写进去 */
export function sanitize(record: SubscribeRecord): SubscribeRecord {
  const source = record as SubscribeRecord & Record<string, unknown>;
  return {
    planId: String(source.planId),
    planName: String(source.planName),
    at: String(source.at),
    orderNo: String(source.orderNo),
    amount: typeof source.amount === "number" ? source.amount : null,
  };
}

export function appendLog(record: SubscribeRecord): SubscribeRecord[] {
  const next = [sanitize(record), ...loadLog()].slice(0, LIMIT);
  writeStored(STORE_KEY, JSON.stringify(next));
  return next;
}

export function clearLog(): void {
  writeStored(STORE_KEY, "[]");
}
