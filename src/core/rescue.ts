import { batteryLimit, tankLimit } from "./equipment.ts";
import { wear, yardJob } from "./yard.ts";
export { repairQuote } from "./yard.ts";
import { nearestPort, portJob } from "./ports.ts";
import { containment, emergency, gwh, kg6, reserves } from "./energy.ts";
import type { State, Vessel } from "./operations.ts";
import { available, cr } from "./operations-balance.ts";
import { cruise, distance } from "./flight-course.ts";
import { realDayMs as day } from "./flight-rules.ts";

export const aid = [10, 15, 30, 35, 40, 55, 70, 85, Infinity];

export type Service = "supply" | "tow";
export type Source = "captain" | "platform" | "starter" | "paid" | "fleet" | "followup";
export interface Rescue {
  id: number;
  incident: number;
  ship: number;
  name: string;
  from: string;
  helper: number;
  recipientKey?: string;
  helperKey?: string;
  helperDock?: string;
  destination?: string;
  responder: string;
  service: Service;
  source: Source;
  month: string;
  start: number;
  stages: number[];
  skipped?: boolean;
  fuel: number;
  power: number;
  burn: number;
  years: number;
  fees: bigint[];
  due: bigint;
  hold: bigint;
}
export interface RescueReceipt extends Rescue {
  paid: bigint;
  debt: bigint;
}
export const rescueFor = (s: State, i: number) =>
  s.rescues?.find(r => r.ship === i || r.helper === i && i >= 0);

// The starter grant is once per profile, independent of monthly counters.
export function starterRescueAvailable(s:State) {
  return s.log.some(e=>e.action==="starter") && !s.log.some(e=>e.rescue?.source==="starter") &&
    !s.rescues?.some(r=>r.source==="starter");
}

export function allowances(s: State, now: number) {
  const month = new Date(now).toISOString().slice(0,7);
  const current = s.month === month;
  const reserved = (source: Source) => s.rescues?.filter(r => r.month === month && r.source === source).length ?? 0;
  const tier = !s.freeze && s.valid > s.years + Math.max(0, now - s.clock) / day * 10 ? s.tier : 0;
  return {
    month,
    captain: Math.max(0, (aid[s.active] ?? 0) - (current ? s.used : 0) - reserved("captain")),
    platform: Math.max(0, [1,3,5,8][tier] - (current ? s.platformUsed : 0) - reserved("platform")),
  };
}

function canDispatch(s: State, index: number, current?: Rescue) {
  const v = s.fleet[index];
  if (!Number.isInteger(index) || !v || v.offer || v.stored || v.retire || yardJob(s,index) || portJob(s,index) ||
      s.rescues?.some(r=>r.id!==current?.id && (r.ship===index || r.helper===index)) || s.jobs.some(j=>j.ship===index))
    throw Error("星舰不可用或已有任务 / Vessel unavailable or busy");
  return v;
}
const travel = (a: string,b: string) => a === b ? {kg:0,years:0} : cruise(distance(a,b));
const duration = (years: number) => years ? Math.round(3500 + Math.min(15,years)*1000) : 0;

