/* 航程订单：状态流转、等待中订单被替换、上限、持久化与损坏数据的兜底。 */

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import {
  HISTORY_LIMIT,
  arriveVoyage,
  cancelVoyage,
  clearHistory,
  clampHistory,
  emptyBook,
  loadBook,
  replanVoyageOrder,
  requestPickup,
  sanitizeBook,
  saveBook,
  startVoyage,
  type VoyageOrder,
} from "../src/core/orders.ts";

const sunToRoss = { fromId: "sun", toId: "ross248", planKind: "recommended" };
const sunToSirius = { fromId: "sun", toId: "sirius", planKind: "cruise-shortest" };

/** node 里没有 localStorage：给 store 一个最小的假实现，测完拆掉。 */
function installStore(): Map<string, string> {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
  (globalThis as unknown as { window: unknown }).window = { localStorage: storage };
  return data;
}

beforeEach(() => {
  installStore();
});

test("叫船：没有订单时新建一条 waiting", () => {
  const book = requestPickup(emptyBook(), sunToRoss, 1000);
  assert.ok(book.current);
  assert.equal(book.current.status, "waiting");
  assert.equal(book.current.fromId, "sun");
  assert.equal(book.current.toId, "ross248");
  assert.equal(book.current.planKind, "recommended");
  assert.equal(book.current.createdAt, 1000);
  assert.equal(book.history.length, 0);
});

test("叫船：已有 waiting 时原地换成新的起终点，不进历史", () => {
  const first = requestPickup(emptyBook(), sunToRoss, 1000);
  const id = first.current?.id;
  const second = requestPickup(first, sunToSirius, 2000);
  assert.equal(second.current?.id, id);
  assert.equal(second.current?.toId, "sirius");
  assert.equal(second.current?.planKind, "cruise-shortest");
  assert.equal(second.current?.status, "waiting");
  assert.equal(second.current?.createdAt, 1000);
  assert.equal(second.current?.updatedAt, 2000);
  assert.equal(second.history.length, 0);
});

test("叫船：飞行途中不改订单", () => {
  const flying = startVoyage(emptyBook(), sunToRoss, 1000);
  const after = requestPickup(flying, sunToSirius, 2000);
  assert.deepEqual(after, flying);
});

test("开始：没有订单就顺手建一条并进 flying", () => {
  const book = startVoyage(emptyBook(), sunToRoss, 500);
  assert.equal(book.current?.status, "flying");
  assert.equal(book.current?.toId, "ross248");
  assert.equal(book.history.length, 0);
});

test("开始：waiting 转 flying，订单号不变", () => {
  const waiting = requestPickup(emptyBook(), sunToRoss, 1000);
  const flying = startVoyage(waiting, sunToSirius, 1500);
  assert.equal(flying.current?.id, waiting.current?.id);
  assert.equal(flying.current?.status, "flying");
  assert.equal(flying.current?.toId, "sirius");
});

test("开始：已经在飞就保持原样", () => {
  const flying = startVoyage(emptyBook(), sunToRoss, 1000);
  assert.deepEqual(startVoyage(flying, sunToSirius, 2000), flying);
});

test("到站：进历史，当前清空", () => {
  const flying = startVoyage(emptyBook(), sunToRoss, 1000);
  const done = arriveVoyage(flying, 3000);
  assert.equal(done.current, null);
  assert.equal(done.history.length, 1);
  assert.equal(done.history[0].status, "arrived");
  assert.equal(done.history[0].toId, "ross248");
  assert.equal(done.history[0].updatedAt, 3000);
});

test("停止：进历史记 cancelled；没有进行中的订单时什么都不做", () => {
  const flying = startVoyage(emptyBook(), sunToRoss, 1000);
  const stopped = cancelVoyage(flying, 2500);
  assert.equal(stopped.current, null);
  assert.equal(stopped.history[0].status, "cancelled");

  assert.deepEqual(cancelVoyage(emptyBook(), 1000), emptyBook());
});

test("历史：最多 30 条，新的在前", () => {
  let book = emptyBook();
  for (let i = 0; i < 35; i += 1) {
    book = startVoyage(requestPickup(book, sunToRoss, i * 10), sunToRoss, i * 10 + 1);
    book = arriveVoyage(book, i * 10 + 2);
  }
  assert.equal(book.history.length, HISTORY_LIMIT);
  assert.equal(book.history[0].updatedAt, 34 * 10 + 2);
  assert.ok(book.history[0].updatedAt > book.history[HISTORY_LIMIT - 1].updatedAt);
});

