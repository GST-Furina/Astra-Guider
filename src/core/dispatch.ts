import { cruise, distance, host } from "./flight-course.ts";
import { ports } from "./ports.ts";
import type { State, Trip } from "./operations.ts";

export interface Pickup {
  id:string;
  from:string;
  ly:number;
  ms:number;
  surcharge:number;
  savedMs?:number;
  metAt?:number;
  skipped?:boolean;
}

// Each local profile has its own simulation. A craft finishes at the
// passenger's destination and is re-used there on the next dispatch.
const bases = ["home","earth", ...ports.map(p=>p.id)];
export function dispatch(s:State,mode:"ride"|"charter"):Pickup {
  const choices = bases.map((base,k)=>{
    const id=(mode==="ride"?"AG-R":"AG-C")+String(1+k).padStart(2,"0");
    const from=s.carriers?.[id]??base;
    const ly=from===s.loc?0:distance(from,s.loc);
    const outside=host(from)!==host(s.loc);
    return {
      id,from,ly,
      ms:ly===0?0:Math.round(3000+Math.min(27,cruise(ly).years)*1000),
      // Inter-system deadheading uses the same trial fuel and seat rates as the ticket.
      surcharge:outside?cruise(ly).kg*0.0034/(mode==="ride"?8:1):0,
    };
  }).filter(x=>!s.jobs.some(j=>j.dispatch?.id===x.id));
  const best=choices.sort((a,b)=>a.ly-b.ly)[0];
  if(!best)throw Error("暂无空闲接驾舰 / No available pickups");
  return best;
}

export function pickupLeft(j:Trip,now:number) {
  const plan=j.dispatch;
  if(!plan || j.boarded)return 0;
  // Keep work in the same nominal milliseconds as plan.ms. Refunds use
  // delivered distance, whereas the displayed ETA divides by the current rate.
  return Math.max(0,plan.ms-(plan.savedMs??0)-(j.paused?0:Math.max(0,now-j.start)*(j.speed??1)));
}
