/* 示例数据。第三步只做界面，这里的数据全部是手写的替身：
   既不是真实星表，也不参与任何寻路计算（寻路留给后面的步骤）。 */

/** 双语文案的容器；中文是兜底语言，英文缺失时回落到中文。 */
export interface Bilingual {
  zh: string;
  en: string;
}

/** 路线选项。index 对应星图里 path.r 的文档顺序，distanceLy 为 null 表示没有可用里程。 */
export interface RouteOption {
  index: number;
  /** 太阳 → 天狼星的直达距离（光年），仅作展示 */
  distanceLy: number | null;
  status: Bilingual;
}

export const ROUTE_OPTIONS: RouteOption[] = [
  {
    index: 0,
    distanceLy: 8.6,
    status: { zh: "路况：畅通", en: "Traffic: clear" },
  },
  {
    index: 1,
    distanceLy: null,
    status: { zh: "路况：途经中转，示意拥堵", en: "Traffic: busy stopover (sample)" },
  },
  {
    index: 2,
    distanceLy: null,
    status: { zh: "虫洞：代价近零，稳定性待定", en: "Wormhole: near-zero cost, stability unknown" },
  },
];

/** 扫星榜示例行：名次 / 舰长名 / 已访问区域数 / 总访问次数。 */
export interface RankRow {
  rank: number;
  name: string;
  visited: number;
  total: number;
}

export const RANK_ROWS: RankRow[] = [
  { rank: 1, name: "Nova", visited: 12, total: 40 },
  { rank: 2, name: "Orion", visited: 9, total: 31 },
  { rank: 3, name: "Vega", visited: 7, total: 18 },
];

/** 路线页的状态提示文案。 */
export const ROUTE_MESSAGES = {
  shipAssigned: {
    zh: "飞船已接单，正在太阳系接客（模拟）",
    en: "Ship assigned, picking you up at Sol (mock)",
  },
  arrived: { zh: "已抵达天狼星", en: "Arrived at Sirius" },
} satisfies Record<string, Bilingual>;
