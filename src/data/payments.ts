/* 支付网络使用本地授权图。所有交易均为模拟。 */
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
    icon: "visa",
  },
  {
    id: "mastercard",
    name: { zh: "Mastercard", en: "Mastercard" },
    kind: "card",
    icon: "mastercard",
  },
  {
    id: "unionpay",
    name: { zh: "银联", en: "UnionPay" },
    kind: "card",
    icon: "unionpay",
  },
  {
    id: "jcb",
    name: { zh: "JCB", en: "JCB" },
    kind: "card",
    icon: "jcb",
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

export type PaymentMethodId = "captain" | "apple" | "google" | "alipay" | "wechat" | "ecard" | "wise" | "swipe";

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
    id: "captain",
    name: { zh: "舰长卡", en: "Captain card" },
    channel: "online",
    hint: { zh: "钱包余额", en: "Wallet" },
    icon: "card-chip",
  },
  {
    id: "apple",
    name: { zh: "Apple Pay", en: "Apple Pay" },
    channel: "online",
    hint: { zh: "线上", en: "Online" },
    icon: "apple",
  },
  {
    id: "google",
    name: { zh: "Google Pay", en: "Google Pay" },
    channel: "online",
    hint: { zh: "线上", en: "Online" },
    icon: "google",
  },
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
