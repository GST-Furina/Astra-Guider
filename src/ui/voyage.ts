/* 首页右下角的「航程订单」小按钮与浮层（第八步D）。
 * 只在首页出现：当前 / 历史两个页签；状态全部来自 core/orders，"清空历史"用页内二次确认。
 * 文案用 createElement + textContent，不拼 innerHTML。 */

import { STARS } from "../data/catalog.ts";
import {
  clearHistory,
  isLive,
  loadBook,
  saveBook,
  type OrderStatus,
} from "../core/orders.ts";
import { isEnglish, onLangChange, t } from "./lang.ts";
import { PLAN_LABELS, restoreVoyageRoute } from "./route.ts";
import type { PlanKind } from "../core/planner.ts";

const STAR_NAME = new Map(STARS.map((star) => [star.id, star]));

const STATUS_LABELS: Record<OrderStatus, { zh: string; en: string }> = {
  waiting: { zh: "等待出发", en: "Waiting for departure" },
  flying: { zh: "航行中", en: "In flight" },
  arrived: { zh: "已抵达", en: "Arrived" },
  cancelled: { zh: "已取消", en: "Cancelled" },
};

const EMPTY_CURRENT = { zh: "暂无进行中的航程", en: "No voyage in progress" };
const EMPTY_HISTORY = { zh: "还没有航程，去规划第一条航线吧", en: "No voyages yet. Plan your first route." };
const CLEAR_LABEL = { zh: "清空历史", en: "Clear history" };
const CLEAR_CONFIRM = { zh: "确认清空？", en: "Clear for sure?" };
const CONFIRM_MS = 4000;

let button: HTMLButtonElement | null = null;
let badge: HTMLElement | null = null;
let pop: HTMLElement | null = null;
let body: HTMLElement | null = null;
let foot: HTMLElement | null = null;
let clearButton: HTMLButtonElement | null = null;
let tabCurrent: HTMLButtonElement | null = null;
let tabHistory: HTMLButtonElement | null = null;

let tab: "current" | "history" = "current";
let open = false;
let confirmTimer: number | null = null;

function starName(id: string): string {
  const star = STAR_NAME.get(id);
  if (!star) return id;
  return isEnglish() ? star.nameEn : star.nameZh;
}

function planName(kind: string): string {
  const label = PLAN_LABELS[kind as PlanKind];
  return label ? t(label) : kind;
}

function statusName(status: OrderStatus): string {
  return t(STATUS_LABELS[status]);
}

