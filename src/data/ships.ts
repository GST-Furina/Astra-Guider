/* 星舰库：舰种分类 + 示例舰船数据。
   人读的部分（舰种、名称、型号、版本）写在这里；贴图几何（尺寸、锚点、缩放基准）
   由素材脚本生成在 src/data/ship-sprites.json，避免魔法数字散落在 UI 里。

   一艘舰船可以属于多个舰种，type 是数组；舰种自身也有父子关系
   （例如「运输机 → 空天运输」），父级筛选会一并包含子级。 */

import spriteData from "./ship-sprites.json" with { type: "json" };

export type ShipClassId =
  | "recon"
  | "fighter"
  | "interceptor"
  | "carrier"
  | "battleship"
  | "shield"
  | "ew"
  | "stealth"
  | "engineering"
  | "science"
  | "medical"
  | "transport"
  | "transport-aero"
  | "transport-cargo"
  | "transport-private"
  | "transport-military"
  | "tourism"
  | "shuttle"
  | "shuttle-omni"
  | "shuttle-strategic"
  | "shuttle-eng"
  | "shuttle-private"
  | "shuttle-civil"
  | "training"
  | "colony"
  | "airliner"
  | "cruiser";

export interface ShipClass {
  id: ShipClassId;
  zh: string;
  en: string;
  /** 父级舰种；顶级为空 */
  parent?: ShipClassId;
  /** 舰种本身的来源还不确定（例如只从文件名推断出来），UI 上照常显示 */
  provisional?: boolean;
}

/** 当前舰种清单。顺序即 UI 上的筛选顺序。 */
export const SHIP_CLASSES: ShipClass[] = [
  { id: "recon", zh: "侦察机", en: "Recon" },
  { id: "fighter", zh: "战斗机", en: "Fighter" },
  { id: "interceptor", zh: "拦截机", en: "Interceptor" },
  { id: "carrier", zh: "母舰", en: "Carrier" },
  { id: "battleship", zh: "战列舰", en: "Battleship" },
  { id: "shield", zh: "护盾舰", en: "Shield ship" },
  { id: "ew", zh: "电子战舰", en: "EW ship" },
  { id: "stealth", zh: "隐形舰", en: "Stealth ship" },
  { id: "engineering", zh: "工程舰", en: "Engineering ship" },
  { id: "science", zh: "科研船", en: "Science ship" },
  { id: "medical", zh: "医疗补给舰", en: "Medical supply" },
  { id: "transport", zh: "运输机", en: "Transport" },
  { id: "transport-aero", zh: "空天运输", en: "Space-air transport", parent: "transport" },
  { id: "transport-cargo", zh: "矿物/产品运输", en: "Bulk transport", parent: "transport" },
  { id: "transport-private", zh: "私人运输", en: "Private transport", parent: "transport" },
  { id: "transport-military", zh: "军用运输", en: "Military transport", parent: "transport" },
  { id: "tourism", zh: "旅游观光艇", en: "Tour boat" },
  { id: "shuttle", zh: "穿梭机", en: "Shuttle" },
  { id: "shuttle-omni", zh: "全能型", en: "All-round", parent: "shuttle" },
  { id: "shuttle-strategic", zh: "战略型", en: "Strategic", parent: "shuttle" },
  { id: "shuttle-eng", zh: "工程型", en: "Engineering", parent: "shuttle" },
  { id: "shuttle-private", zh: "私人", en: "Private", parent: "shuttle" },
  { id: "shuttle-civil", zh: "民用（快递）", en: "Civil (courier)", parent: "shuttle" },
  { id: "training", zh: "教育实训船", en: "Training ship" },
  { id: "colony", zh: "殖民定居船", en: "Colony ship" },
  { id: "airliner", zh: "客运机", en: "Liner" },
  // 素材文件名里出现「星际巡航舰」，当前舰种清单没有对应项，先单列待确认
  { id: "cruiser", zh: "巡航舰", en: "Cruiser", provisional: true },
];

/** 一张贴图：像素尺寸、舰身锚点、缩放基准。由素材脚本生成。 */
export interface ShipSprite {
  file: string;
  url: string;
  w: number;
  h: number;
  /** 舰身中心在贴图里的相对位置（0..1）；定位与旋转都以这个点为准 */
  anchor: [number, number];
  /** 舰身（alpha>200 的实心部分）最长边，像素 */
  hullLen: number;
  hullW: number;
  hullH: number;
  /** true 表示这艘舰只有一张图，启动态复用了待机图 */
  reused?: boolean;
}

export type ShipState = "idle" | "active";

const SPRITES = spriteData as unknown as Record<string, Record<ShipState, ShipSprite>>;

/** 取某艘舰某个状态的贴图；未知 id 回落到默认舰。 */
export function spriteOf(shipId: string, state: ShipState): ShipSprite {
  const entry = SPRITES[shipId] ?? SPRITES[DEFAULT_SHIP_ID];
  return entry[state] ?? entry.idle;
}

/** 舰船是否只有一张图（没有独立的启动 / 光环素材）。 */
export function hasHaloArt(shipId: string): boolean {
  return !(SPRITES[shipId]?.active?.reused ?? true);
}

