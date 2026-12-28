import { available, cr, day, execute, fresh, ranks, transferShip, type Command, type State } from "./operations.ts";
import { makeOffer, valuation } from "./market.ts";
import { parkingIssue } from "./hangar.ts";
import { batteryLimit, tankLimit } from "./equipment.ts";

export interface Lab { pilot: State; dealer: State; offset: number }
export function newLab(now:number):Lab {
  const pilot=fresh("guest",now,5), dealer=fresh("lab:dealer",now,8);
  pilot.balance=cr(5000);
  dealer.balance=cr(1000000);
  return {pilot,dealer,offset:0};
}
function integer(n:number|undefined,max:number,min=0) {
  if(n===undefined || !Number.isSafeInteger(n) || n<min || n>max)
    throw Error("请输入整数 / Integer required · "+min+" – "+max);
  return n;
}
function amount(value:string|undefined, digits:number) {
  if(!value || !/^\d{1,7}(\.\d+)?$/.test(value)) throw Error("金额无效 / Invalid amount");
  const [whole,part=""]=value.split(".");
  const units=BigInt(whole+part.padEnd(digits,"0"));
  if(part.length>digits || units>1000000n*10n**BigInt(digits))
    throw Error("金额或精度超限 / Amount or precision exceeds limit");
  return units;
}
export function runLab(prev:Lab,c:Command,real:number):Lab {
  if(prev.pilot.owner!=="guest" || prev.dealer.owner!=="lab:dealer") throw Error("Invalid lab");
  if(c.op==="labReset") {
    const next=newLab(real);
    next.pilot.rev=prev.pilot.rev+1;
    return next;
  }
  let {pilot,dealer,offset}=structuredClone(prev);
  let now=real+offset;
  if(c.op==="labTime") {
    if(c.to) {
      const until=pilot.leases?.find(b=>b.id===c.to)?.until;
      if(!until) throw Error("请选择租约 / Select a lease");
      const target=until+integer(c.n,24,-24)*3600000;
      if(target<=now) throw Error("该时间点已过 / Already passed");
      now=target;
    } else now+=integer(c.n,8760,1)*3600000;
    offset=now-real;
    if(offset>36500*day) throw Error("最多推进 100 年 / Limit 100 years");
  }
  if(c.op==="buyShip" || c.op==="demoSale") {
    const sale=c.op==="demoSale", id=c.tradeId??"";
    const item=pilot.fleet.find(v=>v.offer?.id===id)?.offer;
    if(!c.confirm || (sale && (!item || item.ask>item.estimate))) throw Error("报价无效 / Invalid bid");
    const {from,to}=transferShip(sale?pilot:dealer,sale?dealer:pilot,id,c.n??0,now);
    if(sale) {
      const v=to.fleet[to.fleet.length-1];
      v.offer=makeOffer(to,v,Math.ceil(valuation(v).estimate*1.1));
    }
    return {pilot:sale?from:to,dealer:sale?to:from,offset};
  }
  if(!c.op.startsWith("lab")) return {pilot:execute(pilot,c,now),dealer,offset};
  pilot=execute(pilot,{op:"refresh"},now);
  switch(c.op) {
    case "labTime": break;
    case "labRank": {
      const grade=integer(c.n,ranks.length-1,-1);
      pilot.rank=pilot.active=pilot.reward=grade;
      pilot.cards=grade<0?[]:[grade];
      delete pilot.cardVersions;
      delete pilot.lockedCards;
      break;
    }
    case "labFunds":
      pilot.rewards=[];
      pilot.balance=amount(c.name,15);
      if(available(pilot)<0n) throw Error("余额不能低于冻结额 / Balance below outstanding holds");
      pilot.iuc=amount(c.to,18);
      break;
    case "labPlan":
      delete pilot.renewal;
      pilot.planPayments=[];
      pilot.tier=integer(c.n,3);
      pilot.valid=pilot.tier?pilot.years+3650:0;
      pilot.best=Math.max(pilot.best,pilot.tier);
      pilot.freeze=0;
      break;
    case "labFleet":
      for(let k=integer(c.n,10,1);k>0;k--) pilot=execute(pilot,{op:"issue"},now);
      break;
    case "labEnergy":
    case "labShip": {
      const v=pilot.fleet[c.i??-1];
      if(!v || v.stored || parkingIssue(pilot,v)) throw Error("请选择空闲舰 / Select an idle ship");
      const points=integer(c.n,100);
      if(c.op==="labEnergy") {
        v.gift=tankLimit(v)*points/100;
        v.bought=0;
        v.power=batteryLimit(v)*points/100;
        break;
      }
      const damage={hull:0,drive:0,power:0};
      if(c.to!=="hull" && c.to!=="drive" && c.to!=="power") throw Error("Invalid system");
      damage[c.to]=points;
      v.damage=damage;
      v.health=100-points;
      break;
    }
    case "labMarket":
      dealer=newLab(now).dealer;
      for(let k=integer(c.n,8);k>0;k--) {
        dealer=execute(dealer,{op:"issue"},now);
        const v=dealer.fleet[dealer.fleet.length-1];
        v.serial="LAB-"+k;
        v.offer=makeOffer(dealer,v,integer(c.i,200,50));
      }
      break;
    default: throw Error("Unknown lab command");
  }
  const entry=pilot.log[0];
  if(entry.action==="refresh") {
    entry.action=c.op;
    entry.cr=pilot.balance-prev.pilot.balance;
    entry.iuc=pilot.iuc-prev.pilot.iuc;
  }
  return {pilot,dealer,offset};
}
