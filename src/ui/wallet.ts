import { enter } from "./transitions.ts";
import { motion } from "./home-motion.ts";
import { ledger } from "../core/captain.ts";
/* 钱包：三个入口（币种 / 汇率 / 充值），各自是子页面，可返回。
 * 币种选择存在 astra:currency；汇率是构建期生成的平均值，运行时零网络请求。
 * 充值与消费共用模拟结算流程。 */

import {
  CURRENCIES,
  DEFAULT_CURRENCY,
  RATE_MISSING,
  RATES_NOTE,
  currenciesOfKind,
  type CurrencyCode,
  type CurrencyKind,
} from "../data/currencies.ts";
import { convert, formatAmount, usdPerUnit } from "../core/fx.ts";
import { RATES_META } from "../data/rates.ts";
import { readStoredChoice, writeStored } from "../core/store.ts";
import { METHODS, NETWORKS, type PaymentMethodId, type PaymentNetworkId } from "../data/payments.ts";
import { iconSvg } from "./icons.ts";
import { onLangChange, t } from "./lang.ts";
import { showPage } from "./nav.ts";
import { passcodePanel, startPayment } from "./pay.ts";

type WalletView = "list" | "currency" | "rates" | "topup";

/** 加密样本天数：各交易对一致时显示单值，否则显示区间 */
function cryptoDaysText(): string {
  const days = Object.values(RATES_META.samples.cryptoDays).map((item) => item.days);
  if (days.length === 0) return "—";
  const min = Math.min(...days);
  const max = Math.max(...days);
  return min === max ? `${min}` : `${min}–${max}`;
}

const STORE_KEY = "currency";

const KIND_LABEL: Record<CurrencyKind, { zh: string; en: string }> = {
  fiat: { zh: "法定货币", en: "Fiat" },
  crypto: { zh: "加密货币", en: "Crypto" },
  custom: { zh: "自设币种", en: "Custom" },
};

let view: WalletView = "list";
let currency: CurrencyCode = DEFAULT_CURRENCY;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(paths: string[]): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

/** 分组下拉：法币 / 加密货币 / 自设币种 */
function currencySelect(
  id: string,
  value: CurrencyCode,
  onChange: (code: CurrencyCode) => void,
): HTMLSelectElement {
  const select = el("select");
  select.id = id;
  for (const kind of ["fiat", "crypto", "custom"] as const) {
    const group = document.createElement("optgroup");
    group.label = t(KIND_LABEL[kind]);
    for (const item of currenciesOfKind(kind)) {
      const option = el("option", undefined, `${item.code} · ${t(item.name)}`);
      option.value = item.code;
      if (item.code === value) option.selected = true;
      group.append(option);
    }
    select.append(group);
  }
  select.addEventListener("change", () => {
    const picked = CURRENCIES.find((item) => item.code === select.value);
    if (picked) onChange(picked.code);
  });
  return select;
}

function setCurrency(code: CurrencyCode): void {
  currency = code;
  writeStored(STORE_KEY, code);
}

function walletCard(entry: WalletView, title: string, hint: string, paths: string[]): HTMLButtonElement {
  const card = el("button", "wallet-card");
  card.type = "button";
  card.dataset.view = entry;

  const art = el("i", "wallet-icon");
  art.append(icon(paths));

  const head = el("strong", undefined, title);
  const sub = el("span", "mute", hint);

  card.append(art, head, sub);
  card.addEventListener("click", () => {
    view = entry;
    render();
  });
  return card;
}

