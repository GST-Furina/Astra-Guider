/* 多航线规划：用不同的代价权重跑同一套寻路，得到 0–7 条方案。
   纯函数，不碰 DOM；输入相同、顺序相同，输出也相同。

   去重规则：两条方案的边（含航行方式，方向无关）重合超过 70% 只保留先出现的一条。
   绕圈检查：一条方案里同一颗星只能出现一次（起点、终点各一次）。 */

import { distanceLy, type Star } from "./coords.ts";
import {
  CONDITION_COST,
  TRAVEL_COST,
  edgeKey,
  findRoute,
  routeFromSegments,
  type RouteOptions,
  type RouteResult,
  type RouteWeights,
  type Segment,
  type Wormhole,
} from "./router.ts";

export type PlanKind =
  | "recommended"
  | "cruise-shortest"
  | "wormhole"
  | "fewest"
  | "fold"
  | "supply"
  | "sightseeing"
  | "alternative"
  | "custom"
  | "adventure";

export interface RoutePlan {
  kind: PlanKind;
  segments: Segment[];
  cruiseDistanceLy: number;
  foldDistanceLy: number;
  foldCount: number;
  wormholeCount: number;
  totalDistanceLy: number;
  totalCost: number;
  /** 途经的中间恒星（不含起终点） */
  via: string[];
  /** 这条方案避开了几个「本可缩短路线」的不可用虫洞（检修 / 无权限） */
  avoidedWormholes: number;
  /** 指定虫洞路线：经过的有序虫洞与进入端（仅 custom / adventure） */
  wormholeSequence?: WormholeStep[];
  /** 游隙冒险路线：候选出口与每个出口的完整路线（仅 adventure） */
  adventure?: AdventurePlanData;
}

export interface PlannerOptions {
  radiusLy: number;
  /** 当前可用的虫洞（由调用方按权限过滤：stable，以及有权限时的 restricted） */
  wormholes?: Wormhole[] | null;
  /** 被排除的不可用虫洞（检修 / 无权限的限制级），只用于方案卡上的「已避开」提示 */
  excludedWormholes?: Wormhole[] | null;
  /** 恒星间补给站 / 中转站所在的恒星 id */
  supplyStars?: Iterable<string>;
  /** 有行星的恒星 id，供「观光」方案使用 */
  planetStars?: Iterable<string>;
}

const MAX_PLANS = 7;
/** 与「纯巡航最短」标签对应的权重：把折跃/虫洞抬到不可用，只留巡航。 */
const CRUISE_ONLY: RouteWeights = {
  ...TRAVEL_COST,
  foldPerLy: 1e6,
  foldBase: 1e6,
  wormhole: 1e6,
};

/** 航段最少：每段固定 1，距离不再影响取舍。 */
const FEWEST: RouteWeights = {
  cruisePerLy: 0,
  foldPerLy: 0,
  foldBase: 0,
  wormhole: 0,
  perSegment: 1,
};

/** 折跃优先：折跃单价压到很低，但仍保留巡航做冷却段。 */
const FOLD_FIRST: RouteWeights = {
  ...TRAVEL_COST,
  foldPerLy: 0.05,
  foldBase: 0,
  cruisePerLy: 1.2,
  wormhole: 1.2,
};

/** 虫洞优先：虫洞代价压到极低；没有虫洞的方案会被下面过滤掉。 */
const WORMHOLE_FIRST: RouteWeights = {
  ...TRAVEL_COST,
  wormhole: 0.001,
  cruisePerLy: 1.2,
  foldPerLy: 1.4,
};

/**
 * 「已避开」的简单口径：方案起终点之间有一条被排除的虫洞（检修 / 无权限的限制级），
 * 且直接走这条虫洞的通行成本（基础 cost × 状况系数）低于方案总成本 —— 就用得上它。
 * 可以有多条同端点的被排除虫洞，按条数计。
 */
export function avoidedWormholeCount(
  fromId: string,
  toId: string,
  totalCost: number,
  excluded: readonly Wormhole[] | null | undefined,
): number {
  let count = 0;
  for (const hole of excluded ?? []) {
    if (hole.kind === "natural" || !hole.to) continue;
    const connects = (hole.from === fromId && hole.to === toId) || (hole.from === toId && hole.to === fromId);
    if (!connects) continue;
    const cost = Math.max(0, hole.cost) * CONDITION_COST[hole.condition ?? "normal"];
    if (cost < totalCost) count += 1;
  }
  return count;
}

