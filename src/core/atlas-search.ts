import { STARS, WORMHOLES } from "../data/catalog.ts";
import { SYSTEMS, KIND_LABELS } from "../data/systems.ts";
import { moonById, satellites } from "../data/solar.ts";
import type { WormholeKind } from "./router.ts";

type Names = { nameZh: string; nameEn: string };
export type AtlasObject = Names & {
  id: string;
  starId: string;
  parentId?: string;
  kind: { zh: string; en: string };
  fictional: boolean;
  role: "star" | "body" | "port" | "gate";
  source?: string;
  orbitAu?: number;
  periodDays?: number;
};
const gates: Record<WormholeKind, AtlasObject["kind"]> = {
  stable: { zh: "星门", en: "Star gate" },
  maintenance: { zh: "检修星门", en: "Gate under maintenance" },
  restricted: { zh: "限制级星门", en: "Restricted gate" },
  natural: { zh: "游隙", en: "Drift rift" },
};
const stars = new Map(STARS.map(s => [s.id, s]));
export const objects: AtlasObject[] = [
  ...STARS.map(s => ({ ...s, role: "star" as const, starId: s.id, fictional: false, kind: { zh: "恒星", en: "Star" } })),
  ...SYSTEMS.map(s => ({ ...s, role: "body" as const, kind: KIND_LABELS[s.kind] })),
  { id: "home", role: "port", nameZh: "HOME", nameEn: "Home Port", fictional: true, starId: "sun",
    parentId: "jupiter", kind: { zh: "母港", en: "Home port" } },
  ...WORMHOLES.map(w => {
    const a = stars.get(w.from)!;
    const b = w.to ? stars.get(w.to) : null;
    const kind = gates[w.kind];
    return { id: w.id, role: "gate" as const, starId: a.id, fictional: true, kind,
      nameZh: a.nameZh + (b ? " → " + b.nameZh : "") + " " + kind.zh,
      nameEn: a.nameEn + (b ? " → " + b.nameEn : "") + " " + kind.en };
  }),
];
export const byId = new Map(objects.map(o => [o.id, o]));
export const canPlan = (o: AtlasObject) => o.role === "star" || o.role === "body";
export const name = (o: Names, en: boolean) => en ? o.nameEn : o.nameZh;
const aliases: Record<string, string[]> = {
  sun: ["太阳系", "solar system", "taiyang"], jupiter: ["muxing", "木星系"],
  earth: ["diqiu"], moon: ["月球", "yueqiu"], europa: ["muweier"],
  home: ["母港", "木星轨道", "木星轨道母港", "mugang"], sirius: ["tianlangxing"],
  mercury: ["shuixing"], venus: ["jinxing"], mars: ["huoxing"], saturn: ["tuxing"],
  uranus: ["tianwangxing"], neptune: ["haiwangxing"],
};
const normalize = (q: string) => q.normalize("NFKC").toLowerCase().replace(/[\s·_-]/g, "");
for (const m of satellites) if (m.id!=="moon") {
  aliases[m.id]=[...(aliases[m.id]??[]),m.nameZh.slice(0,2)+m.no];
}
const index = objects.map(o => ({
  o, names: [o.nameZh, o.nameEn, o.id, ...(aliases[o.id] ?? [])].map(normalize),
  related: [o.kind.zh, o.kind.en, ...(o.role === "gate" ? ["虫洞", "wormhole"] : []),
    ...[o.parentId, o.starId].flatMap(id => {
      const parent = id && byId.get(id);
      return parent ? [parent.nameZh, parent.nameEn] : [];
    })].map(normalize),
}));
export function searchAtlas(query: string): AtlasObject[] {
  const q = normalize(query);
  if (!q) return [];
  if (q.startsWith("astra:")) return objects.filter(o => normalize("astra:" + o.id) === q);
  return index.map(({ o, names, related }) => ({
    o, rank: names.includes(q) ? 0 : names.some(n => n.startsWith(q)) ? 1
      : names.some(n => n.includes(q)) ? 2 : related.some(n => n.includes(q)) ? 3 : 4,
  })).filter(hit => hit.rank < 4).sort((a, b) => a.rank - b.rank).map(hit => hit.o);
}
export function context(o: AtlasObject, en: boolean): string {
  const parent = o.parentId && byId.get(o.parentId);
  const host = stars.get(o.starId)!;
  const system = host.id === "sun" ? (en ? "Solar System" : "太阳系") : name(host, en);
  return [en ? o.kind.en : o.kind.zh, o.role !== "star" && system, parent && name(parent, en),
    o.fictional && (en ? "Fictional" : "虚构"), !canPlan(o) && (en ? "View only" : "仅浏览")].filter(Boolean).join(" · ");
}
export function fact(o: AtlasObject, en: boolean): string {
  const host = stars.get(o.starId)!;
  if (o.role === "port") return en ? "Home port in Jupiter orbit" : "位于木星轨道的母港";
  if (o.role === "gate") return o.id.startsWith("rift-")
    ? (en ? "Random exit · Not a destination" : "出口随机，不能设为目的地")
    : (en ? "Route passage only" : "仅可作为航线通道，不能设为目的地");
  if (o.role === "star" && host.id === "sun") return en ? "Origin of the local star map" : "近邻星图的距离基准";
  if (o.role === "star") return (en ? "From Sun " : "距太阳 ") + host.distanceLy + " ly  ·  "
    + (en ? "RA " : "赤经 ") + host.raDeg + "°  ·  " + (en ? "Dec " : "赤纬 ") + host.decDeg + "°";
  const moon=moonById.get(o.id);
  if (moon) return (en ? "Mean radius ≈ " : "平均半径约 ")+moon.radiusKm+" km · "+
    (en ? "Semi-major axis ≈ " : "轨道半长轴约 ")+moon.axisKm.toLocaleString()+" km";
  if (o.orbitAu && o.periodDays) return (en ? "Semi-major axis ≈ " : "轨道半长轴约 ") + o.orbitAu
    + " AU · " + (en ? "Period ≈ " : "公转周期约 ") + o.periodDays + (en ? " days" : " 天");
  if (o.orbitAu) return (en ? "Orbital radius ≈ " : "轨道半径约 ") + o.orbitAu + " AU";
  return host.id === "sun" ? (en ? "Orbital distance unavailable" : "暂无轨道距离数据")
    : (en ? "Host star from Sun " : "所属恒星距太阳 ") + host.distanceLy + " ly";
}
export function publicSummary(o: AtlasObject, en: boolean): string {
  return [o.nameZh, o.nameEn, context(o, en), fact(o, en), "astra:" + o.id].join(" · ");
}
