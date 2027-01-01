/* 路线页：起终点、单段航程半径、虫洞开关 → core/planner 出多套方案，
   交给全屏星图画线，并列出方案卡、航段与状态。这里只管交互与文案。 */

import { conditions, interval, trafficLabel, trafficReport } from "../core/traffic.ts";
import { navigateFromIsland, flightSource } from "./island-actions.ts";
import { setupNavigation, guidance, saveGuidance } from "./route-navigation.ts";
import { inPilotView, setPilotView } from "./pilot-view.ts";
import { addCorridors, comparison, mapFold, mapTransit, playFor, playbackDurations, playbackLeft, rankCorridors, rates } from "../core/route-guidance.ts";
import { moonById } from "../data/solar.ts";
import { stopEditor } from "./stops.ts";
import { belongsHere } from "../core/orders.ts";
import { distanceLy, projectTopDown } from "../core/coords.ts";
import {
  planRoutes,
  planWithWormholes,
  resolveNaturalExit,
  MAX_CUSTOM_WORMHOLES,
  type CustomPlanReason,
  type PlanKind,
  type RoutePlan,
  type WormholeEntrySide,
  type WormholeStep,
} from "../core/planner.ts";
import type { Segment, SegmentType, Wormhole, WormholeKind } from "../core/router.ts";
import { formatDistance, formatSystemDistance } from "../core/units.ts";
import {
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
import { layoutSystem } from "../core/system.ts";
import { shipFxOf } from "../core/shipfx.ts";
import { WORMHOLES, STARS } from "../data/catalog.ts";
import { activeU, canUseWormhole, defaultRouteWormholes } from "../core/access.ts";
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
  type WormholeMarker,
} from "./starmap.ts";
import { createWormholeSvg } from "./wormhole-icon.ts";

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
  custom: { zh: "指定虫洞", en: "Custom wormhole" },
  adventure: { zh: "冒险路线", en: "Adventure route" },
};

/** 四种虫洞的显示名（不写「虫洞」后缀时也用这个）。 */
export const WORMHOLE_KIND_LABELS: Record<WormholeKind, Bilingual> = {
  stable: { zh: "星门", en: "Star Gate" },
  natural: { zh: "游隙", en: "Drift Rift" },
  maintenance: { zh: "检修门", en: "Maintenance Gate" },
  restricted: { zh: "限制级虫洞", en: "Restricted Wormhole" },
};

/** 方案卡 / HUD / 提示里的“虫洞（类型）”。 */
function wormholeTypeLabel(kind: WormholeKind): Bilingual {
  const name = WORMHOLE_KIND_LABELS[kind] ?? WORMHOLE_KIND_LABELS.stable;
  return {
    zh: `虫洞（${name.zh}）`,
    en: `wormhole (${name.en})`,
  };
}

function wormholeOf(id: string): Wormhole | null {
  return WORMHOLES.find((hole) => hole.id === id) ?? null;
}

/** 虫洞显示名：类型 · 端点A ↔ 端点B（游隙只写入口）。 */
function wormholeName(hole: Wormhole): string {
  const kind = WORMHOLE_KIND_LABELS[hole.kind];
  const en = isEnglish();
  const head = en ? kind.en : kind.zh;
  if (hole.kind === "natural" || !hole.to) {
    return en ? `${head} · entry ${nameOf(hole.from)}` : `${head} · 入口 ${nameOf(hole.from)}`;
  }
  return `${head} · ${nameOf(hole.from)} ↔ ${nameOf(hole.to)}`;
}

/** 指定方向的虫洞名称：类型 · 入口 → 出口。 */
function wormholeDirectionName(hole: Wormhole, entry: WormholeEntrySide): string {
  const kind = WORMHOLE_KIND_LABELS[hole.kind];
  const en = isEnglish();
  const head = en ? kind.en : kind.zh;
  if (hole.kind === "natural" || !hole.to) {
    return en ? `${head} · entry ${nameOf(hole.from)} → ?` : `${head} · 入口 ${nameOf(hole.from)} → ?`;
  }
  const from = entry === "from" ? hole.from : hole.to;
  const to = entry === "from" ? hole.to : hole.from;
  return `${head} · ${nameOf(from)} → ${nameOf(to)}`;
}

/** 选择虫洞被拒绝（维护 / 无权限 / 上限等）时的双语提示。 */
let clearance: Pick<import("../core/operations.ts").State,"owner"|"rank"|"active"|"cards"|"lockedCards">|undefined;
let gateRead=0;
let readClearance:()=>Promise<typeof clearance>;
const routeAccount=()=>({...loadAccount(),clearance});
async function syncGateAccess(){
  const read=++gateRead;
  const current=loadAccount();
  const s=current.verified && current.accountNo
    ? await readClearance().catch(()=>undefined)
    : undefined;
  if(read!==gateRead || loadAccount().accountNo!==current.accountNo)return;
  const changed=clearance?.owner!==(activeU(s)?s?.owner:undefined);
  clearance=activeU(s)&&s ? {owner:s.owner,rank:s.rank,active:s.active,cards:s.cards,lockedCards:s.lockedCards}:undefined;
  if(changed && ui && !locked()){
    selection=selection.filter(step=>{
      const hole=wormholeOf(step.wormholeId);
      return hole && canUseWormhole(hole.kind,routeAccount()).ok;
    });
    afterSelectionChange();
    renderLegend();
  }
}

function wormholeDenyMessage(hole: Wormhole, account = routeAccount()): Bilingual | null {
  const access = canUseWormhole(hole.kind, account);
  if (access.ok) return null;
  if (hole.kind === "maintenance" || access.reason === "维护中") {
    return {
      zh: "检修门维护中，暂不可用",
      en: "The Maintenance Gate is under maintenance and unavailable.",
    };
  }
  if (hole.kind === "restricted") {
    return {
      zh: "限制级虫洞需要 U 级执舰资格",
      en: "Restricted Wormholes require Grade U command qualification.",
    };
  }
  return {
    zh: "这个虫洞暂不可用",
    en: "This wormhole is unavailable.",
  };
}

const CUSTOM_REASON_MESSAGES: Record<CustomPlanReason, Bilingual> = {
  empty: { zh: "请先选择至少一个虫洞", en: "Select at least one wormhole first." },
  tooMany: { zh: "最多选择 4 个虫洞", en: "You can select at most 4 wormholes." },
  unknown: { zh: "所选虫洞不存在", en: "The selected wormhole does not exist." },
  unavailable: { zh: "所选虫洞暂不可用", en: "The selected wormhole is unavailable." },
  maintenance: { zh: "检修门维护中，暂不可用", en: "The Maintenance Gate is under maintenance and unavailable." },
  restricted: { zh: "限制级虫洞需要 U 级执舰资格", en: "Restricted Wormholes require Grade U command qualification." },
  naturalNotLast: { zh: "游隙只能排在最后", en: "The Drift Rift must be the last wormhole." },
  unreachable: { zh: "无法按所选虫洞到达终点", en: "Cannot reach the destination through the selected wormholes." },
  loop: { zh: "按所选虫洞走会绕圈，已放弃", en: "The selected wormholes would make the route loop." },
};

const TYPE_LABELS: Record<SegmentType, Bilingual> = {
  cruise: { zh: "巡航", en: "cruise" },
  fold: { zh: "折跃", en: "fold" },
  wormhole: { zh: "虫洞", en: "wormhole" },
};

/** HUD 航段字段里注明这类航段的性质：折跃是舰载能力，虫洞是虚构结构。 */
const LEG_TYPE_LABELS: Record<"fold", Bilingual> = {
  fold: { zh: "折跃（舰载）", en: "fold (ship)" },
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
  legendItems: HTMLElement;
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
  wormList: HTMLElement;
  wormAdd: HTMLSelectElement;
  wormApply: HTMLButtonElement;
  wormClear: HTMLButtonElement;
}

let ui: Elements | null = null;
let fromId = "sun";
let toId = "sirius";
/** 选定终点后的细分目的地（systems.json 的 id）；空串 = 恒星本身 */
let subId = "";
let stops: string[] = [];
let radiusLy = 9;
/** 默认方案在前、指定虫洞路线在后；selected 是合并列表里的下标。 */
let plans: RoutePlan[] = [];
let defaultCount = 0;
/** 用户选中的虫洞序列（最多 4 条，游隙只能在末尾）。 */
let selection: WormholeStep[] = [];
let selected = 0;
let trafficAt = Date.now();
let expanded = false;
let map: StarMapHandle | null = null;
let progress = 0;
let flight: Flight | null = null;
let fstate: FlightState | null = null;
let raf: number | null = null;
let lastTs = 0;
let navigation:ReturnType<typeof setupNavigation>|undefined;
let timeScale = guidance.rate;
let noticeLeg = -1;
let watching = -1;
let follow = true;
let message: Bilingual | null = null;
/** 本次飞行的峰值速度，用来把尾焰强度归一化到 0–1。 */
let peakSpeed = 0;
/** 游隙冒险路线本次出发抽到的出口；revealed 之前星图只画到入口。 */
let adventureReveal: { plan: RoutePlan; exitId: string; segments: Segment[]; revealed: boolean } | null = null;

// —— 航程订单（第八步D）：只在出发/到站/停止/叫船四个节点上记账，飞行逻辑一律不动 ——

/** 当前选择的方案种类；没有方案时按推荐记。 */
function selectedKind(): PlanKind {
  return plans[selected]?.kind ?? "recommended";
}

/** 把当前起终点与方案折成下单需要的那几个字段。 */
function currentVoyageRoute(): VoyageRoute {
  const route: VoyageRoute = { owner: loadAccount().accountNo || "guest", mode: "simulation", fromId, toId, planKind: selectedKind() };
  if (stops.length) route.waypoints = [...stops];
  if (subId !== "") route.subId = subId;
  return route;
}

