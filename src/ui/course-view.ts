import { courseRates, drives, hostId, journey, profileOf, speedTable, type Profile } from "../core/solar-course.ts";
import { commander, validTrip } from "../core/itinerary.ts";
import { loadAccount } from "../core/account.ts";
import { owner } from "../core/captain.ts";
import { loadNavigation } from "../core/navigation.ts";
import { targetsFor } from "../data/systems.ts";
import { radiusKm, moonById } from "../data/solar.ts";

export type LiveCourse = {
  launch:(path:string[],profile:Profile)=>Promise<string | undefined>;
  pause:()=>void;
  resume:()=>void;
  rate:(rate:number)=>void;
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
export function openCourse(initial:string[], controller?:LiveCourse, demo=false) {
  const account=owner(), origin=initial[0];
  const dialog=document.createElement("dialog");
  dialog.className="course-window";
  dialog.setAttribute("aria-label",controller?"正式航行导航":"模拟导航");
  const frame=document.createElement("iframe");
  frame.title=dialog.ariaLabel!;
  frame.src="/navigation/index.html?course=1";
  dialog.append(frame);
  document.body.append(dialog);
  const send=(data:object)=>frame.contentWindow?.postMessage(data,location.origin);
  const active=controller?.live();
  let finalFrame:object|undefined;
  const date=active?.profile.date??loadNavigation().simTimeMs??Date.now();
  let path=active?.path??initial, profile=active?.profile??profileOf({},date);
  let locked=!!active, pending=false, finished=false, ready=false;
  const acceptable=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=14&&v.every(x=>typeof x==="string")&&validTrip(v)
    && (!controller || v[0]===origin);
  const publish=()=>{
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
    send({type:"course-plan",profile,path,variants,selected,live,locked,finished});
  };
  function dispose(){
    window.removeEventListener("message",handle);
    dialog.remove();
    if(locked&&!finished)controller?.pause();
  }
  function close(){
    if(!pending && dialog.open)dialog.close();
  }
  function handle(e:MessageEvent){
    if(e.source!==frame.contentWindow || e.origin!==location.origin || !dialog.open)return;
    if(owner()!==account){close();return}
    const msg=e.data;
    if(!msg||typeof msg!=="object")return;
    if(msg.type==="course-ready"){
      ready=true;
      send({type:"course-init",list:localCatalogue(),drives,official:!!controller,demo,
        captain:commander(loadAccount()),key:profileKey()});
      publish();
      if(finalFrame)send(finalFrame);
    } else if(msg.type==="course-exit")close();
    else if(!pending && !locked && msg.type==="course-plan" && acceptable(msg.path)){
      path=msg.path;
      profile={...profileOf(msg.profile),date};
      publish();
    } else if(!pending && !locked && controller && msg.type==="course-start" && acceptable(path)){
      pending=true;
      controller.launch([...path],profile).then(error=>{
        if(error)send({type:"course-error",error});
        else publish();
      }).catch(()=>send({type:"course-error",error:"启航失败，请检查订单和停靠点"})).finally(()=>pending=false);
    } else if(controller && locked && !finished && !pending){
      if(msg.type==="course-toggle"){
        if(controller.live()?.playing)controller.pause();
        else controller.resume();
      }
      if(msg.type==="course-rate" && courseRates.includes(msg.rate))controller.rate(msg.rate);
    }
  }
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
