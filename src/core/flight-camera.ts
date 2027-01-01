import {panBy,worldToScreen,type Camera,type ViewSize} from "./camera.ts";
import type {Vec2} from "./coords.ts";
import {ease} from "./flight-scene.ts";
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
export const response=(dt:number,hz:number)=>1-Math.exp(-clamp(dt,0,.1)*hz);
export const shortTurn=(angle:number)=>Math.atan2(Math.sin(angle),Math.cos(angle));
export const releaseDistance=(size:ViewSize)=>clamp(Math.min(size.w,size.h)*.115,44,112);
export function atAnchor(camera:Camera,view:ViewSize,p:Vec2,screen:Vec2){
  return panBy({...camera,cx:p.x,cy:p.y},screen.x-view.w/2,screen.y-view.h/2);
}
// Keep the moving ship registered to one projection even while blending zoom and roll.
export function interpolateView(a:Camera,b:Camera,view:ViewSize,p:Vec2,t:number){
  if(t<=0)return a;
  if(t>=1)return b;
  const u=worldToScreen(a,view,p),v=worldToScreen(b,view,p);
  const k=ease(t),mix=(x:number,y:number)=>x+(y-x)*k;
  const pose={...a,angle:(a.angle??0)+shortTurn((b.angle??0)-(a.angle??0))*k,
    tilt:mix(a.tilt??0,b.tilt??0),scale:Math.exp(mix(Math.log(a.scale),Math.log(b.scale)))};
  return atAnchor(pose,view,p,{x:mix(u.x,v.x),y:mix(u.y,v.y)});
}
export function restoreDuration(camera:Camera,view:ViewSize,ship:Vec2){
  const p=worldToScreen(camera,view,ship);
  return clamp(270+Math.hypot(p.x-view.w/2,p.y-view.h/2)*.38,300,790);
}
export function approachScale(progress:number,distance:number,usable:number){
  const goal=clamp(usable/Math.max(18,distance)*2.65,2.1,7.2);
  return 1+(goal-1)*ease((progress-.46)/.53);
}
export function cueForTurn(a:Vec2,b:Vec2,c:Vec2){
  const dx=b.x-a.x,dy=b.y-a.y,x=c.x-b.x,y=c.y-b.y;
  const angle=Math.atan2(dx*y-dy*x,dx*x+dy*y);
  return Math.abs(angle)<.21?"ahead":Math.abs(angle)>2.72?"reverse":angle>0?"right":"left";
}
// Clip repeated markers to the on-screen interval, including on very long legs.
export function arrowRange(a:Vec2,b:Vec2,view:ViewSize,margin=24){
  let lo=0,hi=1;
  for(const axis of ["x","y"] as const){
    const span=b[axis]-a[axis],limit=axis==="x"?view.w:view.h;
    if(Math.abs(span)<1e-8){if(a[axis]<-margin||a[axis]>limit+margin)return null;continue}
    const x=(-margin-a[axis])/span,y=(limit+margin-a[axis])/span;
    lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y));
  }
  return lo<=hi?{lo,hi}:null;
}
