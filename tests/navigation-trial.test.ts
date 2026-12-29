import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Load the exact classic script used by the embedded chart, with no browser clock.
const source = readFileSync(new URL("../public/navigation/engine.js",import.meta.url),"utf8");
const {route,frame,duration,remaining,advance,scenes,rates,satellite,jupiterDistance} =
  runInNewContext(source+"\nmodule.exports", {module:{exports:{}}});
const approx=(a,b,d=1e-6)=>assert.ok(Math.abs(a-b)<d,a+' vs '+b);
test('JPL 近似距离量级',()=>assert.ok(jupiterDistance(6.2)>6e8&&jupiterDistance(6.2)<8e8));
test('标准档时间预算不重复计算',()=>[55,20,90,32].forEach((v,i)=>approx(route(i,0).total,v)));
for(const [i,s] of scenes.entries())for(const [j,line] of s.routes.entries()){
 const n=s.name+' '+line[0];
 test(n+' · 进度、轨迹与交会',()=>{
  const r=route(i,j);let last=0,prev=0;
  for(let step=0;step<=2400;step++){
   const t=r.total*step/2400,f=frame(r,t);
   assert.ok(f.f>=last-1e-8&&f.f<=1+1e-8&&f.travelled>=prev-1e-8&&Number.isFinite(f.ship.heading));
   assert.ok(f.f-last<.055);last=f.f;prev=f.travelled;
   assert.ok(Number.isFinite(f.ship.x+f.ship.y));
  }
  approx(last,1);approx(prev,1);
  for(const p of r.parts){approx(frame(r,p.t).f,p.from);approx(frame(r,p.until).f,p.end)}
  if(i<2){
   const sat=satellite(r,frame(r,r.total)),target=s.bodies.find(o=>o.id===s.to);
   approx(sat.x,target.x);approx(sat.y,target.y);
   assert.ok(Math.hypot(sat.x-r.at(1).x,sat.y-r.at(1).y)>sat.r);
  }
 });
 test(n+' · 各档位与特殊动画计时',()=>{
  for(const pace of [0,1,2])for(const cinema of [0,1,2]){
   const r=route(i,j,pace,cinema);
   for(const rate of rates)for(const policy of ['smart','full','skip']){
    const total=remaining(r,0,rate,policy);
    approx(advance(r,0,total,rate,policy),r.total);
    let t=0;for(let k=1;k<=50;k++){
      t=advance(r,t,total/50,rate,policy);
      approx(remaining(r,t,rate,policy),total*(1-k/50));
    }
    approx(t,r.total);
    const fx=r.parts.find(p=>p.type!=='move');
    if(fx&&policy==='smart')assert.ok(duration(fx,rate,policy)>=(fx.type==='worm'?3:1.5))
   }
  }
 });
 test(n+' · 任意跳转与倍速切换',()=>{
  const r=route(i,j),r2=route(i,j);
  let t=0;for(const rate of rates){
   const a=remaining(r,t,rate,'smart');
   t=advance(r,t,a/5,rate,'smart');
   approx(remaining(r,t,rate,'smart'),a*4/5);
   assert.deepEqual(frame(r,t).ship,frame(r2,t).ship);
  }
 });
}
