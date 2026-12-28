import type { State, Vessel } from "./operations.ts";
import { ports } from "./ports.ts";

export const initialBays=2, maxBays=8, expansionCR=5, rentalLimit=3;
export const terms=[1,7,30];
export const realDay=86400000;
export interface Berth { id:string; dock:string; until?:number }
export interface BerthReceipt extends Berth { days?:number; vessel?:string }

export function occupant(s:State,id:string) {
  return s.fleet.find(v=>v.berth===id);
}
export function expired(b:Berth,now:number) {
  return b.until!==undefined && b.until<=now;
}
export function berths(s:State,now:number):Berth[] {
  const home=Array.from({length:s.bays??initialBays},(_,i)=>({id:"H-"+(i+1),dock:"home"}));
  // An expired lease with a ship remains retrievable. Empty leases lapse.
  return [...home,...(s.leases??[]).filter(b=>!expired(b,now)||occupant(s,b.id))];
}
export function rentCR(dock:string,days:number) {
  const port=ports.find(p=>p.id===dock);
  if (!port || !terms.includes(days)) throw Error("港口或租期无效 / Invalid port or term");
  return port.region*days/100;
}
export function berthToken(s:State,op:string,dock:string,days:number) {
  return [s.rev,op,dock,days].join("|");
}
export function parkingIssue(s:State,v:Vessel) {
  const i=s.fleet.indexOf(v);
  if (v.antiNg) return "请先在 HOME 卸回反物质 / Unload antimatter at HOME first";
  if (v.offer || v.retire || s.jobs.some(j=>j.ship===i) || s.portOrders?.some(o=>o.ship===i) ||
      s.yardOrders?.some(o=>o.ship===i) || s.rescues?.some(o=>o.ship===i || o.helper===i))
    return "请先结束任务、撤牌或撤销注销 / Clear jobs, listing or retirement first";
  return "";
}
