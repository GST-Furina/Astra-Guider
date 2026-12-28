/* 寻路：巡航边受单段半径限制，折跃是星舰自带的短距瞬移（≤5 光年，且不能连续两段），
   虫洞边固定两端、不受半径限制。按代价求最优（Dijkstra）。
   纯函数，不碰 DOM；不修改传入的星表。 */

import { distanceLy, type Star } from "./coords.ts";

/** 折跃单段上限（光年）。超过这个距离只能巡航或走虫洞。 */
import { drives } from "./flight-rules.ts";
export const FOLD_MAX_LY = drives.atlas.range;

export type SegmentType = "cruise" | "fold" | "wormhole";

/** 全部代价权重集中在这里，调参只改这一处。
    - cruisePerLy：巡航按光年计价，是基准 1。
    - foldPerLy / foldBase：折跃是瞬移，但每段要重新充能，单价略高于巡航；
      这样默认方案会优先把巡航半径用满，只有巡航够不着时才折跃。
    - wormhole：虫洞代价的倍率；虫洞数据自身还带 cost（设定上的通行代价）。
    - perSegment：每段固定代价，用来让「航段最少」这类权重把换乘次数算进去。 */
export const TRAVEL_COST = {
  cruisePerLy: 1,
  foldPerLy: 1.2,
  foldBase: 0.4,
  wormhole: 1,
  perSegment: 0,
} as const;

export interface RouteWeights {
  cruisePerLy: number;
  foldPerLy: number;
  foldBase: number;
  wormhole: number;
  perSegment: number;
}

export type WormholeKind = "stable" | "natural" | "maintenance" | "restricted";

/** 通行状况（保留字段）：默认 normal；今后可用来给成本乘系数。 */
export type WormholeCondition = "normal" | "busy" | "congested";

/** 虫洞成本 = 数据里的基础 cost × 状况系数。
    当前数据只用 normal；busy / congested 先预留，暂未使用。 */
export const CONDITION_COST: Record<WormholeCondition, number> = {
  normal: 1,
  busy: 1.5,
  congested: 2.5,
};

/** 虚构虫洞：双向，通行代价。
    - stable / maintenance / restricted：固定两端 from ↔ to；
    - natural（游隙）：只有入口 from，出口从 exits 里抽，没有 to。 */
export interface Wormhole {
  id: string;
  kind: WormholeKind;
  from: string;
  to?: string;
  /** 仅 natural：候选出口恒星 id 数组 */
  exits?: string[];
  cost: number;
  condition: WormholeCondition;
  /** 虫洞在本作里都是虚构设施；界面统一标注 */
  fictional: true;
}

/** 一段航程。
    - cruise / fold 的 distanceLy 是两端星直线距离；
    - 虫洞的 distanceLy 记 0、spanLy 是被跳过的那段空间；
    - 总距离只算真正飞过的巡航 + 折跃。 */
export interface Segment {
  from: string;
  to: string;
  type: SegmentType;
  distanceLy: number;
  spanLy: number;
  cost: number;
  /** 虫洞段的虫洞 id 与类型（巡航/折跃段没有） */
  wormholeId?: string;
  wormholeKind?: WormholeKind;
}

export interface RouteResult {
  segments: Segment[];
  /** 巡航 + 折跃的旅行距离；虫洞不计 */
  totalDistanceLy: number;
  cruiseDistanceLy: number;
  foldDistanceLy: number;
  foldCount: number;
  wormholeCount: number;
  totalCost: number;
}

export interface RouteOptions {
  waypoints?: readonly string[];
  /** 单段航程半径（光年），巡航边长超过它的不可用 */
  radiusLy: number;
  /** 传 null / 省略表示不启用虫洞 */
  wormholes?: Wormhole[] | null;
  /** 是否允许折跃，默认 true；planWithWormholes 的「只允许巡航」连接段会传 false */
  allowFold?: boolean;
  drive?: keyof typeof drives;
}

export interface Edge {
  to: string;
  type: SegmentType;
  distanceLy: number;
  spanLy: number;
  /** 虫洞数据里的通行代价；巡航 / 折跃为 0 */
  wormholeCost: number;
  wormholeId?: string;
  wormholeKind?: WormholeKind;
}

