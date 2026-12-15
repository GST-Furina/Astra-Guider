/* 路线页：起终点、单段航程半径、虫洞开关 → core/planner 出多套方案，
   交给全屏星图画线，并列出方案卡、航段与状态。这里只管交互与文案。 */

import { distanceLy, projectTopDown } from "../core/coords.ts";
import { planRoutes, type PlanKind, type RoutePlan } from "../core/planner.ts";
import type { SegmentType } from "../core/router.ts";
import { formatDistance, formatSystemDistance } from "../core/units.ts";
import {
  advance,
  buildFlight,
  buildSystemFlight,
  frameOf,
  initialState,
  skipToEnd,
  hudSpeedC,
  type Flight,
  type FlightFrame,
  type FlightState,
} from "../core/flight.ts";
import { easeAngleDeg } from "../core/track.ts";
import { buildHeadingLegs, headingForLeg, type HeadingLeg } from "../core/heading.ts";
import { layoutSystem } from "../core/system.ts";
import { shipFxOf } from "../core/shipfx.ts";
import { WORMHOLES, STARS } from "../data/catalog.ts";
import { canUseWormhole, defaultRouteWormholes } from "../core/access.ts";
import { loadAccount } from "../core/account.ts";
import { ROUTE_MESSAGES, type Bilingual } from "../data/sample.ts";
import {
  findTarget,
  SYSTEMS,
  targetsFor,
  targetLabel,
  type SystemTarget,
} from "../data/systems.ts";
import { isEnglish, onLangChange, t } from "./lang.ts";
import {
  arriveVoyage,
  cancelVoyage,
  loadBook,
  replanVoyageOrder,
  requestPickup,
  saveBook,
  startVoyage,
  type OrderBook,
  type VoyageRoute,
} from "../core/orders.ts";
import { getUnit } from "./settings.ts";
import { getActiveShip, onShipChange } from "./ships.ts";
import { moveSky } from "./sky.ts";
import {
  initStarMap,
  initSystemMap,
  type StarMapHandle,
  type SystemMapHandle,
  type WormholeLink,
} from "./starmap.ts";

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

