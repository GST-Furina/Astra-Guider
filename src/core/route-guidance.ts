import { trafficReport } from "./traffic.ts";
import { panBy, type Camera, type ViewSize, type ZoomLimits } from "./camera.ts";
import type { Star, Vec2 } from "./coords.ts";
import { edgeKey, findRoute, TRAVEL_COST, type RouteOptions } from "./router.ts";
import { PLAN_OVERLAP_LIMIT, type RoutePlan } from "./planner.ts";
import type { Flight, FlightState } from "./flight.ts";

export type FlightView = "oblique" | "heading" | "fixed";
export type Playback = "smart" | "full" | "skip";
export type Pace = "quick" | "standard" | "immersive";
export const rates = [.25,.5,1,2,4,5,10,50,100];
export const priorities = ["balanced","time","energy","cost","distance","safe","fold","gate","plain","supply","scenic"] as const;
export type Priority = typeof priorities[number];
const clamp = (n:number,lo:number,hi:number) => Math.max(lo,Math.min(hi,n));
const wrap = (a:number) => Math.atan2(Math.sin(a), Math.cos(a));

// Exhaust distinct low-cost corridors before offering a detour. Every search uses
// the original radius, permissions, waypoint order and fold cooldown constraints.
export function addCorridors(stars:Star[], from:string, to:string, options:RouteOptions, defaults:RoutePlan[]) {
  const choices = [...defaults];
  if (!choices.length || choices.length>=5 || from===to || options.waypoints?.length) return choices;
  const signatures:Set<string>[] = [];
  const penalty=new Map<string,number>();
  const observe = (p: Pick<RoutePlan,"segments">) => {
    const keys=new Set(p.segments.map(s=>edgeKey(s,s.from)));
    for (const key of keys) penalty.set(key,(penalty.get(key)??0)+Math.max(2,choices[0].totalCost*.45));
    return keys;
  };
  for (const p of choices) signatures.push(observe(p));
  for (let i=0;i<8 && choices.length<5;i++) {
    const route=findRoute(stars,from,to,options,TRAVEL_COST,penalty);
    if (!route) break;
    const keys=observe(route);
    if (route.totalCost>choices[0].totalCost*1.65+1.5 || route.segments.length>choices[0].segments.length+3) continue;
    if (new Set([from,...route.segments.map(s=>s.to)]).size!==route.segments.length+1) continue;
    if (signatures.some(old=>[...keys].filter(k=>old.has(k)).length>PLAN_OVERLAP_LIMIT*Math.max(old.size,keys.size))) continue;
    signatures.push(keys);
    choices.push({...route, kind:"alternative", via:route.segments.slice(1).map(s=>s.from), avoidedWormholes:0});
  }
  return choices;
}

// These relative planning indices never debit or reserve formal resources.
export function comparison(p:RoutePlan) {
  const stops=Math.max(0,p.segments.length-1);
  const energy=p.cruiseDistanceLy+p.foldDistanceLy*2.2+p.foldCount*2+p.wormholeCount*.8+stops*.35;
  const cost=energy+p.wormholeCount*3+stops*.5;
  const risk=stops*.4+p.foldCount*1.25+p.wormholeCount*1.7+p.totalDistanceLy*.05;
  return {energy,cost,risk};
}
export function rankCorridors(plans:RoutePlan[], priority:Priority, duration:(p:RoutePlan)=>number,
  supply:Set<string>, planets:Set<string>, at=Date.now()) {
  if (priority==="balanced") return plans;
  const score=(p:RoutePlan) => {
    switch(priority){
      case "time":return duration(p);
      case "energy":return comparison(p).energy;
      case "cost":return comparison(p).cost;
      case "distance":return p.totalDistanceLy;
      case "safe":return trafficReport(p,at)?.risk??Infinity;
      case "fold":return p.foldCount?0:1;
      case "gate":return p.wormholeCount?0:1;
      case "plain":return p.wormholeCount+p.foldCount;
      case "supply":return p.via.some(id=>supply.has(id))?0:1;
      case "scenic":return p.via.some(id=>planets.has(id))?0:1;
      default:return 0;
    }
  };
  return plans.map(p=>({p,n:score(p)})).sort((a,b)=>a.n-b.n).map(e=>e.p);
}

