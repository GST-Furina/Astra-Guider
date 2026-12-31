import { activeU } from "./access.ts";
import { planDrive, type DrivePlan, type DriveRequest } from "./operations-drive.ts";
import { dispatch, pickupLeft, type Pickup } from "./dispatch.ts";
import { convert } from "./fx.ts";
import { drives, foldPlan, jumpsFor, realDayMs } from "./flight-rules.ts";
import { berths, berthToken, expired, initialBays, maxBays, expansionCR, rentalLimit, occupant, parkingIssue, rentCR, type Berth, type BerthReceipt } from "./hangar.ts";
import { modules, installed, batteryLimit, tankLimit, part, fitProblem, removePart, recycle, serviceCost, type Part, type Model } from "./equipment.ts";
import { makeOffer, transferred, checkSeller, valuation, type Offer } from "./market.ts";
import { yardJob, yardPlan, yardFrame, yardToken, yardIssue, wear, type Damage, type YardOrder } from "./yard.ts";
import { ports, market, portJob, planPort, portFrame, portToken, portIssue, type Stock, type Fill, type PortOrder } from "./ports.ts";
import { rescueToken, planRescue, rescueFor, rescueFrame, rescueIssue, settleRescue,
  type Rescue, type RescueReceipt, type Service } from "./rescue.ts";
import { emergency, containment, iucRefill, refillPlan, fusionPlan, emergencyPlan,
  fuelPrice, fuelReserve, gwh, kg6, ng } from "./energy.ts";
import { STARS, WORMHOLES } from "../data/catalog.ts";
import { findTarget, targetsFor } from "../data/systems.ts";
import { decisionIndex, reported, needsWork, report, validatePlans, ageForService, planWork, reserveStock, workKey,
  type StopPlan, type Work, type StopReport } from "./stop-tasks.ts";
import { flybyLegs, type FlybyLeg, arc, cruise, distance, host as system, turn, type Bend, type Course } from "./flight-course.ts";
export { cruise, distance } from "./flight-course.ts";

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
export const day = realDayMs;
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
type ChangePoint = "turn" | "stop" | "fold" | "gate";
interface RerouteRequest {
  id: number;
  at: number;
  to: string;
  receipt: RerouteReceipt;
}
export interface RerouteReceipt {
  point?: ChangePoint;
  bend?: Bend;
  requestId?: number;
  status?: "queued" | "withdrawn" | "applied";
  id: number;
  version: number;
  operator: string;
  position: string;
  flown: number;
  speed: number;
  oldRoute: string[];
  route: string[];
  oldHold: bigint;
  hold: bigint;
  fuelDelta: number;
  energyDelta: number;
}
export interface Receipt {
  propulsion?: DrivePlan;
  meeting?:number;
  dispatch?:Pickup;
  pickup?:bigint;
  reports?:StopReport[];
  turnKg?: number;
  version?: number;
  mode?: Mode;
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
  propulsion?: DrivePlan;
  meeting?:number;
  waiting?:boolean;
  dispatch?:Pickup;
  tasks?:StopPlan[];
  legs?:FlybyLeg[];
  reports?:StopReport[];
  work?:Work;
  debited?:{kg:number;gift:number;power?:number};
  servicedYears?:number;
  course?: Course;
  request?: RerouteRequest;
  version?: number;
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
  /** Fraction of planned cruise speed. Omitted for automatic thrust. */
  throttle?: number;
  /** Rate to restore after temporarily synchronizing the fleet. */
  independentSpeed?: number;
  playedMs?: number;
  nextStop?: number;
  session?: string;
  fieldGWh?: number;
  fieldKg?: number;
  energy: number;
  foldStats?:ReturnType<typeof foldPlan>;
  rewardsHeld?:Reward[];
  split: bigint;
}
export interface Vessel {
  parts?:Part[];
  asset?:string;
  offer?:Offer;
  transfers?:number;
  distanceLy?:number;
  totalYears?:number;
  serial?:string;
  damage?:Damage;
  name: string;
  dock: string;
  gift: number;
  bought: number;
  power: number;
  powerMode?:"normal"|"sleep";
  antiNg?: number;
  services?: { claimed?:boolean; rebuilt?:boolean; transferred?:boolean; order?:YardOrder; at: number; age: number; health: number; covered: boolean; fee: bigint }[];
  spares: number;
  health: number;
  age: number;
  fold: boolean;
  berth?:string;
  stored: boolean;
  insured: boolean;
  foldReady?:number;
  coverHealth?: number;
  policy?: {kind:"term"|"mission"; until?:number; job?:number};
  claimPoints?:number;
  assisted?: { id: number; official: boolean; paid: boolean };
  retire: number;
}
export interface Reward {source:string; at:number; cr:bigint; iuc:bigint}
// Reward lots use the same minor unit on both sides of the 1000:1 exchange.
function drawRewards(s:State,key:"cr"|"iuc",amount:bigint,convert=false) {
  const moved:Reward[]=[];
  for(const lot of s.rewards??[]){
    if(amount<=0n) break;
    const take=lot[key]<amount?lot[key]:amount;
    if(!take) continue;
    moved.push({...lot,cr:0n,iuc:0n,[key]:take});
    lot[key]-=take; amount-=take;
    if(convert) lot[key==="cr"?"iuc":"cr"]+=take;
  }
  return moved;
}
function grant(s:State,source:string,at:number,value:bigint) {
  if(value>0n) (s.rewards??=[]).push({source,at,cr:value,iuc:0n});
  s.balance+=value;
}
export function restricted(s:State,key:"cr"|"iuc"){
  return (s.rewards??[]).reduce((sum,x)=>sum+x[key],0n);
}
export type BaseCurrency = "USD" | "CNY";
// Fiat is simulated, account-local and measured in cents. Never round a round trip up.
export function baseQuote(amount:number,code:string,redeem=false) {
  if (!["USD","CNY"].includes(code) || !(amount>0 && amount<=1e6 && kg6(amount)===amount))
    throw Error("金额或币种无效 / Invalid amount or currency");
  const converted=convert(amount*1e5,"USD",code as BaseCurrency);
  if(!converted)throw Error("汇率缺失 / Rate unavailable");
  // Each whole micro-CR buys ten US cents exactly.
  const cents=code==="USD"?Math.round(amount*1e6)*10
    :redeem?Math.floor(converted*100):Math.ceil(converted*100);
  if(!Number.isSafeInteger(cents) || cents<=0)throw Error("金额超出范围 / Amount out of range");
  return BigInt(cents);
}
export interface State {
  baseCents?:Partial<Record<BaseCurrency,bigint>>;
  offlineDefault?:boolean;
  globalSpeed?:number;
  carriers?:Record<string,string>;
  rewards?:Reward[];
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
  lockedCards?: number[];
  cardVersions?: Record<number,string>;
  veteranYears?: number;
  planBadges?: number[];
  annualBadges?: number;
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
    membership?: boolean;
  }[];
  tier: number;
  valid: number;
  best: number;
  freeze: number;
  bank: number;
  electric: number;
  dark: number;
  anti: number;
  homeAntiNg?:number;
  boughtCR: number;
  chemical: number;
  depot?:Part[];
  bays?:number;
  leases?:Berth[];
  fleet: Vessel[];
  jobs: Trip[];
  yardOrders?: YardOrder[];
  portOrders?: PortOrder[];
  renewal?:{tier:number; years:number; cap:bigint; currency:"CR"|"IUC"};
  planPayments?: {start:number; end:number; value:bigint}[];
  custodyNg?:Record<string,number>;
  contracts?: Record<string,number>;
  retired?: {model?:string; at:number; vessel:Vessel}[];
  stocks?: Record<string,Stock>;
  rescues?: Rescue[];
  log: { at: number; action: string; cr: bigint; iuc: bigint; note: string; station?: StopReport; reroute?: RerouteReceipt; berth?:BerthReceipt; voyage?: Receipt; yard?: YardOrder; port?: PortOrder; rescue?: RescueReceipt; claim?: { name:string; loss:bigint; benefit:bigint } }[];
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
  return s.balance - (s.yardOrders ?? []).reduce((sum,o)=>sum+o.fee,0n) - (s.portOrders ?? []).reduce((sum,o)=>sum+o.price,0n) - s.jobs.reduce((x, j) => x + j.fee + (j.work?.fee??0n), 0n) - (s.rescues ?? []).reduce((x,r) => x+r.hold, 0n);
}
// Playback, locator and offline recovery share the same leg boundaries.
export function legEnds(j: Trip): number[] {
  if (!j.stops.length) return [j.ms];
  if(j.propulsion){
    let end=0;
    return j.propulsion.segments.map(x=>end+=x.ms);
  }
  const route = [j.from, ...j.stops, j.to];
  const weights = route.slice(1).map((x, k) => {
    if (j.legs) return j.legs[k].years;
    const d = distance(route[k], x);
    return j.mode === "fold"
      ? 5 * (jumpsFor(d,drives["F-03"].range) + d) + (j.foldStats?.wait??72) * (jumpsFor(d,drives["F-03"].range) - (k ? 0 : 1))
      : j.course?.gatePaid !== undefined && !k ? 6 / 8766
      : j.course ? arc(route[k],x,k,j.course).years : cruise(d).years;
  });
  const total = weights.reduce((a,b) => a + b, 0);
  let sum = 0;
  return weights.map((w, k) => {
    sum += w;
    return k === j.stops.length ? j.ms : j.ms * (sum / total);
  });
}
export function completedStop(j:Trip,now:number) {
  if(phase(j,now)==="stop") return decisionIndex(j)+1;
  if(!j.paused) return 0;
  return legEnds(j).slice(0,-1).findIndex((end,k)=>end===j.elapsed && !j.legs?.[k].exit)+1;
}
export function limitMs(j: Trip) {
  if (j.request) return j.request.at;
  if (!j.stops.length || !j.offline && !j.tasks) return j.ms;
  return legEnds(j)[decisionIndex(j)] ?? j.ms;
}
export const thrustSettings = [0, .5, .75, 1, 1.25, 1.5] as const;
export function canSteer(j:Trip) {
  return j.boarded && j.ship >= 0 && (j.mode==="pilot" || j.mode==="remote") && !j.waiting && !j.meeting && !j.split && !j.request;
}
function progressRate(j:Trip){
  return (j.speed??1)*(j.throttle??1);
}
export function elapsed(j: Trip, now: number) {
  if (!j.boarded) return 0;
  const delta = j.paused ? 0 : Math.max(0, now - j.start) * progressRate(j);
  return Math.min(limitMs(j), j.elapsed + delta);
}
export const playbackRates:readonly number[] = [.25,.5,1,2,5,10,50,100];
// Legacy 4/8/16× rates may still occur in saved voyages and reroutes.
const validPlaybackRate = (n:unknown):n is number =>
  typeof n==="number" && (playbackRates.includes(n) || [4,8,16].includes(n));

