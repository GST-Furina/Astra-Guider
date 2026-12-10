/* 寻路：跃迁边受半径限制，虫洞边不受半径限制，按 cost 求最优（Dijkstra）。
   纯函数，不碰 DOM；不修改传入的星表。 */

import { distanceLy, type Star } from "./coords.ts";

export type SegmentType = "jump" | "wormhole";

/** 虚构虫洞：双向，两端星 id 与通行代价。 */
export interface Wormhole {
  from: string;
  to: string;
  cost: number;
}

/** 一段航程。jump 的 cost 就是距离，虫洞的旅行距离记 0、cost 取虫洞代价。
    spanLy 永远是两端星的直线距离：虫洞用它说明「一下子跨过了多远」，
    但它不计入 totalDistanceLy —— 总距离只算真正飞过的那几段。 */
export interface Segment {
  from: string;
  to: string;
  type: SegmentType;
  /** 实际旅行距离：跃迁等于直线距离，虫洞为 0 */
  distanceLy: number;
  /** 两端星的直线距离：跃迁与 distanceLy 相同，虫洞则是被跳过的那段空间 */
  spanLy: number;
  cost: number;
}

export interface RouteResult {
  segments: Segment[];
  totalDistanceLy: number;
  totalCost: number;
}

export interface RouteOptions {
  /** 跃迁半径（光年），边长超过它的跃迁不可用 */
  radiusLy: number;
  /** 传 null / 省略表示不启用虫洞 */
  wormholes?: Wormhole[] | null;
}

interface Edge {
  to: string;
  type: SegmentType;
  distanceLy: number;
  spanLy: number;
  cost: number;
}

/** 建邻接表：全对全的跃迁边 + 可选虫洞边。 */
function buildGraph(stars: Star[], options: RouteOptions): Map<string, Edge[]> {
  const graph = new Map<string, Edge[]>();
  const byId = new Map(stars.map((star) => [star.id, star]));
  for (const star of stars) graph.set(star.id, []);

  const radius = options.radiusLy;
  if (radius > 0) {
    for (let i = 0; i < stars.length; i++) {
      for (let j = i + 1; j < stars.length; j++) {
        const a = stars[i];
        const b = stars[j];
        const d = distanceLy(a, b);
        if (d > radius) continue;

        const edge = { distanceLy: d, spanLy: d, cost: d };
        graph.get(a.id)?.push({ to: b.id, type: "jump", ...edge });
        graph.get(b.id)?.push({ to: a.id, type: "jump", ...edge });
      }
    }
  }

  for (const hole of options.wormholes ?? []) {
    const a = byId.get(hole.from);
    const b = byId.get(hole.to);
    // 端点不在星表里：这条虫洞没有意义，直接跳过，也不去猜它的位置
    if (!a || !b || a.id === b.id) continue;

    const spanLy = distanceLy(a, b);
    const cost = hole.cost > 0 ? hole.cost : 0;
    graph.get(hole.from)?.push({ to: hole.to, type: "wormhole", distanceLy: 0, spanLy, cost });
    graph.get(hole.to)?.push({ to: hole.from, type: "wormhole", distanceLy: 0, spanLy, cost });
  }

  return graph;
}

/**
 * 求起点到终点的最优航段。
 * - 起终点相同：返回空航段、总距离 0
 * - 星表里没有这两个 id：返回 null
 * - 当前约束下无路可达：返回 null
 */
export function findRoute(
  stars: Star[],
  fromId: string,
  toId: string,
  options: RouteOptions,
): RouteResult | null {
  const known = new Set(stars.map((star) => star.id));
  if (!known.has(fromId) || !known.has(toId)) return null;

  if (fromId === toId) {
    return { segments: [], totalDistanceLy: 0, totalCost: 0 };
  }

  const graph = buildGraph(stars, options);
  const best = new Map<string, number>([[fromId, 0]]);
  const cameFrom = new Map<string, { from: string; edge: Edge }>();
  const done = new Set<string>();

  for (;;) {
    // 未定型的点里取代价最小的；同代价按星表顺序，结果可复现
    let current: string | null = null;
    let currentCost = Infinity;
    for (const star of stars) {
      if (done.has(star.id)) continue;
      const cost = best.get(star.id);
      if (cost === undefined || cost >= currentCost) continue;
      current = star.id;
      currentCost = cost;
    }

    if (current === null) return null;
    if (current === toId) break;
    done.add(current);

    for (const edge of graph.get(current) ?? []) {
      if (done.has(edge.to)) continue;
      const candidate = currentCost + edge.cost;
      const previous = best.get(edge.to);
      if (previous === undefined || candidate < previous) {
        best.set(edge.to, candidate);
        cameFrom.set(edge.to, { from: current, edge });
      }
    }
  }

  const segments: Segment[] = [];
  let cursor = toId;
  while (cursor !== fromId) {
    const step = cameFrom.get(cursor);
    if (!step) return null;

    segments.unshift({
      from: step.from,
      to: cursor,
      type: step.edge.type,
      distanceLy: step.edge.distanceLy,
      spanLy: step.edge.spanLy,
      cost: step.edge.cost,
    });
    cursor = step.from;
  }

  return {
    segments,
    totalDistanceLy: segments.reduce((sum, segment) => sum + segment.distanceLy, 0),
    totalCost: segments.reduce((sum, segment) => sum + segment.cost, 0),
  };
}
