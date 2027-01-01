import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {execute, fresh, cr, elapsed, playbackRemaining, recoverPlayback} from "../src/core/operations.ts";
import {buildFlight,initialState,frameOf} from "../src/core/flight.ts";
import {playbackDurations,playFor,playbackLeft} from "../src/core/route-guidance.ts";

function depart(mode:"remote"|"pilot"){
  const a=execute(fresh("pilot",0,3),{op:"issue"},1);
  a.balance=cr(1000);
  return execute(a,{op:"book",mode,to:"earth"},2);
}
for(const mode of ["pilot","remote"] as const){
 test(mode+" 调速前结清已航时间，单独改变倍率不重置航速",()=>{
  let s=depart(mode);
  const j=s.jobs[0],n=j.id;
  s=execute(s,{op:"throttle",n,speed:1.5},102);
  assert.equal(elapsed(s.jobs[0],302),400);
  s=execute(s,{op:"speed",n,speed:2},302);
  assert.equal(elapsed(s.jobs[0],402),700);
  assert.equal(playbackRemaining(s.jobs[0],402),(j.ms-700)/3);
  s=execute(s,{op:"pause",n},402);
  assert.equal(s.jobs[0].playedMs,400);
  assert.equal(elapsed(s.jobs[0],999),700);
  s=execute(s,{op:"throttle",n,speed:0},1000);
  assert.equal(s.jobs[0].throttle,undefined);
  s=execute(s,{op:"resume",n},1100);
  assert.equal(elapsed(s.jobs[0],1200),900);
  assert.deepEqual([s.jobs[0].fee,s.jobs[0].kg,s.jobs[0].energy],[j.fee,j.kg,j.energy]);
 });
}
test("调速验证权限、过期状态和范围，重启还原正确的停航进度",()=>{
 const s=depart("remote"),j=s.jobs[0],n=j.id;
 for(const speed of [NaN,2,-1,Infinity,.01]){
   assert.throws(()=>execute(s,{op:"throttle",n,speed},12));
 }
 const c={op:"throttle",n,speed:.5};
 for(const change of [{ship:-1},{boarded:false},{meeting:21},{waiting:true},{split:1n},{mode:"fold" as const}]){
   assert.throws(()=>execute({...s,jobs:[{...j,...change}]},c,12));
 }
 assert.throws(()=>execute(s,c,2+j.ms));
 const next=execute(s,c,102);
 next.jobs[0].session="old";
 const paused=recoverPlayback(next,"new","old",302,9000);
 assert.equal(paused.jobs[0].elapsed,200);
 assert.equal(paused.jobs[0].playedMs,300);
 assert.equal(paused.jobs[0].paused,true);
});
test("等待、放行、三闪、原地加速之后用 920ms 快掠，倍率不吞掉动画",()=>{
 const flight=buildFlight([{from:"a",to:"b",type:"wormhole",wormholeKind:"natural",spanLy:6,distanceLy:0,cost:1}],7);
 for(const rate of [1,100]){
   const prefs={pace:"standard",effects:"smart",rate} as const;
   const seconds=playbackDurations(flight,{...prefs,wormView:"rapid"}),fast=seconds[0];
   const start=initialState(flight);
   for(const [time,name] of [[.5,"worm-approach"],[4.08,"worm-entry"],[4.1,"worm-switch"],[5,"worm-switch"],[5.02,"worm-exit"]] as const){
     const state=playFor(start,seconds,time),frame=frameOf(state);
     assert.equal(frame.phase,name);
     if(time<4.09)assert.equal(frame.pathT,0);
     assert.ok(Math.abs(playbackLeft(state,seconds)-(fast-time))<1e-6);
   }
   assert.equal(playbackDurations(flight,{...prefs,wormView:"original",effects:"skip"})[0],fast);
   assert.deepEqual(playbackDurations(flight,{...prefs,wormView:"original"}),playbackDurations(flight,prefs));
 }
});
test("2.5D 穿越准确经过两处入口，倍率和快速掠过不干扰折跃",()=>{
 const api={exports:{} as any};
 runInNewContext(readFileSync(new URL("../public/navigation/engine.js",import.meta.url),"utf8"),{module:api});
 const {route,advance,frame,duration}=api.exports;
 const r=route(3,0),p=r.parts[1],fold=route(2,1).parts[2];
 assert.equal(duration(p,1,"full"),15);
 p.rapid=true;
 for(const rate of [1,100]){
   assert.equal(duration(p,rate,"smart"),5.81);
   const mid=advance(r,p.t,4.55,rate,"smart");
   assert.equal(frame(r,advance(r,p.t,3.9,rate,"smart")).f,p.from);
   assert.ok(Math.abs(frame(r,mid).f-(p.from+p.end)/2)<1e-7);
   assert.equal(advance(r,p.t,5.81,rate,"smart"),p.until);
 }
 assert.equal(duration(fold,1,"full"),8);
})
