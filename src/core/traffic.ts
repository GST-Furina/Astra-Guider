import type { Segment } from "./router.ts";
import type { RoutePlan } from "./planner.ts";
import { distanceLy, type Star } from "./coords.ts";

export type Passage=Pick<Segment,"from"|"to"|"distanceLy"|"type">;
export const interval=5*60_000;
export const events={
 clear:["畅通","Clear"], busy:["船队汇流","Convoy traffic"], dust:["碎片漂移","Drifting debris"],
 flare:["辐射增强","Radiation surge"], fold:["折跃干扰","Fold interference"],
 gate:["通道不稳","Unstable passage"], control:["航道管制","Traffic controls"]
} as const;
type EventName=keyof typeof events;
export type Sector="satellite"|"system"|"star";
const limit=(n:number)=>Math.max(0,Math.min(1,n));
function hash(s:string){
 let n=2166136261;
 for(const ch of s)n=Math.imul(n^ch.charCodeAt(0),16777619);
 n=Math.imul(n^(n>>>16),0x85ebca6b);
 n=Math.imul(n^(n>>>13),0xc2b2ae35);
 return ((n^(n>>>16))>>>0)/4294967296;
}

// One simulated, two-way lane. Each lane's incidents span one to three
// five-minute periods. Starting the app or changing playback cannot reroll one.
export function conditions(p:Passage,at:number,sector:Sector="star",variant=0){
 const key=[p.from,p.to].sort().join("|")+"|"+p.type+"|"+variant;
 const slot=Math.floor(at/interval),span=1+Math.floor(hash(key)*3);
 const wave=Math.floor(slot/span);
 const q=hash(key+"@"+wave),special=p.type!=="cruise";
 const local=sector!=="star",close=sector==="satellite";
 const exposure=local?0:limit(p.distanceLy/18);
 const severe=close ? .024 : local ? .05 : .064+.045*exposure+(special ? .07 : 0);
 const warn=close ? .063 : local ? .128 : .16+.087*exposure+(special ? .06 : 0);
 const level=q<severe?2:q<severe+warn?1:0;
 const list:EventName[]=level===2?["control","dust","flare"]:["busy","dust","busy","flare"];
 if(special)list.push(p.type==="fold"?"fold":"gate");
 const event:EventName=level?list[Math.floor(hash(key+"#"+wave)*list.length)]:"clear";
 const density=limit(.05+hash(key+":"+slot)*.43+level*.21+(event==="busy" ? .18 : 0));
 const baseline=local ? (close ? .07 : .16) : .6+exposure*1.3+(special ? .8 : 0);
 const risk=+(baseline*(1+density*.9+level**2*1.35)*([1,.77,1.25][variant]??1)).toFixed(2);
 return {event,level,density,risk,until:(wave+1)*span*interval};
}
export function trafficLabel(c:ReturnType<typeof conditions>,en=false){
 return events[c.event][en?1:0];
}

// Unknown natural exits cannot participate in preview, ranking or labels.
export function trafficReport(plan:RoutePlan,at:number) {
 if(plan.adventure||!plan.segments.length)return;
 const steps=plan.segments.map(segment=>({segment,...conditions(segment,at)}));
 const worst=steps.reduce((a,b)=>a.level>b.level||a.level===b.level&&a.risk>=b.risk?a:b);
 return {worst,steps,risk:steps.reduce((total,s)=>total+s.risk,0)};
}

// A sparse chart of nearby direct cruise links. It grants no flight permissions.
export function chartLinks(stars:readonly Star[]){
 const lines=new Map<string,Passage>();
 for(const a of stars){
  const nearest=stars.filter(b=>b.id!==a.id).map(b=>({b,d:distanceLy(a,b)}))
    .filter(r=>r.d<=9).sort((x,y)=>x.d-y.d).slice(0,3);
  for(const {b,d} of nearest){
   const [from,to]=[a.id,b.id].sort();
   lines.set(from+"|"+to,{from,to,type:"cruise",distanceLy:d});
  }
 }
 return [...lines.values()];
}