function toPlan(kind: PlanKind, route: RouteResult, avoided: number): RoutePlan {
  const via = route.segments.slice(1).map((segment) => segment.from);
  return {
    kind,
    segments: route.segments,
    cruiseDistanceLy: route.cruiseDistanceLy,
    foldDistanceLy: route.foldDistanceLy,
    foldCount: route.foldCount,
    wormholeCount: route.wormholeCount,
    totalDistanceLy: route.totalDistanceLy,
    totalCost: route.totalCost,
    via,
    avoidedWormholes: avoided,
  };
}

/** 一条方案里同一颗星不能重复出现（否则就是绕圈）。 */
function hasLoop(plan: RoutePlan, fromId: string): boolean {
  if (plan.segments.length === 0) return false;

  const seen = new Set<string>([fromId]);
  for (const segment of plan.segments) {
    if (seen.has(segment.to)) return true;
    seen.add(segment.to);
  }
  return false;
}

function edgeSet(plan: RoutePlan): Set<string> {
  const set = new Set<string>();
  for (const segment of plan.segments) set.add(edgeKey({ to: segment.to, type: segment.type }, segment.from));
  return set;
}

/** 重合边数 / 较长方案的边数；超过 70% 视为同一条路线。 */
function overlapRatio(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return a.size === b.size ? 1 : 0;
  let common = 0;
  for (const key of a) if (b.has(key)) common += 1;
  return common / Math.max(a.size, b.size);
}

/** 把 from → via 与 via → to 两段拼起来；折跃冷却跨界不合法、或出现重复星就作废。 */
function joinAt(
  stars: Star[],
  fromId: string,
  viaId: string,
  toId: string,
  options: PlannerOptions,
  weights: RouteWeights,
): RouteResult | null {
  const first = findRoute(stars, fromId, viaId, options, weights);
  const second = findRoute(stars, viaId, toId, options, weights);
  if (!first || !second) return null;
  if (first.segments.length === 0 || second.segments.length === 0) return null;

  const last = first.segments[first.segments.length - 1];
  const next = second.segments[0];
  if (last?.type === "fold" && next?.type === "fold") return null;

  const segments = [...first.segments, ...second.segments];
  const seen = new Set<string>([fromId]);
  for (const segment of segments) {
    if (seen.has(segment.to)) return null;
    seen.add(segment.to);
  }

  const cruiseDistanceLy = segments.reduce(
    (sum, segment) => (segment.type === "cruise" ? sum + segment.distanceLy : sum),
    0,
  );
  const foldDistanceLy = segments.reduce(
    (sum, segment) => (segment.type === "fold" ? sum + segment.distanceLy : sum),
    0,
  );

  return {
    segments,
    cruiseDistanceLy,
    foldDistanceLy,
    totalDistanceLy: cruiseDistanceLy + foldDistanceLy,
    foldCount: segments.filter((segment) => segment.type === "fold").length,
    wormholeCount: segments.filter((segment) => segment.type === "wormhole").length,
    totalCost: segments.reduce((sum, segment) => sum + segment.cost, 0),
  };
}

/**
 * 生成方案。顺序固定：推荐 → 巡航最短 → 虫洞优先 → 航段最少 → 折跃优先 → 经补给站 → 观光；
 * 不够 3 条时再用「给已用边加惩罚」的办法补备选，补到 3 条或没有新路线为止。
 */
