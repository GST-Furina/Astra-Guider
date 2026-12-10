/* 「我的」页的订阅块：两行（用户 / 舰长），每行四张卡（Free / Standard / Pro / Ultra）。
   费用与权益仍是占位；7C 起接上模拟支付：先完成个人身份认证才可选档，
   选档 → 支付页 → 模拟成功 → 记录订阅状态。订阅不会自动授予任何资格。 */

import { loadAccount, saveAccount } from "../core/account.ts";
import { appendLog, clearLog, loadLog, type SubscribeRecord } from "../core/subscription-log.ts";
import { readStoredChoice } from "../core/store.ts";
import { CURRENCIES, DEFAULT_CURRENCY, type CurrencyCode } from "../data/currencies.ts";
import { PLANS, PLAN_CATEGORIES, PLAN_PRICE_PENDING, plansOf, type Plan } from "../data/plans.ts";
import { isEnglish, onLangChange, t } from "./lang.ts";
import { showPage } from "./nav.ts";
import { startPayment } from "./pay.ts";

const NOTE = {
  zh: "资格需单独申领，订阅不会自动授予。费用待补充，订单均为演示订单。",
  en: "Clearance must be applied for separately; a subscription never grants it. Prices TBD; all orders are demos.",
};

let notice: string | null = null;
let logOpen = false;

function planName(id: string | null): string | null {
  if (!id) return null;
  const plan = PLANS.find((item) => item.id === id);
  return plan ? `${plan.name}` : null;
}

function planCard(plan: Plan, verified: boolean, currency: CurrencyCode, categoryName: string): HTMLElement {
  const card = document.createElement("article");
  card.className = "plan";
  card.dataset.plan = plan.id;

  const head = document.createElement("div");
  head.className = "plan-head";
  const name = document.createElement("strong");
  name.textContent = plan.name;
  head.append(name);

  const tagline = document.createElement("p");
  tagline.className = "plan-tagline";
  tagline.textContent = t(plan.tagline);

  const price = document.createElement("div");
  price.className = "plan-row";
  const priceKey = document.createElement("span");
  priceKey.textContent = t({ zh: "费用", en: "Price" });
  const priceValue = document.createElement("span");
  priceValue.className = "plan-value pending";
  priceValue.textContent = t(PLAN_PRICE_PENDING);
  price.append(priceKey, priceValue);

  const perks = document.createElement("ul");
  perks.className = "plan-perks";
  for (const perk of plan.perks) {
    const item = document.createElement("li");
    item.textContent = t(perk);
    perks.append(item);
  }

  const cta = document.createElement("button");
  cta.type = "button";
  cta.className = "pick";
  cta.disabled = !verified;
  cta.textContent = verified
    ? t({ zh: "选择并支付", en: "Choose and pay" })
    : t({ zh: "需先完成身份认证", en: "Verify identity first" });
  cta.addEventListener("click", () => {
    startPayment(
      {
        kind: "subscription",
        title: { zh: `${plan.name} 订阅`, en: `${plan.name} subscription` },
        detail: { zh: `${categoryName} · ${plan.tier}`, en: `${categoryName} · ${plan.tier}` },
        amount: null,
        currency,
        planId: plan.id,
      },
      {
        backTo: () => showPage("me"),
        onResult: (result, order) => {
          if (result !== "success") return;
          saveAccount({ planId: plan.id });
          appendLog({
            planId: plan.id,
            planName: plan.name,
            at: new Date().toISOString(),
            orderNo: order.orderNo ?? "—",
            amount: null,
          });
          notice = t({ zh: `已记录订阅：${plan.name}（演示）`, en: `Subscription recorded: ${plan.name} (demo)` });
          render();
        },
      },
    );
  });

  card.append(head, tagline, price, perks, cta);
  return card;
}