export function planRescue(s: State, ship: number, service: Service, helper: number, now: number): Rescue {
  const v = canDispatch(s,ship);
  if (v.dock === "home") throw Error("已在 HOME，请使用母港补给和整备 / At HOME, use supplies and service");
  if (service !== "supply" && service !== "tow") throw Error("请选择服务 / Select service");
  const h = helper === -1 ? null : canDispatch(s,helper);
  if (h && (h === v || h.health <= 0 || s.active < 2))
    throw Error("请指定另一艘可用的自有舰 / Select another operational vessel");
  const destination=nearestPort(s,v.dock,now,distance);
  if (destination===v.dock) throw Error("已在安全港，请使用能源页补给或直接整备 / At a safe port, use Energy or repair here");
  const inbound = travel(h?.dock ?? destination,v.dock);
  const onward = travel(v.dock,destination);
  const req = kg6(onward.kg + containment(v,onward.years).fieldKg);
  const supply = service === "supply";
  // Minimum return fuel plus a day of critical power outside the isolated reserve.
  const floor = emergency + 24 * (0.02 + reserves(v).fieldKW / 1e6);
  const power = gwh(Math.max(0, (supply ? floor : emergency) - v.power));
  const fuel = supply ? kg6(Math.max(0,req - v.gift - v.bought)) : 0;
  if (supply && (req > tankLimit(v) || floor > batteryLimit(v) || v.health < Math.max(1,Math.ceil(onward.years/5))))
    throw Error("补能后仍无法返航，请选择拖航 / Return infeasible, select tow");
  if (supply && (v.assisted || (!fuel && !power)))
    throw Error("本次已补给或已具备返航能源 / Already supplied or sufficient reserves");
  if (!supply && !h && !v.assisted && v.health === 100 && !power && v.gift+v.bought >= req && v.power >= floor)
    throw Error("无需公共救援，可自主返航 / No public aid needed");
  const years = inbound.years + (supply ? 0 : onward.years);
  const burn = h ? kg6(inbound.kg + containment(h,years).fieldKg +
    (supply ? 0 : 2*onward.kg + containment(v,onward.years).fieldKg)) : 0;
  if (h && (kg6(h.gift + h.bought) < kg6(burn + fuel) || gwh(h.power-power)<emergency ||
      h.health < Math.max(1,Math.ceil(years/5))))
    throw Error("支援舰燃料、电量或健康度不足 / Insufficient responder resources");
  const quota = allowances(s,now);
  const source: Source = h ? "fleet" : v.assisted?.official ? "followup"
    : starterRescueAvailable(s) ? "starter" : quota.captain ? "captain" : quota.platform ? "platform" : "paid";
  // Demo dispatch, transit, minimum supplies and tow amounts. Only paid calls debit CR.
  const fees = h ? [0n,0n,0n,0n] : [cr(5),cr(10),cr(fuel*0.0034 + power*0.0018),supply ? 0n : cr(30)];
  const due = source === "paid" ? fees.reduce((a,b)=>a+b,0n)
    : source === "followup" && v.assisted?.paid ? fees[3] : 0n;
  const id = s.rev+1;
  return { id, incident:v.assisted?.id ?? id, ship, name:v.name, from:v.dock, helper,
    recipientKey:v.asset??v.serial, helperKey:h?.asset??h?.serial, helperDock:h?.dock,
    destination, responder:h?.name ?? destination, service, source, month:quota.month, start:now,
    stages:[1500,2500,duration(inbound.years),2000,1500,supply ? 0 : duration(onward.years)],
    fuel, power, burn, years, fees, due, hold:due > available(s) ? available(s) : due };
}

export function rescueToken(r: Rescue) {
  return [r.id,r.ship,r.from,r.destination,r.helper,r.service,r.source,r.month,r.fuel,r.power,r.burn,r.due,r.hold,
    r.recipientKey,r.helperKey,r.helperDock].join("|");
}

export function rescueFrame(r: Rescue, now: number) {
  const total = r.stages.reduce((a,b)=>a+b,0);
  const ms = r.skipped ? total : Math.min(total,Math.max(0,now-r.start));
  let stage = 0, left = ms;
  while (stage < r.stages.length && left >= r.stages[stage]) left -= r.stages[stage++];
  return {stage, legProgress:ms===total ? 1 : left/r.stages[stage], progress:ms/total, remaining:Math.ceil((total-ms)/1000), ready:ms===total, cancellable:stage<2};
}

