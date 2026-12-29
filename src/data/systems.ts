/* 细分目的地：恒星系里的行星、卫星与设施。
   JSON 是数据源，这里只做类型收口；界面用 targetsFor 取某颗恒星下的条目。

   真实条目必须有可查来源（source 是网址）；虚构设施一律 fictional: true，
   界面显示「虚构」。星际航线仍然只算到恒星，细分目标用于系内航行的终点与抵达文案。

   orbitAu 是轨道半径（天文单位），只给系内布局排轨道用；卫星没有轨道半径，
   用 parentId 挂在所属行星旁边。两个字段都是可选的，缺了按排列顺序摆在系统外侧。 */

import systemsJson from "./systems.json" with { type: "json" };
import { satellites, moonSource } from "./solar.ts";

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
  /** 轨道半长轴（天文单位，正数）。只有查到来源的条目才填，卫星不填 */
  orbitAu?: number;
  /** Approximate sidereal orbital period in Earth days, when published. */
  periodDays?: number;
  /** 卫星必填：所属行星的 id，必须是恒星系里的行星 */
  parentId?: string;
}

const KINDS: readonly SystemKind[] = ["planet", "moon", "station", "supply", "mothership"];

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** 缺字段返回 undefined，写错返回 null（调用方据此丢弃整条）。 */
function optionalOrbit(value: unknown): number | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

function optionalParent(value: unknown): string | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (!isText(value)) return null;
  return value;
}

type Row = Record<string, unknown>;

/** 单条校验：必填字段 + orbitAu / parentId 的形状。parentId 的指向由调用方查表。 */
function parseTarget(row: Row): SystemTarget | null {
  const orbitAu = optionalOrbit(row.orbitAu);
  if (orbitAu === null) return null;
  const periodDays = optionalOrbit(row.periodDays);
  if (periodDays === null) return null;
  const parentId = optionalParent(row.parentId);
  if (parentId === null) return null;

  const target: SystemTarget = {
    id: row.id as string,
    starId: row.starId as string,
    kind: row.kind as SystemKind,
    nameZh: row.nameZh as string,
    nameEn: row.nameEn as string,
    fictional: row.fictional as boolean,
    source: row.source as string,
  };
  if (orbitAu !== undefined) target.orbitAu = orbitAu;
  if (periodDays !== undefined) target.periodDays = periodDays;
  if (parentId !== undefined) target.parentId = parentId;

  return target;
}

/** 数据是手写的，加载时先过一遍：缺字段、kind 不认识、轨道数据写错就丢弃，
    别等路线页渲染时炸。卫星要挂在本星系已成立的行星上，否则也丢。 */
export function sanitizeSystems(input: unknown): SystemTarget[] {
  if (!Array.isArray(input)) return [];

  const seen = new Set<string>();
  const rows: { index: number; row: Row }[] = [];

  input.forEach((entry, index) => {
    if (typeof entry !== "object" || entry === null) return;
    const row = entry as Row;

    if (
      !isText(row.id)
      || !isText(row.starId)
      || !isText(row.nameZh)
      || !isText(row.nameEn)
      || !isText(row.source)
      || typeof row.fictional !== "boolean"
      || !KINDS.includes(row.kind as SystemKind)
    ) {
      return;
    }

    // id 重复会让 targetsFor / findTarget 的结果取决于写入顺序，直接保留第一条
    if (seen.has(row.id)) return;
    seen.add(row.id);

    rows.push({ index, row });
  });

  const kept: { index: number; target: SystemTarget }[] = [];

  // 第一轮只收行星：卫星的 parentId 必须在它们里面找到
  const planets = new Map<string, SystemTarget>();
  for (const { index, row } of rows) {
    if (row.kind !== "planet") continue;
    const target = parseTarget(row);
    if (!target) continue;
    // 行星不该有母星，写了就是数据错
    if (target.parentId) continue;
    planets.set(target.id, target);
    kept.push({ index, target });
  }

  for (const { index, row } of rows) {
    if (row.kind === "planet") continue;
    const target = parseTarget(row);
    if (!target) continue;

    if (target.kind === "moon") {
      const parent = target.parentId ? planets.get(target.parentId) : undefined;
      // 卫星必须挂在本星系的行星上；跨星系的挂载没有任何意义
      if (!parent || parent.starId !== target.starId) continue;
    } else if (target.parentId) {
      // 行星以外的天体不是卫星，不挂 parentId
      continue;
    }

    kept.push({ index, target });
  }

  // 保持 JSON 里的原始顺序，界面标签的顺序才不会因为两轮校验而变
  return kept.sort((a, b) => a.index - b.index).map((item) => item.target);
}

// Original rows win, including their IDs, ordering and individual source URLs.
export const SYSTEMS: SystemTarget[] = sanitizeSystems([...systemsJson, ...satellites.map(m=>({
  id:m.id, starId:"sun", kind:"moon", parentId:m.planet, nameZh:m.nameZh, nameEn:m.name,
  fictional:false, source:moonSource,
}))]);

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
