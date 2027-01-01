import { courseRates, drives, hostId, journey, profileOf, speedTable, upcomingLanes, type Profile } from "../core/solar-course.ts";
import { commander, validTrip } from "../core/itinerary.ts";
import { interval } from "../core/traffic";
import { fleetCourse, fleetPosition, fleetTraffic } from "../core/fleet-guidance";
import { canSteer, thrustSettings, locationName, type Trip } from "../core/operations";
import { loadAccount } from "../core/account.ts";
import { owner } from "../core/captain.ts";
import { loadNavigation } from "../core/navigation.ts";
import { targetsFor } from "../data/systems.ts";
import { radiusKm, moonById } from "../data/solar.ts";
import { getActiveShip } from "./ships.ts";
import { spriteOf } from "../data/ships.ts";

export type LiveCourse = {
  launch:(path:string[],profile:Profile)=>Promise<string | undefined>;
  pause:()=>void;
  resume:()=>void;
  rate:(rate:number)=>void;
  divertLane:(leg:number,laneId:string,upcoming:boolean)=>boolean;
  live:()=>{leg:number;elapsed:number;playing:boolean;path:string[];profile:Profile} | null;
};

export const profileKey = () => {
  let key=0;
  for (const c of owner()) key=(Math.imul(key,31)+c.charCodeAt(0))>>>0;
  return "pilot-"+key.toString(36);
};
export const localCatalogue = () => [
  {id:"home",name:"母港",kind:"port"}, {id:"sun",name:"太阳",kind:"sun"},
  ...targetsFor("sun").map(b=>({id:b.id,name:b.nameZh,kind:b.kind,english:b.nameEn}))
].map(b=>({...b,host:hostId(b.id),radius:radiusKm(b.id),period:moonById.get(b.id)?.days}));

