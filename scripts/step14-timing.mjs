import {performance} from "node:perf_hooks";
import {planRoutes} from "../src/core/planner.ts";
import {STARS,WORMHOLES} from "../src/data/catalog.ts";
import {SYSTEMS} from "../src/data/systems.ts";
import {defaultRouteWormholes} from "../src/core/access.ts";
import {EMPTY_ACCOUNT} from "../src/core/account.ts";
const supplyStars=new Set(SYSTEMS.filter(s=>["supply","station"].includes(s.kind)).map(s=>s.starId));
const planetStars=new Set(SYSTEMS.filter(s=>s.kind==="planet").map(s=>s.starId));
for(const wormholes of [null,defaultRouteWormholes(WORMHOLES,EMPTY_ACCOUNT)]){
 const samples=[];
 for(const from of STARS)for(const to of STARS){
   if(from===to)continue;
   const start=performance.now();
   const plans=planRoutes(STARS,from.id,to.id,{radiusLy:9,wormholes,supplyStars,planetStars});
   samples.push({ms:performance.now()-start,from:from.id,to:to.id,count:plans.length});
 }
 samples.sort((a,b)=>a.ms-b.ms);
 console.log(JSON.stringify({wormholes:!!wormholes,pairs:samples.length,noPlan:samples.filter(s=>!s.count).length,p50:samples[Math.floor(samples.length*.5)].ms,p95:samples[Math.floor(samples.length*.95)].ms,max:samples.at(-1),over500:samples.filter(s=>s.ms>500).length}));
}
