/* 订阅方案：两类（用户 / 舰长）× 四档（Free / Standard / Pro / Ultra），共 8 条。
   这一步只立结构：价格和权益都还没定，price 一律留空、权益只放一句占位，
   界面据此显示「待补充」。谁都不许在这里补数字或承诺。 */

import type { Bilingual } from "./sample.ts";

export type PlanCategory = "user" | "captain";
export type PlanTier = "free" | "standard" | "pro" | "ultra";

export interface Plan {
  /** 由类别与档位拼出来，天然唯一，也不怕以后改文案 */
  id: `${PlanCategory}-${PlanTier}`;
  category: PlanCategory;
  tier: PlanTier;
  name: string;
  /** 一句话定位，不是价格承诺 */
  tagline: Bilingual;
  /** 费用：空字符串表示还没定价，界面显示「待补充」 */
  price: string;
  /** 权益：现在只有占位那一句 */
  perks: Bilingual[];
}

/** 档位顺序就是界面顺序：从低到高 */
export const PLAN_TIERS: readonly PlanTier[] = ["free", "standard", "pro", "ultra"];

/** 两类订阅的标题与副标题，界面按这个顺序排两行 */
export const PLAN_CATEGORIES: readonly {
  id: PlanCategory;
  name: Bilingual;
  subtitle: Bilingual;
}[] = [
  {
    id: "user",
    name: { zh: "用户订阅", en: "User plans" },
    subtitle: { zh: "含工作者", en: "Crew included" },
  },
  {
    id: "captain",
    name: { zh: "舰长订阅", en: "Captain plans" },
    subtitle: { zh: "最高权限", en: "Highest authority" },
  },
];

/** 四个等级名，中英一致（是产品名，不翻译） */
const TIER_NAMES: Record<PlanTier, string> = {
  free: "Free",
  standard: "Standard",
  pro: "Pro",
  ultra: "Ultra",
};

/** 每档的定位：只描述档次的相对位置，不描述权益 */
const TIER_TAGLINES: Record<PlanTier, Bilingual> = {
  free: { zh: "基础档", en: "Entry tier" },
  standard: { zh: "常用档", en: "Everyday tier" },
  pro: { zh: "进阶档", en: "Advanced tier" },
  ultra: { zh: "最高档", en: "Top tier" },
};

/** 价格待定 */
export const PLAN_PRICE_PENDING: Bilingual = { zh: "待补充", en: "TBD" };

/** 权益占位：每张卡只有这一句，不编造具体权益 */
export const PLAN_PERK_PENDING: Bilingual = { zh: "权益说明待补充", en: "Perk details TBD" };

/** 订阅状态：还没接计费系统 */
export const PLAN_STATUS_PENDING: Bilingual = { zh: "待接入", en: "Not connected" };

/** 升级按钮的文案：现在是禁用态 */
export const PLAN_CTA: Bilingual = { zh: "即将开放", en: "Coming soon" };

export const PLANS: readonly Plan[] = PLAN_CATEGORIES.flatMap((category) =>
  PLAN_TIERS.map((tier) => ({
    id: `${category.id}-${tier}` as const,
    category: category.id,
    tier,
    name: TIER_NAMES[tier],
    tagline: TIER_TAGLINES[tier],
    price: "",
    perks: [{ ...PLAN_PERK_PENDING }],
  })),
);

/** 取某一类的四档，保持 PLAN_TIERS 的顺序 */
export function plansOf(category: PlanCategory): Plan[] {
  return PLANS.filter((plan) => plan.category === category);
}

/** 页面底部那句说明：讲清楚这里为什么什么都没有 */
export const PLANS_NOTE: Bilingual = {
  zh: "价格与权益尚未确定，这里只搭结构；订阅状态、支付与汇率都还没接入。",
  en: "Pricing and perks are not settled yet; this page only holds the structure. Status, payment and exchange rates are not connected.",
};
