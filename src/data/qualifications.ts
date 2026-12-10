/* 资格块（占位）：入舰资格、执舰资格两行。
   规则还没定，只摆「待定义」和一句说明，不写任何门槛数值 ——
   免得以后改规则时有人把这句当成事实。资格独立于订阅，这里不引用任何订阅数据。 */

import type { Bilingual } from "./sample.ts";

export interface QualificationRow {
  id: "boarding" | "command";
  name: Bilingual;
  /** 状态文案；现在一律「待定义」 */
  status: Bilingual;
}

/** 状态：规则未定 */
export const QUALIFICATION_STATUS_PENDING: Bilingual = { zh: "待定义", en: "TBD" };

/** 两行资格，按界面顺序排列 */
export const QUALIFICATIONS: readonly QualificationRow[] = [
  {
    id: "boarding",
    name: { zh: "入舰资格", en: "Boarding clearance" },
    status: QUALIFICATION_STATUS_PENDING,
  },
  {
    id: "command",
    name: { zh: "执舰资格", en: "Command clearance" },
    status: QUALIFICATION_STATUS_PENDING,
  },
];

/** 资格的规则状态：与订阅无关，规则尚未定义 */
export const QUALIFICATIONS_NOTE: Bilingual = {
  zh: "资格独立于订阅，规则待定",
  en: "Qualifications are independent of subscriptions. Rules to be defined.",
};