// A previous window's simulation must never settle or cancel a replacement order.
let simulationId: string | undefined;
function simulationBlocked(): boolean {
  const order = loadBook().current;
  if (simulationId && order?.id !== simulationId) return true;
  return !!order && (order.mode === "official" || !belongsHere(order));
}
function commitBook(book: OrderBook): void {
  if (simulationBlocked()) return;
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
  return fromId === toId && !stops.length && systemTarget() !== null;
}

/** 系内距离（AU）：有 orbitAu 用真值，没有就按名义视口估算。 */
function systemDistanceAu(): number {
  const target = systemTarget();
  if (!target) return 0;
  const satellite=moonById.get(target.id);
  if(satellite){
    const host=findTarget(satellite.planet);
    if(host?.orbitAu)return host.orbitAu+satellite.axisKm/149597870.7;
  }
  const au = target.orbitAu;
  if (typeof au === "number" && Number.isFinite(au) && au > 0) return au;
  const layout = layoutSystem(toId, targetsFor(toId), NOMINAL_VIEW, { selectedId: target.id });
  return layout.bodies.find((body) => body.id === target.id)?.au ?? 0;
}

function prefersReducedMotion(): boolean {
  return document.documentElement.dataset.motion==="off" || typeof window.matchMedia === "function"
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
    sameStar: fromId === toId && !stops.length,
    ship: getActiveShip(),
  });
  sysView.show(fade);
  // 视图隐藏时量不到尺寸，setup 只存参数；show 里才真正排版
  sysAu = systemDistanceAu() || computed || sysView.distanceAu();
  if (!(sysAu > 0)) sysAu = systemDistanceAu();
  ui?.hud.classList.add("system");

  // 正在飞就不要把星舰拽回出发点（换语言会重走这里）
  const now = flightActive()?frameNow():null;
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
  setTimeScale(guidance.rate);

  const frame = frameOf(fstate);
  sysView.frame(frame, 0);
  showHud(frame);
  sysView.follow(follow||inPilotView);
  // The user may have switched pages during the system transition.
  if (document.hidden || currentPage() !== "route") {
    pauseFlight();
    return;
  }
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

  sysLegs = (current() ? segmentsOf(current()!).length : 1) + 1;
  const reduced = prefersReducedMotion();
  const handoff=map?.handoff();
  prepareSystemView(!reduced);

  // 过渡一开始就换成系内帧，和淡入的视图同时出现；
  // 否则这 900ms 里 HUD 还挂着星际帧，主按钮还显示「开始」
  showHud(frameOf(initialState(buildSystemFlight(sysAu > 0 ? sysAu : 0.001, 1))));
  if(sysView&&handoff&&!reduced){
    sysView.follow(true);
    sysView.bridge(handoff,SYSTEM_SWITCH_MS);
  }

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

/** 方案当前该画出来的航段：游隙揭晓前只有到入口的前缀，揭晓后才是整条路线。 */
function segmentsOf(plan: RoutePlan | null): Segment[] {
  if (!plan) return [];
  if (plan.kind !== "adventure") return plan.segments;
  if (adventureReveal && adventureReveal.plan === plan && adventureReveal.revealed) {
    return adventureReveal.segments;
  }
  return plan.segments;
}

/** 按“当前展示的航段”计算统计：游隙揭晓前是前缀，揭晓后是整条真实路线。 */
interface ShownStats {
  cruiseDistanceLy: number;
  foldDistanceLy: number;
  foldCount: number;
  wormholeCount: number;
  totalDistanceLy: number;
}

function statsOfSegments(segments: readonly Segment[]): ShownStats {
  let cruiseDistanceLy = 0;
  let foldDistanceLy = 0;
  let foldCount = 0;
  let wormholeCount = 0;
  for (const segment of segments) {
    if (segment.type === "cruise") cruiseDistanceLy += segment.distanceLy;
    else if (segment.type === "fold") {
      foldDistanceLy += segment.distanceLy;
      foldCount += 1;
    } else if (segment.type === "wormhole") wormholeCount += 1;
  }
  return {
    cruiseDistanceLy,
    foldDistanceLy,
    foldCount,
    wormholeCount,
    totalDistanceLy: cruiseDistanceLy + foldDistanceLy,
  };
}

function shownStats(plan: RoutePlan): ShownStats {
  return statsOfSegments(segmentsOf(plan));
}

function isAdventureRevealed(plan: RoutePlan | null): boolean {
  return plan !== null && adventureReveal !== null
    && adventureReveal.plan === plan && adventureReveal.revealed;
}

