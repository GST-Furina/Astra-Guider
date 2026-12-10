/* 路线页：起终点选择、跃迁半径、虫洞开关 → 调 core/router 求航线，
   再把结果交给全屏星图，并列出航段。这里只管交互与文案，算法在 src/core/。 */

import { findRoute, type RouteResult } from "../core/router.ts";
import { formatDistance } from "../core/units.ts";
import { WORMHOLES, STARS } from "../data/catalog.ts";
import { ROUTE_MESSAGES, type Bilingual } from "../data/sample.ts";
import type { ShipState } from "../data/ships.ts";
import { findTarget, targetsFor, targetLabel } from "../data/systems.ts";
import { isEnglish, onLangChange, t } from "./lang.ts";
import { getUnit } from "./settings.ts";
import { getActiveShip, onShipChange } from "./ships.ts";
import { initStarMap, type StarMapHandle } from "./starmap.ts";

const BY_ID = new Map(STARS.map((star) => [star.id, star]));
/** 下拉框按距离排序，太阳在最前 */
const SORTED = [...STARS].sort((a, b) => a.distanceLy - b.distanceLy);

interface Elements {
  from: HTMLSelectElement;
  to: HTMLSelectElement;
  sub: HTMLSelectElement;
  radius: HTMLInputElement;
  radiusOut: HTMLElement;
  warp: HTMLInputElement;
  warpLabel: HTMLElement;
  call: HTMLButtonElement;
  go: HTMLButtonElement;
  map: SVGSVGElement;
  segments: HTMLElement;
  info: HTMLElement;
  panel: HTMLElement;
  panelToggle: HTMLButtonElement;
}

let ui: Elements | null = null;
let fromId = "sun";
let toId = "sirius";
/** 选定终点后的细分目的地（systems.json 的 id）；空串 = 恒星本身 */
let subId = "";
let radiusLy = 9;
let wormholeOn = false;
let route: RouteResult | null = null;
let map: StarMapHandle | null = null;
let progress = 0;
let timer: number | null = null;
let message: Bilingual | null = null;

function nameOf(id: string): string {
  const star = BY_ID.get(id);
  if (!star) return id;
  return isEnglish() ? star.nameEn : star.nameZh;
}

function stop(): void {
  if (timer !== null) {
    window.clearInterval(timer);
    timer = null;
  }
}

/** 按当前进度把星舰摆到航线上。切页回来时也要再摆一次。 */
export function place(): void {
  if (!map) return;

  const sample = map.place(progress);
  // 普通航段（含匀速巡航）用无光环的待机图；虫洞跃迁段才换有光环的启动图
  const leg = route?.segments[sample?.leg ?? -1];
  const state: ShipState = leg?.type === "wormhole" ? "active" : "idle";
  map.setShip(getActiveShip(), state);
}

/** 重新求一次航线并刷新星图。 */
function solve(reset: boolean): void {
  if (!ui) return;

  route = findRoute(STARS, fromId, toId, {
    radiusLy,
    wormholes: wormholeOn ? WORMHOLES : null,
  });

  if (reset) {
    stop();
    progress = 0;
    message = null;
  }

  const labeled = new Set<string>(["sun", fromId, toId]);
  for (const segment of route?.segments ?? []) {
    labeled.add(segment.from);
    labeled.add(segment.to);
  }

  map?.setScene(route?.segments ?? [], labeled);
  place();
}

