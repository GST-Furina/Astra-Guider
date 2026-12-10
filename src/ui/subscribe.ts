/* 「我的」页的订阅块：两行（用户 / 舰长），每行四张卡（Free / Standard / Pro / Ultra）。
   卡里只有等级名、定位、费用占位、权益占位和一枚禁用的「即将开放」按钮。
   价格与权益都还没定，所以这里不显示「当前」标签，也不接支付；
   每行标题右侧只写「订阅状态：待接入」。 */

import {
  PLAN_CATEGORIES,
  PLAN_CTA,
  PLAN_PRICE_PENDING,
  PLAN_STATUS_PENDING,
  PLANS_NOTE,
  plansOf,
  type Plan,
} from "../data/plans.ts";
import { onLangChange, t } from "./lang.ts";

function planCard(plan: Plan): HTMLElement {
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
  priceValue.className = plan.price ? "plan-value" : "plan-value pending";
  priceValue.textContent = plan.price || t(PLAN_PRICE_PENDING);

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
  cta.disabled = true;
  cta.textContent = t(PLAN_CTA);

  card.append(head, tagline, price, perks, cta);
  return card;
}

function planGroup(category: (typeof PLAN_CATEGORIES)[number]): HTMLElement {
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

  // 右侧只报状态，不做「当前是哪个」这种还没数据支撑的事
  const status = document.createElement("span");
  status.className = "plan-group-status";
  status.textContent = t({ zh: `订阅状态：${PLAN_STATUS_PENDING.zh}`, en: `Status: ${PLAN_STATUS_PENDING.en}` });

  head.append(title, subtitle, status);

  const grid = document.createElement("div");
  grid.className = "plans";
  for (const plan of plansOf(category.id)) grid.append(planCard(plan));

  group.append(head, grid);
  return group;
}

function render(): void {
  const host = document.querySelector<HTMLElement>("#subscribe");
  if (!host) return;

  // 区块标题：下面两行（用户 / 舰长）是它的子节
  const head = document.createElement("div");
  head.className = "section-head";
  const title = document.createElement("h2");
  title.textContent = t({ zh: "订阅", en: "Subscriptions" });
  head.append(title);

  const notes = document.createElement("p");
  notes.className = "notes";
  notes.textContent = t(PLANS_NOTE);

  host.replaceChildren(head, ...PLAN_CATEGORIES.map(planGroup), notes);
}

export function initSubscribe(): void {
  render();
  onLangChange(render);
}