/** Wall-clock milliseconds to the next decision at the current rate, excluding pauses. */
export function playbackRemaining(j:Trip,now:number) {
  const left=j.boarded ? Math.max(0,limitMs(j)-elapsed(j,now)) : pickupLeft(j,now);
  return left/progressRate(j);
}

/** null means another participant must resume before an ETA can be given. */
export function meetingRemaining(jobs:readonly Trip[],meeting:number,now:number) {
  const pair=jobs.filter(j=>j.meeting===meeting);
  if(pair.length!==2 || pair[0].to!==pair[1].to)return null;
  let remaining=0;
  for(const job of pair) {
    if(job.waiting)continue;
    const time=playbackRemaining(job,now);
    if(time>0 && job.paused)return null;
    remaining=Math.max(remaining,time);
  }
  return remaining;
}
export function phase(j: Trip, now: number) {
  if (!j.boarded) return "pickup";
  const ms = elapsed(j, now);
  if (j.request && ms >= j.request.at) return "reroute";
  if (ms >= j.ms) return "arrival";
  if (ms >= limitMs(j)) return "stop";
  return j.paused ? "paused" : "running";
}
// Only actual running time overlaps the account's natural clock. Skips,
// pauses and time spent awaiting confirmation do not count as playback.
function checkpoint(j: Trip, now: number) {
  if (!j.boarded && j.dispatch) {
    j.dispatch.savedMs=j.dispatch.ms-pickupLeft(j,now);
    j.start=now;
    return;
  }
  const ms = elapsed(j, now);
  j.playedMs = j.boarded
    ? (j.playedMs ?? j.elapsed) + Math.max(0, ms - j.elapsed) / progressRate(j)
    : 0;
  j.elapsed = ms;
  j.start = now;
}
function retime(j:Trip, speed:number, now:number) {
  if(j.waiting || j.speed===speed)return;
  checkpoint(j,now);
  j.speed=speed;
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
    if (!j.offline && !j.paused && (j.boarded || j.dispatch) && j.session !== session) {
      const end = j.session && j.session === previous && Number.isFinite(last) ? Math.min(last, now) : j.start;
      if(!j.boarded && j.dispatch)j.dispatch={...j.dispatch};
      checkpoint(j, Math.max(j.start, end));
      j.paused = true;
      changed = true;
    }
    return j;
  });
  return changed ? { ...s, jobs, rev: s.rev + 1 } : s;
}

function checkSlots(s:State,mode:Mode,ship:number,waiting=false){
  const priv = ["pilot", "remote", "fold", "gate"].includes(mode),
    f = s.fleet[ship];
  if (priv && yardJob(s,ship)) throw Error("星舰正在施工 / Under repair");
  if (priv && portJob(s,ship)) throw Error("星舰正在补给 / Refuelling");
  if (priv && rescueFor(s,ship)) throw Error("星舰正在救援 / Rescue in progress");
  if (priv && (!f || s.active < 2 || f.offer || f.stored || f.retire || f.health <= 0))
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
  if (priv && !waiting && s.jobs.filter((j) => j.ship >= 0 && !j.waiting).length >= parallel[s.active])
    throw Error("已达并行上限 / Fleet busy");
  return {priv,f};
}

