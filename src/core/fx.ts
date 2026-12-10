/* 币种换算：一律先折成 USD 再折成目标币种，任意两币种都能互通。
 * 自设币种用 currencies.ts 里的 fixedUsdPerUnit（如 IUC = 1e8 USD），
 * 其余查 rates.json 的日均值；查不到就返回 null，界面显示「待补充」而不是猜一个数。 */

import { CURRENCIES, type CurrencyCode } from "../data/currencies.ts";
import { USD_PER_UNIT } from "../data/rates.ts";

const BY_CODE = new Map(CURRENCIES.map((item) => [item.code, item]));

export function currencyOf(code: CurrencyCode) {
  return BY_CODE.get(code);
}

/** 1 单位该币种 = 多少 USD；没有可用汇率时返回 null */
export function usdPerUnit(code: CurrencyCode): number | null {
  const item = BY_CODE.get(code);
  if (!item) return null;
  if (item.fixedUsdPerUnit !== undefined) return item.fixedUsdPerUnit;
  const rate = USD_PER_UNIT[code];
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

/** 换算：金额从 from 币种换成 to 币种；任一侧缺汇率就返回 null */
export function convert(amount: number, from: CurrencyCode, to: CurrencyCode): number | null {
  if (!Number.isFinite(amount)) return null;
  const src = usdPerUnit(from);
  const dst = usdPerUnit(to);
  if (src === null || dst === null || dst === 0) return null;
  return (amount * src) / dst;
}

/** 金额展示：大数降精度、小数保有效位，极端量级用科学计数法，保证不糊成 0.00 */
export function formatAmount(value: number, code: CurrencyCode): string {
  const decimals = BY_CODE.get(code)?.decimals ?? 2;
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs === 0) return "0";

  if (abs >= 1e12 || abs < 1e-4) {
    // 1 IUC = 1e8 USD，反向换算是 1e-8 量级；小数位写法会变成一长串 0
    return value.toExponential(3);
  }

  // 小于 1 的一律给足小数位，否则 KRW/JPY 这类 0 位小数币种会把零头全抹掉
  const fraction = abs >= 1000 ? Math.min(decimals, 2) : abs >= 1 ? Math.min(decimals, 4) : 8;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: fraction,
  }).format(value);
}

/** 带符号的展示，如 ¥1,234.00；符号取币种定义 */
export function formatWithSymbol(value: number, code: CurrencyCode): string {
  const symbol = BY_CODE.get(code)?.symbol ?? "";
  const text = formatAmount(value, code);
  return /^[A-Za-z]/.test(symbol) ? `${text} ${symbol}` : `${symbol}${text}`;
}
