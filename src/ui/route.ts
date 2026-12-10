/* 路线页：起终点、单段航程半径、虫洞开关 → core/planner 出多套方案，
   交给全屏星图画线，并列出方案卡、航段与状态。这里只管交互与文案。 */

import { distanceLy } from "../core/coords.ts";
import { planRoutes, type PlanKind, type RoutePlan } from "../core/planner.ts";
import type { SegmentType } from "../core/router.ts";
import { formatDistance } from "../core/units.ts";
import { WORMHOLES, STARS } from "../data/catalog.ts";
import { ROUTE_MESSAGES, type Bilingual } from "../data/sample.ts";
import type { ShipState } from "../data/ships.ts";
import { findTarget, SYSTEMS, targetsFor, targetLabel } from "../data/systems.ts";
import { isEnglish, onLangChange, t } from "./lang.ts";
import { getUnit } from "./settings.ts";
import { getActiveShip, onShipChange } from "./ships.ts";
import { initStarMap, type StarMapHandle } from "./starmap.ts";

const BY_ID = new Map(STARS.map((star) => [star.id, star]));
/** 下拉框按距离排序，太阳在最前 */
const SORTED = [...STARS].sort((a, b) => a.distanceLy - b.distanceLy);

/** 有行星的恒星用于「观光」，有补给/中转站的恒星用于「经补给站」。 */
const PLANET_STARS = new Set<string>(
  SYSTEMS.filter((target) => target.kind === "planet" || target.kind === "moon")
    .map((target) => target.starId),
);
const SUPPLY_STARS = new Set<string>(
  SYSTEMS.filter((target) => target.kind === "station" || target.kind === "supply")
    .map((target) => target.starId),
);

const PLAN_LABELS: Record<PlanKind, Bilingual> = {
  recommended: { zh: "推荐", en: "Recommended" },
  "cruise-shortest": { zh: "纯巡航最短", en: "Shortest cruise-only" },
  wormhole: { zh: "虫洞优先", en: "Wormhole first" },
  fewest: { zh: "航段最少", en: "Fewest legs" },
  fold: { zh: "折跃优先", en: "Fold first" },
  supply: { zh: "经补给站", en: "Via a depot" },
  sightseeing: { zh: "观光", en: "Sightseeing" },
  alternative: { zh: "备选", en: "Alternative" },
};

const TYPE_LABELS: Record<SegmentType, Bilingual> = {
  cruise: { zh: "巡航", en: "cruise" },
  fold: { zh: "折跃", en: "fold" },
  wormhole: { zh: "虫洞", en: "wormhole" },
};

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
  stop: HTMLButtonElement;
  map: SVGSVGElement;
  legend: HTMLElement;
  plans: HTMLElement;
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
let plans: RoutePlan[] = [];
let selected = 0;
let expanded = false;
let map: StarMapHandle | null = null;
let progress = 0;
let timer: number | null = null;
let message: Bilingual | null = null;

function nameOf(id: string): string {
  const star = BY_ID.get(id);
  if (!star) return id;
  return isEnglish() ? star.nameEn : star.nameZh;
}

function stopTimer(): void {
  if (timer !== null) {
    window.clearInterval(timer);
    timer = null;
  }
}

/** 导航进行或暂停中不允许换方案 */
function locked(): boolean {
  return timer !== null || (progress > 0 && progress < 1);
}

function current(): RoutePlan | null {
  return plans[selected] ?? null;
}

/** 按当前进度把星舰摆到航线上。切页回来时也要再摆一次。 */
export function place(): void {
  if (!map) return;

  const sample = map.place(progress);
  // 巡航用无光环的待机图；折跃与虫洞段换有光环的启动图
  const leg = current()?.segments[sample?.leg ?? -1];
  const state: ShipState = leg && leg.type !== "cruise" ? "active" : "idle";
  map.setShip(getActiveShip(), state);
}

function labeledStars(): Set<string> {
  const labeled = new Set<string>(["sun", fromId, toId]);
  for (const segment of current()?.segments ?? []) {
    labeled.add(segment.from);
    labeled.add(segment.to);
  }
  return labeled;
}

