import { ease, passageTime } from "../core/flight-scene.ts";
import type { FlightFrame } from "../core/flight.ts";
import type { ViewSize } from "../core/camera.ts";
import type { Bounds } from "../core/route-guidance.ts";

declare const AstraVoyage:{
  star:(id:string)=>[number,number,string];
  passage:(ctx:CanvasRenderingContext2D,art:HTMLImageElement,w:number,h:number,x:number,y:number,
    radius:number,t:number,worm:boolean,quality:number,alpha:number)=>void;
};
export const starLight=(id:string)=>AstraVoyage.star(id);

// This overlay is part of the map. It never intercepts input or owns a clock.
export function createPassage(svg:SVGSVGElement){
  const layer=document.createElement("canvas");
  layer.id="route-passage";
  layer.setAttribute("aria-hidden","true");
  layer.hidden=true;
  svg.after(layer);
  const art=new Image();
  art.src="/wormhole/natural.png";
  function clear(){
    if(!layer.hidden){layer.hidden=true;layer.width=1;layer.height=1}
  }
  function draw(frame:FlightFrame,view:ViewSize,bounds:()=>Bounds,enabled:boolean){
    const t=passageTime(frame.phase,frame.phaseT);
    if(!enabled||frame.arrived||t===null||t<=0||t>=1){clear();return}
    const {w,h}=view;
    const ratio=Math.min(window.devicePixelRatio||1,1.75,Math.sqrt(3200000/(w*h)));
    const width=Math.round(w*ratio),height=Math.round(h*ratio);
    if(layer.width!==width||layer.height!==height){layer.width=width;layer.height=height}
    const ctx=layer.getContext("2d");
    if(!ctx)return;
    const {left,right,top,bottom}=bounds();
    const x=(left+right)/2,y=(top+bottom)/2;
    const alpha=ease(t/.24)*ease((1-t)/.23);
    const radius=Math.max(24,Math.min((right-left)*.19,(bottom-top)*.275));
    layer.hidden=false;
    layer.dataset.transit=frame.type;
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w+1,h+1);
    AstraVoyage.passage(ctx,art,w,h,x,y,radius*(.45+.55*alpha),t,frame.type==="wormhole",1,alpha);
  }
  return {draw,clear};
}