export interface PlaySettings { pace:Pace; effects:Playback; rate:number; wormView?:"original"|"rapid"; foldView?:"original"|"rapid"; cruiseSpeed?:number }
// Charts with a selected transit style retain the short map crossing when
// cinematics are skipped. A plain playback budget without a view can still skip entirely.
export const mapTransit=(prefs:PlaySettings)=>prefs.wormView==="rapid"||
  (prefs.wormView==="original"&&prefs.effects==="skip");
export const mapFold=(p:PlaySettings)=>p.foldView==="rapid"||p.foldView==="original"&&p.effects==="skip";
// Map playback seconds to the existing simulation phases, leaving the order
// clock, distance, handoff and location of a hidden exit untouched.
export const expressSeconds={
  "worm-approach":.84,"worm-entry":3.25,"worm-switch":.92,"worm-exit":.62,"worm-settle":.18,
  "fold-decel":.23,"fold-charge":.72,"fold-vanish":.36,"fold-appear":.47,"fold-settle":.14,
  cruise:0,
};
type Mark={sim:number,real:number};
type Budget=number[] & {marks?:Map<number,Mark[]>};
function remap(marks:Mark[],value:number,key:"sim"|"real"){
  const other=key==="sim"?"real":"sim";
  let a=marks[0];
  for(let i=1;i<marks.length;i++){
    const b=marks[i];
    if(value<=b[key])return a[other]+(b[other]-a[other])*(value-a[key])/(b[key]-a[key]);
    a=b;
  }
  return a[other];
}
export function playbackDurations(flight:Flight, prefs:PlaySettings, system = false):Budget {
  const idx=prefs.pace==="quick"?0:prefs.pace==="immersive"?2:1;
  const rate=rates.includes(prefs.rate)?prefs.rate:1;
  const cruise=flight.legs.reduce((d,l)=>d+(l.type==="cruise"?l.distanceLy:0),0);
  // Three logarithmic anchors (Proxima, 100 ly, 10,000 ly), accounting for
  // departure and braking inside the cruise budget. System travel uses AU.
  const near=[40,90,300][idx], medium=[60,120,480][idx], far=[90,180,900][idx];
  let span=cruise<=4.246?near*Math.sqrt(cruise/4.246)
    :cruise<=100?near+(medium-near)*Math.log(cruise/4.246)/Math.log(100/4.246)
    :medium+(far-medium)*Math.log(cruise/100)/Math.log(100);
  // Mixed transfers are shorter feeder legs. Unknown rift timing depends
  // exclusively on the visible prefix (the hidden destination is never read).
  if(flight.legs.some(l=>l.type!=="cruise"))span*=.45;
  if(system)span=flight.duration*[.7,1.9,4][idx];
  const marks=new Map<number,Mark[]>();
  const seconds:Budget=flight.legs.map(l=>{
    if(l.type==="cruise")return Math.max(.8,span*l.distanceLy/(cruise||1))/rate/(prefs.cruiseSpeed||1);
    if(l.type==="wormhole"?mapTransit(prefs):mapFold(prefs)){
      const points=[{sim:0,real:0}];
      let real=0;
      for(const p of l.phases){
        if(p.duration<=1e-9)continue;
        real+=expressSeconds[p.phase];
        points.push({sim:p.start+p.duration,real});
      }
      marks.set(l.index,points);
      return real;
    }
    if(prefs.effects==="skip")return 0;
    const gate=l.type==="wormhole" && l.wormholeKind!=="natural";
    const nominal=(l.type==="fold"?[3,8,15]:gate?[4,10,18]:[6,15,25])[idx];
    const minimum=l.type==="fold"?1.5:gate?2:3;
    return prefs.effects==="full"?nominal/Math.min(1,rate):Math.max(minimum,nominal/rate);
  });
  if(marks.size)seconds.marks=marks;
  return seconds;
}
function played(leg:Flight["legs"][number],seconds:Budget,time:number){
  const sim=clamp(time-leg.start,0,leg.duration);
  const marks=seconds.marks?.get(leg.index);
  return marks?remap(marks,sim,"sim"):seconds[leg.index]*sim/leg.duration;
}
export function playbackLeft(state:FlightState, seconds:Budget, until=Infinity) {
  if (state.arrived) return 0;
  return state.flight.legs.reduce((total,leg,i)=>i>=until?total:
    total+seconds[i]-played(leg,seconds,state.t),0);
}
export function playFor(state:FlightState, seconds:Budget, elapsed:number):FlightState {
  if(state.arrived||!(elapsed>0)||!Number.isFinite(elapsed))return state;
  const {flight}=state;
  for (const leg of flight.legs) {
    if(leg.start+leg.duration<=state.t)continue;
    const start=played(leg,seconds,state.t);
    const left=seconds[leg.index]-start;
    if(elapsed<left-1e-10){
      const marks=seconds.marks?.get(leg.index);
      const sim=marks?remap(marks,start+elapsed,"real"):leg.duration*(start+elapsed)/seconds[leg.index];
      return {flight,arrived:false,t:leg.start+sim};
    }
    elapsed-=left;
  }
  return {flight,t:flight.duration,arrived:true};
}