/** 把当前方案交给星图（含三维直线距离） */
function applyMap(): void {
  if (!map) return;
  const from = BY_ID.get(fromId);
  const to = BY_ID.get(toId);
  const direct = from && to ? distanceLy(from, to) : 0;
  map.setPlans(plans.map((plan) => plan.segments), selected, direct, labeledStars());
  place();
}

/** 重新规划；reset 为真时回到起点并清掉临时消息。 */
function solve(reset: boolean): void {
  if (!ui) return;

  // 起终点相同：没有“航线”可规划，清空方案并回到起点，不弹“无可用方案”。
  if (fromId === toId) {
    stopTimer();
    progress = 0;
    plans = [];
    selected = 0;
    message = null;
    setGoLabel();
    applyMap();
    return;
  }

  plans = planRoutes(STARS, fromId, toId, {
    radiusLy,
    wormholes: wormholeOn ? WORMHOLES : null,
    planetStars: PLANET_STARS,
    supplyStars: SUPPLY_STARS,
  });
  if (selected >= plans.length) selected = 0;

  if (reset) {
    stopTimer();
    progress = 0;
    message = null;
  }

  applyMap();
}

function distanceSummary(kind: SegmentType, plan: RoutePlan): string {
  if (kind === "cruise") return formatDistance(plan.cruiseDistanceLy, getUnit());
  return formatDistance(plan.foldDistanceLy, getUnit());
}

/** 方案卡：类型、巡航/折跃距离与次数、虫洞次数、途经恒星。 */
function renderPlans(): void {
  if (!ui) return;

  const shown = expanded ? plans : plans.slice(0, 5);
  const cards: HTMLElement[] = [];

  if (plans.length === 0 && fromId !== toId) {
    const empty = document.createElement("div");
    empty.className = "plan-empty";
    empty.textContent = t(ROUTE_MESSAGES.noPlans);
    cards.push(empty);
  }

  for (const [index, plan] of shown.entries()) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = index === selected ? "plan-card on" : "plan-card";
    card.disabled = locked();
    card.setAttribute("aria-pressed", String(index === selected));

    const head = document.createElement("span");
    head.className = "plan-head";
    const name = document.createElement("span");
    name.className = "plan-name";
    name.textContent = t(PLAN_LABELS[plan.kind]);
    head.append(name);

    const stats = document.createElement("span");
    stats.className = "plan-stats";
    stats.textContent = isEnglish()
      ? `cruise ${distanceSummary("cruise", plan)} · fold ${distanceSummary("fold", plan)} (${plan.foldCount}) · wormholes ${plan.wormholeCount}`
      : `巡航 ${distanceSummary("cruise", plan)} · 折跃 ${distanceSummary("fold", plan)}（${plan.foldCount} 次）· 虫洞 ${plan.wormholeCount} 次`;

    card.append(head, stats);

    if (plan.via.length > 0) {
      const via = document.createElement("span");
      via.className = "plan-via";
      const names = plan.via.map(nameOf);
      const shownVia = names.length > 4 ? `${names.slice(0, 4).join(" · ")} …` : names.join(" · ");
      via.textContent = `${isEnglish() ? "via" : "途经"} ${shownVia}`;
      card.append(via);
    }

    card.addEventListener("click", () => choosePlan(index));
    cards.push(card);
  }

  if (plans.length > 5) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "pick plan-more";
    more.textContent = expanded
      ? (isEnglish() ? "Show fewer" : "收起方案")
      : (isEnglish() ? `Show all ${plans.length}` : `展开全部 ${plans.length} 条`);
    more.addEventListener("click", () => {
      expanded = !expanded;
      renderPlans();
    });
    cards.push(more);
  }

  ui.plans.replaceChildren(...cards);
}

