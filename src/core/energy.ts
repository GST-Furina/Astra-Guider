import { tankLimit, batteryLimit, reactorMW } from "./equipment.ts";
import type { State, Vessel } from "./operations.ts";

// BlueSpace V2. Power in GWh, time in hours, fuel in kg.
// Magnetic load and emergency conversion are provisional simulation values.
export const capacity = 12;
export const emergency = 2.4;
export const fuelCapacity = 1_000_000;
export const fuelReserve = 100_000;
export const trial = { baseKW: 1000, perMgKW: 10, efficiency: 0.45 } as const;
export const kg6 = (x: number) => Math.round(x * 1e6) / 1e6;
export const gwh = (x: number) => Math.round(x * 1e12) / 1e12;
export const ng = (mg: number) => Math.round(mg * 1e6);
const fuelFor = (energy: number) => Math.ceil(energy * 3.6e12 / 1.7e14 * 1e6) / 1e6;

// Prices in 10^-15 CR, including the baseline CR discounts (3% fuel, 2% power).
export const fuelPrice = (kg: number) => BigInt(Math.round(kg * 1e6)) * 3298000n;
export const powerPrice = (q: number) => (BigInt(Math.round(q * 1e12)) * 1764n + 500n) / 1000n;

// kW. P0–P3 are the indivisible safety load. P4/P5 cannot draw from backup.
export function dispatchPower(v:Vessel,mode:"normal"|"sleep"|"emergency"=v.powerMode??"normal"){
  const field=v.antiNg?trial.baseKW+trial.perMgKW*v.antiNg/1e6:0;
  const critical=20000+field;
  const loads=[field,12000,3000,5000,60000,20000];
  const main=Math.max(0,v.power-emergency);
  const optional=mode==="normal"&&main>0;
  const live=loads.map((kw,k)=>k<4||optional?kw:0);
  const kw=live.reduce((a,b)=>a+b,0);
  return {loads,live,kw,critical,mainHours:main*1e6/kw,
    safeHours:Math.min(emergency,v.power)*1e6/critical};
}

export function reserves(v: Vessel) {
  const mg = (v.antiNg ?? 0) / 1e6;
  const fieldKW = mg > 0 ? trial.baseKW + trial.perMgKW * mg : 0;
  const main = gwh(Math.max(0, v.power - emergency));
  const backup = Math.min(v.power, emergency);
  const normal=dispatchPower(v,"normal");
  const normalKW=normal.kw,sleepKW=normal.critical;
  return { mg, fieldKW, main, backup, normalHours: main * 1e6 / normalKW,
    sleepHours: main * 1e6 / sleepKW, backupHours: backup * 1e6 / sleepKW, normalKW };
}

export function containment(v: Vessel, years: number) {
  // Cargo cannot change during a booked voyage, so load is constant across legs.
  const { fieldKW } = reserves(v);
  const fieldGWh = gwh(fieldKW * years * 8766 / 1e6);
  return { fieldGWh, fieldKg: fuelFor(fieldGWh) };
}

export function refillPlan(s: State, v: Vessel) {
  const gap = kg6(tankLimit(v) - v.gift - v.bought);
  const gift = Math.min(gap, s.bank);
  const bought = kg6(gap - gift);
  const deficit = gwh(batteryLimit(v) - v.power);
  const stored = gwh(Math.min(deficit, s.electric));
  const grid = gwh(deficit - stored);
  const electricity = powerPrice(grid);
  return { gift, bought, stored, grid, electricity, price: fuelPrice(bought) + electricity };
}

// IUC and CR minor units have equal value. Apply each resource's own discount.
export function iucRefill(s:State,v:Vessel){
  const q=refillPlan(s,v);
  return BigInt(Math.round(q.bought*1e6))*3128000n+
    (BigInt(Math.round(q.grid*1e12))*1710n+500n)/1000n;
}

export function fusionPlan(v: Vessel) {
  const q = gwh(batteryLimit(v) - v.power);
  // Restoring main power also restores P4/P5 unless the captain selects sleep.
  // Never present negative fuel or infinite charging times for an overloaded hull.
  const net=reactorMW(v)*1000-dispatchPower(v).critical-(v.powerMode==="sleep"?0:80000);
  const hours=net>0?q*1e6/net:0;
  return {hours,kg:fuelFor(hours*(reactorMW(v)/1000)),q,overload:q>0 && net<=0};
}

export function emergencyPlan(v: Vessel) {
  // Pure antimatter mass, equal ordinary counterpart. One nanogram = 10^-12 kg.
  const perNg = 2 * 299792458 ** 2 * 1e-12 * trial.efficiency / 3.6e12;
  const deficit = gwh(batteryLimit(v) - v.power);
  const used = Math.min(v.antiNg ?? 0, Math.ceil(deficit / perNg));
  return { used, q: gwh(Math.min(deficit, used * perNg)) };
}
