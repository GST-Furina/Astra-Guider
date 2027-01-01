import type {FlightFrame} from "../core/flight.ts";
import type {Vec2} from "../core/coords.ts";
import type {ViewSize} from "../core/camera.ts";
import {crossingPose} from "../core/flight-scene.ts";
import {readStored} from "../core/store.ts";

type Effect={a:Vec2;b:Vec2;phase:string;t:number;at:(u:number)=>Vec2;key:string;seed:number;quality:number};
declare const AstraTransit:{
  bridge(ctx:CanvasRenderingContext2D,o:Effect):void;
  jump(ctx:CanvasRenderingContext2D,o:Effect):void;
  dust(ctx:CanvasRenderingContext2D,w:number,h:number,angle:number,distance:number,force:number,q:number):void;
};
export const flightVisuals={quality:readStored("flight-quality")??"auto",shake:readStored("flight-shake")!=="off"};
// A transparent canvas in the ship's own coordinate space, under its sprite.
// Does not need another animation loop, and stops allocating pixels when idle.
export function lightPass(svg:SVGSVGElement,ship:SVGGElement){
  const host=document.createElementNS("http://www.w3.org/2000/svg","foreignObject");
  const canvas=document.createElement("canvas");
  host.setAttribute("width","100%");host.setAttribute("height","100%");
  host.setAttribute("aria-hidden","true");host.style.pointerEvents="none";
  host.style.display="none";host.classList.add("flight-light");
  canvas.style.cssText="width:100%;height:100%;display:block";
  host.append(canvas);svg.insertBefore(host,ship);
  const ctx=canvas.getContext("2d");
  let seed=0,quality=1,last=0,slow=0,good=0,region="";
  function clear(){
    if(host.style.display!=="none"){
      host.style.display="none";canvas.width=canvas.height=1;
      delete host.dataset.phase;
    }
    last=0;
  }
  function draw(view:ViewSize,frame:FlightFrame,mode:"dust"|"gate"|"fold",a:Vec2,b:Vec2,index:number,force=1){
    const {w,h}=view;
    if(!ctx||w*h<=0||frame.arrived||force<.06){clear();return}
    const now=performance.now(),dt=now-last;last=now;
    if(dt>26&&dt<260){slow+=2;good=0}else if(dt>0&&dt<20){good++;slow=Math.max(0,slow-1)}
    if(slow>=7){quality=.55;slow=0}
    if(good>=100){quality=1;good=0}
    const q=flightVisuals.quality==="low"?.4:flightVisuals.quality==="high"?1:quality;
    // Quantize to tiles so minor camera movement does not recreate a bitmap each frame.
    const field=mode==="dust";
    const left=field?0:Math.max(0,Math.floor((Math.min(a.x,b.x)-156)/128)*128);
    const top=field?0:Math.max(0,Math.floor((Math.min(a.y,b.y)-156)/128)*128);
    const right=field?w:Math.min(w,Math.ceil((Math.max(a.x,b.x)+156)/128)*128);
    const bottom=field?h:Math.min(h,Math.ceil((Math.max(a.y,b.y)+156)/128)*128);
    const cw=right-left,ch=bottom-top;
    if(cw<1||ch<1){clear();return}
    const bounds=[left,top,cw,ch].join("/");
    if(region!==bounds){
      region=bounds;
      host.setAttribute("x",String(left));host.setAttribute("y",String(top));
      host.setAttribute("width",String(cw));host.setAttribute("height",String(ch));
    }
    const ratio=Math.min(window.devicePixelRatio||1,q<1?1:1.5,Math.sqrt((q<1?850000:2400000)/(cw*ch)));
    const width=Math.ceil(cw*ratio),height=Math.ceil(ch*ratio);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
    if(host.style.display)host.style.display="";
    if(host.dataset.phase!==frame.phase)host.dataset.phase=frame.phase;
    ctx.setTransform(ratio,0,0,ratio,-left*ratio,-top*ratio);ctx.clearRect(left,top,cw+1,ch+1);
    if(mode==="dust"){
      AstraTransit.dust(ctx,w,h,Math.atan2(b.y-a.y,b.x-a.x),frame.pathT*1900,force,q);
      return;
    }
    const o={a,b,t:frame.phaseT,phase:frame.phase.split("-")[1],quality:q,seed:seed+frame.legIndex,
      key:frame.wormholeId||frame.from+frame.to,at:(u:number)=>crossingPose(a,b,index,u)};
    if(mode==="gate")AstraTransit.bridge(ctx,o);else AstraTransit.jump(ctx,o);
  }
  return {draw,clear,start(){seed=Math.floor(Math.random()*1000000)}};
}

// Nose jets flare during braking, and vent a single side when the heading changes.
export function attitude(ship:SVGGElement,art:SVGImageElement,tail:SVGPathElement){
  const jets=[-1,1].map(side=>{
    const path=document.createElementNS("http://www.w3.org/2000/svg","path");
    path.setAttribute("d","M-8 -2 Q-11 -6 -14 -20 Q-9 -13 -6 -2Z");
    path.setAttribute("fill","#9ef8ff");path.setAttribute("transform","scale("+side+" 1)");
    path.style.filter="drop-shadow(0 0 3px #44caff)";path.style.opacity="0";
    ship.insertBefore(path,art);return path;
  });
  let heading=0,bank=0,last=0;
  return (angle:number,frame:FlightFrame,amount:number,reduce:boolean)=>{
    const now=performance.now(),dt=now-last;
    const turn=(((angle-heading)+540)%360)-180;
    const moving=frame.type==="cruise"&&!reduce&&!frame.arrived;
    bank=moving&&dt>0&&dt<125?bank*Math.exp(-dt/135)+Math.max(-.35,Math.min(.35,turn*.036)):0;
    last=now;heading=angle;bank=Math.max(-1,Math.min(1,bank));
    const brake=moving?Math.sin(Math.PI*Math.max(0,Math.min(1,(frame.legT-.79)/.21))):0;
    jets.forEach((j,i)=>j.style.opacity=String(Math.max(brake,(i?1:-1)*bank)));
    art.setAttribute("transform","skewX("+(-bank*8)+") scale("+(1-.09*Math.abs(bank))+" 1)");
    tail.setAttribute("transform","scale(1 "+(moving?.86+amount*.65:1)+")");
    ship.classList.toggle("engine-idle",moving&&amount===0);
  }
}