/** 航段列表 + 跃迁距离（有虫洞段时另起一项「虫洞跨越」）。 */
function renderSegments(): void {
  if (!ui) return;

  const unit = getUnit();
  const rows: HTMLElement[] = [];

  for (const segment of route?.segments ?? []) {
    const row = document.createElement("div");
    row.className = segment.type === "wormhole" ? "seg warp" : "seg";

    const leg = document.createElement("span");
    const type = segment.type === "wormhole"
      ? (isEnglish() ? "wormhole" : "虫洞")
      : (isEnglish() ? "jump" : "跃迁");
    leg.textContent = `${nameOf(segment.from)} → ${nameOf(segment.to)}　${type}`;

    const distance = document.createElement("span");
    // 虫洞不吃距离：这里显示的是两端星的真实直线距离，总距离只统计真正飞过的跃迁段
    distance.textContent = segment.type === "wormhole"
      ? `${isEnglish() ? "spans" : "跨越"} ${formatDistance(segment.spanLy, unit)}`
      : formatDistance(segment.distanceLy, unit);

    row.append(leg, distance);
    rows.push(row);
  }

  if (rows.length === 0) {
    const empty = document.createElement("div");
    empty.className = "seg";
    empty.textContent = t(ROUTE_MESSAGES.noSegments);
    rows.push(empty);
  } else {
    // 跃迁距离：只累加真正飞过的段（虫洞段的 distanceLy 恒为 0）
    const jump = document.createElement("div");
    jump.className = "seg total";
    const jumpLabel = document.createElement("span");
    jumpLabel.textContent = t(ROUTE_MESSAGES.jumpDistance);
    const jumpValue = document.createElement("span");
    jumpValue.textContent = formatDistance(route?.totalDistanceLy ?? 0, unit);
    jump.append(jumpLabel, jumpValue);
    rows.push(jump);

    // 虫洞跨越：虫洞两端星之间的直线距离之和，单独一项，不和跃迁距离相加
    const hops = route?.segments ?? [];
    if (hops.some((segment) => segment.type === "wormhole")) {
      const span = hops.reduce(
        (sum, segment) => (segment.type === "wormhole" ? sum + segment.spanLy : sum),
        0,
      );
      const warp = document.createElement("div");
      warp.className = "seg total warp";
      const warpLabel = document.createElement("span");
      warpLabel.textContent = t(ROUTE_MESSAGES.warpSpan);
      const warpValue = document.createElement("span");
      warpValue.textContent = formatDistance(span, unit);
      warp.append(warpLabel, warpValue);
      rows.push(warp);
    }
  }

  ui.segments.replaceChildren(...rows);
}

/** 状态行：临时消息优先，否则给航线结论。 */
function renderInfo(): void {
  if (!ui) return;

  if (message) {
    ui.info.textContent = t(message);
    return;
  }

  if (fromId === toId) {
    ui.info.textContent = t(ROUTE_MESSAGES.sameStar);
    return;
  }

  if (!route) {
    ui.info.textContent = t(ROUTE_MESSAGES.unreachable);
    return;
  }

  const hops = route.segments.length;
  const total = formatDistance(route.totalDistanceLy, getUnit());
  ui.info.textContent = isEnglish()
    ? `${total} in ${hops} segment${hops === 1 ? "" : "s"}`
    : `共 ${hops} 段，${total}`;
}

/** 细分目的地列表：默认「恒星本身」，其余来自 systems.json。 */
function fillSubs(): void {
  if (!ui) return;

  const targets = targetsFor(toId);
  const options: HTMLOptionElement[] = [];

  const own = document.createElement("option");
  own.value = "";
  own.textContent = isEnglish() ? "The star itself" : "恒星本身";
  options.push(own);

  for (const target of targets) {
    const option = document.createElement("option");
    option.value = target.id;
    option.textContent = targetLabel(target, isEnglish());
    options.push(option);
  }

  if (!targets.some((target) => target.id === subId)) subId = "";
  ui.sub.replaceChildren(...options);
  ui.sub.value = subId;
}

function setPanelText(): void {
  if (!ui) return;

  const folded = ui.panel.classList.contains("folded");
  ui.panelToggle.textContent = folded
    ? (isEnglish() ? "Expand" : "展开")
    : (isEnglish() ? "Collapse" : "收起");
  ui.panelToggle.setAttribute("aria-expanded", String(!folded));
}

/** 所有随语言变化的节点：下拉框选项、按钮标签、航段、状态行。 */
function renderAll(): void {
  if (!ui) return;

  fillSelects();
  fillSubs();
  ui.warpLabel.textContent = t(wormholeOn ? ROUTE_MESSAGES.modeWarp : ROUTE_MESSAGES.modeJump);
  ui.radiusOut.textContent = formatDistance(radiusLy, getUnit());
  ui.go.textContent = isEnglish() ? "Start / pause" : "开始 / 暂停";
  ui.call.textContent = isEnglish() ? "Call a ship" : "叫船";
  setPanelText();

  solve(false);
  renderSegments();
  renderInfo();
}

function fillSelects(): void {
  if (!ui) return;

  const build = (select: HTMLSelectElement, selected: string): void => {
    select.replaceChildren(
      ...SORTED.map((star) => {
        const option = document.createElement("option");
        option.value = star.id;
        option.textContent = isEnglish() ? star.nameEn : star.nameZh;
        option.selected = star.id === selected;
        return option;
      }),
    );
  };

  build(ui.from, fromId);
  build(ui.to, toId);
}

