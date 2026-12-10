#!/usr/bin/env node
/* 生成 src/data/rates.json：2024-01-01 至 2026-11-30 的日均汇率，统一换算成「1 单位 = 多少 USD」。
 *
 * 数据源（只在构建期用，应用运行时不联网）：
 *   法币  Frankfurter API（ECB 每日参考价），api.frankfurter.dev
 *   加密  Binance Vision 日 K 收盘价，data-api.binance.vision（1000 根/页，向前翻页）
 *
 * 取不到的币种写进 missing，不估算、不插值。USDT / USDC 按 ≈1 USD 处理并记录说明。
 *
 * 用法：node tools/fetch-rates.mjs [--out src/data/rates.json]
 */

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FROM = "2024-01-01";
const TO = "2026-11-30";

/** 20 种法币（USD 自己不用取） */
const FIAT = [
  "CNY", "USD", "EUR", "JPY", "GBP",
  "HKD", "CHF", "CAD", "AUD", "NZD",
  "SGD", "KRW", "INR", "THB", "MYR",
  "SEK", "NOK", "DKK", "BRL", "MXN",
];

/** 加密：代码 → Binance 交易对 */
const CRYPTO = [
  ["BTC", "BTCUSDT"],
  ["ETH", "ETHUSDT"],
  ["BNB", "BNBUSDT"],
  ["XRP", "XRPUSDT"],
  ["SOL", "SOLUSDT"],
  ["ADA", "ADAUSDT"],
  ["DOGE", "DOGEUSDT"],
  ["TRX", "TRXUSDT"],
];

/** USDT / USDC 与美元 1:1 处理（稳定币，标注在 meta.notes 里） */
const PEGGED = { USDT: 1, USDC: 1 };

const DAY_MS = 86_400_000;

function ms(date) {
  return Date.parse(`${date}T00:00:00Z`);
}

async function getJson(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i += 1) {
    try {
      const response = await fetch(url, { headers: { accept: "application/json" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 800 * (i + 1)));
    }
  }
  throw new Error(`${url} 取不到：${last?.message ?? last}`);
}

/** 法币：ECB 每日参考价，按日取 1/rate（USD per 1 unit）再求平均 */
async function fetchFiat() {
  const symbols = FIAT.filter((code) => code !== "USD").join(",");
  const url = `https://api.frankfurter.dev/v1/${FROM}..${TO}?base=USD&symbols=${symbols}`;
  const data = await getJson(url);
  const dates = Object.keys(data?.rates ?? {}).sort();

  const sums = new Map();
  const counts = new Map();
  for (const date of dates) {
    const day = data.rates[date] ?? {};
    for (const code of FIAT) {
      if (code === "USD") continue;
      const rate = Number(day[code]);
      if (!Number.isFinite(rate) || rate <= 0) continue;
      sums.set(code, (sums.get(code) ?? 0) + 1 / rate);
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
  }

  const usdPerUnit = { USD: 1 };
  const missing = [];
  for (const code of FIAT) {
    if (code === "USD") continue;
    const count = counts.get(code) ?? 0;
    if (count === 0) {
      missing.push(code);
      continue;
    }
    usdPerUnit[code] = sums.get(code) / count;
  }

  return { usdPerUnit, missing, days: dates.length, source: "Frankfurter API · ECB daily reference rates" };
}

/** 加密：日 K 收盘价平均；limit 上限 1000，按开盘时间向前翻页 */
async function fetchCrypto() {
  const usdPerUnit = {};
  const missing = [];
  const samples = {};

  for (const [code, symbol] of CRYPTO) {
    let start = ms(FROM);
    const end = ms(TO) + DAY_MS;
    const closes = [];
    try {
      while (start < end) {
        const url =
          `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}` +
          `&interval=1d&startTime=${start}&endTime=${end}&limit=1000`;
        const rows = await getJson(url);
        if (!Array.isArray(rows) || rows.length === 0) break;
        for (const row of rows) {
          const close = Number(row?.[4]);
          if (Number.isFinite(close) && close > 0) closes.push(close);
        }
        const lastOpen = Number(rows[rows.length - 1]?.[0]);
        if (!Number.isFinite(lastOpen)) break;
        start = lastOpen + DAY_MS;
        if (rows.length < 1000) break;
      }
    } catch (error) {
      console.warn(`[crypto] ${symbol} 失败：${error.message}`);
    }

    if (closes.length === 0) {
      missing.push(code);
      continue;
    }
    usdPerUnit[code] = closes.reduce((sum, value) => sum + value, 0) / closes.length;
    samples[symbol] = closes.length;
  }

  return { usdPerUnit, missing, samples, source: "Binance Vision · daily klines close" };
}

async function main() {
  const outArg = process.argv.indexOf("--out");
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const out = outArg >= 0 ? path.resolve(process.argv[outArg + 1]) : path.join(root, "src/data/rates.json");

  const fiat = await fetchFiat();
  const crypto = await fetchCrypto();

  const usdPerUnit = { ...fiat.usdPerUnit, ...crypto.usdPerUnit, ...PEGGED };
  const missing = [...fiat.missing, ...crypto.missing];

  const notes = [
    "法币为 ECB/Frankfurter 每日参考价的日均值；加密为 Binance 日 K 收盘价均值。",
    "USDT、USDC 按 ≈1 USD 处理，未取行情。",
    "未取到的币种列在 missing，界面显示「待补充」，未做估算。",
  ];

  const payload = {
    meta: {
      range: { from: FROM, to: TO },
      generatedAt: new Date().toISOString().slice(0, 10),
      source: { fiat: fiat.source, crypto: crypto.source },
      samples: { fiatDays: fiat.days, cryptoDays: crypto.samples },
      notes,
    },
    usdPerUnit,
    missing,
  };

  await writeFile(out, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  const rows = Object.entries(usdPerUnit)
    .map(([code, value]) => `${code.padEnd(5)} ${value}`)
    .sort();
  console.log(`写入 ${out}`);
  console.log(`法币样本 ${fiat.days} 天；加密样本 ${JSON.stringify(crypto.samples)}`);
  console.log(rows.join("\n"));
  if (missing.length > 0) console.log(`缺失：${missing.join(", ")}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
