/* 币种清单：31 种，只描述「是什么」，不带任何汇率数字。
 *   法币 20 种（含原有 5 种）、加密货币 10 种、自设币种 1 种（星联币 IUC）。
 * 汇率在 src/data/rates.json（构建期脚本生成）；自设币种用 fixedUsdPerUnit 固定兑美元价，
 * 这样以后加自设币种只需要在这里补一条，换算和界面会自动跟上。 */

import type { Bilingual } from "./sample.ts";

export type CurrencyKind = "fiat" | "crypto" | "custom";

/** 31 个代码的联合类型：白名单、参数都靠它收口 */
export type CurrencyCode =
  | "CNY" | "USD" | "EUR" | "JPY" | "GBP"
  | "HKD" | "CHF" | "CAD" | "AUD" | "NZD"
  | "SGD" | "KRW" | "INR" | "THB" | "MYR"
  | "SEK" | "NOK" | "DKK" | "BRL" | "MXN"
  | "BTC" | "ETH" | "USDT" | "USDC" | "BNB"
  | "XRP" | "SOL" | "ADA" | "DOGE" | "TRX"
  | "IUC";

export interface CurrencyOption {
  code: CurrencyCode;
  kind: CurrencyKind;
  name: Bilingual;
  /** 金额前缀符号；加密与自设币种用代码本身 */
  symbol: string;
  /** 金额显示的小数位上限（大数会另按量级降精度） */
  decimals: number;
  /** 自设币种的固定兑美元价：1 单位 = 多少 USD；有它就不查汇率表 */
  fixedUsdPerUnit?: number;
  /** 口径说明（USDT/USDC 的 ≈1 USD 就写在这） */
  note?: Bilingual;
}

