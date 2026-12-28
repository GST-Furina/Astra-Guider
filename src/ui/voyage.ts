import { enter } from "./transitions.ts";
/* 首页右下角的「航程订单」小按钮与浮层（第八步D）。
 * 只在首页出现：当前 / 历史订单 / 历史模拟订单；只读汇总旧订单与航务中心，"清空历史"用页内二次确认。
 * 文案用 createElement + textContent，不拼 innerHTML。 */

import { phase } from "../core/operations";
import { peekOperations } from "../core/operations-db";
import { owner } from "../core/captain";
import { starName, statusName } from "./voyage-labels.ts";
import {
  belongsHere,
  clearSimulationHistory,
  isLive,
  loadBook,
  saveBook,
} from "../core/orders.ts";
import { onLangChange, t } from "./lang.ts";
import { PLAN_LABELS, restoreVoyageRoute } from "./route.ts";
import type { PlanKind } from "../core/planner.ts";

const EMPTY_CURRENT = { zh: "暂无进行中的航程", en: "No voyage in progress" };
const EMPTY_HISTORY = { zh: "还没有航程，去规划第一条航线吧", en: "No voyages yet. Plan your first route." };
const CLEAR_LABEL = { zh: "清空模拟历史", en: "Clear simulation history" };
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

let tabSimulation: HTMLButtonElement | null = null;
type Tab = "current" | "history" | "simulation";
let tab: Tab = "current";
let open = false;
let confirmTimer: number | null = null;

function planName(kind: string): string {
  if (kind === "solar") return t({ zh: "正式 · 太阳系", en: "Official · Solar" });
  const label = PLAN_LABELS[kind as PlanKind];
  return label ? t(label) : kind;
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

  if (!belongsHere(current)) {
    container.append(element("p", "orders-empty", t({ zh: "请切回原账户处理进行中的订单", en: "Switch back to the account that started this voyage." })));
    return;
  }
  const card = document.createElement("button");
  card.type = "button";
  card.className = "order-card";
  card.dataset.id = current.id;
  card.append(
    element("span", "order-route", [current.fromId, ...(current.waypoints ?? []), current.subId ?? current.toId].map(starName).join(" → ")),
    element("span", "order-meta", `${planName(current.planKind)} · ${statusName(current.status)}`),
  );
  card.addEventListener("click", () => {
    closePop();
    if (current.mode === "official") {
      document.getElementById("my-ship")?.click();
      return;
    }
    restoreVoyageRoute(current.fromId, current.toId, current.subId, current.planKind, current.waypoints);
    document.querySelector<HTMLButtonElement>('[data-p="route"]')?.click();
  });
  container.append(card);
}

function renderHistory(container: HTMLElement): void {
  const history = loadBook().history.filter(order => (order.mode === "simulation") === (tab === "simulation"));
  if (history.length === 0) {
    container.append(element("p", "orders-empty", t(EMPTY_HISTORY)));
    return;
  }

  const list = element("ul", "orders-list");
  for (const order of history) {
    const item = element("li", "order-row");
    item.dataset.at = String(order.updatedAt);
    item.dataset.status = order.status;
    item.dataset.mode = order.mode ?? "legacy";
    if (!order.mode) item.append(element("span", "order-meta", t({ zh: "旧版未分类", en: "Legacy · Unclassified" })));
    item.append(
      element("span", "order-route", [order.fromId, ...(order.waypoints ?? []), order.subId ?? order.toId].map(starName).join(" → ")),
      element("span", "order-meta", `${statusName(order.status)} · ${timeText(order.updatedAt)}`),
    );
    list.append(item);
  }
  container.append(list);
}

