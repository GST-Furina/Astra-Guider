import { ports, market, portJob, planPort, portFrame, portToken, type Stock, type Fill, type PortOrder } from "./ports.ts";
import { rescueToken, planRescue, rescueFor, rescueFrame, settleRescue, repairQuote,
  type Rescue, type RescueReceipt, type Service } from "./rescue.ts";
import { capacity, emergency, containment, refillPlan, fusionPlan, emergencyPlan,
  fuelPrice, fuelReserve, gwh, kg6, ng } from "./energy.ts";
import { STARS, WORMHOLES } from "../data/catalog.ts";
import { findTarget, targetsFor } from "../data/systems.ts";
import { distanceLy } from "./coords.ts";

export const ranks = ["B", "B+", "A-", "A", "A+", "S", "SS", "SSS", "U"];
export const limits = [3, 5, 8, 12, 20, 35, 60, 100, Infinity];
export const parallel = [1, 2, 3, 5, 8, 12, 20, 35, Infinity];
export const aid = [10, 15, 30, 35, 40, 55, 70, 85, Infinity];
const prizes = [100, 200, 500, 1000, 2000, 5000, 10000, 30000, 100000];
export const scale = 10n ** 15n;
export const cr = (n: number) => BigInt(Math.round(n * 1e9)) * 1000000n;
export function display(n: bigint, digits = 15) {
  const v = n < 0n ? -n : n,
    k = 10n ** BigInt(digits);
  return (
    (n < 0n ? "-" : "") +
    v / k +
    ("." + String(v % k).padStart(digits, "0"))
      .replace(/0+$/, "")
      .replace(/\.$/, "")
  );
}
export const day = 86400000;
const month = (now: number) => new Date(now).toISOString().slice(0, 7);
export const locations = [
  "home",
  ...targetsFor("sun").map((x) => x.id),
  ...STARS.map((x) => x.id),
  ...ports.filter(p=>findTarget(p.id)?.starId!=="sun").map(p=>p.id),
];
export function locationName(id: string, en = false) {
  const p = findTarget(id) || STARS.find((x) => x.id === id);
  return p ? (en ? p.nameEn : p.nameZh) : "HOME";
}
const system = (id: string) =>
  findTarget(id)?.starId ?? (id === "home" ? "sun" : id);
function radius(id: string): number {
  const t = findTarget(id);
  if (id === "home") return 5.203;
  return t?.orbitAu ?? (t?.parentId ? radius(t.parentId) : 0);
}
export function distance(a: string, b: string) {
  const sa = system(a),
    sb = system(b);
  if (sa === sb)
    return Math.max(0.005, Math.abs(radius(a) - radius(b))) / 63241;
  return distanceLy(
    STARS.find((s) => s.id === sa)!,
    STARS.find((s) => s.id === sb)!,
  );
}
// Symmetric constant proper acceleration to peak speed, coast, brake. Game inertia coefficient.
export function cruise(ly: number) {
  const c = 299792458,
    a = 0.980665,
    year = (day * 365.25) / 1000,
    L = ly * c * year;
  const delta = Math.min(1 / Math.sqrt(0.99) - 1, (L * a) / (2 * c * c));
  const v = (c * Math.sqrt(delta * (2 + delta))) / (1 + delta);
  const burn = ((2 * c) / a) * Math.sqrt(delta * (2 + delta));
  const coast = Math.max(0, L - (2 * delta * c * c) / a) / v;
  const kg =
    ((2 * delta * 1e9 * c * c * 1e-4) / 0.6 +
      (burn * 1e8 + coast * 2e7) / 0.5) /
    3.4e14;
  return { years: (burn + coast) / year, kg: Math.ceil(kg * 1e6) / 1e6 };
}
export const kilos = kg6;
export const plans = ["Free", "Plus", "Pro", "Ultra"];
export function subscription(tier: number, y: number) {
  if (!Number.isInteger(y) || y < 100 || y > 10000 || ![1, 2, 3].includes(tier))
    throw Error("期限或档位无效 / Invalid term");
  const units =
    Math.min(y, 1000) * 10 +
    Math.min(Math.max(y - 1000, 0), 2650) * 9 +
    Math.max(y - 3650, 0) * 8;
  return (BigInt(units * [0, 2, 5, 10][tier]) * scale) / 1000n;
}
export type Mode =
  "seat" | "ride" | "charter" | "rent" | "pilot" | "remote" | "fold" | "gate";
