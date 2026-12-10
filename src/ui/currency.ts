/* 「我的」页的币种与汇率块（占位）：币种下拉能选、能记住；汇率和更新时间都还没接入。
   这个模块不发任何网络请求，也不动 CSP —— 真实汇率要等专门那一步再谈。 */

import { readStoredChoice, writeStored } from "../core/store.ts";
import {
  CURRENCIES,
  CURRENCY_CODES,
  DEFAULT_CURRENCY,
  RATE_PENDING,
  RATE_UPDATED_PENDING,
  type CurrencyCode,
} from "../data/currencies.ts";
import { onLangChange, t } from "./lang.ts";

/** 存的是币种代码，不是下拉索引：清单顺序变了也不会串 */
const STORE_KEY = "currency";

let current: CurrencyCode = DEFAULT_CURRENCY;

function pendingRow(label: string, value: string, tag: string): HTMLElement {
  const line = document.createElement("div");
  line.className = "plan-row";

  const key = document.createElement("span");
  key.textContent = label;

  const text = document.createElement("span");
  text.className = "plan-value pending";
  text.id = tag;
  text.textContent = value;

  line.append(key, text);
  return line;
}

function render(): void {
  const host = document.querySelector<HTMLElement>("#currency");
  if (!host) return;

  const head = document.createElement("div");
  head.className = "ship-head";

  const title = document.createElement("h2");
  title.textContent = t({ zh: "币种与汇率", en: "Currency and rates" });

  const hint = document.createElement("span");
  hint.className = "mute";
  hint.textContent = t({ zh: "选择只存在本机", en: "Saved on this device only" });

  head.append(title, hint);

  const chooser = document.createElement("label");
  chooser.className = "row";

  const label = document.createElement("span");
  label.textContent = t({ zh: "币种", en: "Currency" });

  const select = document.createElement("select");
  select.id = "currency-select";
  for (const item of CURRENCIES) {
    const option = document.createElement("option");
    option.value = item.code;
    option.textContent = `${item.code} · ${t(item.name)}`;
    if (item.code === current) option.selected = true;
    select.append(option);
  }
  select.addEventListener("change", () => {
    const picked = CURRENCY_CODES.find((code) => code === select.value);
    if (!picked) return;
    current = picked;
    writeStored(STORE_KEY, current);
  });

  chooser.append(label, select);

  host.replaceChildren(
    head,
    chooser,
    pendingRow(t({ zh: "实时汇率", en: "Live rate" }), t(RATE_PENDING), "currency-rate"),
    pendingRow(t({ zh: "更新时间", en: "Updated" }), t(RATE_UPDATED_PENDING), "currency-updated"),
  );
}

export function initCurrency(): void {
  current = readStoredChoice(STORE_KEY, CURRENCY_CODES, DEFAULT_CURRENCY);
  render();
  onLangChange(render);
}