function renderList(): HTMLElement[] {
  const grid = el("div", "wallet-grid");
  grid.append(
    walletCard(
      "currency",
      t({ zh: "币种", en: "Currency" }),
      t({ zh: "31 种法币、加密与自设币种", en: "31 fiat, crypto and custom currencies" }),
      ["M12 3a9 9 0 100 18 9 9 0 000-18z", "M12 8a4 4 0 100 8 4 4 0 000-8z"],
    ),
    walletCard("rates", t({ zh: "汇率", en: "Rates" }), t(RATES_NOTE), [
      "M4 8h13l-3-3",
      "M20 16H7l3 3",
      "M17 8l3 3",
    ]),
    walletCard(
      "topup",
      t({ zh: "充值", en: "Top up" }),
      t({ zh: "模拟充值，不产生真实交易", en: "Mock top-up, no real transaction" }),
      ["M12 3a9 9 0 100 18 9 9 0 000-18z", "M12 8v8M8 12h8"],
    ),
  );
  const box = el("div", "box captain-box");
  box.append(el("h2", undefined, t({ zh: "模拟余额", en: "Demo balances" })));
  const d = ledger();
  for (const [code, value] of Object.entries(d.balances))
    box.append(el("strong", undefined, formatAmount(value, code as CurrencyCode) + " " + code));
  if (!Object.keys(d.balances).length)
    box.append(el("p", "mute", t({ zh: "暂无余额，请先模拟充值", en: "No balance. Try a mock top-up." })));
  if (d.card) {
    const amount = el("input");
    amount.type = "number";
    amount.min = "0";
    amount.step = "any";
    amount.placeholder = t({ zh: "模拟消费金额", en: "Mock purchase amount" });
    amount.setAttribute("aria-label", amount.placeholder);
    const button = el("button", "pick on", t({ zh: "模拟消费", en: "Mock purchase" }));
    button.disabled = true;
    amount.oninput = () => (button.disabled = !(amount.valueAsNumber > 0));
    button.onclick = () =>
      startPayment(
        {
          kind: "purchase",
          amount: amount.valueAsNumber,
          currency,
          title: { zh: "模拟消费", en: "Mock purchase" },
        },
        {
          backTo: () => {
            showPage("wallet");
            showWallet();
          },
        },
      );
    box.append(
      amount,
      currencySelect("purchase-currency", currency, (code) => setCurrency(code)),
      button,
    );
  }
  return [grid, box, passcodePanel(render)];
}

function renderCurrency(): HTMLElement[] {
  const box = el("div", "box");
  const head = el("div", "section-head");
  head.append(
    el("h2", undefined, t({ zh: "选择币种", en: "Choose currency" })),
    el("p", "mute", t({ zh: "选择只存在本机，刷新后保留", en: "Saved on this device; kept after reload" })),
  );

  const row = el("label", "row");
  row.append(
    el("span", undefined, t({ zh: "币种", en: "Currency" })),
    currencySelect("wallet-currency", currency, setCurrency),
  );

  const note = el(
    "p",
    "mute",
    t({ zh: "星联币 IUC 为设定币种：1 IUC = 100,000,000 USD", en: "IUC is a setting: 1 IUC = 100,000,000 USD" }),
  );

  box.append(head, row, note);
  return [box];
}

function renderRates(): HTMLElement[] {
  const note = el("div", "box");
  note.append(
    el("p", "mute", t(RATES_NOTE)),
    el(
      "p",
      "mute",
      `${t({ zh: "来源", en: "Source" })}: ${t({ zh: "欧洲央行/Frankfurter 日均价；Binance 日 K 收盘均值", en: "ECB/Frankfurter daily average; Binance daily close average" })}`,
    ),
    el(
      "p",
      "mute",
      `${t({ zh: "样本", en: "Samples" })}: ${t({ zh: `法币 ${RATES_META.samples.fiatDays} 天 · 加密 ${cryptoDaysText()}`, en: `fiat ${RATES_META.samples.fiatDays} days · crypto ${cryptoDaysText()}` })} · ${t({ zh: "生成", en: "Generated" })} ${RATES_META.generatedAt}`,
    ),
  );

  // ---- 换算器 ----
  const box = el("div", "box");
  const head = el("div", "section-head");
  head.append(el("h2", undefined, t({ zh: "换算", en: "Convert" })));

  const fromSelect = currencySelect("fx-from", currency, (code) => {
    from = code;
    update();
  });
  const toSelect = currencySelect("fx-to", "USD", (code) => {
    to = code;
    update();
  });

  const amount = el("input", "fx-amount");
  amount.type = "number";
  amount.inputMode = "decimal";
  amount.min = "0";
  amount.step = "any";
  amount.value = "1";
  amount.addEventListener("input", update);

  const swap = el("button", "pick", t({ zh: "交换", en: "Swap" }));
  swap.type = "button";
  swap.addEventListener("click", () => {
    const temp = from;
    from = to;
    to = temp;
    render();
  });

  const result = el("div", "fx-result");

  const row1 = el("div", "row");
  row1.append(amount, fromSelect, swap, toSelect);
  box.append(head, row1, result);

  function update(): void {
    const value = Number(amount.value);
    const converted = Number.isFinite(value) ? convert(value, from, to) : null;
    result.textContent =
      converted === null
        ? t(RATE_MISSING)
        : `${formatAmount(value, from)} ${from} = ${formatAmount(converted, to)} ${to}`;
  }

  // ---- 汇率表 ----
  const table = el("div", "box");
  table.append(el("h2", undefined, t({ zh: "全部汇率", en: "All rates" })));
  const grid = el("div", "rate-table");

  for (const item of CURRENCIES) {
    const rate = usdPerUnit(item.code);
    const line = el("div", "rate-row");
    const name = el("span", "rate-name", `${item.code} · ${t(item.name)}`);
    const usd = el("span", "rate-value");
    const inverse = el("span", "rate-value mute");

    if (rate === null) {
      usd.textContent = t(RATE_MISSING);
    } else {
      usd.textContent = `1 ${item.code} = ${formatAmount(rate, "USD")} USD`;
      inverse.textContent = `1 USD = ${formatAmount(1 / rate, item.code)} ${item.code}`;
    }

    line.append(name, usd, inverse);
    if (item.note) {
      const tag = el("span", "rate-note", t(item.note));
      line.append(tag);
    }
    grid.append(line);
  }

  table.append(grid);
  update();
  return [note, box, table];
}