export interface Receipt {
  id: number;
  route: string[];
  playedMs?: number;
  years?: number;
  paidCR?: bigint;
  paidIUC?: bigint;
  fuelKg?: number;
  giftKg?: number;
  boughtKg?: number;
  fieldGWh?: number;
  fieldKg?: number;
  energy?: number;
}
export interface Trip {
  stops: string[];
  id: number;
  from: string;
  to: string;
  mode: Mode;
  ship: number;
  kg: number;
  years: number;
  fee: bigint;
  pickup: bigint;
  start: number;
  ms: number;
  offline: boolean;
  paused: boolean;
  elapsed: number;
  boarded: boolean;
  speed?: number;
  playedMs?: number;
  nextStop?: number;
  session?: string;
  fieldGWh?: number;
  fieldKg?: number;
  energy: number;
  split: bigint;
}
export interface Vessel {
  name: string;
  dock: string;
  gift: number;
  bought: number;
  power: number;
  antiNg?: number;
  services?: { at: number; age: number; health: number; covered: boolean; fee: bigint }[];
  spares: number;
  health: number;
  age: number;
  fold: boolean;
  stored: boolean;
  insured: boolean;
  coverHealth?: number;
  assisted?: { id: number; official: boolean; paid: boolean };
  retire: number;
}
export interface State {
  owner: string;
  rev: number;
  clock: number;
  month: string;
  years: number;
  loc: string;
  legacyArrival?: string;
  rank: number;
  active: number;
  cards: number[];
  reward: number;
  fold: boolean;
  balance: bigint;
  iuc: bigint;
  credit: number;
  debt: bigint;
  used: number;
  platformUsed: number;
  days: number;
  annual: number;
  annualFuel: number;
  annualElectric: number;
  annualDark: number;
  captainYear: number;
  pending: {
    at: number;
    value: number;
    kg: number;
    power: number;
    dark: number;
  }[];
  tier: number;
  valid: number;
  best: number;
  freeze: number;
  bank: number;
  electric: number;
  dark: number;
  anti: number;
  boughtCR: number;
  chemical: number;
  fleet: Vessel[];
  jobs: Trip[];
  portOrders?: PortOrder[];
  stocks?: Record<string,Stock>;
  rescues?: Rescue[];
  log: { at: number; action: string; cr: bigint; iuc: bigint; note: string; voyage?: Receipt; port?: PortOrder; rescue?: RescueReceipt; claim?: { name:string; loss:bigint; benefit:bigint } }[];
}
export function fresh(
  owner: string,
  now: number,
  grade = -1,
  loc = "home",
): State {
  return {
    owner,
    rev: 0,
    clock: now,
    month: month(now),
    years: 0,
    loc: locations.includes(loc) ? loc : "home",
    rank: grade,
    active: grade,
    cards: grade < 0 ? [] : [grade],
    reward: grade,
    fold: false,
    balance: 0n,
    iuc: 0n,
    debt: 0n,
    credit: 700,
    used: 0,
    platformUsed: 0,
    days: 0,
    annual: 0,
    annualFuel: 0,
    annualElectric: 0,
    annualDark: 0,
    captainYear: 0,
    pending: [],
    tier: 0,
    valid: 0,
    best: 0,
    freeze: 0,
    bank: 0,
    electric: 0,
    dark: 0,
    anti: 0,
    boughtCR: 0,
    chemical: 0,
    fleet: [],
    jobs: [],
    log: [],
  };
}
export function available(s: State) {
  return s.balance - (s.portOrders ?? []).reduce((sum,o)=>sum+o.price,0n) - s.jobs.reduce((x, j) => x + j.fee, 0n) - (s.rescues ?? []).reduce((x,r) => x+r.hold, 0n);
}
// Playback, locator and offline recovery share the same leg boundaries.
export function legEnds(j: Trip): number[] {
  if (!j.stops.length) return [j.ms];
  const route = [j.from, ...j.stops, j.to];
  const weights = route.slice(1).map((x, k) => {
    const d = distance(route[k], x);
    return j.mode === "fold"
      ? 5 * (Math.ceil(d / 3) + d) + 72 * (Math.ceil(d / 3) - (k ? 0 : 1))
      : cruise(d).years;
  });
  const total = weights.reduce((a,b) => a + b, 0);
  let sum = 0;
  return weights.map((w, k) => {
    sum += w;
    return k === j.stops.length ? j.ms : j.ms * (sum / total);
  });
}
export function limitMs(j: Trip) {
  if (!j.offline || !j.stops.length) return j.ms;
  return legEnds(j)[j.nextStop ?? 0] ?? j.ms;
}
export function elapsed(j: Trip, now: number) {
  if (!j.boarded) return 0;
  const delta = j.paused ? 0 : Math.max(0, now - j.start) * (j.speed ?? 1);
  return Math.min(limitMs(j), j.elapsed + delta);
}
export function phase(j: Trip, now: number) {
  if (!j.boarded) return "pickup";
  const ms = elapsed(j, now);
  if (ms >= j.ms) return "arrival";
  if (ms >= limitMs(j)) return "stop";
  return j.paused ? "paused" : "running";
}
// Only actual running time overlaps the account's natural clock. Skips,
// pauses and time spent awaiting confirmation do not count as playback.
function checkpoint(j: Trip, now: number) {
  const ms = elapsed(j, now);
  j.playedMs = j.boarded
    ? (j.playedMs ?? j.elapsed) + Math.max(0, ms - j.elapsed) / (j.speed ?? 1)
    : 0;
  j.elapsed = ms;
  j.start = now;
}

