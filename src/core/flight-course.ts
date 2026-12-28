import { STARS } from "../data/catalog.ts";
import { findTarget } from "../data/systems.ts";
import { toCartesian, type Vec3 } from "./coords.ts";
import { kg6 } from "./energy.ts";
import { realDayMs } from "./flight-rules.ts";

// Operations uses a radial model within each system and catalog coordinates
// between systems. No synthetic waypoint is added to the list of destinations.
const c = 299792458, a = 0.980665, year = realDayMs * 365.25 / 1000;
const ly = c * year;
const maxDelta = 1 / Math.sqrt(0.99) - 1;
const stars = new Map(STARS.map(star => [star.id, toCartesian(star)]));
export const host = (id: string) => findTarget(id)?.starId ?? (id === "home" ? "sun" : id);
function radius(id: string): number {
  const t = findTarget(id);
  if (id === "home") return 5.203;
  return t?.orbitAu ?? (t?.parentId ? radius(t.parentId) : 0);
}
const diff = (p: Vec3, q: Vec3) => ({x:q.x-p.x, y:q.y-p.y, z:q.z-p.z});
const norm = (p: Vec3) => Math.hypot(p.x,p.y,p.z);
export function distance(from: string, to: string) {
  const f = host(from), t = host(to);
  return f === t ? Math.max(.005, Math.abs(radius(from)-radius(to))) / 63241
    : norm(diff(stars.get(f)!,stars.get(t)!));
}

// delta is gamma - 1. Proper acceleration, speed cap and fuel coefficients
// match the original symmetric cruise, now also allowing a moving start.
const speed = (delta: number) => c * Math.sqrt(delta * (2 + delta)) / (1 + delta);
const burnTime = (delta: number) => c / a * Math.sqrt(delta * (2 + delta));
const burnDistance = (delta: number) => delta * c * c / a;
function deltaAt(seconds: number) {
  const u = seconds * a / c;
  return u * u / (Math.hypot(1,u) + 1);
}
function fuel(delta: number, burn: number, coast: number) {
  const kg = (delta * 1e9 * c * c * 1e-4 / .6 + (burn * 1e8 + coast * 2e7) / .5) / 3.4e14;
  return Math.ceil(kg * 1e6) / 1e6;
}
function profile(length: number, initial: number, flyby = false) {
  // Preserve the original evaluation order: old saves persist the exact
  // floating-point endpoint of a leg when the ship is paused there.
  const meters = length * c * year;
  // Fly past the marker at cruise speed. The distance otherwise used to
  // brake becomes coast, including on a short leg entered at higher speed.
  const nominal = (meters * a / (c*c) + initial) / 2;
  const peak = Math.min(maxDelta, flyby ? Math.max(initial,nominal) : nominal);
  const up = Math.max(0,burnTime(peak) - burnTime(initial)), down = flyby ? 0 : burnTime(peak);
  const burn = flyby ? peak-initial : 2*peak-initial;
  const coast = Math.max(0,meters - burnDistance(burn)) / speed(peak);
  const seconds = up + down + coast;
  return {up,down,coast,peak,seconds,years:seconds/year,kg:fuel(burn,up+down,coast)};
}
export function cruise(length: number) {
  const {years,kg} = profile(length,0);
  return {years,kg};
}
export interface Bend {
  leg: number;
  aim: string;
  fraction: number;
  length: number;
  distance: number;
  years: number;
  kg: number;
  angle: number;
  before: number;
  after: number;
  deltaV: number;
  turnKg: number;
}
export interface Course {
  bends: Bend[];
  gatePaid?: bigint;
}
// The radial catalog assigns a minimum separation even to different bodies
// at the same orbital radius. Project the target using the three catalog
// distances, so a moon, its parent and HOME never collapse to one point.
const separation = (a: string, b: string) => a === b ? 0 : distance(a,b);
function projection(start: number, end: number, length: number, traveled: number) {
  const along = (length + (start-end)*(start+end)/length) / 2;
  const radius = Math.min(start,end);
  const near = start < end ? along : length-along;
  const across = Math.sqrt(Math.max(0,(radius-near)*(radius+near)));
  const forward = along-traveled;
  const remaining = Math.max(1e-12, Math.hypot(forward,across));
  return {remaining, cosine: forward/remaining};
}
function rangeFromTurns(from: string, target: string, bends: Bend[]) {
  let range = separation(from,target);
  for (const b of bends) {
    range = projection(range,separation(b.aim,target),b.length,b.distance).remaining;
  }
  return range;
}
export function arc(from: string, to: string, index: number, course?: Course) {
  const bends = course?.bends.filter(b => b.leg === index) ?? [];
  const last = bends[bends.length-1];
  const length = rangeFromTurns(from,to,bends);
  const initial = last ? speedDelta(last.after) : 0;
  const plan = profile(length,initial);
  const spent = bends.reduce((sum,b)=>sum+b.years,0);
  const years = spent + plan.years;
  return {
    from,length,initial,plan,spent,years,bends,
    kg:kg6(plan.kg+bends.reduce((sum,b)=>sum+b.kg,0)),
    travel:length+bends.reduce((sum,b)=>sum+b.distance,0)
  };
}
type Arc = ReturnType<typeof arc>;
export function sample(path: Arc, progress: number) {
  const {initial,plan,length,years,spent} = path;
  const {up,coast,peak,seconds} = plan;
  const t = Math.max(0,Math.min(seconds,(years*progress-spent)*year));
  const drift = Math.min(coast,Math.max(0,t-up));
  const delta = t<up ? deltaAt(t+burnTime(initial)) :
    !plan.down || t<up+coast ? peak : deltaAt(seconds-t);
  const used = t<up ? delta-initial : 2*peak-initial-delta;
  const fraction = (burnDistance(used) + drift*speed(peak)) / (length*ly);
  return {delta,t,fraction:progress>=1 ? 1 : Math.max(0,Math.min(1,fraction)),kg:fuel(used,t-drift,drift)};
}

