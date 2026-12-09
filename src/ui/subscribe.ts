/* 订阅板块（占位）：方案卡片 + 当前状态 + 升级入口。
   现在只摆结构：费用、币种、汇率、折扣都是「待补充」，升级按钮是「即将开放」，
   不接支付、不做换算、不算折扣。 */

import { CURRENT_PLAN_ID, PLANS, SUBSCRIPTION_NOTES, type Plan } from "../data/plans.ts";
import { onLangChange, t } from "./lang.ts";
function pending(): string {
  return t({ zh: "待补充", en: "TBD" });
}

function priceRow(label: string, value: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "plan-row";

  const key = document.createElement("span");
  key.textContent = label;

  const text = document.createElement("span");
  text.className = value ? "plan-value" : "plan-value pending";
  text.textContent = value || pending();

  row.append(key, text);
  return row;
}

function planCard(plan: Plan, current: boolean): HTMLElement {
  const card = document.createElement("div");
  card.className = "plan";
  if (current) card.classList.add("on");

  const head = document.createElement("div");
  head.className = "plan-head";

  const name = document.createElement("strong");
  name.textContent = t(plan.name);

  const badge = document.createElement("span");
  badge.className = current ? "plan-badge on" : "plan-badge";
  badge.textContent = current
    ? t({ zh: "当前（占位）", en: "Current (placeholder)" })
    : t({ zh: "未开通", en: "Not active" });

  head.append(name, badge);

  const tagline = document.createElement("p");
  tagline.className = "plan-tagline";
  tagline.textContent = t(plan.tagline);

  const perks = document.createElement("ul");
  perks.className = "plan-perks";
  for (const perk of plan.perks) {
    const item = document.createElement("li");
    item.textContent = t(perk);
    perks.append(item);
  }

  const upgrade = document.createElement("button");
  upgrade.type = "button";
  upgrade.className = "pick";
  upgrade.disabled = true;
  upgrade.textContent = t({ zh: "升级（即将开放）", en: "Upgrade (coming soon)" });

  card.append(
    head,
    tagline,
    priceRow(t({ zh: "费用", en: "Price" }), plan.price),
    priceRow(t({ zh: "币种", en: "Currency" }), plan.currency),
    priceRow(t({ zh: "汇率", en: "FX rate" }), plan.fxRate),
    priceRow(t({ zh: "折扣", en: "Discount" }), plan.discount),
    perks,
    upgrade,
  );

  return card;
}

function render(): void {
  const host = document.querySelector<HTMLElement>("#subscribe");
  if (!host) return;

  const head = document.createElement("div");
  head.className = "ship-head";

  const title = document.createElement("h2");
  title.textContent = t({ zh: "订阅", en: "Subscription" });

  const state = document.createElement("span");
  state.className = "mute";
  const current = PLANS.find((plan) => plan.id === CURRENT_PLAN_ID);
  state.textContent = t({
    zh: `当前：${current ? current.name.zh : "未开通"}（占位）`,
    en: `Current: ${current ? current.name.en : "none"} (placeholder)`,
  });

  head.append(title, state);

  const grid = document.createElement("div");
  grid.className = "plans";
  for (const plan of PLANS) grid.append(planCard(plan, plan.id === CURRENT_PLAN_ID));

  const notes = document.createElement("div");
  notes.className = "notes";
  for (const note of SUBSCRIPTION_NOTES) {
    const line = document.createElement("div");
    line.textContent = t(note);
    notes.append(line);
  }

  host.replaceChildren(head, grid, notes);
}

export function initSubscribe(): void {
  render();
  onLangChange(render);
}