export interface Guidance {
  style:FlightView; auto:boolean; tilt:number; locked:boolean; anchor:number;
  bias:number; zoom:number;
}
export const standardGuidance:Guidance = {style:"oblique",auto:true,tilt:35,locked:false,anchor:65,bias:1,zoom:3};
export interface Bounds { left:number; right:number; top:number; bottom:number }
export function aimCamera(camera:Camera,view:ViewSize,rect:Bounds,limits:ZoomLimits,base:number,
  vessel:Vec2,course:Vec2,future:Vec2,distance:number,dt:number,settings:Guidance,arriving:number,reduced=false) {
  const width=Math.max(80,rect.right-rect.left), height=Math.max(80,rect.bottom-rect.top);
  const fixed=settings.style==="fixed"||reduced;
  const alpha=1-Math.exp(-Math.min(.24,Math.max(0,dt))*5);
  const heading=Math.hypot(course.x,course.y)<1e-8?(camera.angle??0):Math.atan2(-course.x,course.y);
  const targetAngle=fixed?0:heading;
  const delta=wrap(targetAngle-(camera.angle??0));
  const turnLimit=clamp(dt,0,.15)*Math.PI/3;
  const angle=reduced?0:settings.style==="heading"?heading:wrap((camera.angle??0)+clamp(delta*alpha,-turnLimit,turnLimit));
  const pitch=settings.style==="oblique"&&!reduced?settings.tilt:0;
  const ease=settings.locked?0:Math.max(arriving,Math.min(1,Math.abs(delta)/1.3));
  const targetTilt=(pitch-Math.max(0,pitch-15)*ease)*Math.PI/180;
  const tilt=settings.style==="heading"?0:(camera.tilt??0)+(targetTilt-(camera.tilt??0))*alpha;
  const anchorX=rect.left+width*.5,anchorY=rect.top+height*(fixed?.5:settings.anchor/100);
  const projectedY=(future.x*Math.sin(angle)-future.y*Math.cos(angle))*Math.cos(tilt);
  const projectedX=future.x*Math.cos(angle)+future.y*Math.sin(angle);
  const safe=Math.min(width*.41/Math.max(.001,Math.abs(projectedX)),
    (projectedY>0?rect.bottom-anchorY:anchorY-rect.top)*.84/Math.max(.001,Math.abs(projectedY)));
  const goal=clamp(settings.auto
    ?Math.min(settings.bias*Math.max(base*1.22,Math.min(width,height)*.72/Math.max(.06,distance)),safe)
    :base*settings.zoom,limits.min,limits.max);
  const scale=!settings.auto?goal:Math.abs(Math.log(goal/camera.scale))<.09&&camera.scale<=safe?camera.scale
    :Math.exp(Math.log(camera.scale)+Math.log(goal/camera.scale)*(goal<camera.scale?1-(1-alpha)**1.7:alpha));
  // Position is derived from the vessel itself. Easing only camera parameters
  // keeps the ship and course tangent coincident even at very high rates.
  return panBy({cx:vessel.x,cy:vessel.y,scale,angle,tilt},anchorX-view.w/2,anchorY-view.h/2);
}
