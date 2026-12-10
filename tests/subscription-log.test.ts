import test from "node:test";
import assert from "node:assert/strict";

const mem = new Map<string, string>();
const storage = {
  getItem: (key: string): string | null => mem.get(key) ?? null,
  setItem: (key: string, value: string): void => void mem.set(key, value),
  removeItem: (key: string): void => void mem.delete(key),
};
const scope = globalThis as unknown as { window?: { localStorage: typeof storage } };
scope.window = { localStorage: storage };

const { appendLog, clearLog, loadLog } = await import("../src/core/subscription-log.ts");

function record(n: number, planId = "user-pro"): Parameters<typeof appendLog>[0] {
  return {
    planId,
    planName: "Pro",
    at: new Date(Date.UTC(2026, 11, 10, 0, 0, n)).toISOString(),
    orderNo: `DEMO-${n}`,
    amount: null,
  };
}

test("追加后按时间倒序读取", () => {
  mem.clear();
  clearLog();
  appendLog(record(1));
  appendLog(record(2));
  const list = loadLog();
  assert.equal(list.length, 2);
  assert.equal(list[0].orderNo, "DEMO-2");
  assert.equal(list[1].orderNo, "DEMO-1");
});

test("记录只保留白名单字段", () => {
  mem.clear();
  clearLog();
  appendLog({ ...record(3), cardNo: "4242424242424242" } as unknown as ReturnType<typeof record>);
  const raw = mem.get("astra:subscribe-log") ?? "";
  assert.equal(raw.includes("4242"), false);
  assert.deepEqual(Object.keys(loadLog()[0]).sort(), ["amount", "at", "orderNo", "planId", "planName"]);
});

test("记录上限 50 条，保留最新的", () => {
  mem.clear();
  clearLog();
  for (let i = 0; i < 55; i += 1) appendLog(record(i));
  const list = loadLog();
  assert.equal(list.length, 50);
  assert.equal(list[0].orderNo, "DEMO-54");
  assert.equal(list[49].orderNo, "DEMO-5");
});

test("清空与损坏数据回退为空", () => {
  mem.clear();
  clearLog();
  appendLog(record(9));
  clearLog();
  assert.deepEqual(loadLog(), []);

  mem.set("astra:subscribe-log", "{not json");
  assert.deepEqual(loadLog(), []);

  mem.set("astra:subscribe-log", JSON.stringify([{ planId: 1 }]));
  assert.deepEqual(loadLog(), []);
});