export interface Ship {
  /** 正式 ID 待分配，先用素材文件名里的 slug 占位 */
  id: string;
  name: string;
  /** 多舰种：一艘舰可以同时属于工程舰和运输机 */
  type: ShipClassId[];
  /** 正式型号名（素材文件名里暂时没有，留空待补） */
  model: string;
  /** 素材文件名里「名称」前面那段舰种原文，保留出处用（如「高级运输舰、工程舰」） */
  sourceLabel: string;
  /** 版本 / 等级标记，取自文件名末尾（G、Pro、Max、1.0……） */
  version: string;
  imageIdle: string;
  imageActive: string;
  /** 以下字段先占位，等用户提供正式资料 */
  description: string;
  subscription: string;
  price: string;
  org: string;
}

interface ShipSeed extends Omit<Ship, "imageIdle" | "imageActive"> {}

const SEEDS: ShipSeed[] = [
  {
    id: "furina-g",
    name: "Furina",
    type: ["shuttle-omni", "cruiser"],
    model: "",
    sourceLabel: "全能型巡航舰",
    version: "G",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "zues-max",
    name: "Zues",
    type: ["shuttle"],
    model: "",
    sourceLabel: "穿梭机",
    version: "Max",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "gaia",
    name: "Gaia",
    type: ["transport", "engineering"],
    model: "",
    sourceLabel: "高级运输舰、工程舰",
    version: "",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "bluespace",
    name: "BlueSpace",
    type: ["engineering", "shuttle"],
    model: "",
    sourceLabel: "工程舰、穿梭舰",
    version: "",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "open-6",
    name: "Open",
    type: ["science"],
    model: "",
    sourceLabel: "科研舰",
    version: "6",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "science16",
    name: "Science16",
    type: ["science"],
    model: "",
    sourceLabel: "科研巡航舰",
    version: "",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "democracy",
    name: "Democracy",
    type: ["airliner"],
    model: "",
    sourceLabel: "客运机",
    version: "",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "huawei-73",
    name: "HUAWEI",
    type: ["airliner"],
    model: "",
    sourceLabel: "客运机",
    version: "73",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "elon-pro",
    name: "Elon",
    type: ["transport-aero"],
    model: "",
    sourceLabel: "空天运输机",
    version: "Pro",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "google-plus",
    name: "Google",
    type: ["cruiser"],
    model: "",
    sourceLabel: "星际巡航舰",
    version: "Plus",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "savior37",
    name: "Savior37",
    type: ["cruiser"],
    model: "",
    sourceLabel: "星际巡航舰",
    version: "",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "wings-404",
    name: "WingsOfRedemption",
    type: ["medical"],
    model: "",
    sourceLabel: "医疗补给舰",
    version: "404",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "flag-a7",
    name: "Flag",
    type: ["stealth", "ew"],
    model: "",
    sourceLabel: "隐形电子舰",
    version: "a7",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "muse-77",
    name: "Muse",
    type: ["transport"],
    model: "",
    sourceLabel: "运输机",
    version: "77",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "iuniverse",
    name: "iUniverse",
    type: ["transport"],
    model: "",
    sourceLabel: "运输舰",
    version: "1.0",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
  {
    id: "euler-pro",
    name: "Euler",
    type: ["recon"],
    model: "",
    sourceLabel: "侦查舰",
    version: "Pro",
    description: "",
    subscription: "",
    price: "",
    org: "",
  },
];

export const SHIPS: Ship[] = SEEDS.map((seed) => ({
  ...seed,
  imageIdle: spriteOf(seed.id, "idle").url,
  imageActive: spriteOf(seed.id, "active").url,
}));

/** 默认移动星舰：全新安装时星图上就是它。 */
export const DEFAULT_SHIP_ID = "furina-g";

export function getShip(id: string): Ship {
  return SHIPS.find((ship) => ship.id === id) ?? SHIPS[0];
}

/** 显示名：名称 + 版本标记，例如 Furina-G。 */
export function shipLabel(ship: Ship): string {
  return ship.version ? `${ship.name}-${ship.version}` : ship.name;
}

export function classOf(id: ShipClassId): ShipClass | undefined {
  return SHIP_CLASSES.find((entry) => entry.id === id);
}

/** 舰种的显示名（跟随语言）。 */
export function className(id: ShipClassId, english: boolean): string {
  const entry = classOf(id);
  if (!entry) return id;
  return english ? entry.en : entry.zh;
}

/** 该舰种或其任一子舰种是否命中 target。 */
function covers(classId: ShipClassId, target: ShipClassId): boolean {
  let cursor: ShipClassId | undefined = classId;
  while (cursor) {
    if (cursor === target) return true;
    cursor = classOf(cursor)?.parent;
  }
  return false;
}

/** 舰船是否属于某个舰种（父级也命中子级）。 */
export function shipInClass(ship: Ship, target: ShipClassId): boolean {
  return ship.type.some((classId) => covers(classId, target));
}

/** 筛选用：某个舰种下有多少艘舰（含子舰种）。 */
export function countInClass(target: ShipClassId): number {
  return SHIPS.filter((ship) => shipInClass(ship, target)).length;
}
