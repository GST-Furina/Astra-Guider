/* 多航线规划：用不同的代价权重跑同一套寻路，得到 0–7 条方案。
   纯函数，不碰 DOM；输入相同、顺序相同，输出也相同。

   去重规则：两条方案的边（含航行方式，方向无关）重合超过 70% 只保留先出现的一条。
   绕圈检查：一条方案里同一颗星只能出现一次（起点、终点各一次）。 */

import type { Star } from "./coords.ts";
import {
  TRAVEL_COST,
  edgeKey,
  findRoute,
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
  | "sightseeing";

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
}

export interface PlannerOptions {
  radiusLy: number;
  wormholes?: Wormhole[] | null;
  /** 恒星间补给站 / 中转站所在的恒星 id */
  supplyStars?: Iterable<string>;
  /** 有行星的恒星 id，供「观光」方案使用 */
  planetStars?: Iterable<string>;
}

const MAX_PLANS = 7;
/** 与「巡航距离最短」等标签对应的权重：把折跃/虫洞抬到不可用，只留巡航。 */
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

function toPlan(kind: PlanKind, route: RouteResult): RoutePlan {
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
  };
}

/** 一条方案里同一颗星不能重复出现（否则就是绕圈）。 */
function hasLoop(plan: RoutePlan, fromId: string, toId: string): boolean {
  if (plan.segments.length === 0) return false;

  const seen = new Set<string>([fromId]);
  for (const segment of plan.segments) {
    if (segment.to === toId) continue;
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
    if (seen.has(segment.to) && segment.to !== toId) return null;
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

  const push = (plan: RoutePlan | null, require?: (plan: RoutePlan) => boolean): void => {
    if (!plan || plans.length >= MAX_PLANS) return;
    if (plan.segments.length === 0) return;
    if (hasLoop(plan, fromId, toId)) return;
    if (require && !require(plan)) return;

    const signature = edgeSet(plan);
    if (signatures.some((other) => overlapRatio(other, signature) > 0.7)) return;

    plans.push(plan);
    signatures.push(signature);
  };

  const recommended = findRoute(stars, fromId, toId, options);
  push(recommended ? toPlan("recommended", recommended) : null);

  const cruise = findRoute(stars, fromId, toId, options, CRUISE_ONLY);
  push(cruise ? toPlan("cruise-shortest", cruise) : null, (plan) =>
    plan.segments.every((segment) => segment.type === "cruise"));

  const wormhole = findRoute(stars, fromId, toId, options, WORMHOLE_FIRST);
  push(wormhole ? toPlan("wormhole", wormhole) : null, (plan) => plan.wormholeCount > 0);

  const fewest = findRoute(stars, fromId, toId, options, FEWEST);
  push(fewest ? toPlan("fewest", fewest) : null);

  const fold = findRoute(stars, fromId, toId, options, FOLD_FIRST);
  push(fold ? toPlan("fold", fold) : null, (plan) => plan.foldCount > 0);

  // 经补给站：逐个补给星算 from→via→to，取总代价最低且合法的一条
  let bestSupply: RouteResult | null = null;
  for (const supplyId of options.supplyStars ?? []) {
    if (supplyId === fromId || supplyId === toId || !known.has(supplyId)) continue;
    const joined = joinAt(stars, fromId, supplyId, toId, options, TRAVEL_COST);
    if (!joined) continue;
    if (!bestSupply || joined.totalCost < bestSupply.totalCost) bestSupply = joined;
  }
  push(bestSupply ? toPlan("supply", bestSupply) : null, (plan) =>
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
  push(bestSight ? toPlan("sightseeing", bestSight) : null, (plan) =>
    plan.via.some((id) => planets.includes(id)));

  // 备选：把已用过的边加惩罚再跑，直到 3 条或不再产生新路线
  const penalties = new Map<string, number>();
  for (const signature of signatures) {
    for (const key of signature) penalties.set(key, (penalties.get(key) ?? 0) + 4);
  }

  while (plans.length < 3 && penalties.size > 0) {
    const alternative = findRoute(stars, fromId, toId, options, TRAVEL_COST, penalties);
    if (!alternative) break;

    const next = toPlan("recommended", alternative);
    const before = plans.length;
    push(next);
    if (plans.length === before) break;

    for (const segment of alternative.segments) {
      const key = edgeKey({ to: segment.to, type: segment.type }, segment.from);
      penalties.set(key, (penalties.get(key) ?? 0) + 4);
    }
  }

  return plans;
}

/** 方案去重阈值，导出给测试用（> 0.7 表示两条方案太像）。 */
export const PLAN_OVERLAP_LIMIT = 0.7;
