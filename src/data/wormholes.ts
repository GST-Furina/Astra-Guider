/* 虫洞数据校验：JSON 是手写的，坏一条不能把整个星图拖垮。
   sanitizeWormholes 只保留字段合法、自洽的条目；坏条目静默丢弃，不抛错。 */

import type { Wormhole, WormholeCondition, WormholeKind } from "../core/router.ts";

const KINDS: readonly WormholeKind[] = ["stable", "natural", "maintenance", "restricted"];
const CONDITIONS: readonly WormholeCondition[] = ["normal", "busy", "congested"];

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isKind(value: unknown): value is WormholeKind {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function isCondition(value: unknown): value is WormholeCondition {
  return typeof value === "string" && (CONDITIONS as readonly string[]).includes(value);
}

/**
 * 把原始 JSON 清洗成合法的虫洞列表：
 * - id / from / kind 必填；id 重复的后来者丢弃
 * - natural：没有 to，exits 是 ≥3 个互不相同、不含入口本身的恒星 id
 * - 其余类型：必须有 to，且 to ≠ from
 * - condition 缺省为 "normal"；写了非法值视为坏条目
 * - cost 必须是非负有限数；fictional 必须是 true
 */
export function sanitizeWormholes(raw: unknown): Wormhole[] {
  if (!Array.isArray(raw)) return [];

  const out: Wormhole[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const data = item as Record<string, unknown>;

    const id = text(data.id);
    const from = text(data.from);
    const kind = data.kind;
    if (id === "" || from === "" || !isKind(kind) || seenIds.has(id)) continue;

    const cost = data.cost;
    if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0) continue;
    if (data.fictional !== true) continue;

    let condition: WormholeCondition = "normal";
    if (data.condition !== undefined) {
      if (!isCondition(data.condition)) continue;
      condition = data.condition;
    }

    if (kind === "natural") {
      // 游隙没有固定出口；写了 to 的条目按坏数据处理
      if (data.to !== undefined) continue;
      if (!Array.isArray(data.exits)) continue;
      const exits: string[] = [];
      for (const exit of data.exits) {
        const star = text(exit);
        if (star === "" || star === from || exits.includes(star)) continue;
        exits.push(star);
      }
      if (exits.length < 3) continue;
      seenIds.add(id);
      out.push({ id, kind, from, exits, cost, condition, fictional: true });
      continue;
    }

    const to = text(data.to);
    if (to === "" || to === from) continue;
    seenIds.add(id);
    out.push({ id, kind, from, to, cost, condition, fictional: true });
  }

  return out;
}
