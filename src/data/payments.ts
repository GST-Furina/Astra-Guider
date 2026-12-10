/* 支付网络与支付方式：只描述选项，不描述规则。
 * 真实品牌（Visa / Mastercard / 银联 / JCB / 支付宝 / 微信 / Wise）一律先尝试官方品牌资源；
 * 本机探测结果：Visa 品牌页 404、Mastercard 403、银联与支付宝/微信页面要求商户或开放平台账号、
 * JCB 无响应、Wise 品牌页 404 —— 均拿不到可直接使用的原始素材，按约定回退为「通用图标 + 名称」，
 * 不自己仿画品牌标识。三个虚构网络（星联网 / 黑洞视野 / 高级认证比特币交易所）用原创线条图标。 */

import type { Bilingual } from "./sample.ts";

export type PaymentNetworkId = "visa" | "mastercard" | "unionpay" | "jcb" | "starnet" | "blackhole" | "btcex";

export interface PaymentNetwork {
  id: PaymentNetworkId;
  name: Bilingual;
  kind: "card" | "fictional" | "exchange";
  /** 图标 id，见 src/ui/icons.ts */
  icon: string;
  /** 品牌素材情况；虚构网络不填 */
  brand?: { official: string; status: "unavailable"; note: Bilingual };
}

export const NETWORKS: readonly PaymentNetwork[] = [
  {
    id: "visa",
    name: { zh: "Visa", en: "Visa" },
    kind: "card",
    icon: "card",
    brand: {
      official: "https://usa.visa.com/",
      status: "unavailable",
      note: { zh: "官方品牌素材页 404，改用通用卡片图标", en: "Official brand assets page 404; generic card icon used" },
    },
  },
  {
    id: "mastercard",
    name: { zh: "Mastercard", en: "Mastercard" },
    kind: "card",
    icon: "card-chip",
    brand: {
      official: "https://brand.mastercard.com/",
      status: "unavailable",
      note: { zh: "官方品牌中心 403 / 需登录授权，改用通用图标", en: "Brand center 403 / login required; generic icon used" },
    },
  },
  {
    id: "unionpay",
    name: { zh: "银联", en: "UnionPay" },
    kind: "card",
    icon: "card-globe",
    brand: {
      official: "https://open.unionpay.com/",
      status: "unavailable",
      note: { zh: "素材需商户账号，未直接提供下载，改用通用图标", en: "Assets require a merchant account; generic icon used" },
    },
  },
  {
    id: "jcb",
    name: { zh: "JCB", en: "JCB" },
    kind: "card",
    icon: "card-contactless",
    brand: {
      official: "https://www.jcbcard.com/",
      status: "unavailable",
      note: { zh: "官方站不可达，改用通用图标", en: "Official site unreachable; generic icon used" },
    },
  },
  {
    id: "starnet",
    name: { zh: "星联网", en: "StarNet" },
    kind: "fictional",
    icon: "starnet",
  },
  {
    id: "blackhole",
    name: { zh: "黑洞视野", en: "Blackhole Vision" },
    kind: "fictional",
    icon: "blackhole",
  },
  {
    id: "btcex",
    name: { zh: "高级认证比特币交易所", en: "Premium certified Bitcoin exchange" },
    kind: "exchange",
    icon: "btcex",
  },
];

export type PaymentMethodId = "alipay" | "wechat" | "ecard" | "wise" | "swipe";

export interface PaymentMethod {
  id: PaymentMethodId;
  name: Bilingual;
  channel: "online" | "offline";
  /** 一句话说明 */
  hint: Bilingual;
  icon: string;
  brand?: { official: string; status: "unavailable"; note: Bilingual };
}

export const METHODS: readonly PaymentMethod[] = [
  {
    id: "alipay",
    name: { zh: "支付宝", en: "Alipay" },
    channel: "online",
    hint: { zh: "线上", en: "Online" },
    icon: "wallet",
    brand: {
      official: "https://open.alipay.com/",
      status: "unavailable",
      note: { zh: "开放平台需账号授权，改用通用图标", en: "Open platform requires an account; generic icon used" },
    },
  },
  {
    id: "wechat",
    name: { zh: "微信支付", en: "WeChat Pay" },
    channel: "online",
    hint: { zh: "线上", en: "Online" },
    icon: "chat",
    brand: {
      official: "https://pay.weixin.qq.com/",
      status: "unavailable",
      note: { zh: "素材需商户号，改用通用图标", en: "Assets require a merchant ID; generic icon used" },
    },
  },
  {
    id: "ecard",
    name: { zh: "线上电子卡交易", en: "Online e-card transaction" },
    channel: "online",
    hint: { zh: "走专门电子网络", en: "Via the dedicated electronic network" },
    icon: "chip",
  },
  {
    id: "wise",
    name: { zh: "Wise", en: "Wise" },
    channel: "online",
    hint: { zh: "线上", en: "Online" },
    icon: "transfer",
    brand: {
      official: "https://wise.com/brand",
      status: "unavailable",
      note: { zh: "品牌页 404，改用通用图标", en: "Brand page 404; generic icon used" },
    },
  },
  {
    id: "swipe",
    name: { zh: "刷卡", en: "Card swipe" },
    channel: "offline",
    hint: { zh: "线下，仅刷卡", en: "Offline, card swipe only" },
    icon: "swipe",
  },
];

/** 支付页顶部的固定文案 */
export const PAY_TEXT = {
  title: { zh: "支付", en: "Payment" },
  demo: { zh: "演示订单 · 不会产生真实交易", en: "Demo order · no real transaction" },
  summary: { zh: "订单摘要", en: "Order summary" },
  amount: { zh: "金额", en: "Amount" },
  network: { zh: "支付网络", en: "Payment network" },
  method: { zh: "支付方式", en: "Payment method" },
  passcode: { zh: "支付密码", en: "Payment password" },
  result: { zh: "模拟结果", en: "Mock result" },
  next: { zh: "下一步", en: "Next" },
  pay: { zh: "确认支付", en: "Pay" },
  success: { zh: "支付成功（模拟）", en: "Payment succeeded (mock)" },
  fail: { zh: "支付失败（模拟）", en: "Payment failed (mock)" },
  cancel: { zh: "已取消（模拟）", en: "Cancelled (mock)" },
} satisfies Record<string, Bilingual>;
