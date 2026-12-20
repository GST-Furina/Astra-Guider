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

export function reserves(v: Vessel) {
  const mg = (v.antiNg ?? 0) / 1e6;
  const fieldKW = mg > 0 ? trial.baseKW + trial.perMgKW * mg : 0;
  const main = gwh(Math.max(0, v.power - emergency));
  const backup = Math.min(v.power, emergency);
  const normalKW = 100000 + fieldKW, sleepKW = 20000 + fieldKW;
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
  const gap = kg6(fuelCapacity - v.gift - v.bought);
  const gift = Math.min(gap, s.bank);
  const bought = kg6(gap - gift);
  const deficit = gwh(capacity - v.power);
  const stored = gwh(Math.min(deficit, s.electric));
  const grid = gwh(deficit - stored);
  const electricity = powerPrice(grid);
  return { gift, bought, stored, grid, electricity, price: fuelPrice(bought) + electricity };
}

export function fusionPlan(v: Vessel) {
  const q = gwh(capacity - v.power);
  const hours = q * 1e6 / (300000 - reserves(v).normalKW);
  return { hours, kg: fuelFor(hours * 0.3), q };
}

export function emergencyPlan(v: Vessel) {
  // Pure antimatter mass, equal ordinary counterpart. One nanogram = 10^-12 kg.
  const perNg = 2 * 299792458 ** 2 * 1e-12 * trial.efficiency / 3.6e12;
  const deficit = gwh(capacity - v.power);
  const used = Math.min(v.antiNg ?? 0, Math.ceil(deficit / perNg));
  return { used, q: gwh(Math.min(deficit, used * perNg)) };
}
