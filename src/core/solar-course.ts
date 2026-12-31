import { conditions, trafficLabel } from "./traffic.ts";
import { findTarget } from "../data/systems.ts";
import { moonById } from "../data/solar.ts";

declare global {
  var SolarOrbit: {position(id:string,utc:number):number[]|null; distance(a:number[],b:number[]):number};
}
const AU = 149597870.7;
const day = 86400000;
export const courseRates = [.25,.5,1,2,5,10,50,100];
export const drives = ["自动推荐","离子推进","聚变推进","混合推进"];
export type Profile = {
  date: number;
  variant: number;
  drive: number;
  pace: number;
  rate: number;
  /** Legs with a confirmed local bypass. Never replaces a station. */
  bypasses?:number[];
  /** Per-leg propulsion and lane settings. Omitted legs inherit the defaults. */
  overrides: {leg:number; drive:number; variant:number}[];
};
export function profileOf(data:unknown, date=Date.now()):Profile {
  const p = (data ?? {}) as Partial<Profile>;
  const index = (v:unknown,n:number,d=0) => typeof v==="number" && Number.isInteger(v) && v>=0 && v<n ? v : d;
  return {
    date: typeof p.date==="number" && p.date>0 && p.date<Date.UTC(3000,0,1) ? p.date : date,
    pace:index(p.pace,3,1), variant:index(p.variant,3), drive:index(p.drive,4),
    rate:typeof p.rate==="number" && courseRates.includes(p.rate) ? p.rate : 1,
    ...(Array.isArray(p.bypasses)?{bypasses:[...new Set(p.bypasses.filter(i=>Number.isInteger(i)&&i>=0&&i<13))]}:{}),
    overrides:Array.isArray(p.overrides) ? p.overrides.slice(0,13)
      .filter(x=>x && Number.isInteger(x.leg) && x.leg>=0 && x.leg<13)
      .map(x=>({leg:x.leg,drive:index(x.drive,4),variant:index(x.variant,3)})) : []
  };
}
const name = (id:string) => id==="home" ? "母港" : id==="sun" ? "太阳" : findTarget(id)?.nameZh ?? id;
function hash(value:string) {
  let seed=7;
  for(const char of value)seed=(Math.imul(seed,31)+char.charCodeAt(0))>>>0;
  return seed;
}
const clamp = (n:number,lo:number,hi:number)=>Math.max(lo,Math.min(n,hi));
export function hostId(id:string) {
  return id==="home"?"jupiter":moonById.get(id)?.planet ?? id;
}
// Coordinates are for distance estimates only. A fictional station has a
// synthetic circular orbit. A moon's inclination and initial phase are unknown.
function position(id:string,date:number) {
  const host=hostId(id), m=moonById.get(id);
  const au=findTarget(host)?.orbitAu ?? 0;
  const angle=hash(host)%360*Math.PI/180+(date/day-10957.5)*2*Math.PI/(365.25*Math.max(.01,au)**1.5);
  const p=globalThis.SolarOrbit?.position(host,date) ?? [au*Math.cos(angle),au*Math.sin(angle),0];
  if(!m && id!=="home")return p;
  const radius=(m?.axisKm??265000)/AU;
  const a=2*Math.PI*((date/day-10957.5)/(m?.days??.9)+hash(id)%360/360);
  return [p[0]+radius*Math.cos(a),p[1]+radius*Math.sin(a),p[2]];
}
export function separation(from:string,to:string,start:number,days=0) {
  const a=position(from,start),b=position(to,start+days*day);
  // Within one planetary system the host's translational motion is shared.
  if(hostId(from)===hostId(to)){
    const host=hostId(from),p=position(host,start),q=position(host,start+days*day);
    return AU*Math.hypot(...a.map((v,i)=>v-p[i]-b[i]+q[i]));
  }
  return AU*Math.hypot(...a.map((v,i)=>v-b[i]));
}
export function courseOptions(from:string,to:string,p:Profile,leg=0,start=p.date) {
  const local=hostId(from)===hostId(to);
  const basis=separation(from,to,start);
  const seed=hash(from+"|"+to+"|"+Math.floor(start/day));
  const scheduled=p.overrides.find(o=>o.leg===leg);
  return [0,1,2].map(variant=>{
    const drive=(scheduled?.drive??p.drive)||[3,1,2][variant];
    const powerFactor=[1,1.55,.72,1][drive], propellantFactor=[1,.69,1.29,1][drive];
    const density=((seed+variant*371)%997)/997;
    const lane=["综合推荐","节能转移","快速直航"][variant];
    const congestion=density>.965?"缓行":density>.56?"良好":"畅通";
    // Retain the original timetable and speed profile for orders already in progress.
    const forecast=conditions({from,to,type:"cruise",distanceLy:0},start,local?"satellite":"system",variant);
    const risk=forecast.risk;
    const durationFactor=[1,1.19,.81][variant]*[1,1.21,.86,1][drive]*(congestion==="缓行"?1.09:1);
    const days=(local ? clamp(basis/9e6,.006,1.5) : .45+1.23*Math.pow(basis/AU,.93))*durationFactor;
    const km=separation(from,to,start,days)*[1.036,1.098,1.009][variant];
    const standard=local?clamp(20+4*Math.log2(Math.max(.01,basis/384400)),11,41)
      :clamp(39+9.2*Math.log2(Math.max(.01,basis/AU)),24,80);
    const seconds=Math.round(standard*durationFactor*[.39,1,2.28][p.pace]);
    const fuel=Math.round((12+34*Math.pow(km/384400,.43))*[1,.82,1.24][variant]*propellantFactor);
    const power=+(Math.max(.001,.008*Math.sqrt(km/384400))*powerFactor*[1,.84,1.18][variant]).toFixed(4);
    const laneId=(local?"L":"S")+String((seed%300)*3+variant+1).padStart(3,"0");
    // A repeatable, local traffic window. Pausing, changing FPS and
    // reopening an order cannot re-roll a more convenient forecast.
    const warning=forecast.level;
    const incident=warning?trafficLabel(forecast):"";
    return {from,to,variant,drive,start,days,km,seconds,fuel,power,lane,laneId,congestion,risk,
      warning,incident,bypassed:!!p.bypasses?.includes(leg),
      fromName:name(from),toName:name(to),local,seed,driveName:drives[drive],density};
  });
}
export type Transfer = ReturnType<typeof courseOptions>[number];
export function journey(path:string[],p:Profile){
  let date=p.date;
  return path.slice(1).map((to,i)=>{
    const variant=p.overrides.find(o=>o.leg===i)?.variant??p.variant;
    const leg=courseOptions(path[i],to,p,i,date)[variant];
    date+=leg.days*day;
    return leg;
  });
}
// Only unflown legs may change. Use the planned handover epoch, not wall time.
export function upcomingLanes(path:string[],profile:Profile,current:number) {
  const i=current+1;
  if(!Number.isInteger(current)||current<0||i>=path.length-1)return [];
  const next=journey(path,profile)[i];
  const options=courseOptions(next.from,next.to,profile,i,next.start);
  return options.sort((a,b)=>a.warning-b.warning||Number(a.congestion==="缓行")-Number(b.congestion==="缓行")||a.risk-b.risk);
}

