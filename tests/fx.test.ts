/* 换算测试：覆盖任意两币种、自设币种 IUC 的两个方向、缺失汇率与金额格式。
 * 汇率是 2024-01 至 2026-11 的日均值，测试只断言关系，不锁死具体数字。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { CURRENCIES, CURRENCY_CODES } from "../src/data/currencies.ts";
import { RATES_META, RATES_MISSING } from "../src/data/rates.ts";
import { convert, formatAmount, usdPerUnit } from "../src/core/fx.ts";

test("31 种币种，代码唯一", () => {
  assert.equal(CURRENCIES.length, 31);
  assert.equal(new Set(CURRENCY_CODES).size, 31);
});

test("除自设币种外都有汇率，缺项与 rates.json 的 missing 一致", () => {
  for (const item of CURRENCIES) {
    if (item.kind === "custom") continue;
    const rate = usdPerUnit(item.code);
    if (RATES_MISSING.includes(item.code)) {
      assert.equal(rate, null, `${item.code} 缺汇率却没有显示待补充`);
    } else {
      assert.ok(rate !== null && rate > 0, `${item.code} 缺汇率`);
    }
  }
});

test("1 USD 换 CNY 往返一致", () => {
  const cny = usdPerUnit("CNY");
  assert.ok(cny !== null);
  const amount = convert(1, "USD", "CNY");
  assert.ok(amount !== null);
  assert.ok(Math.abs(amount * cny - 1) < 1e-9);
  const back = convert(amount, "CNY", "USD");
  assert.ok(back !== null);
  assert.ok(Math.abs(back - 1) < 1e-9);
});

test("任意两币种：CNY → JPY 等于两次折美元", () => {
  const viaUsd = (usdPerUnit("CNY") ?? 0) / (usdPerUnit("JPY") ?? 1);
  const direct = convert(1, "CNY", "JPY");
  assert.ok(direct !== null);
  assert.ok(Math.abs(direct - viaUsd) < 1e-12);
  assert.ok(direct > 1 && direct < 100);
});

test("IUC 固定 1 亿 USD，两个方向都对", () => {
  assert.equal(usdPerUnit("IUC"), 100_000_000);
  assert.equal(convert(1, "IUC", "USD"), 100_000_000);
  assert.equal(convert(100_000_000, "USD", "IUC"), 1);
  // 法币换 IUC 会落入 1e-8 量级，展示要能用科学计数法读
  const tiny = convert(1, "CNY", "IUC");
  assert.ok(tiny !== null && tiny > 0 && tiny < 1e-8);
  assert.match(formatAmount(tiny, "IUC"), /e-9$/);
});

test("相同币种换算保持原值", () => {
  for (const code of ["USD", "CNY", "BTC", "IUC"] as const) {
    assert.equal(convert(12.5, code, code), 12.5);
  }
});

test("金额格式：大数有千位分隔，小数不糊成 0.00", () => {
  assert.equal(formatAmount(1234567.891, "USD"), "1,234,567.89");
  assert.equal(formatAmount(0.000711992, "KRW"), "0.00071199");
  assert.equal(formatAmount(0, "BTC"), "0");
  assert.match(formatAmount(1e-8, "IUC"), /^1\.000e-8$/);
  assert.equal(formatAmount(Number.NaN, "USD"), "—");
});

test("汇率口径：区间固定、生成日期存在、缺项数组可用", () => {
  assert.equal(RATES_META.range.from, "2024-01-01");
  assert.equal(RATES_META.range.to, "2026-11-30");
  assert.match(RATES_META.generatedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(RATES_META.samples.fiatDays > 700);
  assert.ok(Array.isArray(RATES_MISSING));
});
