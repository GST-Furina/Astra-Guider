import { panBy, worldToScreen, type Camera, type ViewSize, type ZoomLimits } from "./camera.ts";
import type { Vec2 } from "./coords.ts";
import type { FlightFrame } from "./flight.ts";
import type { Bounds } from "./route-guidance.ts";

export function ease(t:number){
  const u=Math.max(0,Math.min(1,t));
  return u*u*(3-2*u);
}

// Join the three transfer phases without advancing the simulation clock.
export function passageTime(phase:FlightFrame["phase"],t:number):number|null{
  switch(phase){
    case "worm-entry":return .23*t;
    case "worm-switch":return .23+.54*t;
    case "worm-exit":return .77+.23*t;
    case "fold-charge":return .25*t;
    case "fold-vanish":return .25+.32*t;
    case "fold-appear":return .57+.43*t;
    default:return null;
  }
}

// Both ends must fit the unobscured part of the chart during a fast crossing.
export function crossingCamera(camera:Camera,view:ViewSize,bounds:Bounds,limits:ZoomLimits,
  a:Vec2,b:Vec2,amount:number):Camera{
  if(amount<=0||a.x===b.x&&a.y===b.y)return camera;
  const angle=camera.angle??0,tilt=camera.tilt??0;
  const delta=worldToScreen({cx:a.x,cy:a.y,angle,tilt,scale:1},{w:0,h:0},b);
  const width=Math.max(48,bounds.right-bounds.left-102);
  const height=Math.max(48,bounds.bottom-bounds.top-102);
  const scale=Math.max(limits.min,Math.min(limits.max,width/Math.max(.001,Math.abs(delta.x)),
    height/Math.max(.001,Math.abs(delta.y))));
  const k=ease(amount);
  const mid={cx:(a.x+b.x)/2,cy:(a.y+b.y)/2,angle,tilt,scale};
  const target=panBy(mid,(bounds.left+bounds.right-view.w)/2,(bounds.top+bounds.bottom-view.h)/2);
  // Interpolate the projected centers. Linear interpolation in world units can
  // swing both endpoints offscreen when the previous leg was very short.
  const z=camera.scale*(1-k)+scale*k;
  return {angle,tilt,scale:z,cx:(camera.cx*camera.scale*(1-k)+target.cx*scale*k)/z,
    cy:(camera.cy*camera.scale*(1-k)+target.cy*scale*k)/z};
}

export function crossingPose(a:Vec2,b:Vec2,index:number,t:number){
  const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1;
  const bend=Math.min(70,12+d*.08)*(index%2===0?1:-1);
  const offset=2*bend*t*(1-t)/d;
  return {x:a.x+dx*t-dy*offset,y:a.y+dy*t+dx*offset,
    angle:Math.atan2(dy,dx)+Math.atan2(2*bend*(1-2*t),d)};
}
