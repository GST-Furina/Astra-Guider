import type { Mode, State, Trip, Vessel } from "./operations.ts";
import { arc, cruise, distance } from "./flight-course.ts";
import { containment, emergency, gwh, kg6, refillPlan } from "./energy.ts";
import { market, planPort, ports, type PortOrder } from "./ports.ts";
import { wear, yardPlan, type YardOrder } from "./yard.ts";
import { valuation } from "./market.ts";

export const actions = ["flyby","observe","dock","refuel","repair","overhaul","wait","transfer"] as const;
export type StopAction = typeof actions[number];
export type StopPlan = {actions:StopAction[]; seconds?:number};
export type StopReport = {
  index:number; dock:string; at:number; actions:StopAction[]; skipped?:boolean;
  fee:bigint; fuel?:number; power?:number; seconds?:number; speed?:number;
  serviceId?:number;
};
export interface Work {
  id:number; index:number; dock:string; start:number; ms:number; fee:bigint;
  yard?:YardOrder; port?:PortOrder; home?:ReturnType<typeof refillPlan>;
  fuelToDate:number; yearsToDate:number; powerToDate?:number;
}
export const canSupply=(id:string)=>id==="home" || ports.some(p=>p.id===id);
export const canPlan=(mode:Mode)=>["pilot","remote","fold"].includes(mode);
export const optionsFor=(mode:Mode,id:string)=>actions.filter(action=>
  canPlan(mode) && (mode!=="fold" || !["flyby","refuel","repair","overhaul"].includes(action)) &&
  (action!=="refuel" || canSupply(id)));

export function validatePlans(mode:Mode,stops:string[],plans?:StopPlan[]) {
  if (!plans?.length) return;
  if (plans.length!==stops.length) throw Error("请重新检查途经点 / Check stop tasks");
  const result=plans.map(({actions:a,seconds},i)=>{
    if (!Array.isArray(a) || a.some(k=>!optionsFor(mode,stops[i]).includes(k)) || a.length!==new Set(a).size)
      throw Error("此航行方式或站点不支持所选任务 / Task unavailable for this mode or station");
    if (a.includes("flyby") && a.some(k=>k!=="observe" && k!=="flyby"))
      throw Error("飞越只可搭配观测 / Flyby allows observation only");
    if (a.includes("wait") && ![5,15,30,60,300].includes(seconds??0))
      throw Error("等待时间无效 / Invalid wait time");
    const normalized:StopPlan={actions:actions.filter(k=>a.includes(k))};
    if (a.includes("wait")) normalized.seconds=seconds;
    return normalized;
  });
  return result.some(p=>p.actions.length) ? result : undefined;
}

// nextStop is a cursor, not necessarily a mandatory halt. Unconfigured
// waypoints retain the older online / offline playback behavior.
export function decisionIndex(j:Trip) {
  for(let i=j.nextStop??0;i<j.stops.length;i++) {
    const a=j.tasks?.[i].actions;
    if (a?.includes("flyby")) continue;
    if (j.offline || a?.length) return i;
  }
  return j.stops.length;
}
export const reported=(j:Trip,k:number)=>j.reports?.some(r=>r.index===k)??false;
export const needsWork=(p?:StopPlan)=>p?.actions.some(a=>a!=="dock" && a!=="transfer" && a!=="flyby");
export function report(j:Trip,index:number,at:number,skipped=false,work?:Work) {
  const task=j.tasks?.[index];
  if (!task?.actions.length || reported(j,index)) return;
  const r:StopReport={index,dock:j.stops[index],at,actions:[...task.actions],fee:work?.fee??0n};
  if(skipped) r.skipped=true;
  else {
    if (task.seconds) r.seconds=task.seconds;
    if (task.actions.includes("flyby")) r.speed=j.legs?.[index].exit;
    if (work?.yard) r.serviceId=work.yard.id;
    if (work?.port) {r.fuel=work.port.fuel;r.power=work.port.power}
    if (work?.home) {r.fuel=kg6(work.home.bought+work.home.gift);r.power=work.home.stored+work.home.grid}
  }
  (j.reports??=[]).push(r);
  return r;
}
export function prefix(j:Trip,v:Vessel,index:number) {
  const route=[j.from,...j.stops,j.to];
  let fuel=0,years=0;
  for(let k=0;k<=index;k++) {
    const leg=j.legs?.[k]??(j.course?arc(route[k],route[k+1],k,j.course):cruise(distance(route[k],route[k+1])));
    years+=leg.years;
    fuel=kg6(fuel+leg.kg-(j.propulsion?.segments[k].savedKg??0));
  }
  return {fuelToDate:kg6(fuel+containment(v,years).fieldKg),yearsToDate:years};
}
export function ageForService(v:Vessel,years:number) {
  if(years<=0)return;
  v.totalYears=valuation(v).years+years;
  v.age+=years;
  wear(v,years,v.antiNg?"power":"drive");
}