// Display only. Docks stay unchanged until the user accepts settlement.
export function rescuePosition(r: Rescue, index: number, dock: string, now: number) {
  const {stage, legProgress, progress} = rescueFrame(r,now);
  const leg = (from:string,to=from,fraction=0) => ({from,to,progress:fraction,leg:stage,ratio:progress});
  if (stage<2) return leg(dock);
  if (stage===2 && index===r.helper) return leg(dock,r.from,legProgress);
  if (stage>=5 && r.service==="tow") return leg(r.from,r.destination ?? "home",legProgress);
  return leg(r.from);
}

// Validate both endpoints before any resource, payment, or allowance is consumed.
// The destination stays locked to the accepted quote even after the stock day changes.
export function rescueIssue(s:State,r:Rescue) {
  try {
    const v=canDispatch(s,r.ship,r);
    if (v.dock!==r.from || (r.recipientKey && (v.asset??v.serial)!==r.recipientKey) ||
        kg6(v.gift+v.bought+r.fuel)>tankLimit(v) || gwh(v.power+r.power)>batteryLimit(v))
      return "求救舰位置或容量变化 / Recipient moved or capacity changed";
    if (r.helper>=0) {
      const h=canDispatch(s,r.helper,r);
      if (h===v || (r.helperKey && (h.asset??h.serial)!==r.helperKey) || (r.helperDock && h.dock!==r.helperDock) ||
          h.health<Math.max(1,Math.ceil(r.years/5)) || kg6(h.gift+h.bought)<kg6(r.burn+r.fuel) || gwh(h.power-r.power)<emergency)
        return "支援舰位置或资源变化 / Responder moved or supplies changed";
    }
    return "";
  } catch (e) { return (e as Error).message; }
}

// Called on the transaction's private copy after removing this dispatch's hold.
export function settleRescue(s: State, r: Rescue, now: number, pay:(amount:bigint)=>void,
  addFuel:(v:Vessel,kg:number,cost:bigint)=>void): RescueReceipt {
  if (!rescueFrame(r,now).ready) throw Error("救援未完成 / Rescue pending");
  const issue=rescueIssue(s,r);
  if (issue) throw Error(issue);
  const v=s.fleet[r.ship];
  const paid = available(s) < r.due ? available(s) : r.due;
  pay(paid);
  const tow=r.service==="tow";
  if (r.helper>=0) {
    const h=s.fleet[r.helper];
    const consumed=Math.min(h.gift,r.burn);
    const restricted=Math.min(kg6(h.gift-consumed),r.fuel);
    h.gift=kg6(h.gift-consumed-restricted);
    h.bought=kg6(h.bought-(r.burn-consumed)-(r.fuel-restricted));
    v.gift=kg6(v.gift+restricted);
    v.bought=kg6(v.bought+r.fuel-restricted);
    h.power=gwh(h.power-r.power);
    if (h.totalYears!==undefined) h.totalYears+=r.years;
    h.distanceLy=(h.distanceLy??0)+(h.dock===r.from?0:distance(h.dock,r.from))+
      (tow?distance(r.from,r.destination??"home"):0);
    const arrival=tow?(r.destination ?? "home"):r.from;
    if (h.dock!==arrival) delete h.assisted;
    h.dock=arrival;
    h.age+=r.years;
    if (r.years) wear(h,r.years,tow?"hull":"drive");
  } else {
    // Unpaid or subsidised fuel has no resale value. Fully settled orders use
    // the same reward attribution as port and HOME purchases.
    if (r.source==="paid" && paid===r.due) addFuel(v,r.fuel,cr(r.fuel*0.0034));
    else v.gift=kg6(v.gift+r.fuel);
    if (r.month===s.month) {
      if (r.source==="captain") s.used++;
      if (r.source==="platform") s.platformUsed++;
    }
  }
  v.power=gwh(v.power+r.power);
  if (tow) {
    v.dock=r.destination ?? "home";
    delete v.assisted;
  } else v.assisted={id:r.incident,official:r.helper<0,paid:r.source==="paid"};
  s.debt+=r.due-paid;
  return {...r, paid, debt:r.due-paid};
}
