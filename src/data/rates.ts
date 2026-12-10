/* 汇率表：由 tools/fetch-rates.mjs 在构建期生成，应用运行时不发请求。
 * usdPerUnit[code] = 1 单位该币种值多少 USD，取 2024-01-01 至 2026-11-30 的日均值。
 * 取不到的币种在 missing 里，界面显示「待补充」——不估算、不插值。 */

// Node 直接跑测试时要显式声明 JSON 模块；Vite 认同一语法
import raw from "./rates.json" with { type: "json" };

export interface CryptoSample {
  /** 落在区间内的日 K 根数（应为 1065） */
  days: number;
  /** 被 UTC 日界丢掉的越界行数 */
  truncated: number;
}

export interface RatesMeta {
  range: { from: string; to: string };
  daysInRange: number;
  generatedAt: string;
  source: { fiat: string; crypto: string };
  samples: { fiatDays: number; cryptoDays: Record<string, CryptoSample> };
  notes: string[];
}

export const RATES_META: RatesMeta = raw.meta;

/** 1 单位 = 多少 USD；不含自设币种（它们用 currencies.ts 里的固定值） */
export const USD_PER_UNIT: Readonly<Record<string, number>> = raw.usdPerUnit;

/** 生成时没取到的币种代码 */
export const RATES_MISSING: readonly string[] = raw.missing;