export function changeNextLane(path:string[],profile:Profile,current:number,laneId:string) {
  const leg=current+1;
  const row=upcomingLanes(path,profile,current).find(r=>r.laneId===laneId);
  const drive=profile.overrides.find(o=>o.leg===leg)?.drive??profile.drive;
  if(!row||row.variant===journey(path,profile)[leg].variant)return;
  const overrides=[...profile.overrides.filter(o=>o.leg!==leg),{leg,drive,variant:row.variant}];
  return {...profile,overrides};
}

export function arrivalTime(path:string[],p:Profile){
  return journey(path,p).reduce((time,l)=>time+l.days*day,p.date);
}
// Integrate a smooth acceleration envelope and seeded cruise variation once.
// Preview and real flight interpolate the same table, regardless of frame rate.
export function speedTable(leg:Transfer) {
  const phase=leg.seed%100*.061, amp=.021+.042*leg.density;
  const table=[0], smooth=(x:number)=>x*x*(3-2*x);
  for(let i=0;i<512;i++){
    const t=(i+.5)/512;
    const throttle=smooth(Math.min(1,t/.18,(1-t)/.22));
    const shape=1+amp*(.67*Math.sin(phase+t*19)+.33*Math.cos(phase*.62+t*39));
    table.push(table[i]+throttle*shape);
  }
  return table.map(n=>n/table[512]);
}
// A signed-off approach is only replaceable before the paths separate.
export function approveBypass(path:string[],profile:Profile,leg:number,elapsed:number,laneId:string) {
  const row=journey(path,profile)[leg];
  if(!row || row.laneId!==laneId || !row.warning || row.bypassed || !Number.isFinite(elapsed))return;
  const f=sampleCourse(speedTable(row),elapsed/row.seconds);
  if(f<.045 || f>=.36)return;
  return {...profile,bypasses:[...(profile.bypasses??[]),leg]};
}
export function sampleCourse(table:number[],t:number) {
  const u=clamp(t,0,1)*(table.length-1),i=Math.min(table.length-2,Math.floor(u));
  return table[i]+(table[i+1]-table[i])*(u-i);
}
