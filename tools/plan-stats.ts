/* 方案时长统计：报告里的数字都由这个脚本一键复跑，只吃 src/data 的真实星表。

   用法：
     node tools/plan-stats.ts

   为什么单独放一个脚本：上一版修复报告的「41 颗恒星 / 4054 条方案」是临时脚本
   的口径，和仓库里的真实数据对不上（真实星表 26 颗）。统计口径必须写进仓库、
   可复跑、可被复审逐行核对，所以钉在这里。

   口径（与 tests/flight.test.ts 一致）：
     - 起终点：STARS 里所有有序对（from ≠ to）
     - 规划：planRoutes(STARS, from, to, { radiusLy: 9, wormholes, supplyStars, planetStars })
       supplyStars = supply|station 的恒星，planetStars = planet 的恒星
     - 时长：buildFlight(plan.segments, 7).duration（固定种子，只影响速度形状不影响时长）
     - 两遍：wormholes = null（不开虫洞）与 wormholes = WORMHOLES（开虫洞），
       界面上「虫洞（虚构）」是可选玩法，两遍合计才是全部组合
     - 分位数：最近秩法（idx = ceil(p * n) - 1） */

import type { Segment } from "../src/core/router.ts";
import { buildFlight } from "../src/core/flight.ts";
import { planRoutes } from "../src/core/planner.ts";
import { STARS, WORMHOLES } from "../src/data/catalog.ts";
import { SYSTEMS } from "../src/data/systems.ts";

const SUPPLY = new Set(SYSTEMS.filter((s) => s.kind === "supply" || s.kind === "station").map((s) => s.starId));
const PLANETS = new Set(SYSTEMS.filter((s) => s.kind === "planet").map((s) => s.starId));

interface Row {
  kind: string;
  seconds: number;
  signature: string;
  pass: string;
  /** 含巡航段（true）还是纯折跃/虫洞（false） */
  cruise: boolean;
}

const hasCruise = (segments: Segment[]): boolean => segments.some((s) => s.type === "cruise");

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

function line(rows: number[]): string {
  const sorted = [...rows].sort((a, b) => a - b);
  return [
    sorted[0].toFixed(2),
    percentile(sorted, 0.05).toFixed(2),
    percentile(sorted, 0.5).toFixed(2),
    percentile(sorted, 0.95).toFixed(2),
    sorted[sorted.length - 1].toFixed(2),
  ].join(" | ");
}

function run(pass: string, wormholes: boolean): Row[] {
  const options = { radiusLy: 9, wormholes: wormholes ? WORMHOLES : null, supplyStars: SUPPLY, planetStars: PLANETS };
  const rows: Row[] = [];
  for (const from of STARS) {
    for (const to of STARS) {
      if (from.id === to.id) continue;
      for (const plan of planRoutes(STARS, from.id, to.id, options)) {
        rows.push({
          kind: plan.kind,
          seconds: buildFlight(plan.segments, 7).duration,
          // 行程签名：只看「走过哪些恒星、什么方式」，两遍重复的行程会撞签名
          signature: plan.segments.map((s) => `${s.from}>${s.to}:${s.type}`).join("|"),
          pass,
          cruise: hasCruise(plan.segments),
        });
      }
    }
  }
  return rows;
}

const pairs = STARS.length * (STARS.length - 1);
const off = run("wormholes=null", false);
const on = run("wormholes=on", true);
const all = [...off, ...on];

function report(title: string, rows: Row[]): void {
  const withCruise = rows.filter((r) => r.cruise);
  const pure = rows.filter((r) => !r.cruise);
  console.log(`\n## ${title}`);
  console.log(`方案 ${rows.length} 条（含巡航 ${withCruise.length}，纯折跃/虫洞 ${pure.length}）`);
  console.log(`| 组 | 条数 | min | p05 | p50 | p95 | max |`);
  console.log(`| --- | --- | --- | --- | --- | --- | --- |`);
  console.log(`| 全部 | ${rows.length} | ${line(rows.map((r) => r.seconds))} |`);
  console.log(`| 含巡航段 | ${withCruise.length} | ${line(withCruise.map((r) => r.seconds))} |`);
  console.log(`| 纯折跃/虫洞 | ${pure.length} | ${line(pure.map((r) => r.seconds))} |`);
  const short = rows.filter((r) => r.seconds < 15).length;
  const long = rows.filter((r) => r.seconds > 60).length;
  console.log(`短于 15 秒 ${short} 条；长于 60 秒 ${long} 条`);
}

console.log(`# 方案时长统计（数据源 src/data）`);
console.log(`\n恒星 ${STARS.length} 颗；有序起终点对 ${pairs} 个；虫洞 ${WORMHOLES.length} 条；系统条目 ${SYSTEMS.length} 条`);
const kinds: Record<string, number> = {};
for (const system of SYSTEMS) kinds[system.kind] = (kinds[system.kind] ?? 0) + 1;
console.log(`系统构成：${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join("，")}`);
console.log(`供给星 ${SUPPLY.size} 颗，行星 ${PLANETS.size} 颗`);

report("wormholes = null（不开虫洞）", off);
report("wormholes = WORMHOLES（开虫洞）", on);
report("两遍合计", all);

const planKinds: Record<string, number> = {};
for (const row of all) planKinds[row.kind] = (planKinds[row.kind] ?? 0) + 1;
console.log(`\n方案类型：${Object.entries(planKinds).map(([k, v]) => `${k} ${v}`).join("，")}`);

// 去重口径核对：旧报告的 4054 恰好等于「按行程签名去重」后的条数吗？
const unique = new Set(all.map((r) => r.signature));
console.log(`\n两遍合计 ${all.length} 条，按行程签名去重后 ${unique.size} 条（重复 ${all.length - unique.size} 条）`);
const dupOff = new Set(off.map((r) => r.signature));
const dupOn = new Set(on.map((r) => r.signature));
console.log(`只在 wormholes=null 出现 ${[...dupOff].filter((s) => !dupOn.has(s)).length} 个签名，只在开虫洞出现 ${[...dupOn].filter((s) => !dupOff.has(s)).length} 个签名`);