let topupAmount = "100";
let topupNetwork: PaymentNetworkId | null = null;
let topupMethod: PaymentMethodId | null = null;
let topupNotice: string | null = null;

function renderTopup(): HTMLElement[] {
  const box = el("div", "box topup-box");
  const head = el("div", "section-head");
  head.append(
    el("h2", undefined, t({ zh: "充值", en: "Top up" })),
    el("p", "mute", t({ zh: "演示充值，不产生真实交易", en: "Mock top-up, no real transaction" })),
  );

  const amountRow = el("div", "row");
  const amountLabel = el("label", "pay-field");
  amountLabel.append(el("span", "pay-field-label", t({ zh: "金额", en: "Amount" })));
  const amount = el("input", "pay-input");
  amount.id = "topup-amount";
  amount.type = "number";
  amount.inputMode = "decimal";
  amount.min = "0";
  amount.step = "any";
  amount.value = topupAmount;
  amount.addEventListener("input", () => {
    topupAmount = amount.value;
    go.disabled = !(amount.valueAsNumber > 0) || !topupNetwork || !topupMethod;
  });
  amountLabel.append(amount);
  const currencyLabel = el("label", "pay-field");
  currencyLabel.append(el("span", "pay-field-label", t({ zh: "币种", en: "Currency" })));
  currencyLabel.append(
    currencySelect("topup-currency", currency, (code) => {
      setCurrency(code);
      render();
    }),
  );
  amountRow.append(amountLabel, currencyLabel);

  const netTitle = el("h3", "pay-sub", t({ zh: "支付网络", en: "Payment network" }));
  const netGrid = el("div", "pay-grid");
  for (const item of NETWORKS) {
    const btn = el("button", "pay-option");
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(topupNetwork === item.id));
    btn.classList.toggle("on", topupNetwork === item.id);
    btn.innerHTML = `<span class="pay-option-icon">${iconSvg(item.icon, 24)}</span><span class="pay-option-name"></span>`;
    (btn.querySelector(".pay-option-name") as HTMLElement).textContent = t(item.name);
    btn.addEventListener("click", () => {
      topupNetwork = item.id;
      render();
    });
    netGrid.append(btn);
  }

  const methodTitle = el("h3", "pay-sub", t({ zh: "支付方式", en: "Payment method" }));
  const methods = el("div", "pay-methods");
  for (const item of METHODS) {
    if (item.id === "captain") continue;
    const btn = el("button", "pay-method");
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(topupMethod === item.id));
    btn.classList.toggle("on", topupMethod === item.id);
    btn.innerHTML = `<span class="pay-option-icon">${iconSvg(item.icon, 22)}</span><span class="pay-option-name"></span><span class="pay-channel"></span>`;
    (btn.querySelector(".pay-option-name") as HTMLElement).textContent = t(item.name);
    (btn.querySelector(".pay-channel") as HTMLElement).textContent = t(item.hint);
    btn.addEventListener("click", () => {
      topupMethod = item.id;
      render();
    });
    methods.append(btn);
  }

  const go = el("button", "pick on pay-primary");
  go.type = "button";
  go.textContent = t({ zh: "去支付", en: "Go to payment" });
  go.disabled = !(Number(topupAmount) > 0) || !topupNetwork || !topupMethod;
  go.addEventListener("click", () => {
    const value = Number(topupAmount);
    if (!(value > 0) || !topupNetwork || !topupMethod) return;
    topupNotice = null;
    startPayment(
      {
        kind: "topup",
        initialNetwork: topupNetwork,
        initialMethod: topupMethod,
        title: { zh: "钱包充值", en: "Wallet top-up" },
        detail: {
          zh: `网络 ${NETWORKS.find((n) => n.id === topupNetwork)?.name.zh ?? ""} · ${METHODS.find((m) => m.id === topupMethod)?.name.zh ?? ""}`,
          en: `Network ${NETWORKS.find((n) => n.id === topupNetwork)?.name.en ?? ""} · ${METHODS.find((m) => m.id === topupMethod)?.name.en ?? ""}`,
        },
        amount: value,
        currency,
      },
      {
        backTo: () => {
          showPage("wallet");
          showWallet("topup");
        },
        onResult: (result) => {
          topupNotice = result === "success" ? t({ zh: "充值成功（模拟）", en: "Top-up succeeded (mock)" }) : null;
        },
      },
    );
  });

  box.append(head, amountRow, netTitle, netGrid, methodTitle, methods);
  if (topupNotice) box.append(el("p", "pay-result success", topupNotice));
  box.append(go);
  return [box];
}