export const PLAN_LABELS: Record<PlanKind, Bilingual> = {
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

/** HUD 航段字段里注明这类航段的性质：折跃是舰载能力，虫洞是虚构结构。 */
const LEG_TYPE_LABELS: Record<"fold" | "wormhole", Bilingual> = {
  fold: { zh: "折跃（舰载）", en: "fold (ship)" },
  wormhole: { zh: "虫洞（虚构）", en: "wormhole (fiction)" },
};

/** 系内只有一段巡航，阶段名单独给，不混进星际段的阶段表。 */
const SYSTEM_PHASE: Bilingual = { zh: "恒星系内", en: "In-system" };
/** 抵达帧的阶段名：飞行结束后残留的最后一帧（终点是系内目标时它还在 HUD 上挂一瞬） */
const ARRIVED_PHASE: Bilingual = { zh: "抵达", en: "Arrived" };
/** 星际段抵达恒星后淡入系内视图的时长；reduced-motion 下直接切 */
const SYSTEM_SWITCH_MS = 900;
/** 只用来算面板文案里的 AU 数：没有 orbitAu 的条目按这个名义视口估算 */
const NOMINAL_VIEW = { width: 900, height: 620 };

const PHASE_LABELS: Record<FlightFrame["phase"], Bilingual> = {
  cruise: { zh: "巡航", en: "Cruise" },
  "fold-decel": { zh: "减速待命", en: "Decelerating" },
  "fold-charge": { zh: "折跃蓄能", en: "Charging fold" },
  "fold-vanish": { zh: "折跃中", en: "Folding" },
  "fold-appear": { zh: "折跃中", en: "Folding" },
  "fold-settle": { zh: "折跃完成", en: "Fold done" },
  "worm-approach": { zh: "等待放行", en: "Awaiting clearance" },
  "worm-entry": { zh: "穿越虫洞", en: "In wormhole" },
  "worm-switch": { zh: "穿越虫洞", en: "In wormhole" },
  "worm-exit": { zh: "离开虫洞", en: "Leaving wormhole" },
  "worm-settle": { zh: "离开虫洞", en: "Leaving wormhole" },
};

interface Elements {
  from: HTMLSelectElement;
  to: HTMLSelectElement;
  sub: HTMLSelectElement;
  radius: HTMLInputElement;
  radiusOut: HTMLElement;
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
  hud: HTMLElement;
  hudTitle: HTMLElement;
  hudToggle: HTMLButtonElement;
  hudPhase: HTMLElement;
  hudSpeed: HTMLElement;
  hudRemain: HTMLElement;
  hudLeg: HTMLElement;
  hudSkip: HTMLButtonElement;
  hudFollow: HTMLInputElement;
  hudFollowLabel: HTMLElement;
  hudScales: HTMLButtonElement[];
  systemMap: SVGSVGElement;
  systemBack: HTMLButtonElement;
}

let ui: Elements | null = null;
let fromId = "sun";
let toId = "sirius";
/** 选定终点后的细分目的地（systems.json 的 id）；空串 = 恒星本身 */
let subId = "";
let radiusLy = 9;
let plans: RoutePlan[] = [];
let selected = 0;
let expanded = false;
let map: StarMapHandle | null = null;
let progress = 0;
let flight: Flight | null = null;
let fstate: FlightState | null = null;
let raf: number | null = null;
let lastTs = 0;
let timeScale = 1;
let follow = true;
let message: Bilingual | null = null;
/** 当前舰头角度与它所属航段；换段时用 easeAngleDeg 在约 0.4s 内转过去。 */
let shipHeading = 0;
let headingLeg = -1;
/** 本次飞行的峰值速度，用来把尾焰强度归一化到 0–1。 */
let peakSpeed = 0;

// —— 航程订单（第八步D）：只在出发/到站/停止/叫船四个节点上记账，飞行逻辑一律不动 ——

/** 当前选择的方案种类；没有方案时按推荐记。 */
function selectedKind(): PlanKind {
  return plans[selected]?.kind ?? "recommended";
}

/** 把当前起终点与方案折成下单需要的那几个字段。 */
function currentVoyageRoute(): VoyageRoute {
  const route: VoyageRoute = { fromId, toId, planKind: selectedKind() };
  if (subId !== "") route.subId = subId;
  return route;
}

/** 存盘并通知首页的订单浮层刷新（浮层自己监听 astra:orders）。 */
function commitBook(book: OrderBook): void {
  saveBook(book);
  document.dispatchEvent(new CustomEvent("astra:orders"));
}
let running = false;

/** 星际段还是系内段。两边共用 flight/fstate，只换驱动与画法。 */
let mode: "star" | "system" = "star";
let sysView: SystemMapHandle | null = null;
/** 系内段在整趟航程里算最后一段：HUD 显示 n/n */
let sysLegs = 1;
/** 星际段抵达后淡入系内视图的定时器 */
let sysTimer: number | null = null;
/** 系内航段的目标距离（AU），由布局算出，飞行与 HUD 都用它 */
let sysAu = 0;

function nameOf(id: string): string {
  const star = BY_ID.get(id);
  if (!star) return id;
  return isEnglish() ? star.nameEn : star.nameZh;
}

function systemTarget(): SystemTarget | null {
  if (!subId) return null;
  const target = findTarget(subId);
  if (!target || target.starId !== toId) return null;
  return target;
}

/** 起终点同一颗恒星、又选了系内目标：只飞系内，不算不需要航线。 */
function sameStarSystem(): boolean {
  return fromId === toId && systemTarget() !== null;
}

/** 系内距离（AU）：有 orbitAu 用真值，没有就按名义视口估算。 */
function systemDistanceAu(): number {
  const target = systemTarget();
  if (!target) return 0;
  const au = target.orbitAu;
  if (typeof au === "number" && Number.isFinite(au) && au > 0) return au;
  const layout = layoutSystem(toId, targetsFor(toId), NOMINAL_VIEW, { selectedId: target.id });
  return layout.bodies.find((body) => body.id === target.id)?.au ?? 0;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function stopLoop(): void {
  running = false;
  if (raf !== null) {
    window.cancelAnimationFrame(raf);
    raf = null;
  }
}

function clearSystemTimer(): void {
  if (sysTimer !== null) {
    window.clearTimeout(sysTimer);
    sysTimer = null;
  }
}

/** 摆好系内视图：算布局、出图，星舰停在出发点。返回目标距离（AU）。 */
function prepareSystemView(fade: boolean): number {
  const target = systemTarget();
  if (!target || !sysView) return 0;

  mode = "system";
  const fromStar = BY_ID.get(fromId);
  const toStar = BY_ID.get(toId);
  const computed = sysView.setup(toId, {
    bodies: targetsFor(toId),
    targetId: target.id,
    starName: nameOf(toId),
    from: fromStar ? projectTopDown(fromStar) : undefined,
    to: toStar ? projectTopDown(toStar) : undefined,
    sameStar: fromId === toId,
    ship: getActiveShip(),
  });
  sysView.show(fade);
  // 视图隐藏时量不到尺寸，setup 只存参数；show 里才真正排版
  sysAu = computed > 0 ? computed : sysView.distanceAu();
  if (!(sysAu > 0)) sysAu = systemDistanceAu();
  ui?.hud.classList.add("system");

  // 正在飞就不要把星舰拽回出发点（换语言会重走这里）
  const now = frameNow();
  const rest = now ?? frameOf(initialState(buildSystemFlight(sysAu > 0 ? sysAu : 0.001, 1)));
  sysView.frame(rest, 0);
  return sysAu;
}

/** 真正开飞系内段：一段巡航，时长 6–20 秒。 */
function beginSystemFlight(): void {
  if (!sysView || mode !== "system") return;

  clearSystemTimer();
  message = null;
  renderInfo();

  const au = sysAu > 0 ? sysAu : systemDistanceAu();
  flight = buildSystemFlight(au > 0 ? au : 0.001, Date.now());
  fstate = initialState(flight);
  progress = 0;
  peakSpeed = 0;
  timeScale = 1;
  setTimeScale(1);

  const frame = frameOf(fstate);
  sysView.frame(frame, 0);
  showHud(frame);
  startLoop();
  setGoLabel();
  renderPlans();
}

/** 星际段抵达恒星后接系内段：先淡入视图，再起飞（reduced-motion 直接飞）。 */
function startSystemTransition(): void {
  stopLoop();
  map?.setShipFx({ tail: 0, tailColor: "normal", shield: null });
  const frame = frameNow();
  if (frame) renderHud(frame, true);

  sysLegs = (current()?.segments.length ?? 1) + 1;
  const reduced = prefersReducedMotion();
  prepareSystemView(!reduced);

  // 过渡一开始就换成系内帧，和淡入的视图同时出现；
  // 否则这 900ms 里 HUD 还挂着星际帧，主按钮还显示「开始」
  showHud(frameOf(initialState(buildSystemFlight(sysAu > 0 ? sysAu : 0.001, 1))));

  if (reduced) {
    beginSystemFlight();
    return;
  }

  clearSystemTimer();
  sysTimer = window.setTimeout(() => {
    sysTimer = null;
    beginSystemFlight();
  }, SYSTEM_SWITCH_MS);
  setGoLabel();
}

function flightActive(): boolean {
  return flight !== null && fstate !== null && !fstate.arrived;
}

/** 导航进行或暂停中不允许换方案 */
function locked(): boolean {
  return flightActive();
}

function current(): RoutePlan | null {
  return plans[selected] ?? null;
}

function frameNow(): FlightFrame | null {
  return flight && fstate ? frameOf(fstate) : null;
}

/** 未出发时用同一条方案生成首帧，让星舰停在起点做预览。 */
function previewFrame(): FlightFrame | null {
  if (mode === "system") {
    const au = sysAu > 0 ? sysAu : systemDistanceAu();
    if (!(au > 0)) return null;
    return frameOf(initialState(buildSystemFlight(au, 1)));
  }

  const plan = current();
  if (!plan || plan.segments.length === 0) return null;
  return frameOf(initialState(buildFlight(plan.segments, 1)));
}

/** 本帧应该朝向的角度。永不返回 null：折跃/虫洞转场中保持进入前的朝向，
    首段（含出发前的预览帧）直接用首段自身朝向 —— 否则舰头会停在默认 0°。 */
function headingTarget(frame: FlightFrame): number {
  const plan = current();
  if (!plan) return shipHeading;
  return headingForLeg(headingLegsOf(plan), frame.legIndex, frame.atTo, shipHeading);
}

/** 方案 → 已投影的航段朝向表。方案没变就复用，避免每帧重算。
    星表里找不到的星保留占位项：跳过一个就会让后面的航段整体前移，
    frame.legIndex 指到别的航段上，朝向直接取错。 */
let headingLegsCache: { plan: RoutePlan; legs: HeadingLeg[] } | null = null;

function headingLegsOf(plan: RoutePlan): HeadingLeg[] {
  if (headingLegsCache && headingLegsCache.plan === plan) return headingLegsCache.legs;
  // projectTopDown 给的是世界坐标（y 向上），headingWorldDeg 按北 0°/东 90° 算
  const legs = buildHeadingLegs(plan.segments, (id) => {
    const star = BY_ID.get(id);
    return star ? projectTopDown(star) : null;
  });
  headingLegsCache = { plan, legs };
  return legs;
}

/** 首次摆船/切页回来时直接对齐，不播转弯动画。 */
function snapHeading(frame: FlightFrame): void {
  shipHeading = headingTarget(frame);
  headingLeg = frame.legIndex;
}

/** 尾焰强度：起飞淡入由 CSS 负责，这里是每帧目标值。 */
function tailOf(frame: FlightFrame): number {
  if (!running || !flightActive()) return 0;
  return shipFxOf(frame, peakSpeed, true).tail;
}

/** 舰载特效：尾焰强度/配色与护盾都来自 core 的纯函数，UI 只负责画。 */
function updateShipFx(frame: FlightFrame): void {
  map?.setShipFx(shipFxOf(frame, peakSpeed, running && flightActive()));
}

function headingOf(frame: FlightFrame, dtSec = 0): number {
  const target = headingTarget(frame);
  if (headingLeg !== frame.legIndex) headingLeg = frame.legIndex;
  if (dtSec > 0) {
    // 约 0.4 秒转完；easeAngleDeg 走最短弧
    shipHeading = easeAngleDeg(shipHeading, target, Math.min(1, dtSec / 0.4));
  } else {
    shipHeading = target;
  }
  return shipHeading;
}

function hideHud(): void {
  if (ui) ui.hud.hidden = true;
}

let hudLastAt = 0;
let hudLastKey = "";

function renderHud(frame: FlightFrame, force = false): void {
  if (!ui || !flight) return;
  const key = `${mode}:${frame.phase}:${frame.legIndex}:${frame.arrived}`;
  const now = performance.now();
  // 文本最多 10Hz 刷新；阶段/航段变化或按钮状态变化时立即刷新
  if (!force && key === hudLastKey && now - hudLastAt < 100) return;
  hudLastAt = now;
  hudLastKey = key;

  if (mode === "system") {
    // 系内速度是 AU/秒，只能标“演示”：它不是光速的物理换算
    ui.hudPhase.textContent = t(frame.arrived ? ARRIVED_PHASE : SYSTEM_PHASE);
    ui.hudSpeed.textContent = isEnglish()
      ? `${frame.speedLyPerSec.toFixed(2)} AU/s (mock)`
      : `${frame.speedLyPerSec.toFixed(2)} AU/s（演示）`;
    ui.hudRemain.textContent = formatSystemDistance(frame.remainingLy, getUnit());
    ui.hudLeg.textContent = `${sysLegs}/${sysLegs}`;
    return;
  }

  // 抵达帧不再沿用最后一段的阶段名（纯虫洞路线会停在「离开虫洞」），速度固定 0.00 c
  ui.hudPhase.textContent = t(frame.arrived ? ARRIVED_PHASE : PHASE_LABELS[frame.phase]);
  // 低于 1c 时多留一位小数，否则等待放行的显示下限 0.02c 会被四舍五入成 0.0c
  const speedC = hudSpeedC(frame);
  ui.hudSpeed.textContent = `${speedC < 1 ? speedC.toFixed(2) : speedC.toFixed(1)} c`;
  ui.hudRemain.textContent = formatDistance(frame.remainingLy, getUnit());
  const legType = frame.type === "fold" ? "fold" : frame.type === "wormhole" ? "wormhole" : null;
  const legNote = legType ? ` · ${t(LEG_TYPE_LABELS[legType])}` : "";
  ui.hudLeg.textContent = `${frame.legIndex + 1}/${flight.legs.length}${legNote}`;
}

function showHud(frame: FlightFrame): void {
  if (!ui) return;
  ui.hud.hidden = false;
  renderHud(frame, true);
}

/** 窄屏且很矮（横屏手机）时默认收起，避免压住底部路线面板。 */
function setHudCollapsed(collapsed: boolean): void {
  if (!ui) return;
  ui.hud.classList.toggle("collapsed", collapsed);
  ui.hudToggle.textContent = collapsed
    ? (isEnglish() ? "Expand" : "展开")
    : (isEnglish() ? "Collapse" : "收起");
  ui.hudToggle.setAttribute("aria-expanded", String(!collapsed));
}

function stopFlight(): void {
  // 只有确实停下了一趟（在飞、暂停中、已设过帧）才记 cancelled；
  // 初始化与换语言也会走到这里，那不该动用户等待中的订单。
  const wasRunning = flightActive() || fstate !== null || progress > 0 || sysTimer !== null;
  if (wasRunning) commitBook(cancelVoyage(loadBook(), Date.now()));
  stopLoop();
  clearSystemTimer();
  flight = null;
  fstate = null;
  progress = 0;
  peakSpeed = 0;
  hideHud();
  map?.clearFlight();
  map?.setShipFx({ tail: 0, tailColor: "normal", shield: null });
  if (mode === "system") {
    sysView?.clear();
    sysView?.hide();
    ui?.hud.classList.remove("system");
    mode = "star";
  }
  setGoLabel();
}

/** 设置页改变星舰大小时调用；不打断飞行，只换贴图几何。 */
export function setShipPx(px: number): void {
  map?.setShipSize(px);
}

/** 按当前飞行帧（未出发则首帧）摆船；切页回来、换船、换语言都会调用。 */
export function place(): void {
  const frame = frameNow() ?? previewFrame();

  if (mode === "system") {
    if (frame) sysView?.frame(frame, 0);
    return;
  }

  if (!map) return;

  map.clearFlight();
  if (!frame) return;

  map.setShip(getActiveShip(), frame.type === "cruise" ? "idle" : "active");
  snapHeading(frame);
  map.placeFlight(frame, headingOf(frame));
  updateShipFx(frame);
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

  // 起终点相同：没有“航线”可规划。选了系内目标就只飞系内（从恒星中心出发）。
  if (fromId === toId) {
    const inSystem = systemTarget() !== null;
    // 换语言也会走到这里：正在飞就别停表，只重刷面板
    if (reset || !flightActive()) {
      stopFlight();
      progress = 0;
      plans = [];
      selected = 0;
      message = null;
    }
    if (inSystem) {
      sysLegs = 1;
      prepareSystemView(false);
    }
    setGoLabel();
    applyMap();
    return;
  }

  const account = loadAccount();
  const usable = defaultRouteWormholes(WORMHOLES, account);
  const excluded = WORMHOLES.filter(
    (hole) => hole.kind !== "natural" && !canUseWormhole(hole.kind, account).ok,
  );
  plans = planRoutes(STARS, fromId, toId, {
    radiusLy,
    wormholes: usable,
    excludedWormholes: excluded,
    planetStars: PLANET_STARS,
    supplyStars: SUPPLY_STARS,
  });
  if (selected >= plans.length) selected = 0;

  if (reset) {
    stopFlight();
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

  // 同星起终点且选了系内目标：没有星际方案，只有一张“系内直飞”
  if (sameStarSystem()) {
    const target = systemTarget();
    const card = document.createElement("div");
    card.className = "plan-card on";

    const head = document.createElement("span");
    head.className = "plan-head";
    const name = document.createElement("span");
    name.className = "plan-name";
    name.textContent = isEnglish() ? "In-system hop" : "系内直飞";
    head.append(name);

    const stats = document.createElement("span");
    stats.className = "plan-stats";
    const au = formatSystemDistance(systemDistanceAu(), "ly");
    const who = target ? targetLabel(target, isEnglish()) : subId;
    stats.textContent = isEnglish()
      ? `${who} · ${au} in-system`
      : `${who} · 系内 ${au}`;

    card.append(head, stats);
    ui.plans.replaceChildren(card);
    return;
  }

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
    const title = document.createElement("span");
    title.className = "plan-title";
    if (plan.foldCount > 0) title.append(routeIcon("fold"));
    if (plan.wormholeCount > 0) title.append(routeIcon("wormhole"));
    const name = document.createElement("span");
    name.className = "plan-name";
    name.textContent = t(PLAN_LABELS[plan.kind]);
    title.append(name);
    head.append(title);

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
  syncWormholeIcons();
}

/** 航段列表（按选中方案）。 */
function renderSegments(): void {
  if (!ui) return;

  const unit = getUnit();
  const plan = current();
  const rows: HTMLElement[] = [];

  if (sameStarSystem()) {
    const target = systemTarget();
    const au = formatSystemDistance(systemDistanceAu(), "ly");
    const row = document.createElement("div");
    row.className = "seg cruise";
    const leg = document.createElement("span");
    leg.textContent = `${nameOf(fromId)} → ${target ? targetLabel(target, isEnglish()) : subId}`
      + `　${isEnglish() ? "in-system" : "系内"}`;
    const distance = document.createElement("span");
    distance.textContent = au;
    row.append(leg, distance);
    rows.push(row);

    const total = document.createElement("div");
    total.className = "seg total";
    const totalLabel = document.createElement("span");
    totalLabel.textContent = t(ROUTE_MESSAGES.travelDistance);
    const totalValue = document.createElement("span");
    totalValue.textContent = au;
    total.append(totalLabel, totalValue);
    rows.push(total);

    ui.segments.replaceChildren(...rows);
    return;
  }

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
    ui.info.textContent = sameStarSystem()
      ? `${t(ROUTE_MESSAGES.inSystem)} · ${formatSystemDistance(systemDistanceAu(), "ly")}`
      : t(ROUTE_MESSAGES.sameStar);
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

/**
 * 主按钮该做什么。过渡期（星际段已到恒星、系内段还没起飞）返回 ignore：
 * 那时 progress 已经是 1，再按“开始”会让整趟航程重飞一遍。
 * 抽成纯函数是为了能直接测这两个边界。
 */
export function goAction(
  running: boolean,
  active: boolean,
  transitioning: boolean,
): "pause" | "resume" | "begin" | "ignore" {
  if (transitioning) return "ignore";
  if (running) return "pause";
  if (active) return "resume";
  return "begin";
}

/** 主按钮的文字与可用状态；过渡期显示“开始”但置灰。 */
export function goButtonState(
  running: boolean,
  active: boolean,
  transitioning: boolean,
): { key: "pause" | "resume" | "start"; disabled: boolean } {
  const action = goAction(running, active, transitioning);
  const key = action === "pause" ? "pause" : action === "resume" ? "resume" : "start";
  return { key, disabled: action === "ignore" };
}

/** 开始/暂停/继续：三种状态共用一个按钮，文字短一点，窄面板里不折行。 */
function setGoLabel(): void {
  if (!ui) return;
  const state = goButtonState(raf !== null, flightActive(), sysTimer !== null);
  ui.go.textContent = state.key === "pause"
    ? (isEnglish() ? "Pause" : "暂停")
    : state.key === "resume"
      ? (isEnglish() ? "Resume" : "继续")
      : (isEnglish() ? "Start" : "开始");
  ui.go.disabled = state.disabled;
  // 系内过渡的 900ms 里整个方案已经飞完，跳过没有意义，跟着主按钮一起置灰
  if (ui.hudSkip) ui.hudSkip.disabled = sysTimer !== null;
}

function setPanelText(): void {
  if (!ui) return;

  const folded = ui.panel.classList.contains("folded");
  ui.panelToggle.textContent = folded
    ? (isEnglish() ? "Expand" : "展开")
    : (isEnglish() ? "Collapse" : "收起");
  ui.panelToggle.setAttribute("aria-expanded", String(!folded));
}

/** 虫洞常驻图标：开关状态 + 当前方案里用到的虫洞；状态没变就不碰 DOM。 */
let wormIconsKey = "";

function syncWormholeIcons(): void {
  if (!map) return;
  const active: WormholeLink[] = [];
  for (const segment of current()?.segments ?? []) {
    if (segment.type === "wormhole") active.push({ from: segment.from, to: segment.to });
  }
  const key = `${active.map((pair) => `${pair.from}>${pair.to}`).join(",")}`;
  if (key === wormIconsKey) return;
  wormIconsKey = key;
  const pairs = WORMHOLES.filter((hole) => hole.to !== undefined).map((hole) => ({
    from: hole.from,
    to: hole.to as string,
  }));
  map.setWormholes(true, pairs, active);
}

/** 折跃用双箭头、虫洞用螺旋：图例、方案卡、航段行共用同一个 SVG 图标。 */
function routeIcon(kind: "fold" | "wormhole"): SVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", `route-icon ${kind}`);
  const folds = kind === "fold"
    ? ["M4 6 L11 12 L4 18", "M11 6 L18 12 L11 18"]
    : ["M12 12 a1 1 0 0 1 1 0 a1.6 1.6 0 0 1 -1.6 1.6 a2.2 2.2 0 0 1 -2.2 -2.2 a3 3 0 0 1 3 -3 a3.8 3.8 0 0 1 3.8 3.8"];
  for (const d of folds) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", kind === "fold" ? "1.8" : "2.1");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
  }
  return svg;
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
    const marker = item.cls === "fold" || item.cls === "worm"
      ? routeIcon(item.cls === "fold" ? "fold" : "wormhole")
      : (() => {
        const dash = document.createElement("i");
        dash.className = `legend-line ${item.cls}`;
        return dash;
      })();
    const text = document.createElement("span");
    text.textContent = isEnglish() ? item.en : item.zh;
    span.append(marker, text);
    return span;
  });

  ui.legend.replaceChildren(...nodes);
}

