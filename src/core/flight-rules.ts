import type {Vessel} from "./operations.ts";
import {installed,modules} from "./equipment.ts";

export const realDayMs=86400000;
// Local demo anchor. Independent of registration date or personal mission skips.
export const publicAnchor=Date.UTC(2026,0,1);
export const publicYear=(ms:number)=>10086+(ms-publicAnchor)*10/realDayMs;

export function checkClock(last:number,now:number,elapsed:number,accepted=false){
  if(!Number.isSafeInteger(now)||now<last)throw Error("时钟回拨，请校准 / Clock moved backwards");
  if(!accepted && now-last-Math.max(0,elapsed)>30*realDayMs)
    throw Error("时间跳变超过 30 天，请核对系统日期 / Verify clock jump over 30 days");
}

export const drives={
  atlas:{range:5,cooling:72,recharge:48},
  "F-03":{range:3,cooling:72,recharge:48}
};
export const jumpsFor=(length:number,range:number)=>Math.ceil(length/range);
export function foldPlan(v:Vessel,legs:number[]){
  const core=v.parts?.find(x=>x.model==="F-03");
  const efficiency=(core?.health??100)/100;
  if(!v.fold||efficiency<.5||!legs.length||legs.some(x=>!Number.isFinite(x)||x<.01))
    throw Error("检查折跃核心及星际目标 / Check drive and interstellar target");
  const spec=drives["F-03"];
  const jumps=legs.reduce((n,d)=>n+jumpsFor(d,spec.range),0);
  const ly=legs.reduce((n,d)=>n+d,0);
  const cooling=Math.ceil(spec.cooling/efficiency);
  const recharge=Math.ceil(spec.recharge*300/(v.parts?.some(x=>x.model==="R-10")?330:300));
  const wait=Math.max(cooling,recharge);
  const mass=950000+(v.gift+v.bought)/1000+installed(v).reduce((n,id)=>n+modules[id].mass,0);
  const kg=Math.round(1e9*(10*jumps+80*ly)*(mass/1000000)**.85/efficiency)/1e6;
  return {kg,energy:(jumps+ly)*.5,years:((jumps-1)*wait+5*(jumps+ly))/8766,
    jumps,wait,cooling,recharge,range:spec.range};
}