/** 航段列表（按选中方案）。 */
function renderSegments(): void {
  if (!ui) return;

  const unit = getUnit();
  const plan = current();
  const rows: HTMLElement[] = [];

  for (const segment of plan?.segments ?? []) {
    const row = document.createElement("div");
    row.className = `seg ${segment.type}`;

    const leg = document.createElement("span");
    leg.textContent = `${nameOf(segment.from)} → ${nameOf(segment.to)}　${t(TYPE_LABELS[segment.type])}`;

    const distance = document.createElement("span");
    // 虫洞不吃距离：显示两端星的真实直线距离，总距离只统计真正飞过的巡航 + 折跃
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
    const travel = document.createElement("div");
    travel.className = "seg total";
    const travelLabel = document.createElement("span");
    travelLabel.textContent = t(ROUTE_MESSAGES.travelDistance);
    const travelValue = document.createElement("span");
    travelValue.textContent = formatDistance(plan?.totalDistanceLy ?? 0, unit);
    travel.append(travelLabel, travelValue);
    rows.push(travel);

    if ((plan?.foldCount ?? 0) > 0) {
      const fold = document.createElement("div");
      fold.className = "seg total fold";
      const foldLabel = document.createElement("span");
      foldLabel.textContent = t(ROUTE_MESSAGES.foldDistance);
      const foldValue = document.createElement("span");
      foldValue.textContent = `${formatDistance(plan?.foldDistanceLy ?? 0, unit)} · ${plan?.foldCount ?? 0}`;
      fold.append(foldLabel, foldValue);
      rows.push(fold);
    }

    const wormholes = plan?.segments.filter((segment) => segment.type === "wormhole") ?? [];
    if (wormholes.length > 0) {
      const span = wormholes.reduce((sum, segment) => sum + segment.spanLy, 0);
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

/** 状态行：临时消息优先，否则给方案条数与选中方案结论。 */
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

  const plan = current();
  if (!plan || plan.segments.length === 0) {
    ui.info.textContent = `${t(ROUTE_MESSAGES.unreachable)} · ${isEnglish() ? "try a larger single-leg range" : "试试调大单段航程半径"}`;
    return;
  }

  const hops = plan.segments.length;
  const total = formatDistance(plan.totalDistanceLy, getUnit());
  const base = isEnglish()
    ? `${plans.length} plan${plans.length === 1 ? "" : "s"} · ${total} in ${hops} segment${hops === 1 ? "" : "s"}`
    : `${plans.length} 条方案 · 共 ${hops} 段，${total}`;
  ui.info.textContent = plans.length < 3
    ? `${base} · ${isEnglish() ? "raise the single-leg range for more" : "调大单段航程半径可解锁更多"}`
    : base;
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

/** 开始/暂停/继续：三种状态共用一个按钮，文字短一点，窄面板里不折行。 */
function setGoLabel(): void {
  if (!ui) return;
  const text = timer !== null
    ? (isEnglish() ? "Pause" : "暂停")
    : (progress > 0 && progress < 1
      ? (isEnglish() ? "Resume" : "继续")
      : (isEnglish() ? "Start" : "开始"));
  ui.go.textContent = text;
}

function setPanelText(): void {
  if (!ui) return;

  const folded = ui.panel.classList.contains("folded");
  ui.panelToggle.textContent = folded
    ? (isEnglish() ? "Expand" : "展开")
    : (isEnglish() ? "Collapse" : "收起");
  ui.panelToggle.setAttribute("aria-expanded", String(!folded));
}

/** 地图图例：巡航实线、折跃虚线、虫洞弧线、三维直线。 */
function renderLegend(): void {
  if (!ui) return;

  const items: { cls: string; zh: string; en: string }[] = [
    { cls: "cruise", zh: "巡航", en: "Cruise" },
    { cls: "fold", zh: "折跃", en: "Fold" },
    { cls: "worm", zh: "虫洞（虚构）", en: "Wormhole (fiction)" },
    { cls: "direct", zh: "三维直线", en: "3D direct" },
  ];

  const nodes = items.map((item) => {
    const span = document.createElement("span");
    span.className = "legend-item";
    const dash = document.createElement("i");
    dash.className = `legend-line ${item.cls}`;
    const text = document.createElement("span");
    text.textContent = isEnglish() ? item.en : item.zh;
    span.append(dash, text);
    return span;
  });

  ui.legend.replaceChildren(...nodes);
}

/** 所有随语言变化的节点：下拉框选项、按钮标签、方案卡、航段、状态行。 */
function renderAll(): void {
  if (!ui) return;

  fillSelects();
  fillSubs();
  ui.warpLabel.textContent = isEnglish() ? "Wormholes (fiction)" : "虫洞（虚构）";
  ui.radiusOut.textContent = formatDistance(radiusLy, getUnit());
  setGoLabel();
  ui.call.textContent = isEnglish() ? "Call a ship" : "叫船";
  ui.stop.textContent = isEnglish() ? "Stop" : "停止";
  setPanelText();

  solve(false);
  renderPlans();
  renderSegments();
  renderInfo();
  renderLegend();
}

function fillSelects(): void {
  if (!ui) return;

  const build = (select: HTMLSelectElement, selectedId: string): void => {
    select.replaceChildren(
      ...SORTED.map((star) => {
        const option = document.createElement("option");
        option.value = star.id;
        option.textContent = isEnglish() ? star.nameEn : star.nameZh;
        option.selected = star.id === selectedId;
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
  renderPlans();
  renderSegments();
  renderInfo();
  renderLegend();
  // solve(true) 会停表并清零进度，按钮文案要跟着回到“开始”。
  setGoLabel();
}

function choosePlan(index: number): void {
  if (!ui) return;

  if (locked()) {
    message = ROUTE_MESSAGES.stopFirst;
    renderInfo();
    return;
  }

  if (index === selected) return;
  selected = index;
  message = null;
  // 已到站时切换方案：先回到起点，避免飞船直接出现在新方案终点。
  if (progress >= 1) progress = 0;
  applyMap();
  renderPlans();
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

/** 单位切换后要重刷的数字：半径读数、方案卡、航段、状态行与打开的星卡。 */
export function refreshText(): void {
  if (!ui) return;

  ui.radiusOut.textContent = formatDistance(radiusLy, getUnit());
  renderPlans();
  renderSegments();
  renderInfo();
  map?.refresh();
}

/** 绑定路线页。语言变化后整体重刷。 */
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
  const stop = document.querySelector<HTMLButtonElement>("#stop");
  const legend = document.querySelector<HTMLElement>("#map-legend");
  const plansEl = document.querySelector<HTMLElement>("#plans");
  const segments = document.querySelector<HTMLElement>("#segments");
  const info = document.querySelector<HTMLElement>("#info");
  const panel = document.querySelector<HTMLElement>("#route-panel");
  const panelToggle = document.querySelector<HTMLButtonElement>("#panel-toggle");

  if (
    !mapEl || !from || !to || !sub || !radius || !radiusOut || !warp || !warpLabel
    || !call || !go || !stop || !legend || !plansEl || !segments || !info
    || !panel || !panelToggle
  ) {
    return;
  }

  ui = {
    from, to, sub, radius, radiusOut, warp, warpLabel, call, go, stop,
    map: mapEl, legend, plans: plansEl, segments, info, panel, panelToggle,
  };

  map = initStarMap(
    mapEl,
    STARS,
    (star) => (isEnglish() ? star.nameEn : star.nameZh),
    {
      getFrom: () => fromId,
      getTo: () => toId,
      setFrom: chooseFrom,
      setTo: chooseTo,
      selectPlan: choosePlan,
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
    restartRoute();
  });

  call.addEventListener("click", () => {
    message = ROUTE_MESSAGES.shipAssigned;
    renderInfo();
  });

  // 开始 / 暂停 / 继续
  go.addEventListener("click", () => {
    if (timer !== null) {
      stopTimer();
      setGoLabel();
      renderPlans();
      return;
    }

    const plan = current();
    if (!plan || plan.segments.length === 0) return;
    if (progress >= 1) progress = 0;
    message = null;
    renderInfo();

    timer = window.setInterval(() => {
      progress = Math.min(1, progress + 0.01);
      place();

      if (progress === 1) {
        stopTimer();
        arrive();
        renderPlans();
        setGoLabel();
      }
    }, 50);

    // 先置 timer 再重画卡片，锁定换方案
    setGoLabel();
    renderPlans();
  });

  // 停止：清进度、解锁方案
  stop.addEventListener("click", () => {
    stopTimer();
    progress = 0;
    message = null;
    place();
    setGoLabel();
    renderPlans();
    renderInfo();
  });

  panelToggle.addEventListener("click", () => {
    panel.classList.toggle("folded");
    setPanelText();
  });

  renderAll();
  onLangChange(renderAll);

  onShipChange(() => {
    if (!map) return;
    place();
  });
}