export function quote(
  s: State,
  mode: Mode,
  ship: number,
  to: string,
  offline: boolean,
  now: number,
  stops: string[] = [],
  course?: Course,
  plans?: StopPlan[],
  previous?: Trip,
  drive?: DriveRequest,
): Trip {
  const {priv,f}=checkSlots(s,mode,ship);
  const from = priv ? f.dock : s.loc;
  if (
    stops.length > 12 ||
    stops.some(
      (x, k) => !locations.includes(x) || (x === (k ? stops[k - 1] : from) && !course?.bends.some(b=>b.leg===k)),
    )
  )
    throw Error("途经点无效 / Check stops");
  if (
    !locations.includes(to) ||
    ((stops.length ? stops[stops.length - 1] : from) === to && !course?.bends.some(b=>b.leg===stops.length))
  )
    throw Error("请选择其他目的地 / Choose another destination");
  const route = [from, ...stops, to];
  const tasks=validatePlans(mode,stops,plans);
  const pass=tasks?.map(t=>t.actions.includes("flyby"));
  const legs=pass?.some(Boolean)?flybyLegs(route,pass,course):undefined;
  const lengths = route.slice(1).map((x, k) => distance(route[k], x));
  let foldStats:Trip["foldStats"];
  let energy = 0;
  let kg = 0,
    years = 0;
  const gateExit = mode === "gate" && course?.gatePaid !== undefined;
  const costs:{years:number;kg:number;spent?:number}[]=[];
  for (let k = mode === "gate" ? 1 : 0; k < lengths.length; k++) {
    const leg = legs?.[k] ?? (course ? arc(route[k], route[k+1], k, course) : cruise(lengths[k]));
    costs.push(leg);
    kg = kilos(kg + leg.kg);
    years += leg.years;
  }
  const propulsion=planDrive(f,mode,route,lengths,costs,drive,previous);
  if(propulsion) {
    kg=kilos(kg-propulsion.segments.reduce((n,x)=>n+x.savedKg,0));
    energy=gwh(propulsion.segments.reduce((n,x)=>n+x.power,0)-(previous?.debited?.power??0));
    if(energy<0)throw Error("航段用量无效 / Invalid leg usage");
  }
  if (mode === "fold") {
    if (!s.fold || !f.fold || lengths.some((d) => d < 0.01))
      throw Error("需要折跃资格、核心和星际目标 / Check core & destination");
    if((f.foldReady??0)>now)throw Error("核心冷却中 / Drive cooling");
    foldStats=foldPlan(f,lengths);
    ({energy,kg,years}=foldStats);
  }
  if (mode === "gate") {
    if (stops.length && !gateExit) throw Error("星门仅限直达 / Direct gate only");
    const gate = WORMHOLES.find(
      (w) =>
        (w.kind === "stable" || w.kind==="restricted") &&
        ((w.from === system(from) && w.to === system(route[1])) ||
          (w.to === system(from) && w.from === system(route[1]))),
    );
    if (!gate) throw Error("没有直达星门，请改用常规航行或折跃 / No direct gate. Try cruise or fold");
    if (gate.kind==="restricted" && !activeU(s))
      throw Error("限制级星门，请启用有效 U 级卡 / Restricted gate. Activate a valid U card");
    energy = 0.2;
    kg = kilos(kg + 100);
    years += 6 / (365.25 * 24);
  }
  const field = priv ? containment(f, years) : undefined;
  kg = kilos(kg + (field?.fieldKg ?? 0));
  if (priv && gwh(f.power - energy) < emergency)
    throw Error("保留应急电量 / Reserve protected");
  const craft=mode==="ride"||mode==="charter"?dispatch(s,mode):undefined;
  const pickup = cr((mode === "ride" ? 0.02 : mode === "charter" ? 0.08 : 0)+(craft?.surcharge??0));
  const fare = priv
    ? 0
    : (kg * 0.0034 + (mode === "rent" ? 5 : mode === "charter" ? 15 : 0)) /
      (mode === "seat" ? 560 : mode === "ride" ? 8 : 1);
  const tier =
    s.freeze || s.valid <= s.years + (Math.max(0, now - s.clock) / day) * 10
      ? 0
      : s.tier;
  if (priv && f.health < Math.max(1, Math.ceil((years-(previous?.servicedYears??0)) / 5)))
    throw Error("请先维修 / Service required");
  const fee = course?.gatePaid ??
    pickup +
    cr(
      mode === "gate"
        ? 50 * (1 - [0, 0.05, 0.1, 0.2][tier])
        : fare * (1 - [0, 0.05, 0.1, 0.15][tier]),
    );
  if (priv && kilos(kg-(previous?.debited?.kg??0)) > kilos(f.bought + f.gift))
    throw Error("燃料不足 / Insufficient fuel");
  return {
    ...(course ? {course} : {}),
    ...(tasks ? {tasks} : {}),
    ...(legs ? {legs} : {}),
    ...(propulsion ? {propulsion} : {}),
    version: 1,
    stops: [...stops],
    ...field,
    ...(foldStats?{foldStats}:{}),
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
    ...(craft ? {dispatch:craft} : {}),
    start: now,
    ms: propulsion ? propulsion.segments.reduce((total,x)=>total+x.ms,0) : Math.round(9000 + Math.min(51, years) * 1000),
    offline,
    paused: false,
    elapsed: 0,
    boarded: !pickup,
    nextStop: 0,
    playedMs: 0,
    speed: s.globalSpeed ?? 1,
    ...(s.globalSpeed!==undefined ? {independentSpeed:1} : {}),
  };
}
export interface Command {
  op: string;
  drive?:DriveRequest;
  tasks?: StopPlan[];
  service?: Service;
  helper?: number;
  supplier?:string; delay?:number;
  fill?: Fill;
  model?:Model;
  tradeId?:string;
  currency?:"CR"|"IUC";
  planAt?:number;
  planCost?:bigint;
  ticketToken?:string;
  startPaused?: boolean;
  direct?: boolean;
  requestId?: number;
  stopIndex?:number;
  ticketFee?: bigint;
  berthQuote?:string;
  waiveClaim?:boolean;
  yardQuote?: string;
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
// Trial risk factors are only used for the single-claim repair policy.
export function premium(v:Vessel) {
  const value=valuation({...v,bought:0});
  const region=v.dock==="home"?1:(ports.find(p=>p.id===v.dock)?.region??150)/100;
  const claims=v.services?.filter(x=>x.claimed||x.covered||x.rebuilt||x.order?.rebuild).length??0;
  const usage=1+Math.min(1,value.years/100+value.ly/500);
  return cr(Math.round(Math.max(50,value.estimate)*2*region*usage*(1+claims*.15))/100);
}
export function retirementChecks(s:State,i:number):[string,string,boolean][] {
  const v=s.fleet[i];
  return [
    ["本人和舰船在母港，A− 及以上","Both at HOME, A− or higher",s.loc==="home"&&v.dock==="home"&&s.active>=2],
    ["人员已下船","Disembarked",!s.jobs.some(j=>j.mode!=="remote")],
    ["取舰并撤牌","Released and unlisted",!v.stored&&!v.berth&&!v.offer],
    ["设备及备件清空","Modules and spares removed",!v.parts?.length&&!v.fold&&!v.spares],
    ["自购燃料清空","Paid fuel cleared",!v.bought],
    ["反物质已卸回托管","AM in custody",!v.antiNg],
    ["债务结清","No debt",!s.debt],
    ["维修险已结束","Cover closed",!v.insured],
    ["订单及救援已结束","Orders and rescues closed",!s.jobs.length&&!s.rescues?.length&&!s.portOrders?.length&&!s.yardOrders?.length]
  ];
}
export function ticketKey(j:Trip,combine:boolean) {
  const {start,...terms}=j;
  return JSON.stringify([terms,combine],(_,v)=>typeof v==="bigint"?String(v):v);
}
// A reroute is allowed only at a known boundary. The immutable flown prefix is
// included in the total resource quote, since inventory is settled on arrival.
export function previewReroute(s: State, id: number, to: string, now: number, stops?: string[]) {
  const job = s.jobs.find(j => j.id === id);
  if (!job || job.meeting || job.request || job.ship < 0 || job.split || now < s.clock)
    throw Error("当前订单不能改航 / Order unavailable for rerouting");
  const flown = completedStop(job, now);
  if (!flown && !(job.paused && job.elapsed === 0))
    throw Error("请在出发前暂停或到达途经点后改航 / Pause before departure or at a stop");

  if(job.work || flown && needsWork(job.tasks?.[flown-1]) && !reported(job,flown-1))
    throw Error("请先处理本站任务 / Resolve station tasks first");
  const remaining = stops ?? job.stops.slice(flown);
  const oldRoute = [job.from, ...job.stops, job.to];
  const route = [job.from, ...job.stops.slice(0, flown), ...remaining, to];
  if (oldRoute.length === route.length && oldRoute.every((p, k) => p === route[k]))
    throw Error("航线没有变化 / Route unchanged");
  return reprice(s,job,route,flown,now);
}
// Freeze the quote at the paused frame. Until the maneuver is committed,
// the original trip remains authoritative, including its holds and manifest.
export function previewQueue(s: State, id: number, to: string, now: number, direct=false) {
  const j=s.jobs.find(job=>job.id===id);
  if (!j || j.meeting || j.ship<0 || j.split || j.request || now<s.clock || !j.elapsed ||
      phase(j,now)!=="paused" || completedStop(j,now))
    throw Error("请先在航行中暂停 / Pause in flight to plan a change");
  if (!locations.includes(to)) throw Error("终点无效 / Invalid destination");
  const ends=legEnds(j);
  let leg=ends.findIndex(ms=>ms>j.elapsed);
  if (j.legs) {
    while (j.legs[leg]?.exit) leg++;
    if(leg>=j.stops.length)throw Error("本段飞越后直达终点，无法中途改航 / No stop before arrival on this flyby route");
  }
  const oldRoute=[j.from,...j.stops,j.to];
  const aim=oldRoute[leg+1];
  const point:ChangePoint = j.mode==="fold" ? "fold" :
    j.mode==="gate" && !leg ? "gate" :
    leg<j.stops.length && (!direct || !!j.legs) ? "stop" : "turn";
  const flown=point==="turn" ? leg : leg+1;
  const kept=oldRoute.slice(0,flown+1);
  const route=[...kept,...(direct?[]:j.stops.slice(flown)),to];
  if (route.join("|")===oldRoute.join("|") || to===aim && leg===j.stops.length)
    throw Error("航线没有变化 / Route unchanged");
  const end=ends[leg], start=leg ? ends[leg-1] : 0;
  // Simulated safety lead, in route time rather than wall time. Never
  // extrapolate past a stop or create a fictional landing during a fold.
  const at=point==="turn" ? j.elapsed+Math.min(900,(end-j.elapsed)*.3) : end;
  const bend=point==="turn"
    ? turn(arc(oldRoute[leg],aim,leg,j.course),leg,aim,to,(at-start)/(end-start))
    : undefined;
  const extra={point,bend,requestId:s.rev+1,status:"queued" as const};
  const plan=reprice(s,j,route,flown,now,extra);
  const token=JSON.stringify([plan.token,j.elapsed,at,direct]);
  return {...plan,token,at};
}

function reprice(s:State,job:Trip,route:string[],flown:number,now:number,
  change?:Pick<RerouteReceipt,"point"|"bend"|"requestId"|"status">) {
  const id=job.id, to=route[route.length-1];
  const oldRoute=[job.from,...job.stops,job.to];
  const free = { ...s, jobs: s.jobs.filter(j => j.id !== id) };
  const bend=change?.bend;
  const course=change?.point==="gate" ? {bends:[],gatePaid:job.fee} :
    bend ? {...job.course,bends:[...job.course?.bends??[],bend]} : job.course;
  const stops=route.slice(1,-1);
  const tasks=job.tasks && stops.map((id,k)=>id===job.stops[k]?job.tasks![k]:{actions:[]});
  const next=quote(free,job.mode,job.ship,to,job.offline,now,stops,course,tasks,job);
  if(job.debited)next.debited={...job.debited};
  if(job.servicedYears)next.servicedYears=job.servicedYears;
  if(job.reports)next.reports=structuredClone(job.reports);
  if(change?.status==="applied") recordPasses(next,flown,now);
  if (next.from !== job.from) throw Error("出发地已变更 / Origin changed");
  if (next.fee > available(free)) throw Error("可用 CR 不足 / Insufficient CR");
  const current = { ...job };
  checkpoint(current, now);
  next.id = id;
  next.version = (job.version ?? 1) + 1;
  next.playedMs = current.playedMs;
  next.speed = job.speed ?? 1;
  if(job.throttle!==undefined)next.throttle=job.throttle;
  if(job.independentSpeed!==undefined)next.independentSpeed=job.independentSpeed;
  next.nextStop = flown;
  if(change && !bend && flown && next.tasks?.[flown-1].actions.length && !reported(next,flown-1))next.nextStop=flown-1;
  const ends=legEnds(next);
  next.elapsed = flown ? ends[flown-1] : 0;
  if (bend) {
    const seg=arc(route[flown],route[flown+1],flown,course);
    next.elapsed+=(ends[flown]-next.elapsed)*seg.spent/seg.years;
  }
  next.paused = true;
  const receipt: RerouteReceipt = {
    ...change,id, version: next.version, operator: s.owner, position: oldRoute[flown],
    flown, speed: next.speed, oldRoute, route, oldHold: job.fee, hold: next.fee,
    fuelDelta: kilos(next.kg - job.kg), energyDelta: gwh(next.energy - job.energy)
  };
  const token = JSON.stringify([s.owner, s.rev, s.fleet[job.ship].asset, oldRoute,
    String(job.fee), job.kg, job.energy, ticketKey(next, false)]);
  return { next, receipt, token };
}
export function planPrice(s:State,t:number,n:number,year=s.years) {
  const full=subscription(t,n), active=s.tier>0&&s.valid>year;
  if(s.freeze || active && t<s.tier) throw Error("解冻或到期后再降级 / Unfreeze or wait for expiry before downgrading");
  const upgrade=active&&t>s.tier;
  if(upgrade && !s.planPayments?.length)throw Error("旧订阅缺少付款凭据，请到期后换档 / Missing payment history; switch after expiry");
  const credit=upgrade?(s.planPayments??[]).reduce((sum,x)=>{
    const left=Math.max(0,x.end-Math.max(year,x.start));
    return sum+x.value*BigInt(Math.floor(left*1e6))/BigInt(Math.max(1,Math.round((x.end-x.start)*1e6)));
  },0n):0n;
  if(credit>full) throw Error("请选择更长期限以保留剩余价值 / Choose a longer term to retain credit");
  return {upgrade,credit,full,price:full-credit};
}
function rememberTerm(s:State,years:number) {
  const badges=s.planBadges??=[];
  if ([1000,3650,5000,10000].includes(years) && !badges.includes(years)) badges.push(years);
}
export function creditBand(score:number) {
  return [200,400,600,750,850,950,Infinity].findIndex(bound=>score<bound);
}
function closePolicy(v:Vessel) {
  v.claimPoints=Math.max(0,(v.coverHealth??100)-v.health);
  v.insured=!!v.claimPoints;
  delete v.policy;
  if(!v.insured) delete v.coverHealth;
}
function expirePolicies(s:State){
  s.fleet.forEach((v,i)=>{
    if(v.policy?.kind==="term" && v.policy.until!<=s.years &&
       !s.jobs.some(j=>j.ship===i) && !yardJob(s,i) && !rescueFor(s,i)) closePolicy(v);
  });
}
export function canUndo(s:State,i:number,now:number){
  const deadline=s.fleet[i]?.retire;
  return !!deadline && (now<deadline || retirementChecks(s,i).some(x=>!x[2]));
}
function recordPasses(j:Trip,until:number,now:number) {
  if (!j.legs) return;
  for(let k=0;k<until;k++) if(j.legs[k].exit)report(j,k,now);
}
export function previewWork(s:State,id:number,now:number) {
  const j=s.jobs.find(x=>x.id===id);
  if (!j || j.request || phase(j,now)!=="stop" || now<s.clock)
    throw Error("尚未抵达任务站 / Not at a task stop");
  const work=planWork(s,j,decisionIndex(j),now);
  return {work,token:workKey(s,j,work)};
}

/** The stationary participant holds a slot but has no flight, fuel or receipt. */
export function previewMeeting(s:State,ship:number,to:string,offline:boolean,now:number){
  const vessel=s.fleet[ship];
  if(!vessel || !locations.includes(to) || s.loc===vessel.dock)
    throw Error("请选择异地的星舰与会合点 / Select a distant ship and a meeting point");
  const meeting=s.rev+1;
  const reserve=(mode:"seat"|"remote",id:number):Trip=>{
    const person=mode==="seat", from=person?s.loc:vessel.dock;
    if(from!==to)return {...quote(s,mode,ship,to,offline,now),id,meeting};
    checkSlots(s,mode,ship,true);
    return {waiting:true,meeting,id,mode,ship:person?-1:ship,from,to,stops:[],
      kg:0,energy:0,years:0,fee:0n,split:0n,pickup:0n,boarded:true,paused:true,
      offline,ms:1,elapsed:1,playedMs:0,start:now};
  };
  const person=reserve("seat",meeting), craft=reserve("remote",meeting+1);
  const token=JSON.stringify([s.owner,vessel.asset, ticketKey(person,false),ticketKey(craft,false)]);
  return {person,craft,token};
}

function resolveMeeting(prev:State,c:Command,now:number,meeting:number){
  const group=prev.jobs.filter(j=>j.meeting===meeting);
  const moving=group.filter(j=>!j.waiting);
  if(group.length!==2 || !moving.length || group[0].to!==group[1].to ||
      group[0].ship>=0 || group[1].ship<0 ||
      group[0].from!==prev.loc || group[1].from!==prev.fleet[group[1].ship]?.dock)
    throw Error("会合计划已变 / Meeting changed");
  if(c.op==="finish" && moving.some(j=>phase(j,now)!=="arrival"))
    throw Error("等待另一方抵达 / Awaiting other participant");
  if(c.op==="cancel" && moving.some(j=>elapsed(j,now)>0))
    throw Error("已出发，请完成会合 / Meeting underway");
  // Only the outer IndexedDB transaction publishes a result. A failure in
  // either settlement leaves both tickets, wallet and positions untouched.
  let state=prev;
  if(c.op!=="skip")state={...prev,jobs:prev.jobs.filter(j=>j.meeting!==meeting || !j.waiting)};
  for(const j of moving){
    if(c.op==="skip" && phase(j,now)==="arrival")continue;
    state=applyCommand(state,{op:c.op,n:j.id},now);
  }
  if(state===prev)throw Error("双方已到达 / Both have arrived");
  return state;
}

export function execute(prev: State, c: Command, now: number): State {
  if(["finish","skip","cancel","skipLeg","pause","resume","speed"].includes(c.op)){
    const j=prev.jobs.find(j=>j.id===c.n);
    if(j?.meeting){
      if(j.waiting || c.op==="skipLeg")throw Error("等待会合 / Waiting for meeting");
      if(["finish","skip","cancel"].includes(c.op))return resolveMeeting(prev,c,now,j.meeting);
    }
  }
  return applyCommand(prev,c,now);
}

function applyCommand(prev: State, c: Command, now: number): State {
  const s = structuredClone(prev),
    { op, i = 0, n = 0, to = "" } = c,
    f = s.fleet[i],
    dt = Math.max(0, now - s.clock);
  const need = (ok: unknown, m = "条件未满足 / Unavailable") => {
    if (!ok) throw Error(m);
  };
  need(now >= s.clock, "系统时钟回拨 / Check clock");
  let rewardPaid=0n;
  // Fund resellable units only from unrestricted value. Round restricted mass up to 1 mg.
  const addFuel=(v:Vessel,kg:number,cost:bigint)=>{
    const units=BigInt(Math.round(kg*1e6));
    const restrictedUnits=cost<=0n||rewardPaid>=cost?units:(units*rewardPaid+cost-1n)/cost;
    v.gift=kilos(v.gift+Number(restrictedUnits)/1e6);
    v.bought=kilos(v.bought+Number(units-restrictedUnits)/1e6);
  };
  const pay = (x: bigint) => {
    need(x >= 0n && x <= available(s), "可用 CR 不足 / Insufficient CR");
    rewardPaid=drawRewards(s,"cr",x,op==="exchange").reduce((n,l)=>n+l.cr,0n);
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
      f && !yardJob(s,i) && !portJob(s,i) && !rescueFor(s,i) && !s.jobs.some((j) => j.ship === i) && !f.offer && !f.stored && !f.retire,
      "星舰忙碌或已封存 / Vessel unavailable",
    );
  const amount = () =>
    need(
      Number.isSafeInteger(n) && n > 0 && n <= 1000000,
      "数值无效 / Invalid quantity",
    );
  let berth:BerthReceipt|undefined;
  let note = c.name || "";
  let yard: YardOrder | undefined;
  let port: PortOrder | undefined;
  let rescue: RescueReceipt | undefined;
  let claim: State["log"][number]["claim"];
  let station:StopReport|undefined;
  let voyage: State["log"][number]["voyage"];
  let reroute: RerouteReceipt | undefined;
  function acceptService(v:Vessel,yard:YardOrder) {
      const {fee,loss,benefit}=yard;
      pay(fee);
      (v.services ??= []).push({at:now,age:v.age,health:v.health,covered:benefit>0n,fee,order:yard});
      if (benefit) {
        claim={name:v.name,loss,benefit};
        delete v.claimPoints;
        delete v.policy;
        v.insured=false;
        delete v.coverHealth;
      } else if (v.insured && yard.reviewReason) {
        delete v.claimPoints;delete v.policy;delete v.coverHealth;v.insured=false;
      } else if (v.insured) v.coverHealth=100;
      v.health=100;
      delete v.damage;
      v.age=0;
  }
  const homeNg=s.homeAntiNg??ng(s.anti);
  need(Number.isSafeInteger(homeNg)&&homeNg>=0,"托管数量异常 / Invalid custody");
  s.anti=homeNg/1e6;
  benefits(s, now);
  s.years += (dt / day) * 10;
  if (s.freeze) s.valid += (dt / day) * 10;
  s.clock = now;
  if (!s.freeze && s.valid <= s.years) s.tier = 0;
  if (s.month !== month(now)) {
    s.month = month(now);
    s.boughtCR = s.used = s.platformUsed = 0;
  }
  expirePolicies(s);
  switch (op) {
    case "refresh":
      break;
    case "starter":
      need(!s.log.some((e) => e.action === "starter"));
      grant(s,op,now,cr(10+5*(s.veteranYears??0)));
      s.bank += 1000+500*(s.veteranYears??0);
      s.electric += 1+0.5*(s.veteranYears??0);
      s.chemical += 1000;
      break;
    case "skipWork":
    case "startWork":
    case "finishWork": {
      const j=s.jobs.find(x=>x.id===n);
      if (!j || phase(j,now)!=="stop" || j.request || !c.confirm)
        throw Error("请确认本站任务 / Confirm station tasks");
      const k=decisionIndex(j);
      need(!reported(j,k) && needsWork(j.tasks?.[k]),"任务已处理 / Task already handled");
      checkpoint(j,now);
      recordPasses(j,k,now);
      note="#"+j.id+" · "+j.stops[k];
      if(op==="skipWork") {
        need(!j.work && (c.stopIndex===undefined || c.stopIndex===k));
        station=report(j,k,now,true);
        break;
      }
      if(op==="startWork"){
        const {work,token}=previewWork(s,n,now);
        need(token===c.ticketToken,"任务报价已变，请重新确认 / Review the updated task quote");
        need(!work.yard?.reviewReason || c.waiveClaim,"待核赔，请先解决或明确自付 / Resolve review or explicitly self-pay");
        need(available(s)>=work.fee,"可用 CR 不足 / Insufficient CR");
        reserveStock(s,work);
        j.work=work;
        break;
      }
      const w=j.work;
      if(!w || w.id!==c.requestId || w.index!==k || w.dock!==j.stops[k])
        throw Error("本站工单已更新 / Station work changed");
      need(now>=w.start+w.ms,"请等待任务完成 / Wait for completion");
      delete j.work;
      const v=s.fleet[j.ship];
      if(w.port || w.home) {
        const due=kilos(w.fuelToDate-(j.debited?.kg??0));
        const gift=kilos((j.debited?.gift??0)+Math.min(v.gift,due));
        consume(v,due);
        const power=w.powerToDate??0;
        const draw=gwh(power-(j.debited?.power??0));
        need(draw>=0 && draw<=j.energy && gwh(v.power-draw)>=emergency);
        v.power=gwh(v.power-draw);
        j.energy=gwh(j.energy-draw);
        j.debited={kg:w.fuelToDate,gift,...(power ? {power} : {})};
        if(w.port) {
          port=w.port;
          pay(port.price);
          addFuel(v,port.fuel,port.fuelCost);
          v.power=gwh(v.power+port.power);
        }else if(w.home) {
          pay(w.home.price);
          v.gift=kilos(v.gift+w.home.gift);
          addFuel(v,w.home.bought,fuelPrice(w.home.bought));
          v.power=gwh(v.power+w.home.stored+w.home.grid);
        }
        need(kilos(v.bought+v.gift)<=tankLimit(v) && v.power<=batteryLimit(v));
      }
      if(w.yard) {
        yard=w.yard;
        ageForService(v,w.yearsToDate-(j.servicedYears??0));
        j.servicedYears=w.yearsToDate;
        v.serial??=yard.serial;
        need(v.health===yard.health && v.serial===yard.serial);
        acceptService(v,yard);
      }
      station=report(j,k,now,false,w);
      break;
    }
    case "queueReroute": {
      const plan=previewQueue(s,n,to,now,c.direct);
      need(c.confirm && c.ticketToken===plan.token,"方案已变，请重新预览 / Review the change again");
      const j=s.jobs.find(j=>j.id===n)!;
      reroute=plan.receipt;
      j.request={id:reroute.requestId!,at:plan.at,to,receipt:reroute};
      j.start=now;
      j.paused=false;
      note="#"+n+" → "+to;
      break;
    }
    case "withdrawReroute":
    case "applyReroute": {
      const j=s.jobs.find(j=>j.id===n);
      if(!j?.request || c.requestId!==j.request.id || !c.confirm)
        throw Error("改航请求已变更 / Request changed");
      const {receipt:r,id}=j.request;
      if(op==="withdrawReroute") {
        checkpoint(j,now);
        delete j.request;
        j.paused=true;
        reroute={...r,status:"withdrawn"};
      } else {
        need(phase(j,now)==="reroute","尚未到达改航点 / Change point not reached");
        const plan=reprice(s,j,r.route,r.flown,now,{point:r.point,bend:r.bend,requestId:id,status:"applied"});
        const update=plan.receipt;
        need(update.version===r.version && update.hold===r.hold && update.fuelDelta===r.fuelDelta &&
          update.energyDelta===r.energyDelta && update.operator===r.operator,"报价已变，请撤回重试 / Withdraw and review again");
        s.jobs[s.jobs.indexOf(j)]=plan.next;
        reroute=update;
      }
      note="#"+n+" · "+id;
      break;
    }
    case "redirect": {
      const plan = previewReroute(s, n, to, now, c.stops);
      need(c.confirm && c.ticketToken === plan.token, "改航方案已变，请重新确认 / Review the reroute again");
      recordPasses(plan.next,plan.receipt.flown,now);
      if (plan.receipt.flown) station=report(plan.next,plan.receipt.flown-1,now);
      s.jobs[s.jobs.findIndex(j => j.id === n)] = plan.next;
      reroute = plan.receipt;
      note = "#" + n + " v" + reroute.version + " · " + reroute.oldRoute[reroute.oldRoute.length-1] + " → " + to;
      break;
    }
    case "pauseAll":
      for (const j of s.jobs)
        if (!j.paused && !j.offline) {
          checkpoint(j, now);
          j.paused = true;
        }
      break;
    case "speedAll":
    case "speedIndependent": {
      const rate=op==="speedAll"?c.speed:undefined;
      if(op==="speedAll")need(validPlaybackRate(rate),"无效倍速 / Invalid rate");
      for (const job of s.jobs) {
        if(job.waiting)continue;
        if(rate===undefined) {
          retime(job,job.independentSpeed??job.speed??1,now);
          delete job.independentSpeed;
        } else {
          job.independentSpeed??=job.speed??1;
          retime(job,rate,now);
        }
      }
      if(rate===undefined)delete s.globalSpeed;
      else s.globalSpeed=rate;
      note=rate===undefined?"Independent":rate+"×";
      break;
    }
    case "throttle": {
      const j=s.jobs.find(job=>job.id===n);
      if(!j || !canSteer(j) || !["running","paused"].includes(phase(j,now)))
        throw Error("当前航程无法手动控速 / Manual thrust unavailable");
      if(!thrustSettings.some(v=>v===c.speed))throw Error("无效航速 / Invalid thrust");
      checkpoint(j,now);
      if(c.speed)j.throttle=c.speed;
      else delete j.throttle;
      note="#"+j.id+" · "+(c.speed?c.speed*100+"%":"Auto");
      break;
    }
    case "speed": {
      const j=s.jobs.find(job=>job.id===n);
      if(!j || j.waiting)throw Error("订单已处理 / Already processed");
      if(!validPlaybackRate(c.speed))throw Error("无效倍速 / Invalid rate");
      need(s.globalSpeed===undefined,"请先切换到独立调速 / Switch to independent playback");
      need(["running","paused","pickup"].includes(phase(j,now)));
      // Pauses remain individual. Linked travelers take the same playback
      // rate without skipping a boarding confirmation or an early arrival.
      const group=j.meeting?s.jobs.filter(job=>job.meeting===j.meeting):[j];
      if(j.meeting)need(group.length===2 && group.every(job=>job.to===j.to));
      for(const job of group)retime(job,c.speed,now);
      note=group.filter(job=>!job.waiting).map(job=>"#"+job.id).join(" + ")+" · "+c.speed+"×";
      break;
    }
    case "redeemBase": {
      const cents=baseQuote(n,to,true), code=to as BaseCurrency;
      need(c.confirm && c.planCost===cents,"请确认兑回金额 / Review redemption");
      const cost=cr(n);
      need(available(s)-restricted(s,"cr")>=cost,"可兑回余额不足，奖励与冻结额不可兑回 / Insufficient unrestricted CR");
      s.balance-=cost;
      const funds=s.baseCents??={};
      funds[code]=(funds[code]??0n)+cents;
      note=n+" CR → "+display(cents,2)+" "+code;
      break;
    }
    case "spendBase":
    case "topup": {
      amount();
      need(c.confirm && ["USD", "CNY"].includes(to));
      const cost=baseQuote(n,to),code=to as BaseCurrency;
      if(op==="spendBase") {
        const funds=s.baseCents??={};
        need(c.planCost===cost && (funds[code]??0n)>=cost,"请检查模拟余额和报价 / Check simulated balance and quote");
        funds[code]=funds[code]!-cost;
      }
      note=display(cost,2)+" "+code+" → "+n+" CR";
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
    case "refillIUC":
    case "refill":
    case "charge": {
      idle();
      need(f.dock === "home", "仅限母港 / HOME only");
      const q = refillPlan(s, f);
      const full = op !== "charge";
      need(q.stored + q.grid > 0 || (full && q.gift + q.bought > 0), "已满 / Already full");
      if(op==="refillIUC"){
        const price=iucRefill(s,f);
        need(c.confirm && s.iuc>=price,"IUC 不足 / Insufficient IUC");
        rewardPaid=drawRewards(s,"iuc",price).reduce((n,l)=>n+l.iuc,0n);
        s.iuc-=price;
      } else pay(full ? q.price : q.electricity);
      if (full) {
        s.bank = kilos(s.bank - q.gift);
        f.gift = kilos(f.gift + q.gift);
        addFuel(f,q.bought,op==="refillIUC"?BigInt(Math.round(q.bought*1e6))*3128000n:fuelPrice(q.bought));
      }
      s.electric = gwh(s.electric - q.stored);
      f.power = batteryLimit(f);
      note = f.name + (full ? " · +" + q.gift + " / +" + q.bought + " kg" : "") +
        " · +" + q.stored + " / +" + q.grid + " GWh";
      break;
    }
    case "powerMode":
      idle();
      need(to==="normal" || to==="sleep","供电模式无效 / Invalid power setting");
      f.powerMode=to==="sleep"?"sleep":"normal";
      note=f.name+" · "+f.powerMode;
      break;
    case "generate": {
      idle();
      const q = fusionPlan(f);
      need(q.q > 0, "电池已满 / Battery full");
      need(!q.overload, "负载超过发电余量，请休眠或卸货 / No charge margin, select sleep or unload cargo");
      need(f.health > 0 && f.bought + f.gift >= q.kg, "检查设备与燃料 / Check equipment & fuel");
      need(c.confirm || f.bought + f.gift - q.kg >= fuelReserve, "低于建议储备 / Low reserve");
      consume(f, q.kg);
      if(f.totalYears!==undefined) f.totalYears+=q.hours/8766;
      f.age += q.hours / 8766;
      f.power = batteryLimit(f);
      note = f.name + " · −" + q.kg + " kg · +" + q.q + " GWh · " + q.hours.toFixed(3) + " h";
      break;
    }
    case "depositAM":
    case "collectAM": {
      idle();
      const dock=f.dock;
      need(c.confirm && ports.some(p=>p.id===dock));
      const bank=s.custodyNg??={};
      const deposit=op==="depositAM";
      const mass=deposit?f.antiNg:bank[dock];
      need(Number.isSafeInteger(mass)&&mass!>0);
      if(deposit){
        bank[dock]=(bank[dock]??0)+mass!;
        need(Number.isSafeInteger(bank[dock]));
        f.antiNg=0;
      }else{
        need(f.power>=emergency&&f.health>0);
        f.antiNg=(f.antiNg??0)+mass!;
        need(Number.isSafeInteger(f.antiNg));
        delete bank[dock];
      }
      note=dock+" · "+mass+" ng";
      break;
    }
    case "custody":
      idle();
      need(c.confirm && f.dock==="home" && (f.antiNg??0)>0 && Number.isSafeInteger(ng(s.anti)+f.antiNg!));
      note=f.name+" · HOME +"+f.antiNg!+" ng";
      s.anti=(ng(s.anti)+f.antiNg!)/1e6;
      f.antiNg=0;
      break;
    case "loadAnti":
    case "unloadAnti": {
      idle();
      need(f.dock === "home", "仅限母港 / HOME only");
      const mass = ng(n);
      need(Number.isSafeInteger(mass) && mass > 0 && mass / 1e6 === n, "请输入有效的 mg 数量 / Invalid mg");
      const change = op === "loadAnti" ? mass : -mass;
      const stock = ng(s.anti) - change, onboard = (f.antiNg ?? 0) + change;
      need(Number.isSafeInteger(stock)&&Number.isSafeInteger(onboard)&&stock >= 0 && onboard >= 0, "反物质库存不足 / Insufficient antimatter");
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
    case "contract":
    case "endContract": {
      const dock=f?.dock;
      need(c.confirm && ports.some(p=>p.id===dock));
      const contracts=s.contracts??={};
      if(op==="contract"){
        need(!s.debt && !(contracts[dock]>now));
        pay(cr(1));
        contracts[dock]=now+30*day;
      } else {
        need(contracts[dock]>now);
        delete contracts[dock];
      }
      note=dock;
      break;
    }
    case "orderPort": {
      idle();
      port=planPort(s,i,c.fill ?? "both",now,c.supplier,c.delay,distance);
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
      const valid=!portIssue(s,port);
      s.portOrders=s.portOrders!.filter(o=>o.id!==n);
      if (op==="cancelPort") {
        need(!valid||stage.cancel,"已开始输送 / Delivery started");
        const stock=s.stocks?.[port.port];
        if (stock && stock.day===port.day) {
          stock.fuel=kg6(stock.fuel+port.fuel);
          stock.power=gwh(stock.power+port.power);
        }
      } else {
        need(valid,"无法交付，请撤销 / Delivery failed, cancel to release funds");
        need(c.confirm && stage.ready,"请等待补给完成并确认 / Await delivery and confirm");
        pay(port.price);
        addFuel(vessel,port.fuel,port.fuelCost);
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
        need(progress.cancellable || rescueIssue(s,r), "已出发，无法撤销 / Already dispatched");
      } else {
        need(c.confirm && progress.ready, "请等待并确认救援 / Await completion and confirm");
        rescue = settleRescue(s,r,now,pay,addFuel);
      }
      break;
    }

    case "exam": {
      need(Number.isInteger(n) && n >= 0 && n <= 8 && n > s.rank && c.confirm);
      need(n!==8 || s.rank===7,"U 级晋升需要 SSS / SSS required for U promotion");
      const prior = prizes[s.reward] || 0,
        diff = prizes[n] - prior;
      grant(s,op,now,cr(diff));
      s.bank += diff * 100;
      s.electric += diff / 100;
      const rare = [0, 0, 0, 0, 1, 10, 50, 200, 1000],
        anti = [0, 0, 0, 0, 0, 1, 10, 50, 500];
      s.dark += rare[n] - (rare[s.reward] || 0);
      s.anti=(ng(s.anti)+ng(anti[n])-ng(anti[s.reward]||0))/1e6;
      s.reward = s.rank = n;
      note = ranks[n];
      break;
    }
    case "license":
      need(s.rank >= 2 && c.confirm);
      s.fold = true;
      break;
    case "card": {
      need(Number.isInteger(n) && n >= 0 && n <= s.rank);
      const tasks=s.jobs.filter(j=>j.ship>=0 && !j.waiting).length;
      need((n>=2 || (!tasks && !s.jobs.some(j=>j.mode==="rent"))) && tasks<=parallel[n],
        "在途任务超出此卡权限，请先完成任务 / Finish incompatible trips before switching cards");
      const locked=s.lockedCards?.includes(n);
      if (locked) {
        need(c.confirm,"挂失卡需要补发 / Confirm card replacement");
        s.lockedCards=s.lockedCards!.filter(x=>x!==n);
      }
      const versions=s.cardVersions??={};
      if (locked || !versions[n]) versions[n]=crypto.randomUUID();
      if (!s.cards.includes(n)) s.cards.push(n);
      s.active = n;
      note = ranks[n]+(locked?" · 补发 / Reissued":"");
      break;
    }
    case "lock":
      need(s.active >= 0);
      (s.lockedCards??=[]).push(s.active);
      note=ranks[s.active];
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
        !s.retired?.some(x=>(x.model??"BlueSpace")==="BlueSpace" && now-x.at<30*day) &&
        !s.log.some((e) => e.action === "remove" && now - e.at < 30 * day),
        "同型号冷却中 / Cooling down",
      );
      s.fleet.push({
        asset:crypto.randomUUID(),
        serial:"BS-"+(s.rev+1),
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
    case "listShip": {
      idle();
      need(c.confirm);
      const offer=makeOffer(s,f,n);
      f.offer=offer;
      note=offer.serial+" · "+n+" CR";
      break;
    }
    case "unlistShip":
      need(c.confirm && f?.offer && f.offer.id===c.tradeId);
      note=f.serial ?? "";
      delete f.offer;
      break;
    case "name":
      idle();
      need(note.trim() && note.length <= 24);
      f.name = note.trim();
      break;
    case "expandBay":
    case "rentBay":
    case "renewBay": {
      need(c.confirm && c.berthQuote===berthToken(s,op,to,n),"请重新确认泊位报价 / Review berth quote");
      need(s.active>=2 && !s.debt,"需要 A− 且无欠款 / Requires A− and no debt");
      if (op==="expandBay") {
        const total=s.bays??initialBays;
        need(total<maxBays && !n && to==="home","私人机库已满 / Hangar limit reached");
        pay(cr(expansionCR));
        s.bays=total+1;
        berth={id:"H-"+s.bays,dock:"home"};
      } else {
        const leases=s.leases=(s.leases??[]).filter(b=>!expired(b,now)||occupant(s,b.id));
        const existing=leases.find(b=>b.id===to);
        if (op==="renewBay" && !existing) throw Error("租约已失效 / Lease no longer available");
        const dock=op==="renewBay"?existing!.dock:to;
        const price=cr(rentCR(dock,n));
        if (op==="rentBay") need(leases.filter(b=>b.dock===dock).length<rentalLimit,"该港泊位已满 / Port capacity reached");
        pay(price);
        const b=op==="renewBay"?existing!:{id:"R-"+(s.rev+1),dock,until:now};
        b.until=Math.max(now,b.until??now)+n*day;
        if (op==="rentBay") leases.push(b);
        berth={...b,days:n};
      }
      note=berth.id;
      break;
    }
    case "parkBay": {
      idle();
      const reason=parkingIssue(s,f);
      need(!reason,reason);
      const b=berths(s,now).find(x=>x.id===to);
      if (!b || expired(b,now) || occupant(s,to) || f.dock!==b.dock)
        throw Error("请选择同港有效空位 / Select an available berth at the same port");
      f.stored=true;
      f.berth=b.id;
      berth={...b,vessel:f.name};
      note=f.name+" · "+b.id;
      break;
    }
    case "releaseBay": {
      need(f?.stored && f.berth===to && !!to);
      const b=berths(s,now).find(x=>x.id===to);
      if (!b || f.dock!==b.dock) throw Error("泊位不符 / Berth mismatch");
      berth={...b,vessel:f.name};
      note=f.name+" · "+b.id;
      delete f.berth;
      f.stored=false;
      if (expired(b,now)) s.leases=s.leases?.filter(x=>x.id!==to);
      break;
    }
    case "store":
      need(
        f && !f.berth &&
          f.dock === "home" &&
          !f.antiNg &&
          !yardJob(s,i) && !portJob(s,i) && !rescueFor(s,i) &&
          !f.offer && !f.retire &&
          !s.jobs.some((j) => j.ship === i),
      );
      f.stored = !f.stored;
      note=f.name+" · HOME";
      break;
    case "buyPart":
    case "installPart":
    case "stripPart":
    case "repairPart":
    case "sellPart":
    case "listPart":
    case "withdrawPart":
    case "returnExcess":
    case "collectParts":
    case "detach":
    case "core": {
      need(s.active>=2 && s.loc==="home" && !s.jobs.some(j=>j.mode!=="remote") && c.confirm,"需 A− 并在 HOME 确认 / Confirm at HOME with A−");
      const depot=s.depot??=[];
      const k=c.model??"F-03";
      const owned=depot.find(m=>m.id===c.tradeId);
      if (op==="buyPart") {
        const m=part(k);
        pay(cr(modules[k].price));
        if(rewardPaid)m.rewardFunded=true;
        depot.push(m);
        note=k+" · "+m.id;
      } else if (["repairPart","sellPart","listPart","withdrawPart"].includes(op)) {
        const m=owned;
        if (!m) throw Error("设备已变更 / Inventory changed");
        note=m.model+" · "+m.id;
        if (op==="withdrawPart") {
          need(m.listing && m.listing.id===to);
          delete m.listing;
          break;
        }
        need(!m.listing,"请先撤牌 / Withdraw listing first");
        if (op==="repairPart") {
          need(m.health<100);
          pay(cr(serviceCost(m)));
          if(rewardPaid)m.rewardFunded=true;
          m.health=100;
        } else if (op==="sellPart") {
          need(!s.debt);
          if(m.rewardFunded) grant(s,"recycle",now,cr(recycle(m)));
          else s.balance+=cr(recycle(m));
          depot.splice(depot.indexOf(m),1);
        } else {
          need(!m.rewardFunded,"奖励资助设备不可挂牌 / Reward-funded equipment cannot be listed");
          need(s.owner!=="guest" && !s.debt && Number.isSafeInteger(n) && n>=1 && n<=modules[m.model].price,
            "请输入 1 CR 至新品价的整数 / Use whole CR up to retail price");
          m.listing={id:crypto.randomUUID(),part:m.id,model:m.model,health:m.health,ask:n};
          note+=" · "+n+" CR";
        }
      } else {
        idle();
        need(f.dock==="home","改装仅限母港 / Refit at HOME");
        if (op==="returnExcess") {
          const fuel=Math.min(f.gift,Math.max(0,kg6(f.gift+f.bought-1000000)));
          const power=Math.max(0,gwh(f.power-12));
          need(fuel>0 || power>0,"请先转移或出售超额实购燃料 / Transfer or sell excess purchased fuel");
          f.gift=kg6(f.gift-fuel);
          s.bank=kg6(s.bank+fuel);
          f.power=gwh(f.power-power);
          s.electric=gwh(s.electric+power);
          note=f.name+" · "+fuel+" kg · "+power+" GWh";
        } else if (op==="collectParts") {
          need(f.spares>0);
          note="F-03 × "+f.spares;
          while (f.spares>0) {depot.push(part("F-03","legacy"));f.spares--;}
        } else if (op==="detach" || op==="stripPart") {
          const m=removePart(f,op==="detach"?"F-03":k);
          depot.push(m);
          note=m.model+" · "+m.id;
        } else {
          let m=owned;
          if (op==="core") {
            m=depot.find(x=>x.model==="F-03"&&!x.listing);
            if (!m && f.spares) {f.spares--;m=part("F-03","legacy");}
            if (!m) {pay(cr(20));m=part("F-03");if(rewardPaid)m.rewardFunded=true;}
          }
          if (!m || m.listing) throw Error("设备不可用 / Module unavailable");
          const reason=fitProblem(s,f,m.model);
          if (reason) throw Error(reason);
          need(m.health>=50,"请先维修设备 / Repair module first");
          if (depot.includes(m)) depot.splice(depot.indexOf(m),1);
          (f.parts??=[]).push(m);
          if (m.model==="F-03") f.fold=true;
          note=m.model+" · "+m.id;
        }
      }
      break;
    }
    case "termCover":
    case "missionCover":
    case "cover":
      idle();
      need(!f.insured);
      if(op!=="cover") need(c.confirm);
      pay(op==="termCover"?premium(f)*2n:op==="missionCover"?premium(f)/2n:premium(f));
      if(op==="termCover") f.policy={kind:"term",until:s.years+100};
      if(op==="missionCover") f.policy={kind:"mission"};
      delete f.claimPoints;
      note=f.name;
      f.insured = true;
      f.coverHealth = f.health;
      break;
    case "endCover":
      idle();
      need(c.confirm && f.insured);
      f.insured=false;
      delete f.policy;
      delete f.claimPoints;
      delete f.coverHealth;
      note=f.name;
      break;
    case "repair": {
      idle();
      yard=yardPlan(s,i,now);
      need(!yard.reviewReason||c.waiveClaim,"待核赔，请先解决或明确自付 / Resolve review or explicitly self-pay");
      need(c.confirm && c.yardQuote===yardToken(yard),"请确认最新维修报价 / Review the service quote");
      need(available(s)>=yard.fee,"可用 CR 不足 / Insufficient CR");
      f.serial=yard.serial;
      (s.yardOrders ??= []).push(yard);
      note="#"+yard.id+" · "+yard.name;
      break;
    }
    case "cancelYard":
    case "finishYard": {
      yard=s.yardOrders?.find(o=>o.id===n);
      if (!yard) throw Error("工单已处理 / Already processed");
      const v=s.fleet[yard.ship], phase=yardFrame(yard,now).phase;
      const failed=yardIssue(s,yard);
      s.yardOrders=s.yardOrders!.filter(o=>o.id!==n);
      note="#"+yard.id+" · "+yard.name;
      if (op==="cancelYard") {
        need(failed || phase==="review","已开工 / Work started");
        break;
      }
      need(!failed,"维修对象变化，请撤销工单 / Service target changed, cancel to release funds");
      need(c.confirm && phase==="ready","请等待完工并验收 / Await completion and confirm");
      acceptService(v,yard);
      break;
    }
    case "retire":
      idle();
      for(const [zh,en,ok] of retirementChecks(s,i)) need(ok,zh+" / "+en);
      f.retire = now + day;
      break;
    case "undo":
      need(canUndo(s,i,now));
      f.retire = 0;
      break;
    case "remove":
      need(f?.retire && now >= f.retire && !s.jobs.length && !s.rescues?.length && !s.portOrders?.length && !s.yardOrders?.length);
      for(const [zh,en,ok] of retirementChecks(s,i)) need(ok,zh+" / "+en);
      (s.retired??=[]).push({at:now,model:"BlueSpace",vessel:f});
      note = f.name+" · "+f.gift+" kg · "+f.power+" GWh";
      s.fleet.splice(i, 1);
      break;
    case "sellAll":
      idle();
      need(c.confirm && !s.debt && f.dock==="home" && f.bought>0);
      need(kg6(f.bought)===f.bought && Number.isSafeInteger(Math.round(f.bought*1e6)), "燃料精度异常 / Invalid fuel precision");
      s.balance+=BigInt(Math.round(f.bought*1e6))*2800000n;
      note=f.name+" · "+f.bought+" kg";
      f.bought=0;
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
        need(kilos(f.bought + f.gift + n) <= tankLimit(f), "超出容量 / Capacity exceeded");
        if (op === "load") {
          need(s.bank >= n);
          s.bank -= n;
          f.gift = kilos(f.gift + n);
        } else {
          pay(fuelPrice(n));
          addFuel(f,n,fuelPrice(n));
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
          !dest.offer && !dest.stored &&
          !dest.retire &&
          !yardJob(s,Number(to)) && !portJob(s,Number(to)) && !rescueFor(s,Number(to)) &&
          !s.jobs.some((j) => j.ship === Number(to)) &&
          f.bought >= n &&
          kilos(dest.bought + dest.gift + n) <= tankLimit(dest),
      );
      f.bought = kilos(f.bought - n);
      dest.bought = kilos(dest.bought + n);
      note = n + " kg";
      break;
    }
    case "exchange":
      need(n>0 && n<=1000000 && kg6(n)===n,"最多六位小数 / Up to six decimals");
      need(c.confirm);
      pay(cr(n));
      s.iuc += cr(n);
      break;
    case "reverse":
      need(n>0 && n<=1000000 && kg6(n)===n,"最多六位小数 / Up to six decimals");
      need(c.confirm && s.iuc >= cr(n));
      drawRewards(s,"iuc",cr(n),true);
      s.iuc -= cr(n);
      s.balance += cr(n);
      break;
    case "authorizeRenewal": {
      const tier=Number(to),cap=subscription(tier,n);
      need(s.tier && !s.freeze && tier<=s.tier && c.confirm && c.planCost===cap &&
        (c.currency==="CR"||c.currency==="IUC"),"检查当前订阅和授权限额 / Check active plan and limit");
      s.renewal={tier,years:n,cap,currency:c.currency!};
      note=plans[tier]+" · "+n+" y · "+(c.currency==="CR"?display(cap):display(cap,18))+" "+c.currency;
      break;
    }
    case "cancelRenewal":
      need(s.renewal && c.confirm);
      delete s.renewal;
      break;
    case "renewOnce": {
      const auth=s.renewal;
      if(!auth || s.freeze || s.valid>s.years)throw Error("未到续订时间 / Renewal not due");
      delete s.renewal;
      const cost=subscription(auth.tier,auth.years);
      const funds=auth.currency==="CR"?available(s):s.iuc;
      if(s.debt||funds<cost||auth.cap<cost){
        note="未扣款 · 余额、欠款或限额 / No charge · funds, debt or limit";
        break;
      }
      if(auth.currency==="CR") pay(cost);
      else {drawRewards(s,"iuc",cost);s.iuc-=cost}
      // Start one paid term on processing. Never bill for a gap while the app was closed.
      s.tier=auth.tier;
      s.valid=s.years+auth.years;
      s.planPayments=[{start:s.years,end:s.valid,value:cost}];
      rememberTerm(s,auth.years);
      note=plans[auth.tier]+" · "+auth.years+" y";
      break;
    }
    case "subscribe": {
      need(!s.renewal,"请先关闭预约续订 / Cancel scheduled renewal first");
      need(!s.debt,"请先清偿欠款 / Clear debt first");
      const t = Number(to);
      const quotedAt=c.planAt??now;
      need(quotedAt>=prev.clock && quotedAt<=now && now-quotedAt<=60000,"报价过期，请刷新 / Quote expired");
      const bill=planPrice(s,t,n,prev.years+(quotedAt-prev.clock)*10/day);
      need(c.planCost===undefined || c.planCost===bill.price,"订阅金额已变 / Price changed");
      need(c.currency===undefined || c.currency==="CR" || c.currency==="IUC");
      if (c.currency==="IUC") {
        need(c.confirm && s.iuc>=bill.price,"IUC 不足 / Insufficient IUC");
        drawRewards(s,"iuc",bill.price);
        s.iuc-=bill.price;
      } else pay(bill.price);
      rememberTerm(s,n);
      const start=bill.upgrade?s.years:Math.max(s.years,s.valid);
      s.planPayments=bill.upgrade?[]:(s.planPayments??[]).filter(x=>x.end>s.years);
      s.planPayments.push({start,end:start+n,value:bill.full});
      s.tier=t;
      s.valid=start+n;
      if (t > s.best) {
        let prev = s.best;
        s.best = t;
        grant(s,op,now,cr([0, 0.5, 1, 2][t] - [0, 0.5, 1, 2][prev]));
        s.bank += [0, 100, 300, 600][t] - [0, 100, 300, 600][prev];
        s.electric += [0, 0.1, 0.5, 1][t] - [0, 0.1, 0.5, 1][prev];
      }
      note = plans[t] + " · " + n+" y · "+display(bill.price,c.currency==="IUC"?18:15)+" "+(c.currency??"CR");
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

    case "meet": {
      const {person,craft,token}=previewMeeting(s,i,to,c.offline??s.offlineDefault??false,now);
      need(c.confirm && c.ticketToken===token,"会合报价已变 / Review meeting terms");
      need(available(s)>=person.fee,"可用 CR 不足 / Insufficient CR");
      if(!craft.waiting && f.policy?.kind==="mission")f.policy.job=craft.id;
      s.jobs.push(person,craft);
      s.rev++; // two successive ticket numbers
      note="#"+person.id+" + #"+craft.id+" · "+f.name+" → "+to;
      break;
    }
    case "offlineDefault":
      need(typeof c.offline==="boolean");
      s.offlineDefault=c.offline;
      note=c.offline?"ON":"OFF";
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
      const j = quote(s, c.mode!, i, to, c.offline??s.offlineDefault??false, now, c.stops,undefined,c.tasks,undefined,c.drive);
      if(c.drive)need(c.confirm && !!c.ticketToken,"请确认推进方案 / Review the drive plan");
      need(c.ticketFee === undefined || c.ticketFee === j.fee, "报价已变，请重新确认 / Fare changed; review again");
      if (j.ship >= 0)
        need(
          c.confirm || f.bought + f.gift - j.kg >= 100000,
          "低于建议储备 / Low reserve",
        );
      need(!c.ticketToken || c.ticketToken===ticketKey(j,!!c.combine),"报价已变，请重新确认 / Fare changed; review again");
      need(available(s)>=0n,"冻结超过余额 / Holds exceed balance");
      if (c.combine && j.fee > available(s)) {
        j.split = j.fee - available(s);
        need(s.iuc >= j.split);
        j.rewardsHeld=drawRewards(s,"iuc",j.split);
        s.iuc -= j.split;
        j.fee -= j.split;
      }
      need(j.fee <= available(s), "可用 CR 不足 / Insufficient CR");
      if (c.startPaused) {
        need(j.ship >= 0 && !j.split, "待命仅支持未组合支付的私舰 / Standby requires a private ship without split payment");
        j.paused = true;
      }
      if(j.ship>=0 && f.policy?.kind==="mission") f.policy.job=j.id;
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
    case "pause":
    case "resume":
    case "finish":
    case "cancel":
    case "resumePickup":
    case "skipPickup":
    case "board": {
      const j = s.jobs.find((x) => x.id === n);
      if (!j) throw Error("订单已处理 / Already processed");
      note = "#" + j.id + " " + j.from + " → " + j.to;
      if(op==="resumePickup"||op==="skipPickup"){
        if(j.boarded || !j.dispatch || !pickupLeft(j,now))throw Error("接驾状态已变 / Pickup changed");
        if(op==="resumePickup")need(j.paused);
        else {j.dispatch.skipped=true;j.dispatch.savedMs=j.dispatch.ms}
        j.paused=false;
        j.start=now;
        break;
      }
      // Capture progress before checkpoint starts a new playback interval.
      const pickupRemaining=pickupLeft(j,now);
      if(op==="board")need(!j.boarded && pickupRemaining===0,"接驾尚未抵达 / Pickup has not arrived");
      checkpoint(j, now);
      const state = phase(j, now);
      if (op === "board") {
        if(j.dispatch)j.dispatch.metAt=now;
        j.boarded = true;
        j.paused = false;
        break;
      }
      if (op === "continueLeg") {
        need(state === "stop");
        const k=decisionIndex(j);
        need(!j.work && (!needsWork(j.tasks?.[k]) || reported(j,k)),"请先处理本站任务 / Resolve station tasks first");
        recordPasses(j,k,now);
        station=report(j,k,now);
        j.nextStop = k + 1;
        j.paused = false;
        break;
      }
      if (j.request) need(op!=="finish" && op!=="cancel","请先处理改航 / Resolve pending change first");
      if (op === "finish") need(state === "arrival", "尚未抵达 / Not yet arrived");
      if (op !== "finish" && op !== "cancel") {
        need(state === "running" || state === "paused");
        if (op === "skip" || op === "skipLeg") {
          const next = legEnds(j).find((ms,k) => ms > j.elapsed && !j.legs?.[k].exit) ?? j.ms;
          j.elapsed = op === "skipLeg" ? Math.min(next,limitMs(j)) : limitMs(j);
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
      // Dispatch fee is fixed. Only the delivered fraction of an out-of-area
      // approach is chargeable. All refunds stay in the original payment mix.
      const unused = j.dispatch?.ms && pickupRemaining
        ? cr(j.dispatch.surcharge) * BigInt(Math.floor(pickupRemaining)) / BigInt(j.dispatch.ms) : 0n;
      const pickupPaid = j.pickup-unused;
      need(pickupPaid>=0n && pickupPaid<=total);
      const due = done
        ? total
        : pickupPaid +
          ((total - j.pickup) * BigInt(Math.floor(ratio * 1e6))) / 1000000n;
      const useIUC = total ? (due * j.split) / total : 0n;
      if(done) recordPasses(j,j.stops.length,now);
      if(j.dispatch && (done || j.boarded || !pickupRemaining))
        (s.carriers??={})[j.dispatch.id]=done?j.to:j.from;
      voyage = {
        ...(j.meeting?{meeting:j.meeting}:{}),
        ...(j.dispatch?{dispatch:j.dispatch,pickup:pickupPaid}:{}),
        ...(j.reports ? {reports:j.reports} : {}),
        ...(j.legs ? {turnKg:kilos(j.legs.reduce((sum,l)=>sum+l.turnKg,0))} : {}),
        ...(j.version ? { version: j.version } : {}),
        ...(j.course?.bends.length ? {turnKg:kilos(j.course.bends.reduce((sum,b)=>sum+b.turnKg,0))} : {}),
        id: j.id, mode: j.mode, route: [j.from, ...j.stops, j.to],
        playedMs: j.playedMs, years: j.years * ratio,
        paidCR: due - useIUC, paidIUC: useIUC,
        fuelKg: j.ship >= 0 ? kilos(j.kg * ratio) : 0,
        ...(done && j.propulsion ? {propulsion:j.propulsion} : {}),
        energy: j.ship >= 0 && done ? gwh(j.energy+(j.debited?.power??0)) : 0,
      };
      let paid=useIUC;
      for(const lot of j.rewardsHeld??[]){
        const spent=lot.iuc<paid?lot.iuc:paid;
        paid-=spent;
        if(lot.iuc>spent) (s.rewards??=[]).push({...lot,iuc:lot.iuc-spent});
      }
      s.iuc += j.split - useIUC;
      pay(due - useIUC);
      if (j.ship >= 0) {
        const v = s.fleet[j.ship];
        const used = kilos(j.kg * ratio);
        const dueKg=kilos(used-(j.debited?.kg??0));
        voyage.giftKg = kilos((j.debited?.gift??0)+Math.min(v.gift,dueKg));
        voyage.boughtKg = kilos(used - voyage.giftKg);
        voyage.fieldGWh = done ? j.fieldGWh ?? 0 : 0;
        voyage.fieldKg = done ? j.fieldKg ?? 0 : 0;
        consume(v, dueKg);
        const sinceService=j.years*ratio-(j.servicedYears??0);
        if (done) {
          v.totalYears=valuation(v).years+sinceService;
          const legs=[j.from,...j.stops,j.to];
          v.distanceLy=(v.distanceLy??0)+ratio*legs.slice(1).reduce((sum,d,k)=>sum+(j.course ? arc(legs[k],d,k,j.course).travel : distance(legs[k],d)),0);
          v.age += sinceService;
          need(gwh(v.power - j.energy) >= emergency, "应急电量不足 / Reserve protected");
          v.power = gwh(v.power - j.energy);
          v.dock = j.to;
          delete v.assisted;
          if(j.foldStats)v.foldReady=now+Math.ceil(j.foldStats.wait*day/87660);
          wear(v,sinceService,j.energy || v.antiNg ? "power" : "drive");
        }
        if(v.policy?.kind==="mission" && v.policy.job===j.id) {
          if(done)closePolicy(v);
          else delete v.policy.job;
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
      if (!s.log.some(e=>e.action==="repay" && now-e.at<day)) s.credit=Math.min(1000,s.credit+5);
      settleBenefits(s,now);
      break;
    default:
      throw Error("Unknown command");
  }
  expirePolicies(s);
  if(["exam","custody","loadAnti","unloadAnti"].includes(op)){
    need(Number.isSafeInteger(ng(s.anti)));
    s.homeAntiNg=ng(s.anti);
  }
  if(s.rewards){
    const excess=restricted(s,"cr")-s.balance;
    if(excess>0n) drawRewards(s,"cr",excess);
    s.rewards=s.rewards.filter(x=>x.cr||x.iuc);
  }
  if(prev.freeze && s.valid>prev.valid) for(const x of s.planPayments??[]){
    x.start+=s.valid-prev.valid;
    x.end+=s.valid-prev.valid;
  }
  if (!s.freeze && s.valid <= s.years) s.tier = 0;
  s.log.unshift({
    at: now,
    action: op,
    cr: s.balance - prev.balance,
    iuc: s.iuc - prev.iuc,
    note,
    ...(station ? {station} : {}),
    ...(voyage ? { voyage } : {}),
    ...(reroute ? { reroute } : {}),
    ...(claim ? { claim } : {}),
    ...(berth ? {berth} : {}),
    ...(yard ? {yard} : {}),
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
        at: s.clock + activeTime - left,
        membership:true,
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
  settleBenefits(s,now);
}
function settleBenefits(s:State,now:number) {
  // The 365-day limit applies only to awards put on hold for debt or poor credit.
  // An otherwise eligible pilot may reopen after several years offline.
  if (s.credit < 600 || s.debt) {
    s.pending = s.pending.filter((x) => now - x.at <= 365 * day);
  } else {
    for (const x of s.pending) {
      if(x.membership) s.annualBadges=(s.annualBadges??0)+1;
      grant(s,"annual",x.at,cr(x.value));
      s.bank = kilos(s.bank + x.kg);
      s.electric += x.power;
      s.dark += x.dark;
    }
    s.pending = [];
  }
}

// Caller holds a single IndexedDB writer transaction for both account rows.
export function transferShip(seller:State,buyer:State,id:string,ask:number,now:number) {
  const i=seller.fleet.findIndex(v=>v.offer?.id===id);
  const v=seller.fleet[i], offer=v?.offer;
  if (!offer || offer.review || offer.ask!==ask || offer.asset!==v.asset || seller.owner===buyer.owner)
    throw Error("挂牌已变化或不可交易 / Listing unavailable");
  checkSeller(seller,v);
  const parts=(v.parts??[]).map(m=>m.id);
  const held=new Set([...(buyer.depot??[]),...buyer.fleet.flatMap(x=>x.parts??[])].map(m=>m.id));
  if (offer.serial!==v.serial || offer.health!==v.health || offer.fuel!==v.bought ||
      offer.power!==v.power || offer.fold!==v.fold || new Set(parts).size!==parts.length ||
      parts.some(id=>held.has(id)) || v.parts?.some(m=>m.listing) ||
      (offer.models && offer.models.join(",")!==installed(v).join(",")))
    throw Error("挂牌库存或设备已变化，请重新挂牌 / Inventory or equipment changed. Relist the vessel");
  if (buyer.active<2 || buyer.loc!=="home" || buyer.debt || buyer.jobs.some(j=>j.mode!=="remote") ||
      buyer.fleet.length>=limits[buyer.active] || buyer.fleet.some(x=>x.asset===v.asset))
    throw Error("请核对 A−、HOME、欠款和空余舰位 / Check A−, HOME, debt and fleet capacity");
  const cost=cr(ask);
  if (available(buyer)-restricted(buyer,"cr")<cost) throw Error("可用 CR 不足 / Insufficient CR");
  const from=execute(seller,{op:"refresh"},now), to=execute(buyer,{op:"refresh"},now);
  from.fleet.splice(i,1);
  from.bank=kg6(from.bank+v.gift);
  to.fleet.push(transferred(v));
  from.balance+=cost;
  to.balance-=cost;
  const note=offer.serial+" · "+id+" · "+v.bought+" kg";
  for (const a of [from,to]) {
    const selling=a===from;
    a.log.unshift({at:now,action:selling?"shipSold":"shipBought",cr:selling?cost:-cost,iuc:0n,note});
  }
  return {from,to};
}

export function transferPart(seller:State,buyer:State,id:string,ask:number,now:number) {
  const i=seller.depot?.findIndex(m=>m.listing?.id===id)??-1;
  const m=seller.depot?.[i];
  if (m?.rewardFunded || !m?.listing || m.listing.ask!==ask || m.listing.part!==m.id || seller.owner===buyer.owner ||
      [seller,buyer].some(a=>a.active<2 || a.debt || a.owner==="guest" || a.loc!=="home" || a.jobs.some(j=>j.mode!=="remote")) ||
      buyer.depot?.some(x=>x.id===m.id) || buyer.fleet.some(v=>v.parts?.some(x=>x.id===m.id)))
    throw Error("设备挂牌或账户条件已变化 / Listing or eligibility changed");
  const fee=cr(ask);
  if (available(buyer)-restricted(buyer,"cr")<fee) throw Error("可用 CR 不足 / Insufficient CR");
  const from=execute(seller,{op:"refresh"},now),to=execute(buyer,{op:"refresh"},now);
  const [item]=from.depot!.splice(i,1);
  delete item.listing;
  item.transfers++;
  (to.depot??=[]).push(item);
  from.balance+=fee;
  to.balance-=fee;
  for (const a of [from,to]) a.log.unshift({at:now,action:a===from?"partSold":"partBought",
    cr:a===from?fee:-fee,iuc:0n,note:item.model+" · "+item.id+" · "+id});
  return {from,to};
}