export function recoverPlayback(s: State, session: string, previous: string, last: number, now: number): State {
  let changed = false;
  const jobs = s.jobs.map(job => {
    const j = { ...job };
    if (j.offline && j.nextStop === undefined && j.stops.length) {
      // Old versions could already have passed a stop at their last save.
      j.nextStop = legEnds(j).filter(ms => ms < j.elapsed).length;
      changed = true;
    }
    if (!j.offline && !j.paused && j.boarded && j.session !== session) {
      const end = j.session && j.session === previous && Number.isFinite(last) ? Math.min(last, now) : j.start;
      checkpoint(j, Math.max(j.start, end));
      j.paused = true;
      changed = true;
    }
    return j;
  });
  return changed ? { ...s, jobs, rev: s.rev + 1 } : s;
}

export function quote(
  s: State,
  mode: Mode,
  ship: number,
  to: string,
  offline: boolean,
  now: number,
  stops: string[] = [],
): Trip {
  const priv = ["pilot", "remote", "fold", "gate"].includes(mode),
    f = s.fleet[ship];
  if (priv && portJob(s,ship)) throw Error("星舰正在补给 / Refuelling");
  if (priv && rescueFor(s,ship)) throw Error("星舰正在救援 / Rescue in progress");
  if (priv && (!f || s.active < 2 || f.stored || f.retire || f.health <= 0))
    throw Error("检查 A− 卡、封存或维修状态 / Check A− and vessel");
  if (priv && mode !== "remote" && s.loc !== f.dock)
    throw Error("本人和星舰须先会合 / Meet your ship first");
  if (mode === "rent" && s.active < 2) throw Error("需 A− / Requires A−");
  if (
    s.jobs.some(
      (j) =>
        (j.mode !== "remote" && mode !== "remote") || (priv && ship === j.ship),
    )
  )
    throw Error("已有任务 / Already busy");
  if (priv && s.jobs.filter((j) => j.ship >= 0).length >= parallel[s.active])
    throw Error("已达并行上限 / Fleet busy");
  const from = priv ? f.dock : s.loc;
  if (
    stops.length > 12 ||
    stops.some(
      (x, k) => !locations.includes(x) || x === (k ? stops[k - 1] : from),
    )
  )
    throw Error("途经点无效 / Check stops");
  if (
    !locations.includes(to) ||
    (stops.length ? stops[stops.length - 1] : from) === to
  )
    throw Error("请选择其他目的地 / Choose another destination");
  const route = [from, ...stops, to];
  const lengths = route.slice(1).map((x, k) => distance(route[k], x));
  const ly = lengths.reduce((x, y) => x + y, 0),
    jumps = lengths.reduce((v, x) => v + Math.ceil(x / 3), 0);
  let energy = 0;
  let kg = 0,
    years = 0;
  for (const length of lengths) {
    const leg = cruise(length);
    kg = kilos(kg + leg.kg);
    years += leg.years;
  }
  if (mode === "fold") {
    if (!s.fold || !f.fold || lengths.some((d) => d < 0.01))
      throw Error("需要折跃资格、核心和星际目标 / Check core & destination");
    energy = (jumps + ly) * 0.5;
    kg = kilos(1000 * (10 * jumps + 80 * ly));
    years = (72 * (jumps - 1) + 5 * (jumps + ly)) / (365.25 * 24);
  }
  if (mode === "gate") {
    if (stops.length) throw Error("星门仅限直达 / Direct gate only");
    const gate = WORMHOLES.find(
      (w) =>
        w.kind === "stable" &&
        ((w.from === system(from) && w.to === system(to)) ||
          (w.to === system(from) && w.from === system(to))),
    );
    if (!gate) throw Error("没有直达公共星门 / No direct public gate");
    energy = 0.2;
    kg = 100;
    years = 6 / (365.25 * 24);
  }
  const field = priv ? containment(f, years) : undefined;
  kg = kilos(kg + (field?.fieldKg ?? 0));
  if (priv && gwh(f.power - energy) < emergency)
    throw Error("保留应急电量 / Reserve protected");
  const pickup = cr(mode === "ride" ? 0.02 : mode === "charter" ? 0.08 : 0);
  const fare = priv
    ? 0
    : (kg * 0.0034 + (mode === "rent" ? 5 : mode === "charter" ? 15 : 0)) /
      (mode === "seat" ? 560 : mode === "ride" ? 8 : 1);
  const tier =
    s.freeze || s.valid <= s.years + (Math.max(0, now - s.clock) / day) * 10
      ? 0
      : s.tier;
  if (priv && f.health < Math.max(1, Math.ceil(years / 5)))
    throw Error("请先维修 / Service required");
  const fee =
    pickup +
    cr(
      mode === "gate"
        ? 50 * (1 - [0, 0.05, 0.1, 0.2][tier])
        : fare * (1 - [0, 0.05, 0.1, 0.15][tier]),
    );
  if (priv && kg > kilos(f.bought + f.gift))
    throw Error("燃料不足 / Insufficient fuel");
  return {
    stops: [...stops],
    ...field,
    energy,
    split: 0n,
    id: s.rev + 1,
    from,
    to,
    mode,
    ship: priv ? ship : -1,
    kg,
    years,
    fee,
    pickup,
    start: now,
    ms: Math.round(9000 + Math.min(51, years) * 1000),
    offline,
    paused: false,
    elapsed: 0,
    boarded: !pickup,
    nextStop: 0,
    playedMs: 0,
    speed: 1,
  };
}
export interface Command {
  op: string;
  service?: Service;
  helper?: number;
  fill?: Fill;
  portQuote?: string;
  rescueQuote?: string;
  speed?: number;
  i?: number;
  n?: number;
  to?: string;
  mode?: Mode;
  offline?: boolean;
  name?: string;
  confirm?: boolean;
  combine?: boolean;
  stops?: string[];
}
export function execute(prev: State, c: Command, now: number): State {
  const s = structuredClone(prev),
    { op, i = 0, n = 0, to = "" } = c,
    f = s.fleet[i],
    dt = Math.max(0, now - s.clock);
  const need = (ok: unknown, m = "条件未满足 / Unavailable") => {
    if (!ok) throw Error(m);
  };
  need(now >= s.clock, "系统时钟回拨 / Check clock");
  const pay = (x: bigint) => {
    need(x >= 0n && x <= available(s), "可用 CR 不足 / Insufficient CR");
    s.balance -= x;
  };
  const consume = (v: Vessel, q: number) => {
    need(q >= 0 && q <= kilos(v.gift + v.bought));
    const gift = Math.min(v.gift, q);
    v.gift = kilos(v.gift - gift);
    v.bought = kilos(v.bought - (q - gift));
  };
  const idle = () =>
    need(
      f && !portJob(s,i) && !rescueFor(s,i) && !s.jobs.some((j) => j.ship === i) && !f.stored && !f.retire,
      "星舰忙碌或已封存 / Vessel unavailable",
    );
  const amount = () =>
    need(
      Number.isSafeInteger(n) && n > 0 && n <= 1000000,
      "数值无效 / Invalid quantity",
    );
  let note = c.name || "";
  let port: PortOrder | undefined;
  let rescue: RescueReceipt | undefined;
  let claim: State["log"][number]["claim"];
  let voyage: State["log"][number]["voyage"];
  benefits(s, now);
  s.years += (dt / day) * 10;
  if (s.freeze) s.valid += (dt / day) * 10;
  s.clock = now;
  if (!s.freeze && s.valid <= s.years) s.tier = 0;
  if (s.month !== month(now)) {
    s.month = month(now);
    s.boughtCR = s.used = s.platformUsed = 0;
  }
  switch (op) {
    case "refresh":
      break;
    case "starter":
      need(!s.log.some((e) => e.action === "starter"));
      s.balance += cr(10);
      s.bank += 1000;
      s.electric += 1;
      s.chemical += 1000;
      break;
    case "redirect": {
      const j = s.jobs.find((v) => v.id === n);
      need(j && j.paused && j.ship >= 0 && j.elapsed === 0);
      if (!j) throw Error("Order missing");
      s.jobs = s.jobs.filter((v) => v.id !== n);
      const replacement = quote(s, j.mode, j.ship, to, j.offline, now, c.stops);
      need(replacement.fee <= available(s));
      replacement.paused = true;
      replacement.id = n;
      s.jobs.push(replacement);
      note = "#" + n + " " + j.to + " → " + to;
      break;
    }
    case "pauseAll":
      for (const j of s.jobs)
        if (!j.paused && !j.offline) {
          checkpoint(j, now);
          j.paused = true;
        }
      break;
    case "topup": {
      amount();
      need(c.confirm && ["USD", "CNY"].includes(to));
      const cap = (
        s.active < 0
          ? [1000, 2000, 5000, 10000]
          : [50000, 75000, 100000, 150000]
      )[s.freeze ? 0 : s.tier];
      need(s.boughtCR + n <= cap, "超过月限额 / Monthly limit");
      s.boughtCR += n;
      s.balance += cr(n);
      break;
    }
    case "refill":
    case "charge": {
      idle();
      need(f.dock === "home", "仅限母港 / HOME only");
      const q = refillPlan(s, f);
      const full = op === "refill";
      need(q.stored + q.grid > 0 || (full && q.gift + q.bought > 0), "已满 / Already full");
      pay(full ? q.price : q.electricity);
      if (full) {
        s.bank = kilos(s.bank - q.gift);
        f.gift = kilos(f.gift + q.gift);
        f.bought = kilos(f.bought + q.bought);
      }
      s.electric = gwh(s.electric - q.stored);
      f.power = capacity;
      note = f.name + (full ? " · +" + q.gift + " / +" + q.bought + " kg" : "") +
        " · +" + q.stored + " / +" + q.grid + " GWh";
      break;
    }
    case "generate": {
      idle();
      const q = fusionPlan(f);
      need(q.q > 0, "电池已满 / Battery full");
      need(f.health > 0 && f.bought + f.gift >= q.kg, "检查设备与燃料 / Check equipment & fuel");
      need(c.confirm || f.bought + f.gift - q.kg >= fuelReserve, "低于建议储备 / Low reserve");
      consume(f, q.kg);
      f.age += q.hours / 8766;
      f.power = capacity;
      note = f.name + " · −" + q.kg + " kg · +" + q.q + " GWh · " + q.hours.toFixed(3) + " h";
      break;
    }
    case "loadAnti":
    case "unloadAnti": {
      idle();
      need(f.dock === "home", "仅限母港 / HOME only");
      const mass = ng(n);
      need(Number.isSafeInteger(mass) && mass > 0 && mass / 1e6 === n, "请输入有效的 mg 数量 / Invalid mg");
      const change = op === "loadAnti" ? mass : -mass;
      const stock = ng(s.anti) - change, onboard = (f.antiNg ?? 0) + change;
      need(stock >= 0 && onboard >= 0, "反物质库存不足 / Insufficient antimatter");
      need(!onboard || (f.health > 0 && f.power >= emergency), "请先检修或补电 / Check power and health");
      s.anti = stock / 1e6;
      f.antiNg = onboard;
      note = f.name + " · " + change / 1e6 + " mg";
      break;
    }
    case "emergencyPower": {
      idle();
      const q = emergencyPlan(f);
      need(c.confirm && q.used > 0 && q.q > 0 && f.health > 0 && f.power > 0,
        "检查电量、启动电源与舰载反物质 / Check battery, startup power & antimatter");
      f.antiNg = (f.antiNg ?? 0) - q.used;
      f.power = gwh(f.power + q.q);
      note = f.name + " · −" + q.used / 1e6 + " mg · +" + q.q + " GWh";
      break;
    }
    case "battery": {
      idle();
      amount();
      need(gwh(f.power - n / 1000) >= emergency, "保留应急电力 / Emergency reserve");
      f.power = gwh(f.power - n / 1000);
      note = n + " MWh";
      break;
    }
    case "detach":
      idle();
      need(f.fold);
      f.fold = false;
      f.spares++;
      break;
    case "orderPort": {
      idle();
      port=planPort(s,i,c.fill ?? "both",now);
      need(c.confirm && portToken(port)===c.portQuote,"补给报价已变化 / Review port quote");
      need(available(s)>=port.price,"可用 CR 不足 / Insufficient CR");
      const {stock}=market(s,port.port,now)!;
      (s.stocks ??= {})[port.port]={day:stock.day,fuel:kg6(stock.fuel-port.fuel),power:gwh(stock.power-port.power)};
      (s.portOrders ??= []).push(port);
      note="#"+port.id+" · "+port.name;
      break;
    }
    case "cancelPort":
    case "finishPort": {
      port=s.portOrders?.find(o=>o.id===n);
      if (!port) throw Error("补给单已处理 / Already processed");
      const stage=portFrame(port,now);
      const vessel=s.fleet[port.ship];
      need(vessel?.dock===port.port);
      s.portOrders=s.portOrders!.filter(o=>o.id!==n);
      if (op==="cancelPort") {
        need(stage.cancel,"已开始输送 / Delivery started");
        const stock=s.stocks?.[port.port];
        if (stock && stock.day===port.day) {
          stock.fuel=kg6(stock.fuel+port.fuel);
          stock.power=gwh(stock.power+port.power);
        }
      } else {
        need(c.confirm && stage.ready,"请等待补给完成并确认 / Await delivery and confirm");
        pay(port.price);
        vessel.bought=kg6(vessel.bought+port.fuel);
        vessel.power=gwh(vessel.power+port.power);
      }
      note="#"+port.id+" · "+port.name;
      break;
    }
    case "dispatchRescue": {
      const r = planRescue(s,i,c.service ?? "tow",c.helper ?? -1,now);
      need(c.confirm && c.rescueQuote === rescueToken(r), "救援报价已变化，请重新确认 / Review rescue quote");
      (s.rescues ??= []).push(r);
      note = "#" + r.id + " · " + r.name + " · " + r.from;
      break;
    }
    case "cancelRescue":
    case "skipRescue":
    case "settleRescue": {
      const r = s.rescues?.find(x=>x.id===n);
      if (!r) throw Error("救援单已处理 / Already processed");
      note = "#" + r.id + " · " + r.name;
      const progress = rescueFrame(r,now);
      if (op === "skipRescue") {
        need(!progress.ready);
        r.skipped = true;
        break;
      }
      s.rescues = s.rescues!.filter(x=>x.id!==n);
      if (op === "cancelRescue") {
        need(progress.cancellable, "已出发，无法撤销 / Already dispatched");
      } else {
        need(c.confirm && progress.ready, "请等待并确认救援 / Await completion and confirm");
        rescue = settleRescue(s,r,now);
      }
      break;
    }

    case "exam": {
      need(Number.isInteger(n) && n >= 0 && n <= 7 && n > s.rank && c.confirm);
      const prior = prizes[s.reward] || 0,
        diff = prizes[n] - prior;
      s.balance += cr(diff);
      s.bank += diff * 100;
      s.electric += diff / 100;
      const rare = [0, 0, 0, 0, 1, 10, 50, 200, 1000],
        anti = [0, 0, 0, 0, 0, 1, 10, 50, 500];
      s.dark += rare[n] - (rare[s.reward] || 0);
      s.anti += anti[n] - (anti[s.reward] || 0);
      s.reward = s.rank = n;
      note = ranks[n];
      break;
    }
    case "license":
      need(s.rank >= 2 && c.confirm);
      s.fold = true;
      break;
    case "card":
      need(Number.isInteger(n) && n >= 0 && n <= s.rank);
      if (!s.cards.includes(n)) s.cards.push(n);
      s.active = n;
      note = ranks[n];
      break;
    case "lock":
      need(s.active >= 0);
      s.active = -1;
      break;
    case "issue": {
      need(
        s.active >= 2 &&
          !s.jobs.some((j) => j.mode !== "remote") &&
          s.fleet.length < limits[s.active] &&
          s.loc === "home",
        "需要 A−、可用舰位及本人在 HOME / A−, capacity and HOME required",
      );
      need(
        !s.log.some((e) => e.action === "remove" && now - e.at < 30 * day),
        "同型号冷却中 / Cooling down",
      );
      s.fleet.push({
        name: "BlueSpace " + (s.rev + 1),
        dock: "home",
        gift: 1e6,
        bought: 0,
        power: 12,
        spares: 0,
        health: 100,
        age: 0,
        fold: false,
        stored: false,
        insured: false,
        retire: 0,
      });
      break;
    }
    case "name":
      idle();
      need(note.trim() && note.length <= 24);
      f.name = note.trim();
      break;
    case "store":
      need(
        f &&
          f.dock === "home" &&
          !f.antiNg &&
          !portJob(s,i) && !rescueFor(s,i) &&
          !f.retire &&
          !s.jobs.some((j) => j.ship === i),
      );
      f.stored = !f.stored;
      break;
    case "core":
      idle();
      need(s.fold && s.active >= 2 && !f.fold);
      if (f.spares) f.spares--;
      else pay(cr(20));
      f.fold = true;
      break;
    case "sellCore":
      idle();
      need(f.spares > 0);
      f.spares--;
      s.balance += cr(10);
      break;
    case "cover":
      idle();
      need(!f.insured);
      pay(cr(2));
      f.insured = true;
      f.coverHealth = f.health;
      break;
    case "repair": {
      idle();
      need(f.health < 100 || f.age >= 40, "当前无需整备 / No service due");
      const {fee, loss, benefit} = repairQuote(f);
      if (benefit) claim = { name:f.name, loss, benefit };
      pay(fee);
      (f.services ??= []).push({ at: now, age: f.age, health: f.health, covered: benefit > 0n, fee });
      note = f.name + " · " + f.health + "% → 100% · " + f.age.toFixed(4) + " y";
      if (benefit) {
        f.insured = false;
        delete f.coverHealth;
      } else if (f.insured) f.coverHealth = 100;
      f.health = 100;
      f.age = 0;
      break;
    }
    case "retire":
      idle();
      need(
        f.dock === "home" &&
          !s.debt &&
          !f.antiNg &&
          !f.bought &&
          !f.fold &&
          !f.spares &&
          !f.insured,
        "请先回母港并清理燃料、保险和改装 / Clear purchased fuel, cover and modules at HOME",
      );
      f.retire = now + day;
      break;
    case "undo":
      need(f?.retire > now);
      f.retire = 0;
      break;
    case "remove":
      need(f?.retire && now >= f.retire && !s.jobs.length && !s.rescues?.length && !s.portOrders?.length);
      note = f.name;
      s.fleet.splice(i, 1);
      break;
    case "buy":
    case "sell":
    case "load": {
      idle();
      amount();
      need(f.dock === "home", "请返回母港 / HOME only");
      if (op === "sell") {
        need(!s.debt, "请先清偿欠款 / Clear debt before sale");
        need(f.bought >= n, "仅可售本舰自购燃料 / Purchased fuel only");
        f.bought = kilos(f.bought - n);
        s.balance += cr(n * 0.0028);
      } else {
        need(kilos(f.bought + f.gift + n) <= 1e6, "超出容量 / Capacity exceeded");
        if (op === "load") {
          need(s.bank >= n);
          s.bank -= n;
          f.gift = kilos(f.gift + n);
        } else {
          pay(fuelPrice(n));
          f.bought = kilos(f.bought + n);
        }
      }
      note = n + " kg";
      break;
    }
    case "send": {
      idle();
      amount();
      const dest = s.fleet[Number(to)];
      need(
        dest &&
          dest !== f &&
          dest.dock === f.dock &&
          !dest.stored &&
          !dest.retire &&
          !portJob(s,Number(to)) && !rescueFor(s,Number(to)) &&
          !s.jobs.some((j) => j.ship === Number(to)) &&
          f.bought >= n &&
          kilos(dest.bought + dest.gift + n) <= 1e6,
      );
      f.bought = kilos(f.bought - n);
      dest.bought = kilos(dest.bought + n);
      note = n + " kg";
      break;
    }
    case "exchange":
      amount();
      need(c.confirm);
      pay(cr(n));
      s.iuc += cr(n);
      break;
    case "reverse":
      amount();
      need(s.iuc >= cr(n));
      s.iuc -= cr(n);
      s.balance += cr(n);
      break;
    case "subscribe": {
      const t = Number(to);
      need(
        !s.freeze && (!s.tier || t === s.tier),
        "请续订当前等级 / Renew current tier",
      );
      pay(subscription(t, n));
      s.tier = t;
      s.valid = Math.max(s.years, s.valid) + n;
      if (t > s.best) {
        let prev = s.best;
        s.best = t;
        s.balance += cr([0, 0.5, 1, 2][t] - [0, 0.5, 1, 2][prev]);
        s.bank += [0, 100, 300, 600][t] - [0, 100, 300, 600][prev];
        s.electric += [0, 0.1, 0.5, 1][t] - [0, 0.1, 0.5, 1][prev];
      }
      note = plans[t] + " · " + n;
      break;
    }
    case "freeze":
      need(
        s.tier &&
          !s.freeze &&
          s.log.filter(
            (e) =>
              e.action === "freeze" &&
              new Date(e.at).getUTCFullYear() ===
                new Date(now).getUTCFullYear(),
          ).length < 3,
      );
      s.freeze = now;
      break;
    case "resumePlan":
      need(s.freeze && now - s.freeze >= 7 * day);
      s.freeze = 0;
      break;

    case "book": {
      need(
        c.mode &&
          [
            "seat",
            "ride",
            "charter",
            "rent",
            "pilot",
            "remote",
            "fold",
            "gate",
          ].includes(c.mode),
      );
      const j = quote(s, c.mode!, i, to, !!c.offline, now, c.stops);
      if (j.ship >= 0)
        need(
          c.confirm || f.bought + f.gift - j.kg >= 100000,
          "低于建议储备 / Low reserve",
        );
      if (c.combine && j.fee > available(s)) {
        j.split = j.fee - available(s);
        need(s.iuc >= j.split);
        s.iuc -= j.split;
        j.fee -= j.split;
      }
      need(j.fee <= available(s), "可用 CR 不足 / Insufficient CR");
      s.jobs.push(j);
      note =
        "#" +
        j.id +
        " " +
        j.mode +
        " " +
        [j.from, ...j.stops, j.to].join(" → ");
      break;
    }
    case "skipLeg":
    case "skip":
    case "continueLeg":
    case "speed":
    case "pause":
    case "resume":
    case "finish":
    case "cancel":
    case "board": {
      const j = s.jobs.find((x) => x.id === n);
      if (!j) throw Error("订单已处理 / Already processed");
      note = "#" + j.id + " " + j.from + " → " + j.to;
      checkpoint(j, now);
      const state = phase(j, now);
      if (op === "board") {
        need(!j.boarded);
        j.boarded = true;
        j.paused = false;
        break;
      }
      if (op === "continueLeg") {
        need(state === "stop");
        j.nextStop = (j.nextStop ?? 0) + 1;
        j.paused = false;
        break;
      }
      if (op === "finish") need(state === "arrival", "尚未抵达 / Not yet arrived");
      if (op !== "finish" && op !== "cancel") {
        need(state === "running" || state === "paused");
        if (op === "speed") {
          need([1, 2, 4, 8, 16].includes(c.speed ?? 0));
          j.speed = c.speed;
          note += " · " + c.speed + "×";
        } else if (op === "skip" || op === "skipLeg") {
          const next = legEnds(j).find(ms => ms > j.elapsed) ?? j.ms;
          j.elapsed = op === "skipLeg" ? next : limitMs(j);
          j.paused = j.elapsed < limitMs(j);
        } else {
          need(j.paused === (op === "resume"));
          j.paused = op === "pause";
        }
        break;
      }
      const done = op === "finish",
        ratio = done ? 1 : j.boarded ? j.elapsed / j.ms : 0;
      need(!done || j.boarded);
      need(done || !j.boarded || ratio < 1, "请结算抵达 / Arrival due");
      need(
        done || j.ship < 0 || ratio === 0,
        "私人航程已出发，可暂停 / Pause private flight instead",
      );
      s.jobs = s.jobs.filter((x) => x !== j);
      const total = j.fee + j.split;
      const due = done
        ? total
        : j.pickup +
          ((total - j.pickup) * BigInt(Math.floor(ratio * 1e6))) / 1000000n;
      const useIUC = total ? (due * j.split) / total : 0n;
      voyage = {
        id: j.id, route: [j.from, ...j.stops, j.to],
        playedMs: j.playedMs, years: j.years * ratio,
        paidCR: due - useIUC, paidIUC: useIUC,
        fuelKg: j.ship >= 0 ? kilos(j.kg * ratio) : 0,
        energy: j.ship >= 0 && done ? j.energy : 0,
      };
      s.iuc += j.split - useIUC;
      pay(due - useIUC);
      if (j.ship >= 0) {
        const v = s.fleet[j.ship];
        const used = kilos(j.kg * ratio);
        voyage.giftKg = Math.min(v.gift, used);
        voyage.boughtKg = kilos(used - voyage.giftKg);
        voyage.fieldGWh = done ? j.fieldGWh ?? 0 : 0;
        voyage.fieldKg = done ? j.fieldKg ?? 0 : 0;
        consume(v, used);
        v.age += j.years * ratio;
        if (done) {
          need(gwh(v.power - j.energy) >= emergency, "应急电量不足 / Reserve protected");
          v.power = gwh(v.power - j.energy);
          v.dock = j.to;
          delete v.assisted;
          v.health = Math.max(
            0,
            v.health - Math.max(1, Math.ceil(j.years / 5)),
          );
        }
        note += " · " + kilos(j.kg * ratio) + " kg";
      }
      if (j.mode !== "remote") {
        if (done) s.loc = j.to;
        const extra = Math.max(0, j.years * ratio - ((j.playedMs ?? 0) / day) * 10);
        s.years += extra;
        if (s.freeze) s.valid += extra;
      }
      if (
        done &&
        s.log.filter((e) => e.action === "finish" && now - e.at < day).length <
          3
      )
        s.credit = Math.min(1000, s.credit + 1);
      break;
    }
    case "repay":
      need(s.debt > 0n);
      pay(s.debt);
      s.debt = 0n;
      break;
    default:
      throw Error("Unknown command");
  }
  if (!s.freeze && s.valid <= s.years) s.tier = 0;
  s.log.unshift({
    at: now,
    action: op,
    cr: s.balance - prev.balance,
    iuc: s.iuc - prev.iuc,
    note,
    ...(voyage ? { voyage } : {}),
    ...(claim ? { claim } : {}),
    ...(port ? { port } : {}),
    ...(rescue ? { rescue } : {}),
  });
  s.rev++;
  return s;
}