export function planRoutes(
  stars: Star[],
  fromId: string,
  toId: string,
  options: PlannerOptions,
): RoutePlan[] {
  if (fromId === toId) return [];

  const known = new Set(stars.map((star) => star.id));
  if (!known.has(fromId) || !known.has(toId)) return [];

  const plans: RoutePlan[] = [];
  const signatures: Set<string>[] = [];
  const excluded = options.excludedWormholes ?? null;
  const planOf = (kind: PlanKind, route: RouteResult): RoutePlan =>
    toPlan(kind, route, avoidedWormholeCount(fromId, toId, route.totalCost, excluded));

  const push = (plan: RoutePlan | null, require?: (plan: RoutePlan) => boolean): void => {
    if (!plan || plans.length >= MAX_PLANS) return;
    if (plan.segments.length === 0) return;
    if (hasLoop(plan, fromId)) return;
    if (require && !require(plan)) return;

    const signature = edgeSet(plan);
    if (signatures.some((other) => overlapRatio(other, signature) > 0.7)) return;

    plans.push(plan);
    signatures.push(signature);
  };

  const recommended = findRoute(stars, fromId, toId, options);
  push(recommended ? planOf("recommended", recommended) : null);

  const cruise = findRoute(stars, fromId, toId, options, CRUISE_ONLY);
  push(cruise ? planOf("cruise-shortest", cruise) : null, (plan) =>
    plan.segments.every((segment) => segment.type === "cruise"));

  const wormhole = findRoute(stars, fromId, toId, options, WORMHOLE_FIRST);
  push(wormhole ? planOf("wormhole", wormhole) : null, (plan) => plan.wormholeCount > 0);

  const fewest = findRoute(stars, fromId, toId, options, FEWEST);
  push(fewest ? planOf("fewest", fewest) : null);

  const fold = findRoute(stars, fromId, toId, options, FOLD_FIRST);
  push(fold ? planOf("fold", fold) : null, (plan) => plan.foldCount > 0);

  // 经补给站：逐个补给星算 from→via→to，取总代价最低且合法的一条
  let bestSupply: RouteResult | null = null;
  for (const supplyId of options.supplyStars ?? []) {
    if (supplyId === fromId || supplyId === toId || !known.has(supplyId)) continue;
    const joined = joinAt(stars, fromId, supplyId, toId, options, TRAVEL_COST);
    if (!joined) continue;
    if (!bestSupply || joined.totalCost < bestSupply.totalCost) bestSupply = joined;
  }
  push(bestSupply ? planOf("supply", bestSupply) : null, (plan) =>
    plan.via.some((id) => new Set(options.supplyStars ?? []).has(id)));

  // 观光：途经有行星的恒星（不含起终点）
  let bestSight: RouteResult | null = null;
  const planets = [...(options.planetStars ?? [])];
  for (const planetId of planets) {
    if (planetId === fromId || planetId === toId || !known.has(planetId)) continue;
    const joined = joinAt(stars, fromId, planetId, toId, options, TRAVEL_COST);
    if (!joined) continue;
    if (!bestSight || joined.totalCost < bestSight.totalCost) bestSight = joined;
  }
  push(bestSight ? planOf("sightseeing", bestSight) : null, (plan) =>
    plan.via.some((id) => planets.includes(id)));

  // 备选：把已用过的边加惩罚再跑，最多 12 轮，够 3 条即停。
  // 被去重或绕圈拒绝也照样加惩罚，否则会在同一条路线上反复打转。
  if (plans.length === 0) return plans;

  const penalties = new Map<string, number>();
  for (const signature of signatures) {
    for (const key of signature) penalties.set(key, (penalties.get(key) ?? 0) + 4);
  }

  let rounds = 0;
  while (plans.length < 3 && rounds < 12) {
    rounds += 1;
    const alternative = findRoute(stars, fromId, toId, options, TRAVEL_COST, penalties);
    if (!alternative) break;

    push(planOf("alternative", alternative));

    for (const segment of alternative.segments) {
      const key = edgeKey({ to: segment.to, type: segment.type }, segment.from);
      penalties.set(key, (penalties.get(key) ?? 0) + 4);
    }
  }

  return plans;
}

/** 方案去重阈值，导出给测试用（> 0.7 表示两条方案太像）。 */
export const PLAN_OVERLAP_LIMIT = 0.7;

/* ======================== 指定虫洞路线（第 10 步） ======================== */

/** 虫洞可从哪一端进入：from = 数据里的入口端，to = 另一端 */
export type WormholeEntrySide = "from" | "to";

export interface WormholeStep {
  wormholeId: string;
  entry: WormholeEntrySide;
}

/** 游隙候选出口：同一个游隙入口，每个可达出口对应一条完整路线（含出口之后的路段） */
export interface AdventureCandidate {
  exitId: string;
  segments: Segment[];
}

export interface AdventurePlanData {
  naturalId: string;
  entryId: string;
  candidates: AdventureCandidate[];
}