/** 边在惩罚表里的键：同一条边不管方向都算一条。 */
export function edgeKey(edge: Pick<Edge, "to" | "type">, from: string): string {
  const [a, b] = from < edge.to ? [from, edge.to] : [edge.to, from];
  return `${a}>${b}|${edge.type}`;
}

function edgeCost(edge: Edge, weights: RouteWeights): number {
  if (edge.type === "wormhole") return edge.wormholeCost * weights.wormhole + weights.perSegment;
  if (edge.type === "fold") {
    return edge.distanceLy * weights.foldPerLy + weights.foldBase + weights.perSegment;
  }
  return edge.distanceLy * weights.cruisePerLy + weights.perSegment;
}

/** 建邻接表：全对全的巡航边 + 5 光年内的折跃边 + 可选虫洞边。 */
function buildGraph(stars: Star[], options: RouteOptions): Map<string, Edge[]> {
  const graph = new Map<string, Edge[]>();
  const byId = new Map(stars.map((star) => [star.id, star]));
  for (const star of stars) graph.set(star.id, []);

  const radius = options.radiusLy;
  for (let i = 0; i < stars.length; i++) {
    for (let j = i + 1; j < stars.length; j++) {
      const a = stars[i];
      const b = stars[j];
      const d = distanceLy(a, b);

      // 巡航：受半径限制
      if (radius > 0 && d <= radius) {
        graph.get(a.id)?.push({ to: b.id, type: "cruise", distanceLy: d, spanLy: d, wormholeCost: 0 });
        graph.get(b.id)?.push({ to: a.id, type: "cruise", distanceLy: d, spanLy: d, wormholeCost: 0 });
      }

      // 折跃：星舰自带短距瞬移，不看半径，只看 5 光年上限
      if (options.allowFold !== false && d <= drives[options.drive??"atlas"].range) {
        graph.get(a.id)?.push({ to: b.id, type: "fold", distanceLy: d, spanLy: d, wormholeCost: 0 });
        graph.get(b.id)?.push({ to: a.id, type: "fold", distanceLy: d, spanLy: d, wormholeCost: 0 });
      }
    }
  }

  for (const hole of options.wormholes ?? []) {
    // 游隙没有固定出口，不进普通寻路（由 planWithWormholes / resolveNaturalExit 单独处理）
    if (hole.kind === "natural" || !hole.to) continue;
    const a = byId.get(hole.from);
    const b = byId.get(hole.to);
    // 端点不在星表里：这条虫洞没有意义，直接跳过，也不去猜它的位置
    if (!a || !b || a.id === b.id) continue;

    const spanLy = distanceLy(a, b);
    const wormholeCost = Math.max(0, hole.cost) * CONDITION_COST[hole.condition ?? "normal"];
    graph.get(hole.from)?.push({ to: hole.to, type: "wormhole", distanceLy: 0, spanLy, wormholeCost, wormholeId: hole.id, wormholeKind: hole.kind });
    graph.get(hole.to)?.push({ to: hole.from, type: "wormhole", distanceLy: 0, spanLy, wormholeCost, wormholeId: hole.id, wormholeKind: hole.kind });
  }

  return graph;
}

/**
 * 求起点到终点的最优航段。
 * - 折跃不能连续两段：搜索状态是「星 id + 上一段是否折跃」
 * - 起终点相同：返回空航段、总距离 0
 * - 星表里没有这两个 id：返回 null
 * - 当前约束下无路可达：返回 null
 *
 * weights / penalties 供 planner 跑不同策略；不传就是默认巡航优先的推荐代价。
 */
