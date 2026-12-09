/* 订阅方案（占位）：先把结构立起来，价格、币种、汇率、折扣、权益都不填真实数据，
   也不接支付。UI 只负责把「待补充」摆出来。 */

import type { Bilingual } from "./sample.ts";

export interface Plan {
  id: string;
  name: Bilingual;
  /** 一句话定位，不是价格承诺 */
  tagline: Bilingual;
  /** 费用 / 币种 / 汇率 / 折扣都留空 = 待补充 */
  price: string;
  currency: string;
  fxRate: string;
  discount: string;
  /** 权益说明占位 */
  perks: Bilingual[];
}

/** 当前订阅状态（占位）：本地档案默认落在免费档，没有真实计费。 */
export const CURRENT_PLAN_ID = "cadet";

export const PLANS: Plan[] = [
  {
    id: "cadet",
    name: { zh: "见习领航", en: "Cadet" },
    tagline: { zh: "免费档，规划与星图可用", en: "Free: routing and the star map" },
    price: "",
    currency: "",
    fxRate: "",
    discount: "",
    perks: [
      { zh: "航线规划与星图浏览", en: "Route planning and star map" },
      { zh: "更多权益待补充", en: "More perks to be added" },
    ],
  },
  {
    id: "navigator",
    name: { zh: "领航员", en: "Navigator" },
    tagline: { zh: "面向常飞的舰长", en: "For captains who fly often" },
    price: "",
    currency: "",
    fxRate: "",
    discount: "",
    perks: [
      { zh: "权益说明待补充", en: "Perks to be added" },
      { zh: "权益说明待补充", en: "Perks to be added" },
    ],
  },
  {
    id: "captain",
    name: { zh: "舰长", en: "Captain" },
    tagline: { zh: "面向舰队与团队", en: "For fleets and teams" },
    price: "",
    currency: "",
    fxRate: "",
    discount: "",
    perks: [
      { zh: "权益说明待补充", en: "Perks to be added" },
      { zh: "权益说明待补充", en: "Perks to be added" },
    ],
  },
];

/** 订阅板块底部说明 */
export const SUBSCRIPTION_NOTES: Bilingual[] = [
  {
    zh: "费用、币种、汇率、折扣均为占位字段，尚未接入支付与账号计费。",
    en: "Price, currency, FX rate and discount are placeholders; no payment or billing yet.",
  },
  { zh: "升级入口暂未开放。", en: "Upgrade is not open yet." },
];
