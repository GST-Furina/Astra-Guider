import { conditions, trafficLabel } from "./traffic.ts";
import { hostId } from "./solar-course.ts";
import { arc, distance, flybyProgress, host, sample } from "./flight-course.ts";
import { elapsed, legEnds, locationName, phase, playbackRemaining, type Trip } from "./operations.ts";

const displayName=(id:string)=>id==="home"?"母港":locationName(id);
const LY=9460730472580.8;
export function fleetPosition(j:Trip,now:number) {
  const ends=legEnds(j), ms=elapsed(j,now), state=phase(j,now);
  let leg=ends.findIndex(t=>t>=ms);
  if(leg<0)leg=ends.length-1;
  if(state==="running"&&ms===ends[leg]&&leg<ends.length-1)leg++;
  const start=leg?ends[leg-1]:0;
  return {leg,seconds:(ms-start)/1000,playing:state==="running",rate:j.speed??1,state,
    progress:(ms-start)/Math.max(1,ends[leg]-start),left:playbackRemaining(j,now)/1000};
}

// Fleet traffic is advisory. A traffic forecast cannot rewrite propulsion,
// fuel, meeting windows, or settlement instructions on an existing order.
export function fleetTraffic(j:Trip,leg:number,at:number){
  const from=leg?j.stops[leg-1]:j.from,to=j.stops[leg]??j.to;
  const a=host(from),b=host(to);
  const sector=a!==b?"star":hostId(from)===hostId(to)?"satellite":"system";
  const type=j.mode==="gate"&&!leg?"wormhole":j.mode==="fold"?"fold":"cruise";
  const road=conditions({from:a===b?from:a,to:a===b?to:b,type,distanceLy:distance(from,to)},at,sector);
  return {label:trafficLabel(road),level:road.level,risk:road.risk,until:road.until};
}

// Project an existing order onto the 2.5D canvas. Leg boundaries, flybys
// and turns come from operations. Nothing here can settle a trip.
export function fleetCourse(j:Trip) {
  const path=[j.from,...j.stops,j.to];
  return legEnds(j).map((end,i,ends)=>{
    const from=path[i],to=path[i+1],seconds=(end-(ends[i-1]??0))/1000;
    const fly=j.legs?.[i];
    const cruise=!fly&&(j.mode==="pilot"||j.mode==="remote"||j.mode==="gate"&&i>0);
    const turn=cruise?arc(from,to,i,j.course):null;
    const table=Array.from({length:513},(_,k)=>{
      const f=k/512;
      return fly?flybyProgress(from,to,f,fly):turn?sample(turn,f).fraction:f;
    });
    const years=fly?.years??turn?.years??j.years*seconds*1000/j.ms;
    const km=(turn?.travel??distance(from,to))*LY;
    return {from,to,fromName:displayName(from),toName:displayName(to),
      table,km,seconds,days:Math.max(.000001,years*365.25),laneId:"#"+j.id,
      variant:0, lane:"私舰航程", congestion:"按订单航行",fuel:0,power:0,risk:0,start:0,
      driveName:j.mode==="fold"?"折跃":j.mode==="gate"&&!i?"星门":j.propulsion?.segments[i]?.assisted?"电力辅助":"巡航"};
  });
}
