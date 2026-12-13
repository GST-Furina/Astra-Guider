/* 首页问候语：把「身份 + 执舰资格 + 语言」换算成一句话，纯函数，方便测试。
 * 身份取自 core/account（姓名、认证状态）；执舰资格是 account.command；
 * 登舰资格只在本次运行内有效，跟问候语无关，不在这里读。 */

import type { Bilingual } from "../data/sample.ts";

export type GreetingLang = "zh" | "en";

/** 问候语需要的最小身份信息；直接用 core/account 的字段裁出来即可。 */
export interface GreetingIdentity {
  /** 认证时填写的姓名；未认证或空串时回落为「旅行者 / Traveler」 */
  name: string;
  /** 是否已通过个人身份认证 */
  verified: boolean;
}

const TRAVELER: Bilingual = { zh: "旅行者", en: "Traveler" };
const CAPTAIN: Bilingual = { zh: "舰长", en: "Captain" };

/** 已认证且拿到执舰资格才算舰长；没有身份就没有称呼可言。 */
export function isCaptain(identity: GreetingIdentity, qualified: boolean): boolean {
  return identity.verified && qualified;
}

/** 「{称呼}，去哪颗星？」→ 「{name}, where to?」/「Captain {name}, where to?」 */
export function greetingFor(identity: GreetingIdentity, qualified: boolean, lang: GreetingLang): string {
  const name = identity.name.trim();
  const captain = isCaptain(identity, qualified);
  const addressed = identity.verified && name !== "";

  if (lang === "en") {
    if (!addressed) return `${TRAVELER.en}, where to?`;
    return captain ? `${CAPTAIN.en} ${name}, where to?` : `${name}, where to?`;
  }

  if (!addressed) return `${TRAVELER.zh}，去哪颗星？`;
  return captain ? `${name} ${CAPTAIN.zh}，去哪颗星？` : `${name}，去哪颗星？`;
}
