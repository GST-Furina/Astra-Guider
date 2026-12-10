/* 细分目的地：恒星系里的行星、卫星与设施。
   JSON 是数据源，这里只做类型收口；界面用 targetsFor 取某颗恒星下的条目。

   真实条目必须有可查来源（source 是网址）；虚构设施一律 fictional: true，
   界面显示「虚构」。航线本身仍然只算到恒星，细分目标只用于抵达文案。 */

import systemsJson from "./systems.json" with { type: "json" };

export type SystemKind = "planet" | "moon" | "station" | "supply" | "mothership";

export interface SystemTarget {
  id: string;
  /** 所属恒星，对应 stars.json 的 id */
  starId: string;
  kind: SystemKind;
  nameZh: string;
  nameEn: string;
  /** 本作虚构的设施；真实天体为 false */
  fictional: boolean;
  /** 真实天体写来源网址；虚构条目写设定说明 */
  source: string;
}

export const SYSTEMS: SystemTarget[] = systemsJson as SystemTarget[];

export const KIND_LABELS: Record<SystemKind, { zh: string; en: string }> = {
  planet: { zh: "行星", en: "Planet" },
  moon: { zh: "卫星", en: "Moon" },
  station: { zh: "中转站", en: "Transit station" },
  supply: { zh: "补给站", en: "Supply depot" },
  mothership: { zh: "母舰", en: "Mothership" },
};

/** 某颗恒星系里的全部细分目标（保持 JSON 里的顺序）。 */
export function targetsFor(starId: string): SystemTarget[] {
  return SYSTEMS.filter((target) => target.starId === starId);
}

export function findTarget(id: string): SystemTarget | null {
  return SYSTEMS.find((target) => target.id === id) ?? null;
}

/** 列表与抵达文案里的显示名：名称 · 类型（虚构）。 */
export function targetLabel(target: SystemTarget, english: boolean): string {
  const name = english ? target.nameEn : target.nameZh;
  const kind = english ? KIND_LABELS[target.kind].en : KIND_LABELS[target.kind].zh;
  const fiction = target.fictional ? (english ? " (fictional)" : "（虚构）") : "";

  return `${name} · ${kind}${fiction}`;
}