// Ignore late reads after an account change, tab switch or newer render.
let revision = 0;
async function appendOperations(container: HTMLElement, version: number, live: boolean) {
  const state = await peekOperations();
  if (!state || version !== revision || state.owner !== owner()) return;
  const count = Number(live) + state.jobs.length + (state.rescues?.length ?? 0) + (state.portOrders?.length ?? 0) + (state.yardOrders?.length ?? 0);
  if (badge) {
    badge.hidden = !count;
    badge.textContent = count ? String(count) : "";
  }
  if (tab === "current" && (state.jobs.length || state.yardOrders?.length || state.portOrders?.length || state.rescues?.length)) {
    if (!live) container.replaceChildren();
    for (const y of state.yardOrders ?? []) {
      const card=element("button","order-card") as HTMLButtonElement;
      card.type="button";
      card.append(element("span","order-route",y.name+" · "+starName(y.dock)),
        element("span","order-meta",t({zh:"维修单",en:"Service"})+" #"+y.id));
      card.onclick=()=>{closePop();document.getElementById("ops-open")?.click();};
      container.append(card);
    }
    for (const o of state.portOrders ?? []) {
      const card=element("button","order-card") as HTMLButtonElement;
      card.type="button";
      card.append(element("span","order-route",o.name+" · "+starName(o.port)),
        element("span","order-meta",t({zh:"补给单",en:"Port supply"})+" #"+o.id));
      card.onclick=()=>{closePop();document.getElementById("ops-open")?.click();};
      container.append(card);
    }
    for (const r of state.rescues ?? []) {
      const card = element("button","order-card") as HTMLButtonElement;
      card.type="button";
      card.append(element("span","order-route",r.name+" · "+starName(r.from)),
        element("span","order-meta",t({zh:"救援单",en:"Rescue"})+" #"+r.id));
      card.onclick=()=>{closePop();document.getElementById("ops-open")?.click();};
      container.append(card);
    }
    for (const j of state.jobs) {
      const card = element("button", "order-card") as HTMLButtonElement;
      card.type = "button";
      card.dataset.id = "ops-" + j.id;
      const name = state.fleet[j.ship]?.name ?? t({ zh: "平台出行", en: "Transport" });
      const status = !j.boarded ? t({ zh: "待登舰", en: "Pickup" })
        : phase(j, Date.now()) === "reroute" ? t({zh:"等待执行改航",en:"Ready to reroute"})
        : j.request ? t({zh:"改航已排队",en:"Reroute queued"})
        : phase(j, Date.now()) === "stop" ? t({ zh: "到站待继续", en: "At stop" })
        : phase(j, Date.now()) === "arrival" ? t({ zh: "待确认抵达", en: "Arrival pending" })
        : j.paused ? t({ zh: "已暂停", en: "Paused" })
        : t({ zh: "在途", en: "En route" });
      card.append(
        element("span", "order-route", [j.from, ...j.stops, j.to].map(starName).join(" → ")),
        element("span", "order-meta", "#" + j.id + " · " + name + " · " + status),
      );
      card.onclick = () => { closePop(); document.getElementById("ops-open")?.click(); };
      container.append(card);
    }
  }
  if (tab !== "history") return;
  const entries = state.log.filter(e => e.action === "finish" || e.action === "cancel").slice(0, 30);
  if (!entries.length) return;
  const list = container.querySelector("ul") ?? element("ul", "orders-list");
  for (const e of entries) {
    const row = element("li", "order-row");
    const status = e.action === "finish" ? "arrived" : "cancelled";
    row.dataset.at = String(e.at);
    row.dataset.status = status;
    row.dataset.mode = "operations";
    const route = e.voyage
      ? "#" + e.voyage.id + " · " + e.voyage.route.map(starName).join(" → ")
      : e.note;
    row.append(element("span", "order-route", route),
      element("span", "order-meta", t({ zh: "航务中心", en: "Operations" }) + " · " +
        statusName(status) + " · " + timeText(e.at)));
    list.append(row);
  }
  list.replaceChildren(...Array.from(list.children).sort((a,b) =>
    Number(b.getAttribute("data-at")) - Number(a.getAttribute("data-at"))));
  container.replaceChildren(list);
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
  foot.hidden = !(tab === "simulation" && book.history.some(o => o.mode === "simulation"));
  resetConfirm();

  if (tab === "current") renderCurrent(body);
  else renderHistory(body);
  const version = ++revision;
  void appendOperations(body, version, live).catch(() => {
    if (version === revision && body && tab !== "simulation")
      body.append(element("p", "orders-empty", t({ zh: "航务订单暂不可用", en: "Operations unavailable" })));
  });
}

function setTab(next: Tab): void {
  tab = next;
  const isCurrent = next === "current";
  tabCurrent?.classList.toggle("on", isCurrent);
  tabHistory?.classList.toggle("on", next === "history");
  tabSimulation?.classList.toggle("on", next === "simulation");
  tabCurrent?.setAttribute("aria-selected", String(isCurrent));
  tabHistory?.setAttribute("aria-selected", String(next === "history"));
  tabSimulation?.setAttribute("aria-selected", String(next === "simulation"));
  renderVoyage();
}

export function openVoyage(): void {
  if (!pop || !button) return;
  open = true;
  pop.hidden = false;
  enter(pop,[{opacity:.25,clipPath:"inset(0 0 66% round 20px)",scale:.97},{opacity:1,clipPath:"inset(0 0 0 round 20px)",scale:1}],250);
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
  tabSimulation = document.querySelector<HTMLButtonElement>("#orders-tab-simulation");
  if (!tabSimulation || !button || !badge || !pop || !body || !foot || !clearButton || !tabCurrent || !tabHistory) return;

  const label = { zh: "航程订单", en: "Voyage orders" };
  button.setAttribute("aria-label", t(label));
  pop.setAttribute("aria-label", t(label));

  button.addEventListener("click", () => {
    if (open) closePop();
    else openVoyage();
  });

  tabCurrent.addEventListener("click", () => setTab("current"));
  tabHistory.addEventListener("click", () => setTab("history"));

  tabSimulation.addEventListener("click", () => setTab("simulation"));
  const clear = clearButton;
  clear.addEventListener("click", () => {
    if (tab !== "simulation") return;
    if (!clear.classList.contains("pending")) {
      clear.textContent = t(CLEAR_CONFIRM);
      clear.classList.add("pending");
      confirmTimer = window.setTimeout(resetConfirm, CONFIRM_MS);
      return;
    }
    saveBook(clearSimulationHistory(loadBook()));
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
