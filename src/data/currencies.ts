/* 币种清单：只有代码与名字，不带动任何汇率数字。
   汇率要等真正接入外部服务时再说，这一步界面一律显示「待接入」。 */

import type { Bilingual } from "./sample.ts";

export type CurrencyCode = "CNY" | "USD" | "EUR" | "JPY" | "GBP";

export interface CurrencyOption {
  code: CurrencyCode;
  name: Bilingual;
}

export const CURRENCIES: readonly CurrencyOption[] = [
  { code: "CNY", name: { zh: "人民币", en: "Chinese yuan" } },
  { code: "USD", name: { zh: "美元", en: "US dollar" } },
  { code: "EUR", name: { zh: "欧元", en: "Euro" } },
  { code: "JPY", name: { zh: "日元", en: "Japanese yen" } },
  { code: "GBP", name: { zh: "英镑", en: "Pound sterling" } },
];

/** 下拉里允许出现的全部代码：读本地设置时用它做白名单 */
export const CURRENCY_CODES: readonly CurrencyCode[] = CURRENCIES.map((item) => item.code);

export const DEFAULT_CURRENCY: CurrencyCode = "CNY";

/** 汇率相关文案：两行都是占位 */
export const RATE_PENDING: Bilingual = { zh: "待接入", en: "Not connected" };
export const RATE_UPDATED_PENDING: Bilingual = { zh: "待补充", en: "TBD" };
