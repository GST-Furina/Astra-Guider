// 第十步规划器统计：全部有序起终点的方案条数分布、含虫洞占比、最长耗时。
// 用法：node scripts/step10-stats.mjs
import { STARS, WORMHOLES } from "../src/data/catalog.ts";
import { SYSTEMS } from "../src/data/systems.ts";
import { planRoutes, planWithWormholes } from "../src/core/planner.ts";
import { buildFlight } from "../src/core/flight.ts";
import { defaultRouteWormholes } from "../src/core/access.ts";

const planetStars = new Set(
  SYSTEMS.filter((t) => t.kind === "planet" || t.kind === "moon").map((t) => t.starId),
);
const supplyStars = new Set(
  SYSTEMS.filter((t) => t.kind === "station" || t.kind === "supply").map((t) => t.starId),
);
const usable = defaultRouteWormholes(WORMHOLES, null);
const excluded = WORMHOLES.filter((h) => h.kind !== "natural" && !usable.includes(h));

function run(label, wormholes) {
  const dist = new Map();
  let pairs = 0, plans = 0, withWorm = 0, maxDur = 0, maxPair = "", worst = 0;
  let noRoute = 0;
  for (const a of STARS) {
    for (const b of STARS) {
      if (a.id === b.id) continue;
      pairs += 1;
      const list = planRoutes(STARS, a.id, b.id, {
        radiusLy: 9,
        wormholes,
        excludedWormholes: excluded,
        planetStars,
        supplyStars,
      });
      plans += list.length;
      dist.set(list.length, (dist.get(list.length) ?? 0) + 1);
      if (list.length === 0) noRoute += 1;
      for (const plan of list) {
        if (plan.wormholeCount > 0) withWorm += 1;
        const d = buildFlight(plan.segments, 1).duration;
        if (d > maxDur) { maxDur = d; maxPair = `${a.id}->${b.id} (${plan.kind})`; }
      }
      worst = Math.max(worst, list.length);
    }
  }
  const distText = [...dist.entries()].sort((x, y) => x[0] - y[0]).map(([k, v]) => `${k}条:${v}`).join("  ");
  console.log(`== ${label}`);
  console.log(`有序起终点 ${pairs} 个；方案总数 ${plans}；无方案 ${noRoute} 对；最多 ${worst} 条`);
  console.log(`方案条数分布：${distText}`);
  console.log(`含虫洞方案 ${withWorm} / ${plans} = ${(100 * withWorm / plans).toFixed(1)}%`);
  console.log(`最长耗时 ${maxDur.toFixed(1)}s @ ${maxPair}`);
}

run("无虫洞（等价旧版“虫洞关闭”）", null);
run("零权限：仅星门（stable）可用 —— 55.3% 是含虫洞方案占比的下界", usable);
run("星门 + 限制级（stable + restricted，未做权限校验，仅作对照）", WORMHOLES.filter((h) => h.kind !== "natural" && h.kind !== "maintenance"));
run("模拟 U 级（stable + restricted，与开发环境 astra:dev-grade=U 的默认方案一致）", WORMHOLES.filter((h) => h.kind === "stable" || h.kind === "restricted"));

const entries = usable.filter(h => h.kind === "stable").flatMap(h =>
  ["from", "to"].map(entry => ({ wormholeId: h.id, entry })));
const options = { radiusLy: 9, availableWormholes: usable, allWormholes: WORMHOLES };
for (const size of [1, 2]) {
  const counts = [0, 0, 0, 0];
  for (const first of entries) {
    const sequences = size === 1 ? [[first]] : entries
      .filter(second => second.wormholeId !== first.wormholeId).map(second => [first, second]);
    for (const sequence of sequences) for (const a of STARS) for (const b of STARS) {
      if (a === b) continue;
      const n = planWithWormholes(STARS, a.id, b.id, sequence, options).plans.length;
      if (n > 3) throw Error(JSON.stringify({ sequence, a, b, n }));
      counts[n]++;
    }
  }
  console.log({ entries: entries.length, size, counts, total: counts.reduce((a,b) => a+b) });
}
