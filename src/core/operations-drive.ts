import { batteryLimit } from "./equipment.ts";
import { emergency, gwh } from "./energy.ts";
import { host } from "./flight-course.ts";
import type { Mode, Trip, Vessel } from "./operations.ts";

export type Rhythm = "fast" | "standard" | "immersive";
export interface DriveRequest {
  rhythm: Rhythm;
  assist: boolean[];
}
export interface DriveSegment {
  assisted: boolean;
  power: number;
  savedKg: number;
  ms: number;
}
export interface DrivePlan {
  rhythm: Rhythm;
  segments: DriveSegment[];
}

export function localCruise(mode:Mode, route:string[]) {
  return (mode==="pilot" || mode==="remote") && route.every(x=>host(x)===host(route[0]));
}

// Keep physical flight time and the chosen display budget independent. The
// reference times already include departure and approach.
function playback(ly:number, rhythm:Rhythm) {
  const column = rhythm==="fast"?1:rhythm==="standard"?2:3;
  const rows=[[.005,8,20,45],[.52,15,40,90],[4.2,20,55,120],[29,30,75,180]];
  const au=Math.max(.005,ly*63241);
  for(let i=1;i<rows.length;i++) {
    const a=rows[i-1], b=rows[i];
    if(au<=b[0]){
      const f=Math.log(au/a[0])/Math.log(b[0]/a[0]);
      return Math.round((a[column]+f*(b[column]-a[column]))*1000);
    }
  }
  return rows[3][column]*1000;
}

/** Battery assistance replaces up to 20 MW of the cruise reactor load.
 * Cap each leg at one quarter of the fitted main battery. Actual charge,
 * prior refuelling and the emergency reserve are checked by quote(). */
export function planDrive(v:Vessel,mode:Mode,route:string[],lengths:number[],
  legs:{years:number; kg:number; spent?:number}[], request?:DriveRequest, previous?:Trip):DrivePlan|undefined {
  const old=previous?.propulsion;
  if(!request && !old)return;
  if(request && (!localCruise(mode,route) || !["fast","standard","immersive"].includes(request.rhythm) ||
    !Array.isArray(request.assist) || request.assist.length!==legs.length ||
    legs.some((_,i)=>typeof request.assist[i]!=="boolean")))
    throw Error("检查系内推进方案 / Check system cruise settings");
  const rhythm=request?.rhythm??old!.rhythm;
  const capacity=(batteryLimit(v)-emergency)*.25;
  const original=previous && [previous.from,...previous.stops,previous.to];
  const segments=legs.map((leg,i)=>{
    const same=original?.[i]===route[i] && original[i+1]===route[i+1];
    const prior=old?.segments[i];
    // Reroutes retain the fulfilled prefix and switch new legs to fusion.
    // A diversion in mid-flight retains battery draw up to the turn.
    const assisted=request?.assist[i]??(same && !!prior?.assisted);
    if(assisted && v.powerMode==="sleep")throw Error("请先恢复常规供电 / Resume normal power first");
    const used=assisted ? leg.years : leg.spent??0;
    const peak=assisted ? capacity : prior?.power??0;
    const power=gwh(Math.min(peak,used*8766*.020));
    // Same 1.7e14 J per kg as fusionPlan. Round savings down to a milligram.
    const savedKg=Math.min(leg.kg,Math.floor(power*3.6e12/1.7e14*1e6)/1e6);
    const ms=host(route[i])===host(route[i+1]) ? playback(lengths[i],rhythm)
      : Math.round(9000+Math.min(51,leg.years)*1000);
    return {assisted,power,savedKg,ms};
  });
  return {rhythm,segments};
}
