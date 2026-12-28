import { installed, modules, type Model } from "./equipment.ts";
import type { State,Vessel } from "./operations.ts";

export interface Offer {
  models?:Model[]; id:string; asset:string; serial:string; ask:number; estimate:number;
  health:number; years:number; ly:number; repairs:number; rebuilds:number;
  fuel:number; power:number; fold:boolean; review:boolean;
}
// Older hulls only acquired an asset ID on their first listing. Migrate once
// in the existing account write transaction, including live service locks.
// Never bind a mismatched legacy reservation to a different vessel.
export function ensureAssetIds(s:State):State {
  if(s.fleet.every(v=>v.asset)) return s;
  const next=structuredClone(s);
  next.fleet.forEach((v,i)=>{
    if(v.asset) return;
    const id=v.asset=v.offer?.asset??crypto.randomUUID();
    const matches=(key?:string)=>!key || key===v.serial;
    for(const r of next.rescues??[]){
      if(r.ship===i && matches(r.recipientKey))r.recipientKey=id;
      if(r.helper===i && matches(r.helperKey))r.helperKey=id;
    }
    for(const o of next.portOrders??[])if(o.ship===i && matches(o.vesselKey))o.vesselKey=id;
    for(const y of next.yardOrders??[])if(y.ship===i && !y.asset && y.serial===v.serial)y.asset=id;
  });
  next.rev++;
  return next;
}
export function valuation(v:Vessel) {
  const repairs=v.services?.length ?? 0;
  const rebuilds=v.services?.filter(x=>x.rebuilt || x.order?.rebuild).length ?? 0;
  const years=v.totalYears ?? v.age+(v.services??[]).reduce((n,x)=>n+x.age,0);
  const ly=v.distanceLy ?? 0;
  // BlueSpace demo comparables in whole CR. Restricted fuel has no sale value.
  const hull=Math.max(10,v.health-Math.min(40,years*0.06+ly*0.2+repairs+rebuilds*3));
  const refit=installed(v).reduce((sum,k)=>sum+modules[k].price*0.75*
    (v.parts?.find(m=>m.model===k)?.health??100)/100,0);
  const estimate=Math.round(hull+refit+v.bought*0.0028);
  return {years,ly,repairs,rebuilds,estimate};
}
export function checkSeller(s:State,v:Vessel) {
  if (s.active<2 || s.debt || s.loc!=="home" || v.dock!=="home")
    throw Error("需 A−、无欠款、本人及舰船均在 HOME / Requires A−, no debt and both at HOME");
  if (s.jobs.length || s.rescues?.length || s.portOrders?.length || s.yardOrders?.length)
    throw Error("请先结清任务和工单 / Settle outstanding orders first");
  if(v.parts?.some(m=>m.rewardFunded)) throw Error("先卸下奖励资助设备 / Remove reward-funded equipment");
  if (v.health<=20 || v.retire || v.stored || v.antiNg || v.insured || v.spares)
    throw Error("需可用舰，先清理反物质、保险和备件 / Clear antimatter, cover and spares on an operational vessel");
}
export function makeOffer(s:State,v:Vessel,ask:number):Offer {
  checkSeller(s,v);
  if (!Number.isSafeInteger(ask) || ask<1 || ask>1000000 || v.offer)
    throw Error("请输入 1 至 1000000 的整数报价 / Enter a whole CR price between 1 and 1000000");
  const stats=valuation(v);
  v.asset ??=crypto.randomUUID();
  v.serial ??="BS-L"+(s.rev+1);
  return {...stats,models:installed(v),id:crypto.randomUUID(),asset:v.asset,serial:v.serial,ask,
    health:v.health,fold:v.fold,power:v.power,fuel:v.bought,
    review:ask*2<stats.estimate || ask>2*stats.estimate};
}

// Build a new owner-facing record. No captain name, free fuel or private order details.
export function transferred(v:Vessel):Vessel {
  const services=v.services?.map(x=>({
    at:x.at,health:x.health,age:x.age,covered:false,claimed:x.claimed||x.covered,fee:0n,
    rebuilt:x.rebuilt || x.order?.rebuild || false, transferred:true
  }));
  return {foldReady:v.foldReady,parts:v.parts?.map(m=>({...m,transfers:m.transfers+1})),serial:v.serial,asset:v.asset,name:"BlueSpace "+v.serial,dock:"home",gift:0,
    bought:v.bought,power:v.power,spares:0,health:v.health,age:v.age,fold:v.fold,
    stored:false,insured:false,retire:0,damage:v.damage && {...v.damage},services,
    distanceLy:v.distanceLy,totalYears:v.totalYears,transfers:(v.transfers??0)+1};
}
