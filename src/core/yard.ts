import type { State,Vessel } from "./operations.ts";
import { ports } from "./ports.ts";

export type Damage = { hull:number; drive:number; power:number };
export interface YardOrder {
  asset?:string;
  id:number; ship:number; serial:string; name:string; dock:string;
  start:number; ms:number; reviewMs:number; health:number; age:number;
  reviewReason?:string;
  damage:Damage; rebuild:boolean; loss:bigint; benefit:bigint; fee:bigint;
}
export const yardJob=(s:State,i:number)=>s.yardOrders?.find(x=>x.ship===i);
export function yardIssue(s:State,o:YardOrder) {
  const v=s.fleet[o.ship];
  return !v || v.serial!==o.serial || (!!o.asset && v.asset!==o.asset) || v.dock!==o.dock ||
    v.health!==o.health || v.age!==o.age || v.stored || !!v.offer || !!v.retire ||
    s.jobs.some(j=>j.ship===o.ship) || !!s.portOrders?.some(p=>p.ship===o.ship) ||
    !!s.rescues?.some(r=>r.ship===o.ship || r.helper===o.ship);
}
export const hasYard=(dock:string)=>dock==="home" || ports.some(p=>p.id===dock);

// Damage points contribute to overall health. Old ships only recorded the total.
export function damageOf(v:Vessel):Damage {
  const total=100-v.health, d=v.damage;
  if (d && d.hull+d.drive+d.power===total) return {...d};
  const drive=Math.floor(total/3), power=Math.floor(total/4);
  return {hull:total-drive-power,drive,power};
}
export function wear(v:Vessel,years:number,load:"drive"|"power"|"hull") {
  const d=damageOf(v);
  const points=Math.min(v.health,Math.max(1,Math.ceil(years/5)));
  const share=Math.floor(points/4);
  d.drive+=share;
  d.power+=share;
  d.hull+=share;
  d[load]+=points-3*share;
  v.damage=d;
  v.health-=points;
  // Wear affects resale and refitting, never silently shrinks an occupied tank.
  for (const m of v.parts??[]) m.health=Math.max(1,m.health-points);
}

export function repairQuote(v:Vessel) {
  const perPoint=100000000000000n;
  const loss=BigInt(100-v.health)*perPoint;
  const covered=v.insured && !(v.policy?.kind==="mission" && !v.policy.job)
    ? Math.min(v.claimPoints??100,Math.max(0,Math.min(100,v.coverHealth ?? 100)-v.health)) : 0;
  const benefit=BigInt(covered)*perPoint;
  return {loss,benefit,fee:loss-benefit};
}
export function yardPlan(s:State,i:number,now:number):YardOrder {
  const v=s.fleet[i];
  if (!v || v.offer || v.stored || v.retire || yardJob(s,i) || s.jobs.some(j=>j.ship===i) ||
      s.portOrders?.some(o=>o.ship===i) || s.rescues?.some(r=>r.ship===i || r.helper===i))
    throw Error("星舰不可用或已有任务 / Vessel unavailable or busy");
  if (v.health===100 && v.age<40) throw Error("当前无需整备 / No service due");
  const rebuild=v.health<=20;
  if (rebuild && !hasYard(v.dock)) throw Error("需拖航至船厂 / Tow to a shipyard");
  const bill=repairQuote(v);
  const reviewReason=!bill.benefit?undefined:
    s.active<2?"资格待核 / Licence review":
    v.policy?.kind==="mission" && v.policy.job?"任务未结 / Unsettled mission":
    v.damage && (Object.values(v.damage).some(x=>!Number.isInteger(x)||x<0)||
      v.damage.drive+v.damage.hull+v.damage.power!==100-v.health)?"损伤记录不符 / Damage mismatch":
    v.services?.some(x=>x.covered && x.order?.serial===v.serial && x.order?.id===s.rev+1)?"重复工单 / Duplicate claim":undefined;
  if(reviewReason){bill.fee=bill.loss;bill.benefit=0n}
  const damage=damageOf(v), reviewMs=v.insured ? 5000 : 3000;
  const work=2000+Math.max(damage.hull*400,damage.drive*500,damage.power*450)+
    (rebuild ? 12000 : 0)+(v.age>=50 ? 3000 : 0);
  return {id:s.rev+1,ship:i,asset:v.asset,serial:v.serial ?? "BS-L"+(s.rev+1),name:v.name,dock:v.dock,
    start:now,ms:reviewMs+Math.ceil(work*(v.dock==="home"?1:hasYard(v.dock)?1.25:2)),
    reviewMs,health:v.health,age:v.age,damage,rebuild,...bill,...(reviewReason?{reviewReason}:{})};
}
export function yardToken(o:YardOrder) {
  return [o.id,o.ship,o.asset,o.serial,o.dock,o.health,o.age,o.ms,o.fee,o.benefit,o.reviewReason].join("|");
}
export function yardFrame(o:YardOrder,now:number) {
  const elapsed=Math.max(0,now-o.start);
  return {phase:elapsed<o.reviewMs?"review":elapsed<o.ms?"work":"ready",
    progress:Math.min(1,elapsed/o.ms),seconds:Math.ceil(Math.max(0,o.ms-elapsed)/1000)};
}
