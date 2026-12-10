/* 登舰资格只在本次运行内有效：不写 localStorage、重启失效、老数据要清掉。
 * 执舰资格仍然持久化。 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { boardingActive, clearLegacyBoarding, endBoarding, startBoarding } from "../src/core/boarding.ts";
import { loadAccount, saveAccount, sanitize } from "../src/core/account.ts";

function stubStorage(seed: Record<string, string> = {}): Record<string, string> {
  const data: Record<string, string> = { ...seed };
  const localStorage = {
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
    removeItem: (key: string) => {
      delete data[key];
    },
  };
  (globalThis as unknown as { window: unknown }).window = { localStorage };
  return data;
}

test("申领后本次有效，结束行程立即失效", () => {
  stubStorage();
  endBoarding();
  assert.equal(boardingActive(), false);
  startBoarding();
  assert.equal(boardingActive(), true);
  endBoarding();
  assert.equal(boardingActive(), false);
});

test("登舰资格不写入 localStorage", () => {
  const data = stubStorage();
  startBoarding();
  saveAccount({ command: true });
  assert.equal(boardingActive(), true);
  const raw = data["astra:account"] ?? "";
  assert.equal(raw.includes("boarding"), false);
  // 执舰资格照常持久化
  assert.equal(loadAccount().command, true);
  endBoarding();
});

test("老版本存的 boarding 字段会在启动时清掉", () => {
  const data = stubStorage({
    "astra:account": JSON.stringify({ verified: true, accountNo: "AG-1234-5678", boarding: true, command: true }),
  });
  clearLegacyBoarding();
  const stored = JSON.parse(data["astra:account"]) as Record<string, unknown>;
  assert.equal("boarding" in stored, false);
  assert.equal(stored.command, true);
  assert.equal(stored.accountNo, "AG-1234-5678");
  assert.equal(boardingActive(), false);
});

test("没有老数据时清理由此无副作用", () => {
  const data = stubStorage();
  clearLegacyBoarding();
  assert.equal(data["astra:account"], undefined);
});

test("sanitize 丢弃 boarding 字段", () => {
  const stored = sanitize({ verified: true, boarding: true } as unknown as Parameters<typeof sanitize>[0]);
  assert.equal("boarding" in stored, false);
  assert.equal(stored.verified, true);
});