export function findRoute(
  stars: Star[],
  fromId: string,
  toId: string,
  options: RouteOptions,
  weights: RouteWeights = TRAVEL_COST,
  penalties?: ReadonlyMap<string, number>,
): RouteResult | null {
  const known = new Set(stars.map((star) => star.id));
  if (!known.has(fromId) || !known.has(toId)) return null;

  const stops = options.waypoints ?? [];
  if (stops.some((s, i) => !known.has(s) || s === (i ? stops[i-1] : fromId)) || stops[stops.length - 1] === toId) return null;
  if (fromId === toId && !stops.length) {
    return {
      segments: [],
      totalDistanceLy: 0,
      cruiseDistanceLy: 0,
      foldDistanceLy: 0,
      foldCount: 0,
      wormholeCount: 0,
      totalCost: 0,
    };
  }

  const graph = buildGraph(stars, options);
  // Keep the fold cooldown across mandatory stops. A star at a later stop index
  // is a distinct search state, so a requested return trip is legal.
  const startKey = stateKey(fromId, false, 0);
  const rank = new Map(stars.map((star, i) => [star.id, i]));
  const frontier = new Map([[startKey, 0]]);
  const best = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, { from: string; edge: Edge }>();
  const done = new Set<string>();

  for (;;) {
    // 未定型的点里取代价最小的；同代价按星表顺序、非折跃态优先，结果可复现
    let current: string | null = null;
    let currentCost = Infinity;
    let tie = Infinity;
    for (const [key, order] of frontier) {
      const cost = best.get(key)!;
      if (cost < currentCost || (cost === currentCost && order < tie)) {
        current = key;
        currentCost = cost;
        tie = order;
      }
    }

    if (current === null) return null;
    frontier.delete(current);
    const [currentId, fold, index] = current.split("|");
    const currentFold = fold === "1";
    const progress = Number(index);
    if (currentId === toId && progress === stops.length) {
      return materialize(current, cameFrom, graph);
    }
    done.add(current);

    for (const edge of graph.get(currentId) ?? []) {
      // 连续两段折跃不允许；折跃后必须插一段巡航或虫洞来冷却
      if (edge.type === "fold" && currentFold) continue;

      const key = edgeKey(edge, currentId);
      const extra = penalties?.get(key) ?? 0;
      const candidate = currentCost + edgeCost(edge, weights) + extra;
      const next = progress + Number(stops[progress] === edge.to);
      const nextKey = stateKey(edge.to, edge.type === "fold", next);
      if (done.has(nextKey)) continue;
      const previous = best.get(nextKey);
      if (previous === undefined || candidate < previous) {
        frontier.set(nextKey, (next * stars.length + rank.get(edge.to)!) * 2 + Number(edge.type === "fold"));
        best.set(nextKey, candidate);
        cameFrom.set(nextKey, { from: current, edge });
      }
    }
  }

  function materialize(
    endKey: string,
    steps: Map<string, { from: string; edge: Edge }>,
    _graph: Map<string, Edge[]>,
  ): RouteResult {
    const segments: Segment[] = [];
    let cursor = endKey;
    const guard = new Set<string>();

    while (cursor !== startKey) {
      if (guard.has(cursor)) break;
      guard.add(cursor);

      const step = steps.get(cursor);
      if (!step) break;

      const segment: Segment = {
        from: step.from.split("|")[0],
        to: cursor.split("|")[0],
        type: step.edge.type,
        distanceLy: step.edge.distanceLy,
        spanLy: step.edge.spanLy,
        cost: edgeCost(step.edge, weights),
      };
      if (step.edge.wormholeId !== undefined) segment.wormholeId = step.edge.wormholeId;
      if (step.edge.wormholeKind !== undefined) segment.wormholeKind = step.edge.wormholeKind;
      segments.unshift(segment);
      cursor = step.from;
    }

    return routeFromSegments(segments);
  }
}

/** 由一串航段汇总出 RouteResult（寻路与指定虫洞路线共用）。 */
export function routeFromSegments(segments: Segment[]): RouteResult {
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
    totalDistanceLy: cruiseDistanceLy + foldDistanceLy,
    cruiseDistanceLy,
    foldDistanceLy,
    foldCount: segments.filter((segment) => segment.type === "fold").length,
    wormholeCount: segments.filter((segment) => segment.type === "wormhole").length,
    totalCost: segments.reduce((sum, segment) => sum + segment.cost, 0),
  };
}

function stateKey(id: string, lastFold: boolean, stopIndex: number): string {
  return `${id}|${lastFold ? 1 : 0}|${stopIndex}`;
}
