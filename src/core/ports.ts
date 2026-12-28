import { batteryLimit, tankLimit } from "./equipment.ts";
import { fuelReserve, fuelPrice, powerPrice, kg6, gwh } from "./energy.ts";
import type { State } from "./operations.ts";

// Local simulation. Price factors are percentages, rates are per demo second.
export const ports = [
  {id:"station-tianshu", fuel:300000, power:48, region:105, kgRate:20000, gridRate:1.5},
  {id:"supply-yuanxing", fuel:500000, power:36, region:110, kgRate:30000, gridRate:1},
  {id:"supply-barnard", fuel:150000, power:24, region:125, kgRate:12000, gridRate:0.8},
  {id:"supply-procyon", fuel:120000, power:18, region:130, kgRate:10000, gridRate:0.6},
  {id:"supply-altair", fuel:80000, power:12, region:140, kgRate:8000, gridRate:0.5},
];
export interface Stock { day:number; fuel:number; power:number }
export type Fill = "both" | "fuel" | "power" | "reserve" | "small";
export interface PortOrder {
  vesselKey?:string;
  id:number; ship:number; port:string; name:string; start:number; ms:number;
  fuel:number; power:number; region:number; demand:number; day:number;
  destination?:string; freight?:bigint; delay?:number;
  contractUntil?:number;
  fuelCost:bigint; powerCost:bigint; price:bigint;
}
export const portJob = (s:State,i:number) => s.portOrders?.find(o=>o.ship===i);
export function portIssue(s:State,o:PortOrder) {
  const v=s.fleet[o.ship];
  return !v || v.dock!==(o.destination??o.port) || v.stored || !!v.offer || !!v.retire ||
    (!!o.vesselKey && (v.asset??v.serial)!==o.vesselKey) ||
    kg6(v.gift+v.bought+o.fuel)>tankLimit(v) || gwh(v.power+o.power)>batteryLimit(v) ||
    s.jobs.some(j=>j.ship===o.ship) || !!s.yardOrders?.some(y=>y.ship===o.ship) ||
    !!s.rescues?.some(r=>r.ship===o.ship || r.helper===o.ship);
}
export function market(s:State,id:string,now:number) {
  const p=ports.find(p=>p.id===id);
  if (!p) return;
  const day=Math.floor(now/86400000);
  const old=s.stocks?.[id];
  const stock=old?.day===day ? old : {day,fuel:p.fuel,power:p.power};
  const level=Math.min(stock.fuel/p.fuel,stock.power/p.power);
  const demand=(s.contracts?.[id]??0)>now ? 100 : level<0.25 ? 120 : level<0.5 ? 110 : 100;
  const price=(base:bigint)=>(base*BigInt(p.region*demand)+5000n)/10000n;
  return {p,stock,demand,price};
}

// Below the emergency threshold the dock can still sell its remaining stock.
export function safePort(s:State,id:string,now:number) {
  const stock=market(s,id,now)?.stock;
  return id==="home" || !!stock && stock.fuel>=1000 && stock.power>=0.48;
}

export function nearestPort(s:State,from:string,now:number,distance:(a:string,b:string)=>number) {
  if (safePort(s,from,now)) return from;
  let best="home";
  for (const p of ports) {
    if (safePort(s,p.id,now) &&
        distance(from,p.id)<distance(from,best)) best=p.id;
  }
  return best;
}

export function planPort(s:State,i:number,fill:Fill,now:number,source?:string,delay=0,route?:(from:string,to:string)=>number):PortOrder {
  const v=s.fleet[i], m=v && market(s,source||v.dock,now);
  if(!v||!ports.some(p=>p.id===v.dock)||![0,60000,300000,3600000].includes(delay))
    throw Error("配送时段或站点无效 / Invalid delivery slot or port");
  if (!m || !["both","fuel","power","reserve","small"].includes(fill))
    throw Error("无适用的补给服务 / No applicable port service");
  const {stock,p,demand,price}=m;
  const target=fill==="reserve" ? fuelReserve : tankLimit(v);
  const fuel=fill==="power" ? 0 : Math.min(fill==="small"?1000:stock.fuel,stock.fuel,Math.max(0,kg6(target-v.gift-v.bought)));
  const power=fill==="fuel" ? 0 : Math.min(fill==="small"?0.48:stock.power,stock.power,Math.max(0,gwh(batteryLimit(v)-v.power)));
  if (!fuel && !power) throw Error("已满足目标或库存不足 / Target reached or sold out");
  const fuelCost=price(fuelPrice(fuel)), powerCost=price(powerPrice(power));
  const ms=3000+Math.ceil(1000*Math.max(fuel/p.kgRate,power/p.gridRate));
  const cross=p.id!==v.dock;
  const ly=cross?route?.(p.id,v.dock):0;
  if(ly===undefined||!Number.isFinite(ly)||ly<0)throw Error("配送航线不可用 / No delivery route");
  const freight=cross?BigInt(Math.ceil(100+ly*10+fuel/1000))*10000000000000n:0n;
  const travel=cross?Math.ceil(5000+ly*1000):0;
  return {id:s.rev+1,ship:i,vesselKey:v.asset??v.serial,port:p.id,name:v.name,start:now+delay,ms:ms+travel,fuel,power,day:stock.day,
    delay,destination:v.dock,freight,
    contractUntil:(s.contracts?.[p.id]??0)>now?s.contracts![p.id]:undefined,
    region:p.region,demand,fuelCost,powerCost,price:fuelCost+powerCost+freight};
}
export function portToken(o:PortOrder) {
  return [o.id,o.ship,o.port,o.day,o.fuel,o.power,o.price,o.ms,o.region,o.demand,o.contractUntil,o.destination,o.delay,o.freight,o.vesselKey].join("|");
}
export function portFrame(o:PortOrder,now:number) {
  const elapsed=Math.max(0,now-o.start);
  return {progress:Math.min(1,elapsed/o.ms),seconds:Math.ceil(Math.max(0,o.ms+o.start-now)/1000),
    cancel:elapsed<3000,ready:elapsed>=o.ms};
}