function planGroup(category: (typeof PLAN_CATEGORIES)[number], verified: boolean, planId: string | null, currency: CurrencyCode): HTMLElement {
  const group = document.createElement("div");
  group.className = "plan-group";
  group.dataset.category = category.id;

  const head = document.createElement("div");
  head.className = "plan-group-head";

  const title = document.createElement("h3");
  title.textContent = t(category.name);

  const subtitle = document.createElement("span");
  subtitle.className = "plan-group-sub";
  subtitle.textContent = t(category.subtitle);

  const status = document.createElement("span");
  status.className = "plan-group-status";
  const current = planId && planId.startsWith(`${category.id}-`) ? planName(planId) : null;
  const active = current;
  status.textContent = active
    ? t({ zh: `订阅状态：${active}`, en: `Status: ${active}` })
    : t({ zh: "订阅状态：待接入", en: "Status: not connected" });

  head.append(title, subtitle, status);

  const grid = document.createElement("div");
  grid.className = "plans";
  for (const plan of plansOf(category.id)) grid.append(planCard(plan, verified, currency, t(category.name)));

  group.append(head, grid);
  return group;
}

function render(): void {
  const host = document.querySelector<HTMLElement>("#subscribe");
  if (!host) return;

  const account = loadAccount();
  const currency = readStoredChoice<CurrencyCode>(
    "currency",
    CURRENCIES.map((item) => item.code),
    DEFAULT_CURRENCY,
  );

  const head = document.createElement("div");
  head.className = "section-head";
  const title = document.createElement("h2");
  title.textContent = t({ zh: "订阅", en: "Subscriptions" });
  head.append(title);

  if (!account.verified) {
    const gate = document.createElement("p");
    gate.className = "mute";
    gate.textContent = t({
      zh: "需要先完成个人身份认证，档位暂不可选。",
      en: "Complete personal identity verification first; plans are disabled until then.",
    });
    head.append(gate);
  }

  const notes = document.createElement("p");
  notes.className = "notes";
  notes.textContent = t(NOTE);

  const children: HTMLElement[] = [head, ...PLAN_CATEGORIES.map((category) => planGroup(category, account.verified, account.planId, currency)), notes];
  if (notice) {
    const line = document.createElement("p");
    line.className = "pay-result success";
    line.textContent = notice;
    children.push(line);
  }
  host.replaceChildren(...children);
}

function timeText(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(isEnglish() ? "en-US" : "zh-CN", { hour12: false });
}

function recordRow(record: SubscribeRecord): HTMLElement {
  const row = document.createElement("div");
  row.className = "log-row";

  const name = document.createElement("strong");
  name.textContent = record.planName;

  const meta = document.createElement("span");
  meta.className = "mute";
  meta.textContent = `${timeText(record.at)} · ${record.orderNo}`;

  const amount = document.createElement("span");
  amount.className = "plan-value pending";
  amount.textContent = t(PLAN_PRICE_PENDING);

  row.append(name, meta, amount);
  return row;
}

function renderLog(): void {
  const host = document.querySelector<HTMLElement>("#subscribe-log");
  if (!host) return;

  const records = loadLog();

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "pick log-toggle";
  btn.setAttribute("aria-expanded", String(logOpen));
  btn.textContent = t({ zh: `订阅记录（${records.length}）`, en: `Subscription records (${records.length})` });
  btn.addEventListener("click", () => {
    logOpen = !logOpen;
    renderLog();
  });

  const children: HTMLElement[] = [btn];
  if (logOpen) {
    const panel = document.createElement("div");
    panel.className = "log-panel";
    if (records.length === 0) {
      const empty = document.createElement("p");
      empty.className = "mute";
      empty.textContent = t({ zh: "暂无订阅记录。订单均为演示，不产生真实扣款。", en: "No records yet. All orders are demos; nothing is charged." });
      panel.append(empty);
    } else {
      for (const record of records) panel.append(recordRow(record));
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "pick log-clear";
      clear.textContent = t({ zh: "清空记录", en: "Clear records" });
      clear.addEventListener("click", () => {
        clearLog();
        renderLog();
      });
      panel.append(clear);
    }
    children.push(panel);
  }

  host.replaceChildren(...children);
}

export function refreshSubscribe(): void {
  render();
  renderLog();
}

export function clearSubscribeLog(): void {
  clearLog();
  renderLog();
}

export function initSubscribe(): void {
  render();
  renderLog();
  onLangChange(() => {
    render();
    renderLog();
  });
}
