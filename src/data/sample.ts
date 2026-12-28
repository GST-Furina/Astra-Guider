/* 界面文案。
   星表、虫洞已换成真实数据（src/data/stars.json、wormholes.json），
   原来的三条假路线与示意「路况」已删除。 */

/** 双语文案的容器；中文是兜底语言，英文缺失时回落到中文。 */
export interface Bilingual {
  zh: string;
  en: string;
}

/** 路线页的固定文案。带名字的文案在 route.ts 里按实际终点拼。 */
export const ROUTE_MESSAGES = {
  shipAssigned: {
    zh: "飞船已接单，正在起点接客（模拟）",
    en: "Ship assigned, picking you up at the origin (mock)",
  },
  unreachable: {
    zh: "无法抵达：当前单段航程半径内没有可用航线",
    en: "Unreachable: no route within the current single-leg range",
  },
  sameStar: {
    zh: "起点和终点是同一颗星，无需航行",
    en: "Origin and destination are the same star",
  },
  inSystem: { zh: "系内航行", en: "In-system flight" },
  modeJump: { zh: "常规最短", en: "Shortest by jumps" },
  modeWarp: { zh: "虫洞", en: "Wormholes" },
  travelDistance: { zh: "航行距离", en: "Travel distance" },
  foldDistance: { zh: "折跃距离", en: "Fold distance" },
  warpSpan: { zh: "虫洞跨越", en: "Wormhole span" },
  cost: { zh: "总代价", en: "Total cost" },
  noSegments: { zh: "暂无航段", en: "No segments" },
  noPlans: {
    zh: "当前参数下没有可用方案，试试调大单段航程半径",
    en: "No route with these settings — try a larger single-leg range",
  },
  stopFirst: {
    zh: "导航进行中，先停止再换方案",
    en: "Stop navigation before switching plans",
  },
} satisfies Record<string, Bilingual>;
