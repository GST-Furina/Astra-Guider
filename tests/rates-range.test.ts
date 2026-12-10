/* 汇率生成脚本的日期边界：2024-01-01 至 2026-11-30（UTC，含首尾），加密每对 1065 天。
 * 直接 import 脚本里的纯函数，不跑 main()（脚本已用 invokedDirectly 守卫）。 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DAYS_IN_RANGE, FROM, TO, inCryptoRange, inFiatRange } from "../tools/fetch-rates.mjs";
import { RATES_META } from "../src/data/rates.ts";

const day = (value: string): number => Date.parse(`${value}T00:00:00Z`);

test("区间常量：2024-01-01 至 2026-11-30 共 1065 天", () => {
  assert.equal(FROM, "2024-01-01");
  assert.equal(TO, "2026-11-30");
  assert.equal((day(TO) - day(FROM)) / 86_400_000 + 1, 1065);
  assert.equal(DAYS_IN_RANGE, 1065);
});

test("法币日期：只认区间内的 UTC 日期", () => {
  assert.equal(inFiatRange("2024-01-01"), true);
  assert.equal(inFiatRange("2026-11-30"), true);
  // Frankfurter 会多吐区间前的最后一个交易日，必须丢掉
  assert.equal(inFiatRange("2023-12-29"), false);
  assert.equal(inFiatRange("2026-12-01"), false);
  assert.equal(inFiatRange("2024-1-1"), false);
  assert.equal(inFiatRange(""), false);
});

test("加密日 K：开盘时间落在 UTC 日界内", () => {
  assert.equal(inCryptoRange(day("2024-01-01")), true);
  assert.equal(inCryptoRange(day("2026-11-30")), true);
  assert.equal(inCryptoRange(day("2023-12-31")), false);
  assert.equal(inCryptoRange(day("2026-12-01")), false);
  assert.equal(inCryptoRange(day("2023-12-31") + 23 * 3_600_000), false);
  assert.equal(inCryptoRange(Number.NaN), false);
});

test("rates.json：区间与每对加密样本 1065 天", () => {
  assert.deepEqual(RATES_META.range, { from: FROM, to: TO });
  assert.equal(RATES_META.daysInRange, DAYS_IN_RANGE);
  assert.ok(RATES_META.samples.fiatDays > 700 && RATES_META.samples.fiatDays <= DAYS_IN_RANGE);

  const entries = Object.entries(RATES_META.samples.cryptoDays);
  assert.equal(entries.length, 8);
  for (const [symbol, sample] of entries) {
    assert.equal(sample.days, 1065, `${symbol} 应为 1065 天`);
    assert.equal(sample.truncated, 0, `${symbol} 不应有越界行`);
  }
});

test("rates.json：法币来源只有 ECB", () => {
  assert.match(RATES_META.source.fiat, /ECB/);
  assert.doesNotMatch(RATES_META.source.fiat, /Binance|Coinbase| exchangerate/i);
  assert.match(RATES_META.source.crypto, /Binance/);
});