/** 指定虫洞序列上限 */
export const MAX_CUSTOM_WORMHOLES = 4;

export type CustomPlanReason =
  | "empty"
  | "tooMany"
  | "unknown"
  | "unavailable"
  | "maintenance"
  | "restricted"
  | "naturalNotLast"
  | "unreachable"
  | "loop";

export interface CustomPlannerOptions {
  radiusLy: number;
  /** 当前可用的虫洞（已由 access.ts 过滤：stable，以及有权限时的 restricted） */
  availableWormholes: Wormhole[];
  /** 完整虫洞列表（可选，用于区分检修 / 无权限限制级的拒绝原因） */
  allWormholes?: Wormhole[];
}

export interface CustomPlanResult {
  plans: RoutePlan[];
  /** 没生成任何路线时的原因；成功时有路线就没有这个字段 */
  reason?: CustomPlanReason;
}

/** 游隙出口权重（恒星 id → 权重）；缺省全部相等。第 11 步可按版本在此调整。 */
export const NATURAL_EXIT_WEIGHTS: Record<string, number> = {};

/** 确定性 PRNG（mulberry32），与 flight.ts 同款；seed 相同结果相同。 */
function seedRandom(seed: number): () => number {
  let state = (Number.isFinite(seed) ? Math.floor(seed) : 0) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 游隙出口抽取：只从 exits 里能到达终点（canReach 为真）的候选中，按权重随机抽一个。
 * 权重相同（默认 1）；seed 相同 → 结果相同；候选为空返回 null。
 */
export function resolveNaturalExit(
  wormhole: Wormhole,
  seed: number,
  canReach: (exitId: string) => boolean,
  weights: Readonly<Record<string, number>> = NATURAL_EXIT_WEIGHTS,
): string | null {
  if (!wormhole || wormhole.kind !== "natural" || !Array.isArray(wormhole.exits)) return null;
  const candidates = wormhole.exits.filter(
    (exitId) => exitId !== wormhole.from && canReach(exitId),
  );
  if (candidates.length === 0) return null;

  const ws = candidates.map((exitId) => {
    const w = weights[exitId];
    return typeof w === "number" && Number.isFinite(w) && w > 0 ? w : 1;
  });
  const total = ws.reduce((sum, w) => sum + w, 0);
  const rand = seedRandom(seed);
  let roll = rand() * total;
  for (let i = 0; i < candidates.length; i += 1) {
    roll -= ws[i]!;
    if (roll < 0) return candidates[i]!;
  }
  return candidates[candidates.length - 1]!;
}

function holeSegment(stars: Star[], hole: Wormhole, fromId: string, toId: string): Segment | null {
  const a = stars.find((star) => star.id === fromId);
  const b = stars.find((star) => star.id === toId);
  if (!a || !b || fromId === toId) return null;
  return {
    from: fromId,
    to: toId,
    type: "wormhole",
    distanceLy: 0,
    spanLy: distanceLy(a, b),
    cost: Math.max(0, hole.cost) * CONDITION_COST[hole.condition ?? "normal"],
    wormholeId: hole.id,
    wormholeKind: hole.kind,
  };
}

/** 追加一段连接航线（起点 → 下一个入口），要求不经过已访问的星。 */
function appendConnector(
  stars: Star[],
  fromStar: string,
  toStar: string,
  routeOptions: RouteOptions,
  visited: Set<string>,
  segments: Segment[],
): { ok: boolean; loop: boolean } {
  if (fromStar === toStar) return { ok: true, loop: false };
  const route = findRoute(stars, fromStar, toStar, routeOptions, TRAVEL_COST);
  if (!route) return { ok: false, loop: false };
  for (const segment of route.segments) {
    if (visited.has(segment.to)) return { ok: false, loop: true };
  }
  for (const segment of route.segments) {
    visited.add(segment.to);
  }
  segments.push(...route.segments);
  return { ok: true, loop: false };
}

/** 沿固定顺序的虫洞（不含游隙）拼出完整路线；失败时给出是否因绕圈失败。 */
function assembleFixed(
  stars: Star[],
  fromId: string,
  toId: string,
  holes: Wormhole[],
  steps: WormholeStep[],
  routeOptions: RouteOptions,
): { segments: Segment[] | null; loop: boolean } {
  const segments: Segment[] = [];
  const visited = new Set<string>([fromId]);
  let cursor = fromId;

  for (let i = 0; i < holes.length; i += 1) {
    const hole = holes[i]!;
    const step = steps[i]!;
    const entry = step.entry === "from" ? hole.from : hole.to;
    const exit = step.entry === "from" ? hole.to : hole.from;
    if (!entry || !exit) return { segments: null, loop: false };
    const linked = appendConnector(stars, cursor, entry, routeOptions, visited, segments);
    if (!linked.ok) return { segments: null, loop: linked.loop };
    if (visited.has(exit)) return { segments: null, loop: true };
    const seg = holeSegment(stars, hole, entry, exit);
    if (!seg) return { segments: null, loop: false };
    segments.push(seg);
    visited.add(exit);
    cursor = exit;
  }

  const linked = appendConnector(stars, cursor, toId, routeOptions, visited, segments);
  if (!linked.ok) return { segments: null, loop: linked.loop };
  return { segments, loop: false };
}

/** 指定虫洞序列 + 起终点 → 0–3 条额外路线（连接段分别只巡航 / 允许折跃 / 允许其他星门）。
    纯函数；做不到时返回空列表并给出 reason。 */
export function planWithWormholes(
  stars: Star[],
  fromId: string,
  toId: string,
  selection: readonly WormholeStep[],
  options: CustomPlannerOptions,
): CustomPlanResult {
  const fail = (reason: CustomPlanReason): CustomPlanResult => ({ plans: [], reason });

  if (fromId === toId) return fail("unreachable");
  const known = new Set(stars.map((star) => star.id));
  if (!known.has(fromId) || !known.has(toId)) return fail("unreachable");
  if (selection.length === 0) return fail("empty");
  if (selection.length > MAX_CUSTOM_WORMHOLES) return fail("tooMany");

  const availableIds = new Set(options.availableWormholes.map((hole) => hole.id));
  const all = options.allWormholes ?? options.availableWormholes;

  const holes: Wormhole[] = [];
  for (let i = 0; i < selection.length; i += 1) {
    const step = selection[i]!;
    const hole = all.find((item) => item.id === step.wormholeId);
    if (!hole) return fail("unknown");
    if (hole.kind === "maintenance") return fail("maintenance");
    if (hole.kind === "natural") {
      // 游隙不走普通寻路，也不在 availableWormholes 里；单独校验后由冒险路线处理
      if (i !== selection.length - 1) return fail("naturalNotLast");
      if (step.entry !== "from") return fail("unavailable");
      holes.push(hole);
      continue;
    }
    if (!availableIds.has(hole.id)) {
      return fail(hole.kind === "restricted" ? "restricted" : "unavailable");
    }
    if (step.entry === "from" ? !hole.from : !hole.to) {
      return fail("unavailable");
    }
    holes.push(hole);
  }

  const natural = holes[holes.length - 1]?.kind === "natural" ? holes[holes.length - 1]! : null;
  const fixedHoles = natural ? holes.slice(0, -1) : holes;
  const fixedSteps = natural ? selection.slice(0, -1) : [...selection];

  // 连接段允许的星门：可用虫洞里的非游隙；排除本次已指定的虫洞，避免重复使用
  const selectedIds = new Set(holes.map((hole) => hole.id));
  const gateList = options.availableWormholes.filter(
    (hole) => hole.kind !== "natural" && !selectedIds.has(hole.id),
  );

  if (natural) {
    // 冒险路线：先拼到游隙入口（默认允许折跃），再为每个可达出口拼出出口之后的路段
    const baseOptions: RouteOptions = { radiusLy: options.radiusLy, wormholes: null, allowFold: true };
    const segments: Segment[] = [];
    const visited = new Set<string>([fromId]);
    let cursor = fromId;
    let loop = false;
    let unreachable = false;

    for (let i = 0; i < fixedHoles.length; i += 1) {
      const hole = fixedHoles[i]!;
      const step = fixedSteps[i]!;
      const entry = step.entry === "from" ? hole.from : hole.to;
      const exit = step.entry === "from" ? hole.to : hole.from;
      if (!entry || !exit) return fail("unavailable");
      const linked = appendConnector(stars, cursor, entry, baseOptions, visited, segments);
      if (!linked.ok) {
        if (linked.loop) loop = true; else unreachable = true;
        break;
      }
      if (visited.has(exit)) { loop = true; break; }
      const seg = holeSegment(stars, hole, entry, exit);
      if (!seg) return fail("unavailable");
      segments.push(seg);
      visited.add(exit);
      cursor = exit;
    }
    if (loop) return fail("loop");
    if (unreachable) return fail("unreachable");
    const toNatural = appendConnector(stars, cursor, natural.from, baseOptions, visited, segments);
    if (!toNatural.ok) return fail(toNatural.loop ? "loop" : "unreachable");
    const prefix = [...segments];
    const entryVisited = new Set(visited);

    const candidates: AdventureCandidate[] = [];
    const suffixRouteOptions: RouteOptions = { radiusLy: options.radiusLy, wormholes: gateList, allowFold: true };
    for (const exitId of natural.exits ?? []) {
      if (exitId === natural.from || !known.has(exitId)) continue;
      if (entryVisited.has(exitId)) continue;
      const natSeg = holeSegment(stars, natural, natural.from, exitId);
      if (!natSeg) continue;

      const suffix: Segment[] = [];
      if (exitId !== toId) {
        const route = findRoute(stars, exitId, toId, suffixRouteOptions, TRAVEL_COST);
        if (!route) continue;
        const seen = new Set(entryVisited);
        seen.add(exitId);
        let bad = false;
        for (const segment of route.segments) {
          if (seen.has(segment.to)) { bad = true; break; }
          seen.add(segment.to);
        }
        if (bad) continue;
        suffix.push(...route.segments);
      }
      candidates.push({ exitId, segments: [...prefix, natSeg, ...suffix] });
    }

    if (candidates.length === 0) return fail("unreachable");

    const representative = routeFromSegments(candidates[0]!.segments);
    const plan: RoutePlan = {
      kind: "adventure",
      segments: prefix,
      cruiseDistanceLy: representative.cruiseDistanceLy,
      foldDistanceLy: representative.foldDistanceLy,
      foldCount: representative.foldCount,
      wormholeCount: representative.wormholeCount,
      totalDistanceLy: representative.totalDistanceLy,
      totalCost: representative.totalCost,
      via: prefix.slice(1).map((segment) => segment.from),
      avoidedWormholes: 0,
      wormholeSequence: [...selection],
      adventure: { naturalId: natural.id, entryId: natural.from, candidates },
    };
    return { plans: [plan] };
  }

  const variants: { allowFold: boolean; gates: boolean }[] = [
    { allowFold: false, gates: false },
    { allowFold: true, gates: false },
    { allowFold: true, gates: true },
  ];

  const plans: RoutePlan[] = [];
  const signatures: Set<string>[] = [];
  let sawLoop = false;
  let sawUnreachable = false;

  for (const variant of variants) {
    const routeOptions: RouteOptions = {
      radiusLy: options.radiusLy,
      wormholes: variant.gates ? gateList : null,
      allowFold: variant.allowFold,
    };
    const { segments, loop } = assembleFixed(stars, fromId, toId, fixedHoles, fixedSteps, routeOptions);
    if (loop) sawLoop = true;
    if (!segments || segments.length === 0) {
      if (!loop) sawUnreachable = true;
      continue;
    }
    const route = routeFromSegments(segments);
    const plan: RoutePlan = {
      kind: "custom",
      segments: route.segments,
      cruiseDistanceLy: route.cruiseDistanceLy,
      foldDistanceLy: route.foldDistanceLy,
      foldCount: route.foldCount,
      wormholeCount: route.wormholeCount,
      totalDistanceLy: route.totalDistanceLy,
      totalCost: route.totalCost,
      via: route.segments.slice(1).map((segment) => segment.from),
      avoidedWormholes: 0,
      wormholeSequence: [...selection],
    };
    if (hasLoop(plan, fromId)) { sawLoop = true; continue; }
    const signature = edgeSet(plan);
    if (signatures.some((other) => overlapRatio(other, signature) > PLAN_OVERLAP_LIMIT)) continue;
    plans.push(plan);
    signatures.push(signature);
  }

  if (plans.length === 0) return fail(sawLoop ? "loop" : sawUnreachable ? "unreachable" : "unreachable");
  return { plans };
}
