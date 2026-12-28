import test from "node:test";
import assert from "node:assert/strict";
import { OrbitMotion } from "../src/ui/orbit-motion.ts";

test("星环逐渐加速，悬停锁定，移开延迟恢复",()=>{
  const o=new OrbitMotion(0);
  for(let t=0;t<=1100;t+=10)o.step(t,0,false,false,1);
  assert.equal(o.angle,0);
  o.step(1110,0,false,false,1);
  assert.ok(o.angle>0 && o.angle<.0001);
  const before=o.angle;
  for(let t=1120;t<=1600;t+=10)o.step(t,0,true,false,1);
  o.step(1800,0,false,false,1);
  assert.equal(o.angle,before);
  o.step(2300,0,false,false,1);
  assert.ok(o.angle>before);
});
test("星环拖动速度按时间估算，抬手滑行与帧率无关，停顿后释放不漂移",()=>{
  const fling=(step:number,held=false)=>{
    const o=new OrbitMotion(0);
    o.start(0);
    for(let t=10;t<=100;t+=10)o.drag(4,0,t);
    o.end(held?220:100);
    for(let t=100+step;t<=1100;t+=step)o.step(t,0,false,false,1);
    return o.angle;
  };
  assert.ok(fling(10)>.3);
  assert.ok(Math.abs(fling(10)-fling(20))<.0001);
  assert.ok(Math.abs(fling(10,true)-.2)<.0001);
});
test("星环滚轮缓动、缩放边界与减少动态效果",()=>{
  const o=new OrbitMotion(0);
  o.wheel(100,false,0);
  o.step(16,1,true,false,1);
  assert.ok(o.angle>0 && o.angle<.16);
  o.wheel(9999,true,16);
  o.step(32,1,true,true,1);
  assert.equal(o.scale,.72);
  assert.ok(Math.abs(o.angle-.16)<1e-6);
  o.step(5000,0,false,true,1);
  assert.ok(Math.abs(o.angle-.16)<1e-6);
});