/** 游隙路线在本帧是否还没揭晓（入口旁要挂 ?）。 */
function adventureHidden(plan: RoutePlan | null): boolean {
  return plan !== null && plan.kind === "adventure" && plan.adventure !== undefined
    && !(adventureReveal && adventureReveal.plan === plan && adventureReveal.revealed);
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
  const segs = segmentsOf(plan);
  if (!plan || segs.length === 0) return null;
  return frameOf(initialState(buildFlight(segs, 1)));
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

function hideHud(): void {
  if(inPilotView){
    setPilotView(false);
    map?.refresh();
    sysView?.setShip(getActiveShip());
  }
  if (ui) ui.hud.hidden = true;
  if(navigation)navigation.alert.hidden=true;
  watching=noticeLeg=-1;
}

let hudLastAt = 0;
let hudLastKey = "";

function renderHud(frame: FlightFrame, force = false): void {
  if (!ui || !flight) return;
  // During handoff the completed interstellar state is still retained. Rate and
  // language changes must repaint the incoming leg, just like the first frame.
  if (sysTimer !== null && mode === "system" && frame.arrived) {
    frame = previewFrame() ?? frame;
  }
  const hiddenForHud = mode === "star" && adventureReveal !== null && !adventureReveal.revealed
    && adventureReveal.plan === current();
  const key = `${mode}:${frame.phase}:${frame.legIndex}:${frame.arrived}:${hiddenForHud ? "hidden" : "known"}`;
  const now = performance.now();
  // 文本最多 10Hz 刷新；阶段/航段变化或按钮状态变化时立即刷新
  if (!force && key === hudLastKey && now - hudLastAt < 100) return;
  hudLastAt = now;
  hudLastKey = key;
  if(navigation&&fstate) {
    const tint=mode==="system"?"system":frame.type;
    if(ui.hud.dataset.passage!==tint)ui.hud.dataset.passage=tint;
    const secs=flightBudget(flight);
    const active=flight.legs[frame.legIndex];
    const entering=mode==="system"&&fstate.arrived&&!frame.arrived;
    const eta=entering?systemSeconds():playbackLeft(fstate,secs)+(mode==="star"&&!hiddenForHud?systemSeconds():0);
    navigation.eta.textContent=(isEnglish()?"Wait ":"剩余 ")+waitText(eta);
    const target=systemTarget();
    const dest=mode==="system"&&target?(isEnglish()?target.nameEn:target.nameZh)
      :active?nameOf(active.to):nameOf(toId);
    const upcoming=flight.legs[frame.legIndex+1];
    const next=mode==="star"&&upcoming&&!hiddenForHud?" → "+nameOf(upcoming.to):"";
    navigation.cue.textContent=(hiddenForHud?(isEnglish()?"Rift · ":"游隙 · "):"")+dest+next;
    navigation.cue.title=navigation.cue.textContent;
    const toTurn=secs[frame.legIndex]*(1-frame.legT);
    const turn=mode==="star"&&!hiddenForHud&&upcoming&&toTurn<=6?map?.nextTurn(frame.legIndex):undefined;
    const directions=isEnglish()?{left:"Turn left",right:"Turn right",reverse:"Reverse",ahead:"Continue"}:
      {left:"左转",right:"右转",reverse:"调头",ahead:"直行"};
    navigation.turn.hidden=!turn;
    if(turn){
      const arrow={left:"↰",right:"↱",reverse:"↶",ahead:"↑"}[turn];
      navigation.turn.textContent=arrow+" "+(isEnglish()?directions[turn]+" in "+waitText(toTurn):waitText(toTurn)+" 后"+directions[turn])+" · "+nameOf(upcoming.to);
    }
    const road=navigation.road;
    road.hidden=mode!=="star"||hiddenForHud||!active||frame.arrived;
    if(!road.hidden){
      const c=conditions(active,Date.now());
      const label=trafficLabel(c,isEnglish())+(isEnglish()?" · Flow ":" · 流量 ")+Math.round(c.density*100)+"%"+
        (isEnglish()?" · Risk ":" · 风险 ")+c.risk.toFixed(1);
      if(road.textContent!==label)road.textContent=label;
      road.dataset.level=String(c.level);
      road.title=isEnglish()?"Local forecast · relative risk":"本地预报 · 相对风险指数，不改变已订航程";
    }
    updateTransferNotice(frame,secs);
  }

  if (mode === "system") {
    // 系内速度是 AU/秒，只能标“演示”：它不是光速的物理换算
    ui.hudPhase.textContent = t(frame.arrived ? ARRIVED_PHASE : SYSTEM_PHASE);
    const speed=(frame.speedLyPerSec*(guidance.cruiseSpeed||1)).toFixed(2);
    ui.hudSpeed.textContent = isEnglish()
      ? `${speed} AU/s (mock)`
      : `${speed} AU/s（演示）`;
    ui.hudRemain.textContent = formatSystemDistance(frame.remainingLy, getUnit());
    ui.hudLeg.textContent = `${sysLegs}/${sysLegs}`;
    return;
  }

  // 抵达帧不再沿用最后一段的阶段名（纯虫洞路线会停在「离开虫洞」），速度固定 0.00 c
  ui.hudPhase.textContent = t(frame.arrived ? ARRIVED_PHASE : PHASE_LABELS[frame.phase]);
  // 低于 1c 时多留一位小数，否则等待放行的显示下限 0.02c 会被四舍五入成 0.0c
  const speedC = hudSpeedC(frame)*(frame.type==="cruise"?guidance.cruiseSpeed||1:1);
  ui.hudSpeed.textContent = `${speedC < 1 ? speedC.toFixed(2) : speedC.toFixed(1)} c`;
  if(!frame.arrived&&frame.type==="wormhole"&&mapTransit(guidance)){
    const sec=frame.phaseT*3.25;
    const power=frame.phase==="worm-switch"?1:frame.phase==="worm-entry"?Math.max(0,(sec-2.48)/.77):
      frame.phase==="worm-exit"?1-frame.phaseT:0;
    if(frame.phase==="worm-entry")ui.hudPhase.textContent=sec<.83?t({zh:"引力捕获",en:"Capture"}):
      sec<2.48?t({zh:"航道点亮",en:"Lane ignition"}):t({zh:"原地加速",en:"Spooling up"});
    ui.hudSpeed.textContent=(24*power*power*(3-2*power)).toFixed(2)+" c"+(isEnglish()?" · visual":" · 示意");
  }else if(!frame.arrived&&frame.type==="fold"&&mapFold(guidance)){
    if(frame.phase==="fold-charge")ui.hudPhase.textContent=t({zh:"空间压缩",en:"Compression"});
    if(frame.phase==="fold-vanish")ui.hudPhase.textContent=t({zh:"快速跃迁",en:"Jump"});
    if(frame.phase==="fold-appear")ui.hudPhase.textContent=t({zh:"远端重现",en:"Reentry"});
    ui.hudSpeed.textContent=frame.phase==="fold-vanish"?"—":t({zh:"跃迁驱动",en:"Jump drive"});
  }
  ui.hudRemain.textContent = remainingText(frame, hiddenForHud);
  const legType = frame.type === "fold" ? "fold" : frame.type === "wormhole" ? "wormhole" : null;
  const legNote = legType === "fold"
    ? ` · ${t(LEG_TYPE_LABELS.fold)}`
    : legType === "wormhole"
      ? ` · ${t(wormholeTypeLabel(frame.wormholeKind ?? "stable"))}`
      : "";
  // 游隙出口未知时不能泄露候选全程的段数，中英文都用 1/?
  ui.hudLeg.textContent = hudLegText(frame.legIndex, flight.legs.length, hiddenForHud, legNote);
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
  if (wasRunning && simulationId) commitBook(cancelVoyage(loadBook(), Date.now()));
  simulationId = undefined;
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

  if(!fstate)map.clearFlight();
  if (!frame) return;

  map.setShip(getActiveShip(), frame.type === "cruise" ? "idle" : "active");
  map.placeFlight(frame);
  updateShipFx(frame);
}

function labeledStars(): Set<string> {
  const labeled = new Set<string>(["sun", fromId, toId]);
  for (const segment of segmentsOf(current())) {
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
  map.setPlans(plans.map((plan) => segmentsOf(plan)), selected, direct, labeledStars());
  const plan = current();
  map.setUnknownExit(adventureHidden(plan) && plan?.adventure ? plan.adventure.entryId : null);
  place();
}

/** 重新规划；reset 为真时回到起点并清掉临时消息。返回指定虫洞路线失败的原因（没有失败为 null）。 */
function solve(reset: boolean): CustomPlanReason | null {
  if (!ui) return null;

  // 起终点相同：没有“航线”可规划。选了系内目标就只飞系内（从恒星中心出发）。
  if (fromId === toId && !stops.length) {
    const inSystem = systemTarget() !== null;
    // 换语言也会走到这里：正在飞就别停表，只重刷面板
    if (reset || !flightActive()) {
      stopFlight();
      progress = 0;
      plans = [];
      defaultCount = 0;
      selected = 0;
      message = null;
      adventureReveal = null;
    }
    if (inSystem) {
      sysLegs = 1;
      prepareSystemView(false);
    }
    setGoLabel();
    applyMap();
    return null;
  }

  const account = routeAccount();
  const usable = defaultRouteWormholes(WORMHOLES, account);
  const excluded = WORMHOLES.filter(
    (hole) => hole.kind !== "natural" && !canUseWormhole(hole.kind, account).ok,
  );
  const options = {
    waypoints: stops,
    radiusLy,
    wormholes: usable,
    excludedWormholes: excluded,
    planetStars: PLANET_STARS,
    supplyStars: SUPPLY_STARS,
  };
  trafficAt=Date.now();
  const baseline=planRoutes(STARS,fromId,toId,options);
  const defaults=rankCorridors(addCorridors(STARS,fromId,toId,options,baseline),
    guidance.priority,planSeconds,SUPPLY_STARS,PLANET_STARS,trafficAt);
  defaultCount = defaults.length;

  let extras: RoutePlan[] = [];
  let reason: CustomPlanReason | null = null;
  if (selection.length > 0) {
    const custom = planWithWormholes(STARS, fromId, toId, selection, {
      radiusLy,
      availableWormholes: usable,
      allWormholes: WORMHOLES,
    });
    extras = custom.plans;
    reason = custom.reason ?? null;
  }
  plans = [...defaults, ...extras];
  if (selected >= plans.length) selected = 0;

  if (reset) {
    stopFlight();
    progress = 0;
    message = null;
    selected = 0;
    adventureReveal = null;
    map?.setUnknownExit(null);
  }

  applyMap();
  return reason;
}

function distanceSummary(kind: SegmentType, stats: Pick<ShownStats, "cruiseDistanceLy" | "foldDistanceLy">): string {
  if (kind === "cruise") return formatDistance(stats.cruiseDistanceLy, getUnit());
  return formatDistance(stats.foldDistanceLy, getUnit());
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
    const budget=document.createElement("span");
    budget.className="plan-estimate";
    budget.textContent=(isEnglish()?"Wait ":"预计等待 ")+waitText(systemSeconds());
    card.append(budget);
    ui.plans.replaceChildren(card);
    return;
  }

  const shownDefault = expanded ? plans.slice(0, defaultCount) : plans.slice(0, Math.min(5, defaultCount));
  const cards: HTMLElement[] = [];

  if (plans.length === 0 && (fromId !== toId || stops.length)) {
    const empty = document.createElement("div");
    empty.className = "plan-empty";
    empty.textContent = t(ROUTE_MESSAGES.noPlans);
    cards.push(empty);
  }

  for (const plan of shownDefault) {
    const index = plans.indexOf(plan);
    cards.push(buildPlanCard(plan, index));
  }

  if (defaultCount > 5) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "pick plan-more";
    more.textContent = expanded
      ? (isEnglish() ? "Show fewer" : "收起方案")
      : (isEnglish() ? `Show all ${defaultCount}` : `展开全部 ${defaultCount} 条`);
    more.addEventListener("click", () => {
      expanded = !expanded;
      renderPlans();
    });
    cards.push(more);
  }

  // 额外路线单独成组：指定虫洞路线（N）
  const custom = plans.slice(defaultCount);
  if (custom.length > 0) {
    const groupTitle = document.createElement("div");
    groupTitle.className = "plan-group-title";
    groupTitle.textContent = isEnglish()
      ? `Custom wormhole routes (${custom.length})`
      : `指定虫洞路线（${custom.length}）`;
    cards.push(groupTitle);
    for (const plan of custom) {
      cards.push(buildPlanCard(plan, plans.indexOf(plan)));
    }
  }

  ui.plans.replaceChildren(...cards);
  syncWormholeIcons();
}

/** 一张方案卡：类型、统计、游隙冒险的出口/风险、已避开提示与途经恒星。 */
function buildPlanCard(plan: RoutePlan, index: number): HTMLElement {
  const card = document.createElement("button");
  card.type = "button";
  card.className = index === selected ? "plan-card on" : "plan-card";
  card.disabled = locked();
  card.setAttribute("aria-pressed", String(index === selected));

  const shown = shownStats(plan);
  const shownSegments = segmentsOf(plan);
  const head = document.createElement("span");
  head.className = "plan-head";
  const title = document.createElement("span");
  title.className = "plan-title";
  if (shown.foldCount > 0) title.append(routeIcon("fold"));
  const kinds = wormholeKindCounts(shownSegments);
  for (const kind of kinds.keys()) {
    title.append(createWormholeSvg(kind, { size: 18 }));
  }
  const name = document.createElement("span");
  name.className = "plan-name";
  name.textContent = t(PLAN_LABELS[plan.kind] ?? PLAN_LABELS.alternative);
  title.append(name);
  if (plan.kind === "adventure") {
    const risk = document.createElement("span");
    risk.className = "plan-tag risk";
    risk.textContent = isEnglish() ? "Risky" : "有风险";
    title.append(risk);
  }
  head.append(title);

  const stats = document.createElement("span");
  stats.className = "plan-stats";
  stats.textContent = planStatsText(plan, shownSegments);

  card.append(head, stats);
  if (!plan.adventure) {
    const budget=document.createElement("span");
    const score=comparison(plan);
    const report=trafficReport(plan,trafficAt);
    const delta=plans[selected]&&!plans[selected].adventure?planSeconds(plan)-planSeconds(plans[selected]):0;
    budget.className="plan-estimate";
    const change=Math.abs(delta)<.5?"":" ("+(delta>0?"+":"−")+waitText(Math.abs(delta))+")";
    const compare=guidance.priority==="cost"?(isEnglish()?"Cost ":"费用 ")+score.cost.toFixed(1)
      :guidance.priority==="safe"?(isEnglish()?"Risk ":"风险 ")+(report?.risk??score.risk).toFixed(1)
      :(isEnglish()?"Energy ":"能耗 ")+score.energy.toFixed(1);
    budget.textContent=(isEnglish()?"Wait ":"预计等待 ")+waitText(planSeconds(plan)+systemSeconds())+change+" · "+compare;
    budget.title=isEnglish()?"Relative estimates, no charge":"比较指数，仅供选线参考";
    card.append(budget);
    if(report){
      const {worst,steps,risk}=report;
      const status=document.createElement("span");
      status.className="corridor-condition";
      status.dataset.level=String(worst.level);
      const path=(j:typeof worst)=>nameOf(j.segment.from)+" → "+nameOf(j.segment.to);
      const detail=worst.level?" · "+path(worst):"";
      status.textContent=trafficLabel(worst,isEnglish())+detail+(guidance.priority==="safe"?"":(isEnglish()?" · Risk ":" · 风险 ")+risk.toFixed(1));
      status.title=(isEnglish()?"Local simulation · relative risk":"本地模拟 · 风险为相对指数")+"\n"+steps.map(j=>path(j)+" · "+trafficLabel(j,isEnglish())+" · "+j.risk.toFixed(2)).join("\n");
      card.append(status);
    }
  }

  if (plan.kind === "adventure" && plan.adventure) {
    const reveal = isAdventureRevealed(plan) && adventureReveal
      ? { exitId: adventureReveal.exitId, segments: adventureReveal.segments }
      : null;
    for (const line of adventureDetailText(plan, reveal, flightEstimate)) {
      const detail = document.createElement("span");
      detail.className = "plan-stats";
      detail.textContent = line;
      card.append(detail);
    }
  }

  if (plan.avoidedWormholes > 0) {
    const avoided = document.createElement("span");
    avoided.className = "plan-stats plan-avoided";
    avoided.textContent = isEnglish()
      ? `Avoided ${plan.avoidedWormholes} unavailable wormhole${plan.avoidedWormholes === 1 ? "" : "s"}`
      : `已避开 ${plan.avoidedWormholes} 个不可用虫洞`;
    card.append(avoided);
  }

  const viaIds = isAdventureRevealed(plan) ? shownSegments.slice(1).map(s => s.from) : plan.via;
  if (viaIds.length > 0) {
    const via = document.createElement("span");
    via.className = "plan-via";
    const names = viaIds.map(nameOf);
    const shownVia = names.length > 4 ? `${names.slice(0, 4).join(" · ")} …` : names.join(" · ");
    via.textContent = `${isEnglish() ? "via" : "途经"} ${shownVia}`;
    card.append(via);
  }

  card.addEventListener("click", () => choosePlan(index));
  return card;
}