test("clampHistory：多出来的尾部落掉，原数组不动", () => {
  const long = Array.from({ length: 40 }, (_, i) => ({
    id: `o${i}`,
    fromId: "sun",
    toId: "vega",
    planKind: "recommended",
    status: "arrived" as const,
    createdAt: i,
    updatedAt: i,
  }));
  const kept = clampHistory(long);
  assert.equal(kept.length, HISTORY_LIMIT);
  assert.equal(kept[0].id, "o0");
  assert.equal(long.length, 40);
});

test("清空历史：当前订单留着", () => {
  const flying = startVoyage(emptyBook(), sunToRoss, 1000);
  const withHistory = arriveVoyage(flying, 2000);
  const again = startVoyage(withHistory, sunToSirius, 3000);
  const cleared = clearHistory(again);
  assert.equal(cleared.history.length, 0);
  assert.equal(cleared.current?.toId, "sirius");
});

test("坏数据：非对象、乱字段、拿已结束的当归宿都当空", () => {
  assert.deepEqual(sanitizeBook(null), emptyBook());
  assert.deepEqual(sanitizeBook("orders"), emptyBook());
  assert.deepEqual(sanitizeBook({ current: { id: "" }, history: "x" }), emptyBook());
  assert.deepEqual(sanitizeBook({ current: { ...order(), status: "arrived" } }), emptyBook());
  const mixed = sanitizeBook({ history: [order(), {}, null, order({ id: "b" })] });
  assert.equal(mixed.history.length, 2);
});

test("持久化：存下再读回是同一条订单", () => {
  const book = startVoyage(requestPickup(emptyBook(), sunToRoss, 1000), sunToSirius, 1200);
  saveBook(book);
  const loaded = loadBook();
  assert.deepEqual(loaded.current, book.current);
  assert.equal(loaded.history.length, 0);
});

test("持久化：存进去的坏 JSON 读出来是空账本，不抛", () => {
  installStore().set("astra:orders", "{不是 JSON");
  assert.deepEqual(loadBook(), emptyBook());
});

test("持久化：没有 localStorage 时不报错", () => {
  (globalThis as unknown as { window: unknown }).window = {};
  const book = startVoyage(emptyBook(), sunToRoss, 1000);
  assert.doesNotThrow(() => saveBook(book));
  assert.deepEqual(loadBook(), emptyBook());
});

test("路线字段：subId 只在有值时保留，planKind 空着回落 recommended", () => {
  const book = requestPickup(emptyBook(), { fromId: "sun", toId: "earth", subId: " moon ", planKind: "" }, 1000);
  assert.equal(book.current?.subId, "moon");
  assert.equal(book.current?.planKind, "recommended");

  const noSub = requestPickup(book, { fromId: "sun", toId: "earth", subId: "  ", planKind: "recommended" }, 2000);
  assert.equal(noSub.current?.subId, undefined);
});

function order(patch: Partial<VoyageOrder> = {}): VoyageOrder {
  return {
    id: "ord-a",
    fromId: "sun",
    toId: "ross248",
    planKind: "recommended",
    status: "waiting",
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  };
}

test("重规划：等待中的预约直接丢弃，不进历史", () => {
  const store = installStore();
  saveBook(requestPickup(emptyBook(), sunToSirius, 1000));
  saveBook(replanVoyageOrder(loadBook(), 2000));
  const after = loadBook();
  assert.equal(after.current, null);
  assert.equal(after.history.length, 0);
  store.clear();
});

test("重规划：飞行中的订单仍记 cancelled 进历史", () => {
  const store = installStore();
  saveBook(startVoyage(emptyBook(), sunToSirius, 1000));
  const after = replanVoyageOrder(loadBook(), 2000);
  assert.equal(after.current, null);
  assert.equal(after.history.length, 1);
  assert.equal(after.history[0].status, "cancelled");
  assert.equal(after.history[0].toId, "sirius");
  store.clear();
});

test("重规划：没有进行中订单时什么都不做", () => {
  const store = installStore();
  const book = emptyBook();
  assert.deepEqual(replanVoyageOrder(book, 1000), book);
  store.clear();
});

test("重规划：已到站的订单不受影响", () => {
  const store = installStore();
  saveBook(arriveVoyage(startVoyage(emptyBook(), sunToSirius, 1000), 2000));
  const book = loadBook();
  const after = replanVoyageOrder(book, 3000);
  assert.equal(after.current, null);
  assert.equal(after.history.length, 1);
  assert.equal(after.history[0].status, "arrived");
  store.clear();
});