/** 所有随语言变化的节点：下拉框选项、按钮标签、方案卡、航段、状态行。 */
function renderAll(): void {
  if (!ui) return;

  fillSelects();
  fillSubs();
  ui.radiusOut.textContent = formatDistance(radiusLy, getUnit());
  setGoLabel();
  ui.call.textContent = isEnglish() ? "Call a ship" : "叫船";
  ui.stop.textContent = isEnglish() ? "Stop" : "停止";
  setPanelText();
  ui.hudTitle.textContent = isEnglish() ? "Flight" : "航行";
  ui.hudSkip.textContent = isEnglish() ? "Skip" : "跳过";
  ui.hudFollowLabel.textContent = isEnglish() ? "Follow ship" : "跟随星舰";
  ui.hudToggle.textContent = ui.hud.classList.contains("collapsed")
    ? (isEnglish() ? "Expand" : "展开")
    : (isEnglish() ? "Collapse" : "收起");
  setTimeScale(timeScale);
  if (flight && fstate) renderHud(frameOf(fstate));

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

function currentPage(): string {
  return document.querySelector<HTMLElement>("main")?.dataset.page ?? "home";
}

function startLoop(): void {
  if (raf !== null || !flight || !fstate) return;
  running = true;
  lastTs = performance.now();
  raf = window.requestAnimationFrame(tick);
}

function tick(ts: number): void {
  raf = null;
  if (!flight || !fstate) return;

  const dt = (ts - lastTs) / 1000;
  lastTs = ts;

  // 切到别的页或标签页隐藏：自动暂停，回来不自动续跑
  if (document.hidden || currentPage() !== "route") {
    pauseFlight();
    return;
  }

  fstate = advance(fstate, dt, timeScale);
  const frame = frameOf(fstate);
  progress = frame.overall;
  peakSpeed = Math.max(peakSpeed, frame.speedLyPerSec);
  if (mode === "system") {
    sysView?.frame(frame, tailOf(frame));
  } else {
    map?.placeFlight(frame, headingOf(frame, dt), dt);
    updateShipFx(frame);
  }
  renderHud(frame);

  if (frame.arrived) {
    progress = 1;
    // 星际段到了恒星，但终点是系内目标：接着飞系内，先别报抵达
    if (mode === "star" && systemTarget()) {
      startSystemTransition();
      renderPlans();
      setGoLabel();
      return;
    }
    arrive();
    hideHud();
    renderPlans();
    setGoLabel();
    return;
  }

  raf = window.requestAnimationFrame(tick);
}

function pauseFlight(): void {
  if (!flightActive()) return;
  stopLoop();
  setGoLabel();
  renderPlans();
  const frame = frameNow();
  if (frame) {
    renderHud(frame, true);
    if (mode === "system") sysView?.frame(frame, 0);
    else map?.setShipFx({ tail: 0, tailColor: "normal", shield: null });
  }
}

function beginFlight(): void {
  if (sysTimer !== null) return;
  // 同星起终点：只飞系内，从恒星中心出发
  if (sameStarSystem()) {
    if (mode !== "system") prepareSystemView(false);
    sysLegs = 1;
    if (progress >= 1) {
      flight = null;
      fstate = null;
      progress = 0;
    }
    beginSystemFlight();
    return;
  }

  // 上一趟是系内段：先把视图收掉，回到星际场景再起飞
  if (mode === "system") {
    stopFlight();
    applyMap();
  }

  const plan = current();
  if (!plan || plan.segments.length === 0) return;

  stopLoop();
  if (progress >= 1) {
    flight = null;
    fstate = null;
    progress = 0;
  }

  message = null;
  renderInfo();

  // 每次出发都用新 seed；暂停后继续沿用原来的 fstate/seed
  flight = buildFlight(plan.segments, Date.now());
  fstate = initialState(flight);
  progress = 0;
  peakSpeed = 0;
  timeScale = 1;
  follow = true;
  if (ui) {
    ui.hudFollow.checked = true;
  }
  setHudCollapsed(window.innerWidth <= 640 && window.innerHeight < 420);
  map?.resetFlightFx();
  // 换一轮特效：停止后再起飞，第一个虫洞口的绽开不会被上一轮吞掉
  map?.startFlightFx();
  map?.setFollow(true);
  map?.fitRoute(80);

  const frame = frameOf(fstate);
  map?.setShip(getActiveShip(), frame.type === "cruise" ? "idle" : "active");
  snapHeading(frame);
  map?.placeFlight(frame, headingOf(frame));
  updateShipFx(frame);
  showHud(frame);
  startLoop();
  setGoLabel();
  renderPlans();
}

function resumeFlight(): void {
  if (!flightActive()) return;
  map?.resumeFlightFx();
  startLoop();
  setGoLabel();
  renderPlans();
}

function skipFlight(): void {
  if (sysTimer !== null) return;
  if (!flightActive() || !fstate || !flight) return;
  stopLoop();
  fstate = skipToEnd(fstate);
  progress = 1;
  const frame = frameOf(fstate);
  if (mode === "system") {
    sysView?.frame(frame, 0);
  } else {
    snapHeading(frame);
    map?.placeFlight(frame, headingOf(frame));
    map?.setShipFx({ tail: 0, tailColor: "normal", shield: null });
  }
  // 终点在恒星系内：跳过星际段就接上系内段，别直接报抵达
  if (mode === "star" && systemTarget()) {
    startSystemTransition();
    renderPlans();
    setGoLabel();
    return;
  }
  arrive();
  hideHud();
  renderPlans();
  setGoLabel();
}

function setTimeScale(next: number): void {
  timeScale = next === 2 || next === 4 ? next : 1;
  if (!ui) return;
  for (const button of ui.hudScales) {
    const scale = Number(button.dataset.scale ?? "1");
    const on = scale === timeScale;
    button.classList.toggle("on", on);
    button.setAttribute("aria-pressed", String(on));
  }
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

  commitBook(arriveVoyage(loadBook(), Date.now()));
  renderInfo();
}

/** 换起点/终点或改参数后统一重算。 */
/** 订单卡「换回这一趟」期间为真：restartRoute 不要把它当成用户重规划。 */
let restoring = false;

function restartRoute(options: { keepOrder?: boolean } = {}): void {
  // 重规划 = 取消这次预约：等待中的订单直接丢弃（不进历史）；飞行中的仍记 cancelled（走 cancelVoyage）。
  // 首页订单卡里的「换回这一趟」只是把选项换回去，不是重规划，那一刻用 restoring 压住。
  if (!options.keepOrder && !restoring) commitBook(replanVoyageOrder(loadBook(), Date.now()));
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
  // 已到站时切换方案：清掉结束帧、回到起点，避免飞船出现在旧方案终点。
  if (progress >= 1) stopFlight();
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

/** 首页订单浮层点「当前订单」：把起终点与方案换回订单上记的那一趟。
 *  只做「换选」这一件事，不启动飞行；在飞或过渡期时不动，避免打断。 */
export function restoreVoyageRoute(
  nextFrom: string,
  nextTo: string,
  nextSub: string | undefined,
  planKind: string,
): void {
  if (locked() || sysTimer !== null) return;
  if (!BY_ID.has(nextFrom) || !BY_ID.has(nextTo)) return;

  restoring = true;
  try {
    const sameTarget = fromId === nextFrom && toId === nextTo && (nextSub ?? "") === subId;
    if (!sameTarget) {
      chooseFrom(nextFrom);
      chooseTo(nextTo);
      if (nextSub !== undefined && nextSub !== "") {
        subId = nextSub;
        const subSelect = document.querySelector<HTMLSelectElement>("#sub");
        if (subSelect) subSelect.value = nextSub;
        restartRoute();
      }
    }
  } finally {
    restoring = false;
  }

  const index = plans.findIndex((plan) => plan.kind === planKind);
  if (index >= 0) choosePlan(index);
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
  const systemMapEl = document.querySelector<SVGSVGElement>("#system-map");
  const systemBack = document.querySelector<HTMLButtonElement>("#system-back");
  const from = document.querySelector<HTMLSelectElement>("#from");
  const to = document.querySelector<HTMLSelectElement>("#to");
  const sub = document.querySelector<HTMLSelectElement>("#sub");
  const radius = document.querySelector<HTMLInputElement>("#radius");
  const radiusOut = document.querySelector<HTMLElement>("#radius-out");
  const call = document.querySelector<HTMLButtonElement>("#call");
  const go = document.querySelector<HTMLButtonElement>("#go");
  const stop = document.querySelector<HTMLButtonElement>("#stop");
  const legend = document.querySelector<HTMLElement>("#map-legend");
  const plansEl = document.querySelector<HTMLElement>("#plans");
  const segments = document.querySelector<HTMLElement>("#segments");
  const info = document.querySelector<HTMLElement>("#info");
  const panel = document.querySelector<HTMLElement>("#route-panel");
  const panelToggle = document.querySelector<HTMLButtonElement>("#panel-toggle");
  const hud = document.querySelector<HTMLElement>("#flight-hud");
  const hudTitle = document.querySelector<HTMLElement>("#hud-title");
  const hudToggle = document.querySelector<HTMLButtonElement>("#hud-toggle");
  const hudPhase = document.querySelector<HTMLElement>("#hud-phase");
  const hudSpeed = document.querySelector<HTMLElement>("#hud-speed");
  const hudRemain = document.querySelector<HTMLElement>("#hud-remain");
  const hudLeg = document.querySelector<HTMLElement>("#hud-leg");
  const hudSkip = document.querySelector<HTMLButtonElement>("#hud-skip");
  const hudFollow = document.querySelector<HTMLInputElement>("#hud-follow");
  const hudFollowLabel = document.querySelector<HTMLElement>("#hud-follow-label");
  const hudScales = Array.from(
    document.querySelectorAll<HTMLButtonElement>("#flight-hud .hud-scales button"),
  );

  if (
    !mapEl || !systemMapEl || !systemBack
    || !from || !to || !sub || !radius || !radiusOut
    || !call || !go || !stop || !legend || !plansEl || !segments || !info
    || !panel || !panelToggle
    || !hud || !hudTitle || !hudToggle || !hudPhase || !hudSpeed || !hudRemain
    || !hudLeg || !hudSkip || !hudFollow || !hudFollowLabel || hudScales.length === 0
  ) {
    return;
  }

  ui = {
    from, to, sub, radius, radiusOut, call, go, stop,
    map: mapEl, legend, plans: plansEl, segments, info, panel, panelToggle,
    hud, hudTitle, hudToggle, hudPhase, hudSpeed, hudRemain, hudLeg,
    hudSkip, hudFollow, hudFollowLabel, hudScales,
    systemMap: systemMapEl, systemBack,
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
      onFollowChange: (on) => {
        follow = on;
        if (ui) ui.hudFollow.checked = on;
      },
      onCameraMove: (cx, cy) => moveSky(cx, cy),
    },
    getActiveShip(),
  );

  sysView = initSystemMap(systemMapEl);

  // 系内视图里的“返回星图”：飞行中等同停止
  systemBack.addEventListener("click", () => {
    // 只有飞行中才清文案；已经抵达时保留「已抵达…」，按回来不该把它擦掉
    if (flightActive()) message = null;
    stopFlight();
    place();
    renderPlans();
    renderInfo();
  });

  from.addEventListener("change", () => chooseFrom(from.value));
  to.addEventListener("change", () => chooseTo(to.value));

  sub.addEventListener("change", () => {
    subId = sub.value;
    // 同星起终点：方案区、航段和系内视图都要跟着换目标重来
    if (fromId === toId) {
      restartRoute();
      return;
    }
    renderInfo();
  });

  radius.addEventListener("input", () => {
    radiusLy = Number(radius.value);
    restartRoute();
    if (ui) ui.radiusOut.textContent = formatDistance(radiusLy, getUnit());
  });

  call.addEventListener("click", () => {
    message = ROUTE_MESSAGES.shipAssigned;
    commitBook(requestPickup(loadBook(), currentVoyageRoute(), Date.now()));
    renderInfo();
  });

  // 开始 / 暂停 / 继续
  go.addEventListener("click", () => {
    const action = goAction(raf !== null, flightActive(), sysTimer !== null);
    if (action === "pause") {
      pauseFlight();
    } else if (action === "resume") {
      resumeFlight();
    } else if (action === "begin") {
      beginFlight();
      if (flightActive() || sysTimer !== null) {
        commitBook(startVoyage(loadBook(), currentVoyageRoute(), Date.now()));
      }
    }
  });

  // 停止：清进度、解锁方案，星舰回起点
  stop.addEventListener("click", () => {
    stopFlight();
    message = null;
    place();
    renderPlans();
    renderInfo();
  });

  hudToggle.addEventListener("click", () => {
    setHudCollapsed(!hud.classList.contains("collapsed"));
  });

  for (const button of hudScales) {
    button.addEventListener("click", () => setTimeScale(Number(button.dataset.scale ?? "1")));
  }

  hudSkip.addEventListener("click", skipFlight);

  hudFollow.addEventListener("change", () => {
    follow = hudFollow.checked;
    map?.setFollow(follow);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && flightActive()) pauseFlight();
  });

  document.addEventListener("astra:page", (event) => {
    const page = (event as CustomEvent<string>).detail;
    if (page !== "route" && flightActive()) pauseFlight();
  });

  panelToggle.addEventListener("click", () => {
    panel.classList.toggle("folded");
    setPanelText();
  });

  renderAll();
  onLangChange(renderAll);

  onShipChange(() => {
    if (!map) return;
    const px = Number(getComputedStyle(document.documentElement).getPropertyValue("--ship-size").replace("px", ""));
    if (Number.isFinite(px) && px > 0) sysView?.setShipSize(px);
    place();
  });

  // 视口变化后系内布局要按新尺寸重算（只在打开时）
  window.addEventListener("resize", () => {
    if (mode === "system") sysView?.refresh();
  });
}