/** 方案里用到的虫洞按类型计数（星门 / 游隙 / 限制级…）。 */
function wormholeKindCounts(segments: readonly Segment[]): Map<WormholeKind, number> {
  const counts = new Map<WormholeKind, number>();
  for (const segment of segments) {
    if (segment.type !== "wormhole") continue;
    const kind = segment.wormholeKind ?? "stable";
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return counts;
}

export interface AdventureRevealView {
  exitId: string;
  segments: readonly Segment[];
}

/** 方案卡统计行：只按给定航段计算，不读全局状态（便于测试揭晓前后的同一套规则）。 */
export function planStatsText(plan: RoutePlan, segments: readonly Segment[] = plan.segments): string {
  const shown = statsOfSegments(segments);
  const kinds = wormholeKindCounts(segments);
  const kindParts: string[] = [];
  for (const [kind, count] of kinds) {
    const label = WORMHOLE_KIND_LABELS[kind];
    kindParts.push(isEnglish() ? `${label.en} ${count}` : `${label.zh} ${count}`);
  }
  const wormText = shown.wormholeCount > 0 && kindParts.length > 0
    ? (isEnglish()
      ? `wormholes ${shown.wormholeCount} (${kindParts.join(", ")})`
      : `虫洞 ${shown.wormholeCount} 次（${kindParts.join("、")}）`)
    : (isEnglish() ? "wormholes 0" : "虫洞 0 次");
  return isEnglish()
    ? `cruise ${distanceSummary("cruise", shown)} · fold ${distanceSummary("fold", shown)} (${shown.foldCount}) · ${wormText}`
    : `巡航 ${distanceSummary("cruise", shown)} · 折跃 ${distanceSummary("fold", shown)}（${shown.foldCount} 次）· ${wormText}`;
}

/** 游隙方案卡的附加两行：未揭晓只给出口未知与耗时范围；揭晓后给出口与整条路线耗时。 */
export function adventureDetailText(plan: RoutePlan, reveal: AdventureRevealView | null, estimate=(f:Flight)=>f.duration): string[] {
  if (plan.kind !== "adventure" || !plan.adventure) return [];
  if (reveal) {
    return [
      isEnglish() ? `Exit ${nameOf(reveal.exitId)}` : `出口 ${nameOf(reveal.exitId)}`,
      isEnglish()
        ? `Estimated time ${formatDuration(estimate(buildFlight([...reveal.segments], 1)))}`
        : `预计耗时 ${formatDuration(estimate(buildFlight([...reveal.segments], 1)))}`,
    ];
  }
  const adv = plan.adventure;
  const durations = adv.candidates.map((candidate) => estimate(buildFlight(candidate.segments, 1)));
  const min = Math.min(...durations);
  const max = Math.max(...durations);
  return [
    isEnglish()
      ? `Exit unknown (${adv.candidates.length} candidate${adv.candidates.length === 1 ? "" : "s"})`
      : `出口未知（候选 ${adv.candidates.length} 个）`,
    isEnglish()
      ? `Estimated time ${formatDuration(min)}–${formatDuration(max)}`
      : `预计耗时 ${formatDuration(min)}–${formatDuration(max)}`,
  ];
}

/** #info 的统计行：段数与总距离只取传入的展示航段（揭晓前是前缀）。 */
export function routeInfoText(
  planCount: number,
  segments: readonly Segment[],
  hidden: boolean,
): string {
  const hops = segments.length;
  const total = formatDistance(statsOfSegments(segments).totalDistanceLy, getUnit());
  const base = isEnglish()
    ? `${planCount} plan${planCount === 1 ? "" : "s"} · ${total} in ${hops} segment${hops === 1 ? "" : "s"}${hidden ? " · exit unknown" : ""}`
    : `${planCount} 条方案 · 共 ${hops} 段，${total}${hidden ? " · 出口未知" : ""}`;
  return planCount < 3
    ? `${base} · ${isEnglish() ? "raise the single-leg range for more" : "调大单段航程半径可解锁更多"}`
    : base;
}

/** HUD 段数：游隙未揭晓时隐藏总段数（中英文都是 1/?）。 */
export function hudLegText(legIndex: number, legCount: number, hidden: boolean, legNote = ""): string {
  return `${legIndex + 1}/${hidden ? "?" : legCount}${legNote}`;
}

/** 时长文案：秒 / 分秒。 */
function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${m}m ${sec}s`;
}

/** 航段列表（按选中方案）。 */
function renderSegments(): void {
  if (!ui) return;

  const unit = getUnit();
  const plan = current();
  const shown = plan ? shownStats(plan) : null;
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

  for (const segment of segmentsOf(plan)) {
    const row = document.createElement("div");
    row.className = `seg ${segment.type}`;

    const leg = document.createElement("span");
    const typeText = segment.type === "wormhole"
      ? t(wormholeTypeLabel(segment.wormholeKind ?? "stable"))
      : t(TYPE_LABELS[segment.type]);
    leg.textContent = `${nameOf(segment.from)} → ${nameOf(segment.to)}　${typeText}`;

    const distance = document.createElement("span");
    // 虫洞不吃距离：显示两端星的真实直线距离，总距离只统计真正飞过的巡航 + 折跃
    distance.textContent = segment.type === "wormhole"
      ? `${isEnglish() ? "spans" : "跨越"} ${formatDistance(segment.spanLy, unit)}`
      : formatDistance(segment.distanceLy, unit);

    row.append(leg, distance);
    rows.push(row);
  }

  // 游隙还没揭晓：只画到入口，下一段出口未知
  if (plan?.kind === "adventure" && plan.adventure && adventureHidden(plan)) {
    const row = document.createElement("div");
    row.className = "seg wormhole unknown";
    const leg = document.createElement("span");
    leg.textContent = isEnglish()
      ? `? exit unknown (${plan.adventure.candidates.length} candidate${plan.adventure.candidates.length === 1 ? "" : "s"})`
      : `? 出口未知（候选 ${plan.adventure.candidates.length} 个）`;
    const distance = document.createElement("span");
    distance.textContent = "?";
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
    travelValue.textContent = formatDistance(shown?.totalDistanceLy ?? 0, unit);
    travel.append(travelLabel, travelValue);
    rows.push(travel);

    if ((shown?.foldCount ?? 0) > 0) {
      const fold = document.createElement("div");
      fold.className = "seg total fold";
      const foldLabel = document.createElement("span");
      foldLabel.textContent = t(ROUTE_MESSAGES.foldDistance);
      const foldValue = document.createElement("span");
      foldValue.textContent = `${formatDistance(shown?.foldDistanceLy ?? 0, unit)} · ${shown?.foldCount ?? 0}`;
      fold.append(foldLabel, foldValue);
      rows.push(fold);
    }

    const wormholes = segmentsOf(plan).filter((segment) => segment.type === "wormhole");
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
  const summary = document.getElementById("search-target");
  if (summary) {
    const target = systemTarget();
    summary.hidden = !target;
    if (target) {
      const note = mode === "system" ? (isEnglish() ? "  ·  Static orbits" : "  ·  静态轨道示意") : "";
      const label = nameOf(fromId) + " → " + (isEnglish() ? target.nameEn : target.nameZh) + note;
      if (summary.textContent !== label) summary.textContent = label;
    }
  }

  if (message) {
    ui.info.textContent = t(message);
    return;
  }

  if (fromId === toId && !stops.length) {
    ui.info.textContent = sameStarSystem()
      ? `${t(ROUTE_MESSAGES.inSystem)} · ${formatSystemDistance(systemDistanceAu(), "ly")}`
      : t(ROUTE_MESSAGES.sameStar);
    return;
  }

  const plan = current();
  if (!plan || (!plan.adventure && plan.segments.length === 0)) {
    ui.info.textContent = `${t(ROUTE_MESSAGES.unreachable)} · ${isEnglish() ? "try a larger single-leg range" : "试试调大单段航程半径"}`;
    return;
  }

  const shownSegments = segmentsOf(plan);
  const hidden = adventureHidden(plan);
  ui.info.textContent = routeInfoText(plans.length, shownSegments, hidden);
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
function refreshStops(): void {
  if (!ui) return;
  const busy = locked() || sysTimer !== null;
  const en = isEnglish();
  const panel = document.getElementById("sim-stops")!;
  const reason = selection.length ? (en ? "Clear manual gates to add waypoints" : "清除指定虫洞后可添加途经点") : "";
  panel.hidden = busy && !stops.length;
  stopEditor(panel, SORTED.map(s => s.id), stops, next => {
    if (locked() || sysTimer !== null || selection.length) return;
    stops = next;
    restartRoute();
  }, busy ? stops.map(nameOf).join(" → ") : reason);
  for (const field of [ui.from, ui.to, ui.sub, ui.radius]) field.disabled = busy;
  document.getElementById("wormhole-panel")!.hidden = !!stops.length;
  ui.call.disabled = busy || (!!stops.length && !plans.length);
}

function setGoLabel(): void {
  if (!ui) return;
  const state = goButtonState(raf !== null, flightActive(), sysTimer !== null);
  ui.go.textContent = sysTimer!==null?(isEnglish()?"Approach":"进近中"):state.key === "pause"
    ? (isEnglish() ? "Pause" : "暂停")
    : state.key === "resume"
      ? (isEnglish() ? "Resume" : "继续")
      : (isEnglish() ? "Start" : "开始");
  refreshStops();
  navigation?.refresh();
  ui.go.disabled = state.disabled || (!!stops.length && !plans.length);
  if(navigation){
    navigation.play.textContent=ui.go.textContent;
    navigation.play.disabled=ui.go.disabled;
  }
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

/** 虫洞常驻图标：四条虫洞的端点 + 当前方案用到的虫洞 + 自选序列的序号。 */
function syncWormholeIcons(): void {
  if (!map) return;
  const account = routeAccount();
  const orderOf = new Map<string, number>();
  selection.forEach((step, index) => orderOf.set(step.wormholeId, index + 1));

  const markers: WormholeMarker[] = [];
  for (const hole of WORMHOLES) {
    const order = orderOf.get(hole.id);
    if (hole.kind === "natural") {
      const marker: WormholeMarker = { id: hole.id, kind: hole.kind, starId: hole.from, side: "from" };
      if (order !== undefined) marker.order = order;
      markers.push(marker);
      continue;
    }
    if (!hole.to) continue;
    const locked = hole.kind === "restricted" && !canUseWormhole(hole.kind, account).ok;
    for (const side of ["from", "to"] as const) {
      const starId = side === "from" ? hole.from : hole.to;
      const peerId = side === "from" ? hole.to : hole.from;
      const marker: WormholeMarker = { id: hole.id, kind: hole.kind, starId, side, peerId };
      if (locked) marker.locked = true;
      if (order !== undefined) marker.order = order;
      markers.push(marker);
    }
  }

  const active = new Set<string>(selection.map((step) => step.wormholeId));
  for (const segment of segmentsOf(current())) {
    if (segment.type === "wormhole" && segment.wormholeId) active.add(segment.wormholeId);
  }
  map.setWormholes(markers, [...active]);
  const plan = current();
  map.setUnknownExit(adventureHidden(plan) && plan?.adventure ? plan.adventure.entryId : null);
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

  const items: { cls: string; zh: string; en: string; kind?: WormholeKind }[] = [
    { cls: "cruise", zh: "巡航", en: "Cruise" },
    { cls: "fold", zh: "折跃", en: "Fold" },
    { cls: "worm", zh: "星门", en: "Star Gate", kind: "stable" },
    { cls: "worm", zh: "游隙", en: "Drift Rift", kind: "natural" },
    { cls: "worm", zh: "检修门", en: "Maintenance Gate", kind: "maintenance" },
    { cls: "worm", zh: "限制级虫洞", en: "Restricted Wormhole", kind: "restricted" },
    { cls: "direct", zh: "三维直线", en: "3D direct" },
  ];

  const nodes = items.map((item) => {
    const span = document.createElement("span");
    span.className = "legend-item";
    span.setAttribute("role","listitem");
    const marker = item.kind
      ? createWormholeSvg(item.kind, { size: 18, title: isEnglish() ? item.en : item.zh })
      : item.cls === "fold"
        ? routeIcon("fold")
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

  ui.legendItems.replaceChildren(...nodes);
}

// —— 自选虫洞序列（任务 5） ——

const SELECTION_CLEARED: Bilingual = {
  zh: "起终点已变，虫洞选择已清空",
  en: "Route changed; wormhole selection cleared.",
};

function isNaturalStep(step: WormholeStep): boolean {
  return wormholeOf(step.wormholeId)?.kind === "natural";
}

/** 虫洞序列区：每行 [序号][图标][名称 A→B][上移][下移][移除] + 添加虫洞下拉 + 生成/清除按钮。 */
function renderWormholeList(): void {
  if (!ui) return;
  refreshStops();
  const en = isEnglish();
  const rows: HTMLElement[] = [];
  if (selection.length === 0) {
    const empty = document.createElement("div");
    empty.className = "worm-selected-empty";
    empty.textContent = en ? "No wormholes selected" : "未选择虫洞";
    rows.push(empty);
  }
  selection.forEach((step, index) => {
    const hole = wormholeOf(step.wormholeId);
    if (!hole) return;
    const row = document.createElement("div");
    row.className = "worm-selected-row";
    row.dataset.id = hole.id;
    const num = document.createElement("span");
    num.className = "worm-order";
    num.textContent = String(index + 1);
    const icon = createWormholeSvg(hole.kind, { size: 18 });
    const name = document.createElement("span");
    name.className = "worm-name";
    name.textContent = wormholeDirectionName(hole, step.entry);

    const makeBtn = (text: string, label: string, action: () => void): HTMLButtonElement => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pick small worm-btn";
      btn.textContent = text;
      btn.setAttribute("aria-label", label);
      btn.disabled = locked();
      btn.addEventListener("click", action);
      return btn;
    };
    const reverse = makeBtn("⇄", en ? "Reverse direction" : "换方向", () => reverseSelection(index));
    if (hole.kind === "natural") reverse.disabled = true;
    const up = makeBtn("↑", en ? "Move up" : "上移", () => moveSelection(index, -1));
    const down = makeBtn("↓", en ? "Move down" : "下移", () => moveSelection(index, 1));
    const remove = makeBtn("×", en ? "Remove" : "移除", () => removeSelection(index));
    row.append(num, icon, name, reverse, up, down, remove);
    rows.push(row);
  });
  ui.wormList.replaceChildren(...rows);

  const selectedIds = new Set(selection.map((step) => step.wormholeId));
  const options: HTMLOptionElement[] = [];
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = en ? "Add a wormhole…" : "添加虫洞…";
  options.push(placeholder);
  if (selection.length < MAX_CUSTOM_WORMHOLES) {
    const account = routeAccount();
    for (const hole of WORMHOLES) {
      if (selectedIds.has(hole.id)) continue;
      const option = document.createElement("option");
      option.value = hole.id;
      option.textContent = wormholeName(hole);
      option.disabled = !canUseWormhole(hole.kind, account).ok;
      options.push(option);
    }
  }
  ui.wormAdd.replaceChildren(...options);
  ui.wormAdd.value = "";
  ui.wormAdd.disabled = locked() || selection.length >= MAX_CUSTOM_WORMHOLES;
  ui.wormApply.disabled = locked() || selection.length === 0;
  ui.wormClear.disabled = locked() || selection.length === 0;
  ui.wormApply.textContent = en ? "Build custom routes" : "按所选虫洞生成路线";
  ui.wormClear.textContent = en ? "Clear selection" : "清除选择";
}

/** 选择变化后：重算方案、重刷面板与星图。 */
function afterSelectionChange(): void {
  solve(false);
  renderPlans();
  renderSegments();
  renderInfo();
  renderWormholeList();
}

/** 地图上点虫洞图标：点一端 = 以这一端为入口；再点另一端换方向；再点同端取消。 */
function toggleWormhole(id: string, side: WormholeEntrySide): void {
  if (stops.length) {
    message = { zh: "请先移除途经点再指定虫洞，原路线已保留。", en: "Remove waypoints before selecting manual gates. Route kept." };
    renderInfo();
    return;
  }
  if (locked()) return;
  const hole = wormholeOf(id);
  if (!hole) return;
  const deny = wormholeDenyMessage(hole);
  if (deny) {
    message = deny;
    renderInfo();
    return;
  }

  const entry: WormholeEntrySide = hole.kind === "natural" ? "from" : side;
  const index = selection.findIndex((step) => step.wormholeId === id);
  if (index >= 0) {
    if (selection[index]!.entry === entry) selection.splice(index, 1);
    else selection[index] = { wormholeId: id, entry };
  } else {
    if (selection.length >= MAX_CUSTOM_WORMHOLES) {
      message = CUSTOM_REASON_MESSAGES.tooMany;
      renderInfo();
      return;
    }
    const step: WormholeStep = { wormholeId: id, entry };
    const naturalIndex = selection.findIndex((item) => isNaturalStep(item));
    if (naturalIndex >= 0) selection.splice(naturalIndex, 0, step);
    else selection.push(step);
  }
  message = null;
  afterSelectionChange();
}

/** 换方向：只切换进入端，不改变序列顺序（游隙只有唯一入口，不能换向）。 */
function reverseSelection(index: number): void {
  if (locked()) return;
  const step = selection[index];
  if (!step) return;
  const hole = wormholeOf(step.wormholeId);
  if (!hole || hole.kind === "natural" || !hole.from || !hole.to) return;
  selection[index] = {
    wormholeId: step.wormholeId,
    entry: step.entry === "from" ? "to" : "from",
  };
  message = null;
  afterSelectionChange();
}

/** 上移 / 下移：游隙只能排在最后，不能越过其他虫洞。 */
function moveSelection(index: number, dir: -1 | 1): void {
  if (locked()) return;
  const target = index + dir;
  if (target < 0 || target >= selection.length) return;
  if (dir < 0 && isNaturalStep(selection[index]!)) {
    message = CUSTOM_REASON_MESSAGES.naturalNotLast;
    renderInfo();
    return;
  }
  if (dir > 0 && isNaturalStep(selection[target]!)) {
    message = CUSTOM_REASON_MESSAGES.naturalNotLast;
    renderInfo();
    return;
  }
  const tmp = selection[index]!;
  selection[index] = selection[target]!;
  selection[target] = tmp;
  message = null;
  afterSelectionChange();
}

function removeSelection(index: number): void {
  if (locked()) return;
  if (index < 0 || index >= selection.length) return;
  selection.splice(index, 1);
  message = null;
  afterSelectionChange();
}

function clearSelection(): void {
  if (locked() || selection.length === 0) return;
  selection = [];
  message = null;
  afterSelectionChange();
}

/** “按所选虫洞生成路线”：成功选中第一条指定虫洞路线，失败把原因写在状态行。 */
function generateCustom(): void {
  if (locked()) return;
  if (selection.length === 0) {
    message = CUSTOM_REASON_MESSAGES.empty;
    renderInfo();
    return;
  }
  message = null;
  const reason = solve(false);
  if (reason ?? plans.length <= defaultCount) {
    message = CUSTOM_REASON_MESSAGES[reason ?? "unreachable"];
    renderInfo();
    renderWormholeList();
    return;
  }
  selected = defaultCount;
  applyMap();
  renderPlans();
  renderSegments();
  renderInfo();
  renderWormholeList();
}

/** 起终点变化时清空选择；返回是否真的清过（用于状态行说明）。 */
function clearSelectionOnRouteChange(): boolean {
  if (selection.length === 0) return false;
  selection = [];
  return true;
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
  navigation?.localize();
  setTimeScale(timeScale);
  if (flight && fstate) renderHud(frameOf(fstate));

  solve(false);
  renderPlans();
  renderSegments();
  renderInfo();
  renderLegend();
  renderWormholeList();
  setGoLabel();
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

export function locateSimulation(): boolean {
  if (!flightActive() && sysTimer === null) return false;
  document.getElementById("plan-link")?.click();
  if (mode === "system") sysView?.locate();
  else map?.setFollow(true);
  return true;
}

function currentPage(): string {
  return document.querySelector<HTMLElement>("main")?.dataset.page ?? "home";
}

export function remainingText(frame: FlightFrame, hidden: boolean): string {
  const label = hidden ? " · " + t({ zh: "到游隙入口", en: "To Rift entrance" }) : "";
  return formatDistance(frame.remainingLy, getUnit()) + label;
}

// 隐藏阶段用零跨度的入口占位。全程缩放、镜头平移和距离计算都接触不到出口。
export function departureFlight(plan: RoutePlan, seed: number): Flight {
  const adv = plan.adventure;
  if (!adv) return buildFlight(plan.segments, seed);
  return buildFlight([...plan.segments, {
    type: "wormhole", wormholeKind: "natural", wormholeId: adv.naturalId,
    from: adv.entryId, to: adv.entryId, distanceLy: 0, spanLy: 0, cost: 0,
  }], 1); // 固定速度曲线，抽签时间不会改变同一时刻的 HUD。
}

export function crossedRift(plan: RoutePlan, frame: FlightFrame): boolean {
  if (!plan.adventure) return false;
  const index = plan.adventure.naturalLegIndex;
  return frame.legIndex > index || (frame.legIndex === index &&
    (frame.phase === "worm-exit" || frame.phase === "worm-settle"));
}

// 两条时间线的前缀缩放可能不同，按阶段边界对齐，不能直接复用 t。
export function revealedState(plan: RoutePlan, segments: Segment[], seed: number, skip: boolean): FlightState {
  const full = buildFlight(segments, seed);
  if (skip) return skipToEnd(initialState(full));
  const leg = full.legs[plan.adventure!.naturalLegIndex];
  const exit = leg.phases.find(span => span.phase === "worm-exit")!;
  return { flight: full, t: leg.start + exit.start + 1e-9, arrived: false };
}

/** 游隙出口揭晓：整条路线（含出口之后）画到星图上，清掉 ?，并立即重绘所有数字。 */
function revealAdventure(skip = false): void {
  if (!adventureReveal || adventureReveal.revealed) return;
  adventureReveal.revealed = true;
  fstate = revealedState(adventureReveal.plan, adventureReveal.segments, flight!.seed, skip);
  flight = fstate.flight;
  const book = loadBook();
  if (book.current?.status === "flying") {
    commitBook({ ...book, current: { ...book.current, landedAt: adventureReveal.exitId } });
  }
  if (map) {
    const from = BY_ID.get(fromId);
    const to = BY_ID.get(toId);
    const direct = from && to ? distanceLy(from, to) : 0;
    map.setPlans(plans.map((plan) => segmentsOf(plan)), selected, direct, labeledStars());
    map.setUnknownExit(null);
  }
  renderPlans();
  renderSegments();
  renderInfo();
  const frame = frameNow();
  if (frame) renderHud(frame, true);
}

function waitText(seconds:number) {
  return formatDuration(Math.ceil(Math.max(0,seconds)-1e-7));
}
function flightEstimate(f:Flight) {
  return playbackDurations(f,guidance).reduce((sum,v)=>sum+v,0);
}
function planSeconds(plan:RoutePlan){
  return flightEstimate(departureFlight(plan,1));
}
function systemSeconds(){
  if (!systemTarget())return 0;
  const f=buildSystemFlight(systemDistanceAu(),1);
  return playbackDurations(f,guidance,true)[0]+(!sameStarSystem()&&!prefersReducedMotion()?SYSTEM_SWITCH_MS/1000:0);
}
function changeView(value:string){
  if(!map)return;
  if(value==="free"||value==="overview"){
    map.setFollow(false);
    if(value==="overview")map.fitRoute();
    navigation?.mode(value);
  }else if(value==="oblique"||value==="fixed"||value==="heading"){
    guidance.style=value;
    saveGuidance();
    if(flightActive()&&mode==="star")map.setFollow(true);
  }
}
function updateTransferNotice(frame:FlightFrame,seconds:number[]){
  if(!navigation||!flight||!fstate)return;
  const alert=navigation.alert;
  if(watching!==-1&&(frame.legIndex>watching||frame.arrived)){
    map?.finishWatching();watching=-1;
  }
  const upcoming=flight.legs.find(l=>l.index>=frame.legIndex&&l.type!=="cruise");
  if(mode!=="star"||follow||!upcoming||guidance.effects==="skip"||guidance.notice==="off"||frame.arrived){
    alert.hidden=true;return;
  }
  const until=playbackLeft(fstate,seconds,upcoming.index);
  if(until>5){alert.hidden=true;return}
  if(noticeLeg===upcoming.index)return;
  noticeLeg=upcoming.index;
  const watch=()=>{
    watching=upcoming.index;
    map?.watchTransfer();
    alert.hidden=true;
  };
  if(guidance.notice==="auto"){watch();return}
  alert.replaceChildren((upcoming.type==="fold"?t(LEG_TYPE_LABELS.fold):t(WORMHOLE_KIND_LABELS[upcoming.wormholeKind??"stable"]))+(isEnglish()?" ahead":"即将开始"));
  alert.hidden=false;
  const button=(text:string,fn:()=>void)=>{
    const b=document.createElement("button");b.type="button";b.className="pick small";
    b.textContent=text;b.onclick=fn;alert.append(b);
  };
  if(guidance.notice==="ask")button(isEnglish()?"Watch":"临时观看",watch);
  button("×",()=>{alert.hidden=true});
}

function startLoop(): void {
  if (raf !== null || !flight || !fstate) return;
  running = true;
  lastTs = performance.now();
  raf = window.requestAnimationFrame(tick);
  document.dispatchEvent(new Event("astra:simulation"));
}

let budgetCache:{flight:Flight;key:string;times:ReturnType<typeof playbackDurations>}|undefined;
function flightBudget(flight:Flight){
  const key=[mode,guidance.pace,guidance.effects,guidance.wormView,guidance.foldView,guidance.rate,guidance.cruiseSpeed].join("/");
  if(!budgetCache||budgetCache.flight!==flight||key!==budgetCache.key){
    budgetCache={flight,key,times:playbackDurations(flight,guidance,mode==="system")};
  }
  return budgetCache.times;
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

  const durations=flightBudget(flight);
  fstate = playFor(fstate, durations, dt);
  let frame = frameOf(fstate);
  if (mode === "star" && adventureReveal && !adventureReveal.revealed
      && adventureReveal.plan === current() && crossedRift(adventureReveal.plan, frame)) {
    revealAdventure();
    frame = frameOf(fstate);
  }
  progress = frame.overall;
  peakSpeed = Math.max(peakSpeed, frame.speedLyPerSec);
  const look=frameOf(playFor(fstate!,durations,2));
  if (mode === "system") {
    sysView?.frame(frame, tailOf(frame),look.pathT);
  } else {
    map?.placeFlight(frame, dt,look);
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
  document.dispatchEvent(new Event("astra:simulation"));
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
    follow=true;
    beginSystemFlight();
    return;
  }

  // 上一趟是系内段：先把视图收掉，回到星际场景再起飞
  if (mode === "system") {
    stopFlight();
    applyMap();
  }

  const plan = current();
  if (!plan || (!plan.adventure && plan.segments.length === 0)) return;

  stopLoop();
  if (progress >= 1) {
    flight = null;
    fstate = null;
    progress = 0;
  }

  message = null;
  renderInfo();

  // 游隙冒险路线：出发时用出发时间作种子抽出口，整条路线就此固定；重新出发才重抽。
  adventureReveal = null;
  if (plan.kind === "adventure" && plan.adventure) {
    const adv = plan.adventure;
    const natural = wormholeOf(adv.naturalId);
    const seed = Date.now();
    const exitId = natural
      ? resolveNaturalExit(natural, seed, (id) => adv.candidates.some((c) => c.exitId === id))
      : null;
    const candidate = exitId ? adv.candidates.find((c) => c.exitId === exitId) : null;
    if (exitId && candidate) {
      adventureReveal = { plan, exitId, segments: candidate.segments, revealed: false };
    } else return;
    applyMap();
    renderInfo();
    renderSegments();
  }

  // 普通航线每次出发用新 seed，暂停后沿用原来的 fstate
  flight = departureFlight(plan, Date.now());
  fstate = initialState(flight);
  progress = 0;
  peakSpeed = 0;
  setTimeScale(guidance.rate);
  noticeLeg = watching = -1;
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
  map?.placeFlight(frame);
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
  if (sysTimer !== null || simulationBlocked()) return;
  if (!flightActive() || !fstate || !flight) return;
  stopLoop();
  fstate = skipToEnd(fstate);
  progress = 1;
  if (adventureReveal && !adventureReveal.revealed) revealAdventure(true);
  const frame = frameOf(fstate);
  if (mode === "system") {
    sysView?.frame(frame, 0);
  } else {
    map?.placeFlight(frame);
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
  timeScale = rates.includes(next)?next:1;
  if(guidance.rate!==timeScale){
    guidance.rate=timeScale;
    saveGuidance();
    renderPlans();
    if(fstate)renderHud(frameOf(fstate),true);
  }
  if (!ui) return;
  navigation?.refresh();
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

  const book = loadBook();
  const finished = arriveVoyage(book, Date.now());
  commitBook(finished);
  simulationId = undefined;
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
  renderWormholeList();
  // solve(true) 会停表并清零进度，按钮文案要跟着回到“开始”。
  setGoLabel();
}

function inspectTraffic(){
  const dialog=document.createElement("dialog");
  dialog.id="route-weather";
  const tr=(zh:string,en:string)=>isEnglish()?en:zh;
  const heading=document.createElement("header");
  const title=document.createElement("strong");
  title.textContent=tr("航道路况","Lane conditions");
  const close=document.createElement("button");
  close.textContent=tr("返回","Back");
  close.onclick=()=>dialog.close();
  heading.append(title,close);
  const note=document.createElement("p");
  const at=Date.now(),plan=current();
  const report=plan&&trafficReport(plan,at);
  const fmt=(n:number)=>n.toFixed(1);
  dialog.append(heading,note);
  if(!plan||!report||mode==="system"||sameStarSystem()){
    note.textContent=plan?.adventure?tr("游隙出口未定，不提供整条航线的风险估算。","No end-to-end estimate for an uncertain rift exit."):
      tr("请先选择有明确起点与终点的星际航线。","Choose an interstellar route with known endpoints.");
  }else{
    note.textContent=tr("本地巡航模拟 · 每 5 分钟更新。流量、航程与通行方式共同影响风险指数。数值越低，风险越小。",
      "Local simulation · 5-minute windows. Traffic, distance and travel mode affect risk. Lower is safer.");
    const total=document.createElement("b");
    total.textContent=tr("当前方案 · 风险 ","Selected · Risk ")+fmt(report.risk)+" · "+waitText(planSeconds(plan));
    dialog.append(total);
    for(const step of report.steps){
      const row=document.createElement("section");
      row.dataset.level=String(step.level);
      const label=document.createElement("b");
      label.textContent=nameOf(step.segment.from)+" → "+nameOf(step.segment.to);
      const line=document.createElement("span");
      const way=step.segment.type==="cruise"?tr("巡航","Cruise"):step.segment.type==="fold"?t(LEG_TYPE_LABELS.fold):tr("虫洞","Wormhole");
      line.textContent=way+" · "+trafficLabel(step,isEnglish())+
        tr(" · 流量 "," · Flow ")+Math.round(step.density*100)+tr("% · 风险 ","% · Risk ")+fmt(step.risk);
      const outlook=document.createElement("small");
      outlook.textContent=[5,15].map(m=>"+"+m+tr(" 分 "," min ")+trafficLabel(conditions(step.segment,at+60000*m),isEnglish())).join("    /    ");
      row.append(label,line,outlook);dialog.append(row);
    }
    // Suggestions are only among already validated routes. No custom wormhole
    // choice, active order or unrevealed adventure can be replaced here.
    const candidates=plans.slice(0,defaultCount).map((p,index)=>({index,p,risk:trafficReport(p,at)?.risk??Infinity}));
    const best=candidates.sort((a,b)=>a.risk-b.risk)[0];
    const advice=document.createElement("p");
    if(locked()||sysTimer!==null||loadBook().current||selected>=defaultCount){
      advice.textContent=tr("当前仅查看路况，保留已选航程。","Advisory only. Your itinerary is unchanged.");
    }else if(best&&best.risk<report.risk){
      advice.textContent=tr("可选低风险航线 · ","Lower-risk option · ")+fmt(best.risk)+" · "+waitText(planSeconds(best.p))+
        "\n"+[fromId,...best.p.segments.map(s=>s.to)].map(nameOf).join(" → ");
      const pick=document.createElement("button");pick.id="select-safer";
      pick.textContent=tr("选用这条航线","Select this route");
      pick.onclick=()=>{
        if(plan===current()&&plans[best.index]===best.p&&!locked()&&sysTimer===null&&!loadBook().current){
          if(Math.floor(at/interval)!==Math.floor(Date.now()/interval)){dialog.close();inspectTraffic();return}
          if(best.index>=5)expanded=true;
          trafficAt=at;
          choosePlan(best.index);
        }
        dialog.close();
      };
      dialog.append(advice,pick);
    }else advice.textContent=tr("当前方案在常规候选中风险最低。","Lowest risk among the regular options.");
    if(!advice.parentNode)dialog.append(advice);
  }
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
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
  adventureReveal = null;
  // 已到站时切换方案：清掉结束帧、回到起点，避免飞船出现在旧方案终点。
  if (progress >= 1) stopFlight();
  applyMap();
  renderPlans();
  renderSegments();
  renderInfo();
  renderWormholeList();
}

export function focusSearchObject(starId: string | null): void {
  map?.focusObject(starId);
}

// Search changes only an editable simulation. Never replan a pickup or a flight.
export function planFromSearch(starId: string, targetId: string, origin: boolean, replace: boolean) {
  if (!ui || !BY_ID.has(starId) || (targetId && findTarget(targetId)?.starId !== starId)) return "invalid";
  if (locked() || sysTimer !== null || loadBook().current) return "busy";
  const nextFrom = origin ? starId : fromId;
  const nextTo = origin ? toId : starId;
  const nextSub = origin ? subId : targetId;
  if (nextFrom === nextTo && !nextSub && !stops.length) return "same";
  const changed = nextFrom !== fromId || nextTo !== toId || nextSub !== subId;
  if (changed && !replace && (stops.length || selection.length || selected !== 0 || subId || fromId !== "sun" || toId !== "sirius")) {
    return "confirm";
  }
  if (changed) {
    fromId = nextFrom;
    toId = nextTo;
    subId = nextSub;
    ui.from.value = fromId;
    ui.to.value = toId;
    fillSubs();
    clearSelectionOnRouteChange();
    restartRoute({ keepOrder: true });
  }
  return "ok";
}

function chooseFrom(id: string): void {
  fromId = id;
  if (ui) ui.from.value = id;
  const hadSelection = clearSelectionOnRouteChange();
  restartRoute();
  if (hadSelection) {
    message = SELECTION_CLEARED;
    renderInfo();
  }
}

/** 首页订单浮层点「当前订单」：把起终点与方案换回订单上记的那一趟。
 *  只做「换选」这一件事，不启动飞行；在飞或过渡期时不动，避免打断。 */
export function restoreVoyageRoute(
  nextFrom: string,
  nextTo: string,
  nextSub: string | undefined,
  planKind: string,
  via: string[] = [],
): void {
  if (locked() || sysTimer !== null) return;
  if (!BY_ID.has(nextFrom) || !BY_ID.has(nextTo)) return;

  restoring = true;
  try {
    const sameStops = stops.join("|") === via.join("|");
    stops = [...via];
    const sameTarget = sameStops && fromId === nextFrom && toId === nextTo && (nextSub ?? "") === subId;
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
  const hadSelection = clearSelectionOnRouteChange();
  restartRoute();
  if (hadSelection) {
    message = SELECTION_CLEARED;
    renderInfo();
  }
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
export function initRoute(read:typeof readClearance): void {
  // Checking the entire order history belongs on order changes and commands,
  // not on every frame sampled by the island.
  let inspected:Flight|null=null,inspectedOwner="",blocked=false,sequence=0;
  const invalidate=()=>{inspectedOwner=""};
  document.addEventListener("astra:orders",invalidate);
  window.addEventListener("storage",()=>{
    invalidate();
    if (simulationId && simulationBlocked()) {
      if (running) pauseFlight();
      message={zh:"其他窗口已变更订单，请停止旧模拟后重新查看。",en:"Order changed in another window. Stop the previous simulation before continuing."};
      renderInfo();
    }
  });
  window.addEventListener("focus",invalidate);
  flightSource("simulation",()=>{
    if(!ui || !flight || !fstate || !flightActive() || sysTimer!==null){
      inspected=null;
      return;
    }
    const user=loadAccount().accountNo||"guest";
    const active=flight;
    if(inspected!==active||inspectedOwner!==user){
      if(inspected!==active)sequence++;
      inspected=active;inspectedOwner=user;blocked=simulationBlocked();
    }
    if(blocked)return;
    const f=frameOf(fstate);
    const key="simulation:"+user+":"+sequence+":"+fromId+":"+toId+":"+f.legIndex;
    const follow=()=>{if(flightActive())locateSimulation()};
    const action=(run:()=>void)=>navigateFromIsland(()=>{
      if(flight===active&&flightActive()&&frameOf(fstate!).legIndex===f.legIndex
        &&(loadAccount().accountNo||"guest")===user&&!simulationBlocked())run();
    });
    return {key,title:(running?t({zh:"模拟",en:"Sim"}):t({zh:"模拟暂停",en:"Paused"}))+" · "+ui.hudLeg.textContent,
      notice:navigation?.road.dataset.level==="2"&&!navigation.road.hidden?
        {title:t({zh:"模拟 · 高风险航道，查看路况",en:"Sim · High risk, view traffic"}),action:()=>action(inspectTraffic)}:undefined,
      speed:ui.hudSpeed.textContent??"",eta:navigation?.eta.textContent?.replace(/^(剩余|Wait) /,"")??"—",
      progress:f.overall,paused:!running,locate:()=>action(follow),
      toggle:paused=>action(()=>{if(paused){follow();if(!running)resumeFlight()}else pauseFlight()})};
  });
  readClearance=read;
  // Never reorder a selected itinerary while the user is deciding or flying.
  const updateForecast=()=>{
    const now=Date.now();
    if(document.hidden||!ui||currentPage()!=="route"||Math.floor(trafficAt/interval)===Math.floor(now/interval))return;
    trafficAt=now;
    renderPlans();
    if(fstate)renderHud(frameOf(fstate),true);
  };
  window.setInterval(updateForecast,5000);
  document.addEventListener("astra:page",updateForecast);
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
  const legendItems = document.querySelector<HTMLElement>("#map-legend-items");
  const legendToggle = document.querySelector<HTMLButtonElement>("#map-legend-toggle");
  const plansEl = document.querySelector<HTMLElement>("#plans");
  const segments = document.querySelector<HTMLElement>("#segments");
  const info = document.querySelector<HTMLElement>("#info");
  const wormList = document.querySelector<HTMLElement>("#worm-list");
  const wormAdd = document.querySelector<HTMLSelectElement>("#wormhole-add");
  const wormApply = document.querySelector<HTMLButtonElement>("#wormhole-apply");
  const wormClear = document.querySelector<HTMLButtonElement>("#wormhole-clear");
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
    || !call || !go || !stop || !legendItems || !legendToggle || !plansEl || !segments || !info
    || !wormList || !wormAdd || !wormApply || !wormClear
    || !panel || !panelToggle
    || !hud || !hudTitle || !hudToggle || !hudPhase || !hudSpeed || !hudRemain
    || !hudLeg || !hudSkip || !hudFollow || !hudFollowLabel || hudScales.length === 0
  ) {
    return;
  }

  ui = {
    from, to, sub, radius, radiusOut, call, go, stop,
    map: mapEl, legendItems, plans: plansEl, segments, info, panel, panelToggle,
    hud, hudTitle, hudToggle, hudPhase, hudSpeed, hudRemain, hudLeg,
    hudSkip, hudFollow, hudFollowLabel, hudScales,
    systemMap: systemMapEl, systemBack,
    wormList, wormAdd, wormApply, wormClear,
  };

  // Only the items are regenerated on a language, order or route change.
  // Keep the user's disclosure state and refresh label collision bounds.
  const showLegend = (expanded: boolean) => {
    legendToggle.setAttribute("aria-expanded", String(expanded));
    legendItems.hidden = !expanded;
    map?.refresh();
  };
  legendToggle.onclick = () => showLegend(Boolean(legendItems.hidden));
  legendToggle.parentElement!.addEventListener("keydown", event => {
    if (event.key !== "Escape" || legendItems.hidden) return;
    event.stopPropagation();
    showLegend(false);
    legendToggle.focus({ preventScroll: true });
  });

  map = initStarMap(
    mapEl,
    STARS,
    (star) => (isEnglish() ? star.nameEn : star.nameZh),
    {
      getFrom: () => fromId,
      getTo: () => toId,
      setFrom: id => { if (!locked() && sysTimer === null && !loadBook().current) chooseFrom(id); },
      setTo: id => { if (!locked() && sysTimer === null && !loadBook().current) chooseTo(id); },
      onWormholeClick: (id, side) => toggleWormhole(id, side),
      selectPlan: choosePlan,
      planTitle:i=>{
        const plan=plans[i];
        const name=t(PLAN_LABELS[plan.kind]);
        return name+" · "+(plan.adventure?"?":waitText(planSeconds(plan)));
      },
      onFollowChange: (on) => {
        follow = on;
        if (ui) ui.hudFollow.checked = on;
        navigation?.mode(on?guidance.style:"free");
      },
      onCameraMove: (cx, cy) => moveSky(cx, cy),
    },
    getActiveShip(),
  );

  sysView = initSystemMap(systemMapEl,on=>{follow=on;hudFollow.checked=on});
  document.addEventListener("keydown",e=>{
    if(e.code!=="KeyF"||e.repeat||e.ctrlKey||e.shiftKey||e.metaKey||e.altKey||e.isComposing||
      currentPage()!=="route"||!flightActive()||document.querySelector("dialog[open]")||
      (e.target as Element)?.closest?.("input,select,textarea,[contenteditable]"))return;
    e.preventDefault();
    if(mode==="system")sysView?.locate();else map?.setFollow(true);
  });
  navigation=setupNavigation(hud,panel,{
    setRate:setTimeScale, setView:changeView, inspectTraffic,
    togglePilot:()=>{
      setPilotView(!inPilotView);
      setHudCollapsed(false);
      if(mode==="system"){
        sysView?.setShip(getActiveShip());
        sysView?.refresh();
        if(inPilotView)sysView?.locate();
      }else if(inPilotView)map?.setFollow(true);
      else if(map?.follows())map.setFollow(true);
      else map?.refresh();
    },
    currentZoom:()=>map?.currentZoom()??3,
    busy:()=>locked()||sysTimer!==null,
    changed:rerank=>{
      if(rerank&&!locked()&&sysTimer===null) {
        selected=0;
        restartRoute({keepOrder:true});
      } else {
        if(fstate){
          renderHud(frameOf(fstate),true);
          if(mode==="system")sysView?.setShip(getActiveShip());
          else map?.refresh();
        }
        renderPlans();
      }
    }
  });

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

  wormAdd.addEventListener("change", () => {
    const id = wormAdd.value;
    if (id === "") return;
    wormAdd.value = "";
    const hole = wormholeOf(id);
    if (hole) toggleWormhole(hole.id, "from");
  });
  wormApply.addEventListener("click", generateCustom);
  wormClear.addEventListener("click", clearSelection);

  sub.addEventListener("change", () => {
    subId = sub.value;
    // 同星起终点：方案区、航段和系内视图都要跟着换目标重来
    if (fromId === toId && !stops.length) {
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
    if (simulationBlocked()) {
      message = { zh: "请先切回原账户处理当前订单，正式航行可从首页返回星舰。", en: "Finish the active order on its original account. Use My ship for official flights." };
      renderInfo();
      return;
    }
    message = ROUTE_MESSAGES.shipAssigned;
    commitBook(requestPickup(loadBook(), currentVoyageRoute(), Date.now()));
    renderInfo();
  });

  // 开始 / 暂停 / 继续
  go.addEventListener("click", () => {
    if (simulationBlocked()) {
      message = { zh: "请先切回原账户处理当前订单，正式航行可从首页返回星舰。", en: "Finish the active order on its original account. Use My ship for official flights." };
      renderInfo();
      return;
    }
    const action = goAction(raf !== null, flightActive(), sysTimer !== null);
    if (action === "pause") {
      pauseFlight();
    } else if (action === "resume") {
      resumeFlight();
    } else if (action === "begin") {
      beginFlight();
      if (flightActive() || sysTimer !== null) {
        const started = startVoyage(loadBook(), currentVoyageRoute(), Date.now());
        commitBook(started);
        simulationId = started.current?.id;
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
    if(mode==="system"){
      if(follow)sysView?.locate();else sysView?.follow(false);
    }else map?.setFollow(follow);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && flightActive()) pauseFlight();
  });

  document.addEventListener("astra:page", (event) => {
    const page = (event as CustomEvent<string>).detail;
    if (page !== "route" && flightActive()) pauseFlight();
    if(page!=="route"&&inPilotView){
      setPilotView(false);
      sysView?.setShip(getActiveShip());
    }
    if (page === "route" && mode === "system") sysView?.refresh();
  });

  panelToggle.addEventListener("click", () => {
    panel.classList.toggle("folded");
    setPanelText();
    if (mode === "system") sysView?.refresh();
  });

  renderAll();
  onLangChange(renderAll);
  void syncGateAccess();
  document.addEventListener("astra:orders",syncGateAccess);
  document.addEventListener("astra:page",event=>{
    if((event as CustomEvent).detail==="route")void syncGateAccess();
  });
  window.addEventListener("focus",syncGateAccess);

  onShipChange(() => {
    if (!map) return;
    sysView?.setShip(getActiveShip());
    const px = Number(getComputedStyle(document.documentElement).getPropertyValue("--ship-size").replace("px", ""));
    if (Number.isFinite(px) && px > 0) sysView?.setShipSize(px);
    place();
  });

  // 视口变化后系内布局要按新尺寸重算（只在打开时）
  window.addEventListener("resize", () => {
    if (mode === "system") sysView?.refresh();
  });
}
