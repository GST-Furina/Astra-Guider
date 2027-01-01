import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { crossingCamera, crossingPose, ease, passageTime } from "../src/core/flight-scene.ts";
import { worldToScreen } from "../src/core/camera.ts";

test("虫洞与折跃仅在穿越阶段播放，阶段衔接无跳帧",()=>{
  for(const [start,mid,end] of [["worm-entry","worm-switch","worm-exit"],
    ["fold-charge","fold-vanish","fold-appear"]] as const){
    assert.equal(passageTime(start,0),0);
    assert.ok(Math.abs(passageTime(start,1)!-passageTime(mid,0)!)<1e-9);
    assert.ok(Math.abs(passageTime(mid,1)!-passageTime(end,0)!)<1e-9);
    assert.equal(passageTime(end,1),1);
  }
  for(const p of ["worm-approach","worm-settle","cruise","fold-settle","fold-decel"] as const){
    assert.equal(passageTime(p,.5),null);
  }
  assert.deepEqual([-1,0,.5,1,2].map(ease),[0,0,.5,1,1]);
});

test("倾斜、旋转或从高倍镜头切入快掠，两个洞口都避开面板",()=>{
  const view={w:1280,h:800},bounds={left:402,right:1200,top:72,bottom:526};
  const a={x:2,y:-7},b={x:-13,y:8},limits={min:.01,max:1e4};
  for(const angle of [0,.64,1.7,Math.PI])for(const tilt of [0,.5,Math.PI/3]){
    const camera={cx:2,cy:3,scale:7900,angle,tilt};
    assert.equal(crossingCamera(camera,view,bounds,limits,a,b,0),camera);
    assert.equal(crossingCamera(camera,view,bounds,limits,a,a,1),camera);
    const fit=crossingCamera(camera,view,bounds,limits,a,b,1);
    for(const point of [a,b]){
      const {x,y}=worldToScreen(fit,view,point);
      assert.ok(x>=bounds.left+50&&x<=bounds.right-50);
      assert.ok(y>=bounds.top+50&&y<=bounds.bottom-50);
    }
  }
});

test("快掠舰首沿曲线切线转向，两端与航线相接",()=>{
  const a={x:230,y:215},b={x:720,y:73};
  for(const index of [0,1]){
    for(const t of [0,.25,.5,.75,1]){
      const p=crossingPose(a,b,index,t);
      if(t===0||t===1)assert.deepEqual({x:p.x,y:p.y},t?b:a);
      const next=crossingPose(a,b,index,t+1e-6);
      assert.ok(Math.abs(Math.atan2(next.y-p.y,next.x-p.x)-p.angle)<1e-5);
    }
  }
});

const module={exports:{}};
runInNewContext(readFileSync(new URL("../public/navigation/voyage.js",import.meta.url),"utf8"),{module});
const voyage=module.exports as {star:(id:string)=>[number,number,string],passage:(...args:unknown[])=>void};
test("两张星图共享稳定的星点色调、亮度与大小",()=>{
  const [blue,bright,hue]=voyage.star("sirius");
  const [red,dim,color]=voyage.star("proxima");
  assert.ok(blue>red&&bright>dim&&hue!==color);
  assert.deepEqual(voyage.star("unknown"),voyage.star("unknown"));
});

test("暂停时重绘粒子位置一致，虫洞和折跃使用不同轨迹",()=>{
  function particles(worm:boolean,t:number,opacity=1){
    const points:number[][]=[];
    const ctx=new Proxy({moveTo:(x:number,y:number)=>points.push([x,y])},{
      get:(obj,k)=>Reflect.get(obj,k)??(()=>({addColorStop(){}}))
    });
    voyage.passage(ctx,null,800,480,400,190,70,t,worm,1,opacity);
    return points;
  }
  const frame=particles(true,.5);
  assert.ok(frame.length>0&&frame.flat().every(Number.isFinite));
  assert.deepEqual(frame,particles(true,.5));
  assert.notDeepEqual(frame,particles(false,.5));
  assert.notDeepEqual(frame,particles(true,.6));
  assert.deepEqual(particles(false,.5,0),[]);
});