// Accumulate only real subscribed time. Pause periods and jumped mission years earn nothing.
function benefits(s: State, now: number) {
  const activeTime =
    s.freeze || !s.tier
      ? 0
      : Math.min(now - s.clock, (Math.max(0, s.valid - s.years) * day) / 10);
  let left = activeTime;
  while (left > 0) {
    const tick = Math.min(left, 365 * day - s.days);
    const fraction = tick / (365 * day);
    s.days += tick;
    left -= tick;
    s.annual += [0, 10, 30, 60][s.tier] * fraction;
    s.annualFuel += [0, 1000, 3000, 6000][s.tier] * fraction;
    s.annualElectric += [0, 2, 5, 10][s.tier] * fraction;
    s.annualDark += [0, 0, 0.1, 0.5][s.tier] * fraction;
    if (s.days >= 365 * day) {
      s.pending.push({
        at: now - left,
        value: s.annual,
        kg: s.annualFuel,
        power: s.annualElectric,
        dark: s.annualDark,
      });
      s.days = s.annual = s.annualFuel = s.annualElectric = s.annualDark = 0;
    }
  }
  let start = s.clock;
  while (start < now) {
    const y = new Date(start).getUTCFullYear(),
      end = Date.UTC(y + 1, 0, 1),
      last = Math.min(now, end);
    if (s.active >= 0)
      s.captainYear +=
        (prizes[s.active] * 0.2 * (last - start)) / (end - Date.UTC(y, 0, 1));
    if (last === end && s.captainYear > 0) {
      s.pending.push({
        at: end,
        value: s.captainYear,
        kg: s.captainYear * 100,
        power: s.captainYear / 100,
        dark: 0,
      });
      s.captainYear = 0;
    }
    start = last;
  }
  s.pending = s.pending.filter((x) => now - x.at <= 365 * day);
  if (s.credit >= 750 && !s.debt) {
    for (const x of s.pending) {
      s.balance += cr(x.value);
      s.bank = kilos(s.bank + x.kg);
      s.electric += x.power;
      s.dark += x.dark;
    }
    s.pending = [];
  }
}