// Quote a local service against the inventory that will be aboard at the
// waypoint. Keep the stored origin, person and live order untouched.
export function planWork(s:State,j:Trip,k:number,now:number):Work {
  const task=j.tasks?.[k], dock=j.stops[k], i=j.ship;
  if (!task || !needsWork(task) || j.work || reported(j,k)) throw Error("任务不可用 / Task unavailable");
  const a=task.actions;
  const work:Work={id:s.rev+1,index:k,dock,start:now,ms:(task.seconds??0)*1000+(a.includes("observe")?2000:0),
    fee:0n,fuelToDate:0,yearsToDate:0};
  if(!a.some(key=>["refuel","repair","overhaul"].includes(key)))return work;
  if(i<0 || !["pilot","remote"].includes(j.mode))throw Error("需要常规私舰 / Private cruise required");
  const v=structuredClone(s.fleet[i]);
  v.dock=dock;
  const local={...s,fleet:[...s.fleet],jobs:s.jobs.filter(x=>x.id!==j.id)};
  local.fleet[i]=v;
  const used=prefix(j,v,k);
  if(a.includes("refuel")){
    if(j.propulsion){
      work.powerToDate=gwh(j.propulsion.segments.slice(0,k+1).reduce((n,x)=>n+x.power,0));
      const draw=gwh(work.powerToDate-(j.debited?.power??0));
      if(draw<0 || draw>j.energy || gwh(v.power-draw)<emergency)throw Error("航段用量无效 / Invalid leg usage");
      v.power=gwh(v.power-draw);
    }
    work.fuelToDate=used.fuelToDate;
    const burn=kg6(used.fuelToDate-(j.debited?.kg??0));
    if (burn<0 || burn>kg6(v.gift+v.bought))throw Error("航段用量无效 / Invalid leg usage");
    const gift=Math.min(v.gift,burn);
    v.gift=kg6(v.gift-gift);
    v.bought=kg6(v.bought-(burn-gift));
    if(dock==="home") {
      work.home=refillPlan(s,v);
      work.ms+=3000;
      work.fee+=work.home.price;
    } else {
      work.port=planPort(local,i,"both",now);
      work.ms+=work.port.ms;
      work.fee+=work.port.price;
    }
  }
  if(a.includes("repair")||a.includes("overhaul")){
    work.yearsToDate=used.yearsToDate;
    ageForService(v,used.yearsToDate-(j.servicedYears??0));
    work.yard=yardPlan(local,i,now);
    work.ms+=work.yard.ms;
    work.fee+=work.yard.fee;
  }
  return work;
}
export function workKey(s:State,j:Trip,w:Work){
  return JSON.stringify([s.owner,s.rev,j.id,j.version,j.tasks?.[w.index],w],(key,v)=>
    key==="start"?undefined:typeof v==="bigint"?v.toString():v);
}
export function reserveStock(s:State,w:Work) {
  const o=w.port;
  if(o){
    const {stock}=market(s,o.port,w.start)!;
    (s.stocks??={})[o.port]={day:stock.day,fuel:kg6(stock.fuel-o.fuel),power:Math.round((stock.power-o.power)*1e12)/1e12};
  }
  if(w.home){
    s.bank=kg6(s.bank-w.home.gift);
    s.electric=Math.round((s.electric-w.home.stored)*1e12)/1e12;
  }
}