let from: CurrencyCode = DEFAULT_CURRENCY;
let to: CurrencyCode = "USD";

function render(): void {
  const body = document.querySelector<HTMLElement>("#wallet-body");
  const title = document.querySelector<HTMLElement>("#wallet-title");
  const back = document.querySelector<HTMLButtonElement>("#wallet-back");
  if (!body || !title) return;

  const titles: Record<WalletView, { zh: string; en: string }> = {
    list: { zh: "钱包", en: "Wallet" },
    currency: { zh: "币种", en: "Currency" },
    rates: { zh: "汇率", en: "Rates" },
    topup: { zh: "充值", en: "Top up" },
  };
  title.textContent = t(titles[view]);
  if (back) back.hidden = view === "list";

  const content =
    view === "currency"
      ? renderCurrency()
      : view === "rates"
        ? renderRates()
        : view === "topup"
          ? renderTopup()
          : renderList();
  const prior=body.dataset.view;
  body.dataset.view=view;
  body.replaceChildren(...content);
  if (!document.querySelector("#wallet.on")) return;
  if(view!=="list"||motion.quick){
    if(prior!==view) enter(body,[{opacity:.25,translate:"8px 0"},{opacity:1,translate:"0 0"}],180);
  }else if(!prior||prior==="list"){
    body.querySelectorAll(".wallet-card").forEach((card,i)=>{
      enter(card,[{opacity:.3,translate:"0 10px",transform:motion.space?"perspective(700px) rotateX(-15deg)":"none"},{opacity:1,translate:"0 0",transform:"none"}],250,i*35);
    });
    // Reveal actual values only. Never interpolate the simulated balance itself.
    body.querySelectorAll(".captain-box > strong").forEach(value=>{
      enter(value,[{opacity:.15,translate:"0 .45em"},{opacity:1,translate:"0 0"}],220,65);
    });
  }else enter(body,[{opacity:.65},{opacity:1}],105);
}

/** 从侧栏进入钱包：默认回到入口页 */
export function showWallet(next: WalletView = "list"): void {
  view = next;
  render();
}

export function initWallet(): void {
  document.addEventListener("astra:wallet-password", () => {
    showPage("wallet");
    showWallet();
    document.getElementById("pc-set")?.focus();
  });
  currency = readStoredChoice(
    STORE_KEY,
    CURRENCIES.map((item) => item.code),
    DEFAULT_CURRENCY,
  );
  from = currency;

  document.querySelector("#wallet-back")?.addEventListener("click", () => {
    view = "list";
    render();
  });

  onLangChange(() => { if (document.querySelector("#wallet.on")) render(); });
}