const speedDelta = (v: number) => deltaAt(v / a / Math.sqrt(1-(v/c)**2));
function impulse(before: number, after: number, cosine: number) {
  const deltaV = Math.sqrt(Math.max(0,(before-after)**2+2*before*after*(1-cosine)));
  return {deltaV, turnKg:fuel(.5*(deltaV/c)**2, deltaV/a, 0)};
}

export interface FlybyLeg {
  kg: number;
  years: number;
  entry: number;
  exit: number;
  turnKg: number;
}

// flyby[k] describes the marker at the END of leg k. Any change of direction
// belongs to the outgoing leg, keeping the incoming leg independent of later
// edits. The final destination always requires a full stop.
export function flybyLegs(route: string[], flyby: boolean[], course?: Course): FlybyLeg[] {
  if (course?.bends.length && flyby.some(Boolean))
    throw Error("转向中的航线不可设置飞越 / Cannot combine course bends and flybys");
  let previous = 0;
  return route.slice(1).map((to,k) => {
    const from = route[k];
    if (course?.bends.length) {
      const path = arc(from,to,k,course);
      return {kg:path.kg,years:path.years,entry:0,exit:0,turnKg:0};
    }
    const length = distance(from,to);
    const pass = k < route.length-2 && !!flyby[k];
    // Reduce entry speed only if the next stop is too close for braking.
    const entry = pass ? previous : Math.min(previous,speed(Math.min(maxDelta,length*ly*a/(c*c))));
    let cosine = 1;
    if (previous) {
      const prior = route[k-1], inbound = distance(prior,from);
      const turn = projection(separation(prior,to),length,inbound,inbound);
      cosine = turn.cosine > 1-1e-12 ? 1 : turn.cosine;
    }
    const {deltaV,turnKg} = impulse(previous,entry,cosine);
    const plan = profile(length,speedDelta(entry),pass);
    const exit = pass ? speed(plan.peak) : 0;
    previous = exit;
    return {kg:kg6(plan.kg+turnKg),years:plan.years+deltaV/a/year,entry,exit,turnKg};
  });
}

export function flybyProgress(from: string,to: string,progress: number,leg: Pick<FlybyLeg,"entry"|"exit">) {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;
  const path = arc(from,to,0);
  if (leg.entry || leg.exit) {
    path.initial = speedDelta(leg.entry);
    path.plan = profile(path.length,path.initial,leg.exit>0);
    path.years = path.plan.years;
  }
  return sample(path,progress).fraction;
}

// Demo impulse model. Preserve the incoming speed up to the braking limit of
// the new leg. Charge only the change in velocity vector, not playback speed.
export function turn(path: Arc, leg: number, aim: string, target: string, progress: number): Bend {
  const {delta,t,fraction,kg} = sample(path,progress);
  const {length} = path;
  const {remaining,cosine} = projection(rangeFromTurns(path.from,target,path.bends),
    separation(aim,target),length,length*fraction);
  const before = speed(delta), after = speed(Math.min(delta,remaining*ly*a/(c*c)));
  const {deltaV,turnKg} = impulse(before,after,cosine);
  return {leg,aim,fraction,length,before,after,deltaV,turnKg,angle:Math.acos(cosine)*180/Math.PI,
    distance:path.length*fraction,years:(t+deltaV/a)/year,kg:kg6(kg+turnKg)};
}
