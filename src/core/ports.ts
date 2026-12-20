import { capacity, fuelCapacity, fuelReserve, fuelPrice, powerPrice, kg6, gwh } from "./energy.ts";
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
  id:number; ship:number; port:string; name:string; start:number; ms:number;
  fuel:number; power:number; region:number; demand:number; day:number;
  fuelCost:bigint; powerCost:bigint; price:bigint;
}
export const portJob = (s:State,i:number) => s.portOrders?.find(o=>o.ship===i);
export function market(s:State,id:string,now:number) {
  const p=ports.find(p=>p.id===id);
  if (!p) return;
  const day=Math.floor(now/86400000);
  const old=s.stocks?.[id];
  const stock=old?.day===day ? old : {day,fuel:p.fuel,power:p.power};
  const level=Math.min(stock.fuel/p.fuel,stock.power/p.power);
  const demand=level<0.25 ? 120 : level<0.5 ? 110 : 100;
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

export function planPort(s:State,i:number,fill:Fill,now:number):PortOrder {
  const v=s.fleet[i], m=v && market(s,v.dock,now);
  if (!m || !["both","fuel","power","reserve","small"].includes(fill))
    throw Error("无适用的补给服务 / No applicable port service");
  const {stock,p,demand,price}=m;
  const target=fill==="reserve" ? fuelReserve : fuelCapacity;
  const fuel=fill==="power" ? 0 : Math.min(fill==="small"?1000:stock.fuel,stock.fuel,Math.max(0,kg6(target-v.gift-v.bought)));
  const power=fill==="fuel" ? 0 : Math.min(fill==="small"?0.48:stock.power,stock.power,gwh(capacity-v.power));
  if (!fuel && !power) throw Error("已满足目标或库存不足 / Target reached or sold out");
  const fuelCost=price(fuelPrice(fuel)), powerCost=price(powerPrice(power));
  const ms=3000+Math.ceil(1000*Math.max(fuel/p.kgRate,power/p.gridRate));
  return {id:s.rev+1,ship:i,port:p.id,name:v.name,start:now,ms,fuel,power,day:stock.day,
    region:p.region,demand,fuelCost,powerCost,price:fuelCost+powerCost};
}
export function portToken(o:PortOrder) {
  return [o.id,o.ship,o.port,o.day,o.fuel,o.power,o.price,o.ms].join("|");
}
export function portFrame(o:PortOrder,now:number) {
  const elapsed=Math.max(0,now-o.start);
  return {progress:Math.min(1,elapsed/o.ms),seconds:Math.ceil(Math.max(0,o.ms-elapsed)/1000),
    cancel:elapsed<3000,ready:elapsed>=o.ms};
}
