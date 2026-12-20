import { STARS, WORMHOLES } from "../src/data/catalog.ts";
import { distanceLy } from "../src/core/coords.ts";
import { planRoutes } from "../src/core/planner.ts";
import assert from "node:assert/strict";

// Boolean reachability via transitive closure. Each star has two states:
// even = ready, odd = cooling down. No production graph or cost function.
const gates = WORMHOLES.filter(h => h.kind === "stable");
const n = STARS.length;
let count = 0, unreachable = 0, candidates = 0;
for (const radiusLy of [4, 9, 15]) {
  const can = Array.from({length:2*n}, (_, i) =>
    Array.from({length:2*n}, (_, j) => i === j));
  for (const [i,a] of STARS.entries()) for (const [j,b] of STARS.entries()) {
    if (i === j) continue;
    const d = distanceLy(a,b);
    if (d <= 5) can[2*i][2*j+1] = true;
    if (d <= radiusLy || gates.some(g => (g.from === a.id && g.to === b.id) || (g.to === a.id && g.from === b.id))) {
      can[2*i][2*j] = can[2*i+1][2*j] = true;
    }
  }
  for (let k=0; k<2*n; k++) for (const row of can) if (row[k]) {
    for (let j=0; j<2*n; j++) row[j] ||= can[k][j];
  }
  for (let i=0; i<n; i++) for (const length of [1,3,6,12]) {
    const path = Array.from({length:length+2}, (_,j) => (i+j*7)%n);
    let states = [2*i];
    for (const p of path.slice(1)) states = [2*p,2*p+1].filter(t => states.some(s => can[s][t]));
    const ids = path.map(p => STARS[p].id);
    const plans = planRoutes(STARS, ids[0], ids.at(-1), { radiusLy, waypoints:ids.slice(1,-1), wormholes:gates });
    assert.equal(plans.length > 0, states.length > 0, JSON.stringify({radiusLy, ids}));
    count++;
    if (!plans.length) unreachable++;
    candidates += plans.length;
  }
}
console.log({count, unreachable, candidates, mismatches:0});