function timeText(ts: number): string {
  const date = new Date(ts);
  const sameDay = new Date().toDateString() === date.toDateString();
  const pad = (value: number): string => String(value).padStart(2, "0");
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return sameDay ? time : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`;
}

function element(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className !== "") node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function resetConfirm(): void {
  if (confirmTimer !== null) window.clearTimeout(confirmTimer);
  confirmTimer = null;
  if (clearButton) {
    clearButton.textContent = t(CLEAR_LABEL);
    clearButton.classList.remove("pending");
  }
}

function renderCurrent(container: HTMLElement): void {
  const book = loadBook();
  const current = book.current;

  if (!isLive(current)) {
    container.append(element("p", "orders-empty", t(EMPTY_CURRENT)));
    return;
  }

  const card = document.createElement("button");
  card.type = "button";
  card.className = "order-card";
  card.dataset.id = current.id;
  card.append(
    element("span", "order-route", `${starName(current.fromId)} → ${starName(current.toId)}`),
    element("span", "order-meta", `${planName(current.planKind)} · ${statusName(current.status)}`),
  );
  card.addEventListener("click", () => {
    closePop();
    restoreVoyageRoute(current.fromId, current.toId, current.subId, current.planKind);
    document.querySelector<HTMLButtonElement>('[data-p="route"]')?.click();
  });
  container.append(card);
}

function renderHistory(container: HTMLElement): void {
  const history = loadBook().history;
  if (history.length === 0) {
    container.append(element("p", "orders-empty", t(EMPTY_HISTORY)));
    return;
  }

  const list = element("ul", "orders-list");
  for (const order of history) {
    const item = element("li", "order-row");
    item.dataset.status = order.status;
    item.append(
      element("span", "order-route", `${starName(order.fromId)} → ${starName(order.toId)}`),
      element("span", "order-meta", `${statusName(order.status)} · ${timeText(order.updatedAt)}`),
    );
    list.append(item);
  }
  container.append(list);
}

export function renderVoyage(): void {
  if (!body || !foot) return;

  const book = loadBook();
  const live = isLive(book.current);

  if (badge) {
    badge.hidden = !live;
    badge.textContent = live ? "1" : "";
  }

  body.replaceChildren();
  foot.hidden = !(tab === "history" && book.history.length > 0);
  resetConfirm();

  if (tab === "current") renderCurrent(body);
  else renderHistory(body);
}

function setTab(next: "current" | "history"): void {
  document.title = `TAB=${next} open=${open}`; // 临时诊断
  tab = next;
  const isCurrent = next === "current";
  tabCurrent?.classList.toggle("on", isCurrent);
  tabHistory?.classList.toggle("on", !isCurrent);
  tabCurrent?.setAttribute("aria-selected", String(isCurrent));
  tabHistory?.setAttribute("aria-selected", String(!isCurrent));
  renderVoyage();
}

export function openVoyage(): void {
  if (!pop || !button) return;
  open = true;
  pop.hidden = false;
  button.setAttribute("aria-expanded", "true");
  renderVoyage();
}

export function closePop(): void {
  if (!pop || !button) return;
  open = false;
  pop.hidden = true;
  button.setAttribute("aria-expanded", "false");
  resetConfirm();
}

function onPage(page: string): void {
  if (page !== "home") closePop();
  if (button) button.hidden = page !== "home";
  if (page === "home") renderVoyage();
}

export function initVoyageOrders(): void {
  button = document.querySelector<HTMLButtonElement>("#orders-open");
  badge = document.querySelector<HTMLElement>("#orders-badge");
  pop = document.querySelector<HTMLElement>("#orders-pop");
  body = document.querySelector<HTMLElement>("#orders-body");
  foot = document.querySelector<HTMLElement>("#orders-foot");
  clearButton = document.querySelector<HTMLButtonElement>("#orders-clear");
  tabCurrent = document.querySelector<HTMLButtonElement>("#orders-tab-current");
  tabHistory = document.querySelector<HTMLButtonElement>("#orders-tab-history");
  if (!button || !badge || !pop || !body || !foot || !clearButton || !tabCurrent || !tabHistory) return;

  const label = { zh: "航程订单", en: "Voyage orders" };
  button.setAttribute("aria-label", t(label));
  pop.setAttribute("aria-label", t(label));

  button.addEventListener("click", () => {
    if (open) closePop();
    else openVoyage();
  });

  tabCurrent.addEventListener("click", () => setTab("current"));
  tabHistory.addEventListener("click", () => setTab("history"));

  const clear = clearButton;
  clear.addEventListener("click", () => {
    if (!clear.classList.contains("pending")) {
      clear.textContent = t(CLEAR_CONFIRM);
      clear.classList.add("pending");
      confirmTimer = window.setTimeout(resetConfirm, CONFIRM_MS);
      return;
    }
    saveBook(clearHistory(loadBook()));
    renderVoyage();
    document.dispatchEvent(new CustomEvent("astra:orders"));
  });

  // setTab/render 会重建面板内容，被点的节点可能已经脱离文档，
  // 所以用点击发生时定格的 composedPath 判断里外，而不是重新 contains。
  const popEl = pop;
  const buttonEl = button;
  document.addEventListener("click", (event) => {
    if (!open) return;
    const path = event.composedPath();
    if (path.includes(popEl) || path.includes(buttonEl)) return;
    closePop();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (open) closePop();
  });

  document.addEventListener("astra:page", (event) => {
    const page = (event as CustomEvent<string>).detail;
    if (typeof page === "string") onPage(page);
  });

  document.addEventListener("astra:orders", () => renderVoyage());

  onLangChange(() => {
    button?.setAttribute("aria-label", t(label));
    pop?.setAttribute("aria-label", t(label));
    renderVoyage();
  });

  const page = document.querySelector<HTMLElement>("main")?.dataset.page ?? "home";
  onPage(page);
}