export const CURRENCIES: readonly CurrencyOption[] = [
  // ---- 法币：原有 5 种 ----
  { code: "CNY", kind: "fiat", name: { zh: "人民币", en: "Chinese yuan" }, symbol: "¥", decimals: 2 },
  { code: "USD", kind: "fiat", name: { zh: "美元", en: "US dollar" }, symbol: "$", decimals: 2 },
  { code: "EUR", kind: "fiat", name: { zh: "欧元", en: "Euro" }, symbol: "€", decimals: 2 },
  { code: "JPY", kind: "fiat", name: { zh: "日元", en: "Japanese yen" }, symbol: "¥", decimals: 0 },
  { code: "GBP", kind: "fiat", name: { zh: "英镑", en: "Pound sterling" }, symbol: "£", decimals: 2 },
  // ---- 法币：新增 15 种 ----
  { code: "HKD", kind: "fiat", name: { zh: "港元", en: "Hong Kong dollar" }, symbol: "HK$", decimals: 2 },
  { code: "CHF", kind: "fiat", name: { zh: "瑞士法郎", en: "Swiss franc" }, symbol: "Fr", decimals: 2 },
  { code: "CAD", kind: "fiat", name: { zh: "加拿大元", en: "Canadian dollar" }, symbol: "C$", decimals: 2 },
  { code: "AUD", kind: "fiat", name: { zh: "澳大利亚元", en: "Australian dollar" }, symbol: "A$", decimals: 2 },
  { code: "NZD", kind: "fiat", name: { zh: "新西兰元", en: "New Zealand dollar" }, symbol: "NZ$", decimals: 2 },
  { code: "SGD", kind: "fiat", name: { zh: "新加坡元", en: "Singapore dollar" }, symbol: "S$", decimals: 2 },
  { code: "KRW", kind: "fiat", name: { zh: "韩元", en: "South Korean won" }, symbol: "₩", decimals: 0 },
  { code: "INR", kind: "fiat", name: { zh: "印度卢比", en: "Indian rupee" }, symbol: "₹", decimals: 2 },
  { code: "THB", kind: "fiat", name: { zh: "泰铢", en: "Thai baht" }, symbol: "฿", decimals: 2 },
  { code: "MYR", kind: "fiat", name: { zh: "马来西亚林吉特", en: "Malaysian ringgit" }, symbol: "RM", decimals: 2 },
  { code: "SEK", kind: "fiat", name: { zh: "瑞典克朗", en: "Swedish krona" }, symbol: "kr", decimals: 2 },
  { code: "NOK", kind: "fiat", name: { zh: "挪威克朗", en: "Norwegian krone" }, symbol: "kr", decimals: 2 },
  { code: "DKK", kind: "fiat", name: { zh: "丹麦克朗", en: "Danish krone" }, symbol: "kr", decimals: 2 },
  { code: "BRL", kind: "fiat", name: { zh: "巴西雷亚尔", en: "Brazilian real" }, symbol: "R$", decimals: 2 },
  { code: "MXN", kind: "fiat", name: { zh: "墨西哥比索", en: "Mexican peso" }, symbol: "MX$", decimals: 2 },
  // ---- 加密货币：10 种 ----
  { code: "BTC", kind: "crypto", name: { zh: "比特币", en: "Bitcoin" }, symbol: "₿", decimals: 8 },
  { code: "ETH", kind: "crypto", name: { zh: "以太坊", en: "Ether" }, symbol: "Ξ", decimals: 8 },
  {
    code: "USDT",
    kind: "crypto",
    name: { zh: "泰达币", en: "Tether" },
    symbol: "₮",
    decimals: 2,
    note: { zh: "按 ≈1 USD 处理", en: "Treated as ≈1 USD" },
  },
  {
    code: "USDC",
    kind: "crypto",
    name: { zh: "USD Coin", en: "USD Coin" },
    symbol: "USDC",
    decimals: 2,
    note: { zh: "按 ≈1 USD 处理", en: "Treated as ≈1 USD" },
  },
  { code: "BNB", kind: "crypto", name: { zh: "币安币", en: "BNB" }, symbol: "BNB", decimals: 6 },
  { code: "XRP", kind: "crypto", name: { zh: "瑞波币", en: "XRP" }, symbol: "XRP", decimals: 6 },
  { code: "SOL", kind: "crypto", name: { zh: "Solana", en: "Solana" }, symbol: "SOL", decimals: 6 },
  { code: "ADA", kind: "crypto", name: { zh: "艾达币", en: "Cardano" }, symbol: "ADA", decimals: 6 },
  { code: "DOGE", kind: "crypto", name: { zh: "狗狗币", en: "Dogecoin" }, symbol: "Ð", decimals: 6 },
  { code: "TRX", kind: "crypto", name: { zh: "波场", en: "TRON" }, symbol: "TRX", decimals: 6 },
  // ---- 自设币种：星联币 ----
  {
    code: "IUC",
    kind: "custom",
    name: { zh: "星联币", en: "Intersteller Union Coin" },
    symbol: "IUC",
    decimals: 8,
    fixedUsdPerUnit: 100_000_000,
    note: { zh: "1 IUC = 100,000,000 USD（设定值）", en: "1 IUC = 100,000,000 USD (setting)" },
  },
];

/** 下拉里允许出现的全部代码：读本地设置时用它做白名单 */
export const CURRENCY_CODES: readonly CurrencyCode[] = CURRENCIES.map((item) => item.code);

export const DEFAULT_CURRENCY: CurrencyCode = "CNY";

/** 某一档的币种，界面按这个分组 */
export function currenciesOfKind(kind: CurrencyKind): readonly CurrencyOption[] {
  return CURRENCIES.filter((item) => item.kind === kind);
}

/** 汇率没取到时的占位文案 */
export const RATE_MISSING: Bilingual = { zh: "待补充", en: "TBD" };

/** 汇率口径说明：数据是区间平均值，不是实时价 */
export const RATES_NOTE: Bilingual = {
  zh: "2024-01 至 2026-11 平均值，非实时",
  en: "Average of 2024-01 to 2026-11, not live",
};