// The iframe owns only the display and previews. It cannot set progress,
// arrival, fuel or timestamps on a running order.
export interface FleetGuide {
  trip:()=>Trip|undefined;
  clock:()=>number;
  control:(op:"pause"|"resume"|"speed"|"throttle",rate?:number)=>Promise<void>;
}
export function openCourse(initial:string[], controller?:LiveCourse, demo=false, fleet?:FleetGuide, wormPreview:boolean|"fold"=false) {
  const account=owner(), origin=initial[0];
  const dialog=document.createElement("dialog");
  dialog.className="course-window";
  dialog.setAttribute("aria-label",fleet?"私舰导航":controller?"正式航行导航":"模拟导航");
  const frame=document.createElement("iframe");
  frame.title=dialog.ariaLabel!;
  frame.src="/navigation/index.html?course=1"+(demo&&wormPreview?"&wormPreview="+(wormPreview==="fold"?"fold":"1"):"");
  dialog.append(frame);
  document.body.append(dialog);
  const send=(data:object)=>frame.contentWindow?.postMessage(data,location.origin);
  const active=controller?.live();
  let finalFrame:object|undefined;
  const date=active?.profile.date??loadNavigation().simTimeMs??Date.now();
  let path=active?.path??initial, profile=active?.profile??profileOf({},date);
  let locked=!!active||!!fleet, pending=false, finished=false, ready=false;
  let fleetTimer=0;
  const fleetTrip=fleet?.trip();
  const fleetLegs=fleetTrip?fleetCourse(fleetTrip):[];
  let road:ReturnType<typeof fleetTraffic>|undefined,roadKey="";
  let lastStationary="";
  function syncFleet(){
    clearTimeout(fleetTimer);
    if(!ready||!dialog.open||document.hidden)return;
    const j=fleet?.trip();
    if(!fleet || !j || owner()!==account || !dialog.open || j.id!==fleetTrip?.id){close();return}
    const now=fleet.clock(),f=fleetPosition(j,now);
    const key=f.leg+"/"+Math.floor(now/interval);
    if(roadKey!==key){road=fleetTraffic(j,f.leg,now);roadKey=key}
    const stationary=f.playing?"":[key,f.seconds,f.rate,j.throttle,f.state,f.left].join("/");
    if(!stationary||stationary!==lastStationary){
      send({type:"course-frame",leg:f.leg,elapsed:f.seconds,playing:f.playing,rate:f.rate,throttle:j.throttle??0,fleetState:f.state,wait:f.left,road});
      lastStationary=stationary;
    }
    fleetTimer=window.setTimeout(syncFleet,f.playing?50:500);
  }
  const acceptable=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=14&&v.every(x=>typeof x==="string")&&validTrip(v)
    && (!controller || v[0]===origin);
  const publish=()=>{
    if(fleet && fleetTrip){
      const p=fleetPosition(fleetTrip,fleet.clock());
      send({type:"course-plan",fleet:true,pilot:canSteer(fleetTrip),profile:{...profile,rate:p.rate},path,variants:[fleetLegs],selected:fleetLegs,
        locked:true,live:{leg:p.leg,elapsed:p.seconds,playing:p.playing}});
      lastStationary="";
      syncFleet();
      return;
    }
    const live=controller?.live();
    if (live) {
      path=live.path;
      profile=live.profile;
      locked=true;
    }
    const selected=journey(path,profile).map(leg=>({...leg,table:speedTable(leg)}));
    const variants=[0,1,2].map(variant=>{
      const settings={...profile,variant,overrides:profile.overrides.map(o=>({...o,variant}))};
      return journey(path,settings).map(leg=>({...leg,table:speedTable(leg)}));
    });
    const upcoming=live?upcomingLanes(path,profile,live.leg):[];
    send({type:"course-plan",profile,path,variants,selected,live,locked,finished,upcoming});
  };
  function dispose(){
    clearTimeout(fleetTimer);
    document.removeEventListener("visibilitychange",syncFleet);
    window.removeEventListener("message",handle);
    dialog.remove();
    if(locked&&!finished)controller?.pause();
  }
  function close(){
    if(!pending && dialog.open)dialog.close();
    if(!dialog.open)clearTimeout(fleetTimer);
  }
  function handle(e:MessageEvent){
    if(e.source!==frame.contentWindow || e.origin!==location.origin || !dialog.open)return;
    if(owner()!==account){close();return}
    const msg=e.data;
    if(!msg||typeof msg!=="object")return;
    if(msg.type==="course-ready"){
      ready=true;
      const list=localCatalogue();
      if(fleet)for(const id of new Set(initial))if(!list.some(b=>b.id===id)){
        list.push({id,name:locationName(id),host:id,kind:"sun",radius:0,period:undefined});
      }
      send({type:"course-init",list,drives,official:!!controller,fleet:!!fleet,demo,
        marker:spriteOf(getActiveShip().id,"idle"),
        captain:commander(loadAccount()),key:profileKey()});
      publish();
      if(finalFrame)send(finalFrame);
    } else if(msg.type==="course-exit")close();
    else if(!pending && !locked && msg.type==="course-plan" && acceptable(msg.path)){
      path=msg.path;
      profile={...profileOf(msg.profile),date};
      delete profile.bypasses;
      publish();
    } else if(!pending && !locked && controller && msg.type==="course-start" && acceptable(path)){
      pending=true;
      controller.launch([...path],profile).then(error=>{
        if(error)send({type:"course-error",error});
        else publish();
      }).catch(()=>send({type:"course-error",error:"启航失败，请检查订单和停靠点"})).finally(()=>pending=false);
    } else if(fleet){
      const j=fleet.trip();
      if(!j)return;
      const f=fleetPosition(j,fleet.clock());
      if(f.state!=="paused"&&f.state!=="running")return;
      if(msg.type==="course-toggle")void fleet.control(f.playing?"pause":"resume").then(syncFleet);
      if(msg.type==="course-throttle"&&canSteer(j)&&thrustSettings.includes(msg.value))void fleet.control("throttle",msg.value).then(syncFleet);
      if(msg.type==="course-rate"&&courseRates.includes(msg.rate))void fleet.control("speed",msg.rate).then(syncFleet);
    } else if(controller && locked && !finished && !pending){
      if(msg.type==="course-bypass"||msg.type==="course-lane"){
        if(controller.divertLane(msg.leg,msg.laneId,msg.type==="course-lane")){
          publish();
          if(msg.type==="course-lane")send({type:"lane-changed",lane:msg.laneId});
          else send({type:"bypass-confirmed"});
        }
        else send({type:"course-error",error:"已过分流点或订单状态变化，保持原航线"});
      }
      if(msg.type==="course-toggle"){
        if(controller.live()?.playing)controller.pause();
        else controller.resume();
      }
      if(msg.type==="course-rate" && courseRates.includes(msg.rate))controller.rate(msg.rate);
    }
  }
  if(fleet)document.addEventListener("visibilitychange",syncFleet);
  window.addEventListener("message",handle);
  dialog.oncancel=e=>{e.preventDefault();close()};
  dialog.onclose=dispose;
  dialog.showModal();
  frame.focus();
  let lastLeg=active?.leg??0;
  return {
    close,
    update(leg:number,elapsed:number,playing:boolean,rate:number,arrived=false){
      if(!locked || !dialog.open)return;
      if(!ready){
        if(arrived){
          finished=true;
          finalFrame={type:"course-frame",leg,elapsed,playing,rate,arrived};
        }
        return;
      }
      if(leg!==lastLeg){lastLeg=leg;publish()}
      finished=arrived;
      send({type:"course-frame",leg,elapsed,playing,rate,arrived});
    },
    get visible(){return dialog.open;}
  };
}