function arrive(): void {
  const star = BY_ID.get(toId);
  const target = subId ? findTarget(subId) : null;

  if (target) {
    const fictionZh = target.fictional ? "，虚构" : "";
    const fictionEn = target.fictional ? ", fictional" : "";
    message = {
      zh: `已抵达${star?.nameZh ?? toId}（${target.nameZh}${fictionZh}）`,
      en: `Arrived at ${star?.nameEn ?? toId} (${target.nameEn}${fictionEn})`,
    };
  } else {
    message = {
      zh: `已抵达${star?.nameZh ?? toId}`,
      en: `Arrived at ${star?.nameEn ?? toId}`,
    };
  }

  renderInfo();
}

/** 换起点/终点或改参数后统一重算。 */
function restartRoute(): void {
  solve(true);
  renderSegments();
  renderInfo();
}

function chooseFrom(id: string): void {
  fromId = id;
  if (ui) ui.from.value = id;
  restartRoute();
}

function chooseTo(id: string): void {
  toId = id;
  subId = "";
  if (ui) {
    ui.to.value = id;
    fillSubs();
  }
  restartRoute();
}

/** 单位切换后要重刷的数字：半径读数、航段距离、状态行与打开的星卡。 */
export function refreshText(): void {
  if (!ui) return;

  ui.radiusOut.textContent = formatDistance(radiusLy, getUnit());
  renderSegments();
  renderInfo();
  map?.refresh();
}

/** 绑定路线页。语言变化后按钮与选项文字要重刷，所以整体挂一个回调。 */
export function initRoute(): void {
  const mapEl = document.querySelector<SVGSVGElement>("#map");
  const from = document.querySelector<HTMLSelectElement>("#from");
  const to = document.querySelector<HTMLSelectElement>("#to");
  const sub = document.querySelector<HTMLSelectElement>("#sub");
  const radius = document.querySelector<HTMLInputElement>("#radius");
  const radiusOut = document.querySelector<HTMLElement>("#radius-out");
  const warp = document.querySelector<HTMLInputElement>("#warp");
  const warpLabel = document.querySelector<HTMLElement>("#warp-label");
  const call = document.querySelector<HTMLButtonElement>("#call");
  const go = document.querySelector<HTMLButtonElement>("#go");
  const segments = document.querySelector<HTMLElement>("#segments");
  const info = document.querySelector<HTMLElement>("#info");
  const panel = document.querySelector<HTMLElement>("#route-panel");
  const panelToggle = document.querySelector<HTMLButtonElement>("#panel-toggle");

  if (
    !mapEl || !from || !to || !sub || !radius || !radiusOut || !warp || !warpLabel
    || !call || !go || !segments || !info || !panel || !panelToggle
  ) {
    return;
  }

  ui = { from, to, sub, radius, radiusOut, warp, warpLabel, call, go, map: mapEl, segments, info, panel, panelToggle };

  map = initStarMap(
    mapEl,
    STARS,
    (star) => (isEnglish() ? star.nameEn : star.nameZh),
    {
      getFrom: () => fromId,
      getTo: () => toId,
      setFrom: chooseFrom,
      setTo: chooseTo,
    },
    getActiveShip(),
  );

  from.addEventListener("change", () => chooseFrom(from.value));
  to.addEventListener("change", () => chooseTo(to.value));

  sub.addEventListener("change", () => {
    subId = sub.value;
    renderInfo();
  });

  radius.addEventListener("input", () => {
    radiusLy = Number(radius.value);
    restartRoute();
    if (ui) ui.radiusOut.textContent = formatDistance(radiusLy, getUnit());
  });

  warp.addEventListener("change", () => {
    wormholeOn = warp.checked;
    if (ui) ui.warpLabel.textContent = t(wormholeOn ? ROUTE_MESSAGES.modeWarp : ROUTE_MESSAGES.modeJump);
    restartRoute();
  });

  // 叫船：只给一句模拟反馈
  call.addEventListener("click", () => {
    message = ROUTE_MESSAGES.shipAssigned;
    renderInfo();
  });

  // 开始 / 暂停
  go.addEventListener("click", () => {
    if (timer !== null) {
      stop();
      return;
    }

    if (!route || route.segments.length === 0) return;
    if (progress >= 1) progress = 0;
    message = null;
    renderInfo();

    timer = window.setInterval(() => {
      progress = Math.min(1, progress + 0.01);
      place();

      if (progress === 1) {
        stop();
        arrive();
      }
    }, 50);
  });

  panelToggle.addEventListener("click", () => {
    panel.classList.toggle("folded");
    setPanelText();
  });

  renderAll();
  onLangChange(renderAll);

  // 换了移动星舰：星图上的图标立刻跟着换，位置与朝向不动
  onShipChange(() => {
    if (!map) return;
    place();
  });
}
