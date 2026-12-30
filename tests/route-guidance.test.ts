import {test} from "node:test";
import assert from "node:assert/strict";
import {buildFlight,initialState} from "../src/core/flight.ts";
import {planRoutes} from "../src/core/planner.ts";
import {addCorridors,aimCamera,playFor,playbackDurations,playbackLeft,rankCorridors,rates,standardGuidance} from "../src/core/route-guidance.ts";
import {worldToScreen} from "../src/core/camera.ts";
import {STARS} from "../src/data/catalog.ts";
import type {Segment} from "../src/core/router.ts";

const segment=(type:Segment["type"],i:number,d:number):Segment=>({
  type,from:String(i),to:String(i+1),distanceLy:d,spanLy:type==="wormhole"?8:0,cost:1,
});
const prefs={pace:"standard",effects:"smart",rate:1} as const;
const mixed=buildFlight([segment("cruise",0,4.246),segment("fold",1,2),
  {...segment("wormhole",2,0),wormholeKind:"natural"},
  {...segment("wormhole",3,0),wormholeKind:"stable"},segment("cruise",4,2)],23);
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<.00001,a+" vs "+b);

test("星际播放按距离分段压缩，标准档锚点可复核",()=>{
  for(const [ly,seconds] of [[4.246,90],[100,120],[10000,180]]){
    const f=buildFlight([segment("cruise",0,ly)],12);
    close(playbackDurations(f,prefs)[0],seconds);
  }
});
test("高倍速下折跃、黑洞和星门的最短时长，完整与跳过均只计一次",()=>{
  const times=(effects:"skip"|"full"|"smart")=>playbackDurations(mixed,{...prefs,rate:100,effects}).slice(1,4);
  assert.deepEqual(times("smart"),[1.5,3,2]);
  assert.deepEqual(times("full"),[8,15,10]);
  assert.deepEqual(times("skip"),[0,0,0]);
});
test("各档倍速的预估和实际播放一致，跨越多段时不会丢失时间",()=>{
  for(const rate of rates)for(const effects of ["smart","skip","full"] as const){
    const budget=playbackDurations(mixed,{...prefs,rate,effects}),s=initialState(mixed);
    const expected=budget.reduce((sum,x)=>sum+x,0);
    close(playbackLeft(s,budget),expected);
    const midway=playFor(s,budget,expected*.61);
    close(playbackLeft(midway,budget),expected*.39);
    close(playFor(playFor(s,budget,expected*.31),budget,expected*.30).t,midway.t);
    const done=playFor(midway,budget,expected*.39);
    assert.equal(done.arrived,true);
    assert.equal(playbackLeft(done,budget),0);
    assert.equal(playFor(midway,budget,Number.NaN),midway);
  }
});
test("高倍速跟随在扣除卡片后锚定舰位，限速旋转，锁定的倍率不被进近覆盖",()=>{
  const view={w:1280,h:720},rect={left:280,right:1180,top:80,bottom:610},vessel={x:3,y:4};
  for(const x of [-50,0,50])for(const arriving of [0,1]){
    const camera=aimCamera({cx:0,cy:0,scale:1},view,rect,{min:.05,max:160},8,vessel,
      {x,y:-5},{x,y:-1},20,.01,{...standardGuidance,auto:false,zoom:7},arriving);
    const p=worldToScreen(camera,view,vessel);
    close(p.x,730);close(p.y,80+530*.65);close(camera.scale,56);
    assert.ok(Math.abs(camera.angle!)<=Math.PI/300+1e-8);
  }
});
test("星际候选保留权限、出发点、终点和去重约束，按时间排序不改变原始推荐",()=>{
  const supplyStars=new Set<string>(),planetStars=new Set<string>();
  const o={radiusLy:9,wormholes:null,supplyStars,planetStars};
  const init=planRoutes(STARS,"sun","sirius",o);
  const plans=addCorridors(STARS,"sun","sirius",o,init);
  assert.ok(plans.length>=init.length&&plans.length>1&&plans.length<=5);
  const ids=new Set();
  for(const p of plans){
    assert.equal(p.segments[0].from,"sun");
    assert.equal(p.segments.at(-1)!.to,"sirius");
    assert.equal(p.wormholeCount,0);
    const path=["sun",...p.segments.map(s=>s.to)];
    assert.equal(new Set(path).size,path.length);
    ids.add(JSON.stringify(p.segments.map(s=>[s.to,s.type])));
  }
  assert.equal(ids.size,plans.length);
  const ranked=rankCorridors(plans,"time",p=>-plans.indexOf(p),supplyStars,planetStars);
  assert.deepEqual(ranked,[...plans].reverse());
  assert.deepEqual(plans.slice(0,init.length),init);
});

test("星际舰首朝上模式在切换、急转、暂停时仍与当前航段同向",()=>{
  const view={w:960,h:540},rect={left:280,right:920,top:80,bottom:500},vessel={x:3,y:4};
  for(const [x,y] of [[0,8],[0,-5],[20,0],[-5,7],[1,-100]])for(const dt of [0,1/60]){
    const camera=aimCamera({cx:0,cy:0,scale:1,angle:2.1,tilt:.68},view,rect,{min:.05,max:160},8,vessel,
      {x,y},{x:-80,y:50},20,dt,{...standardGuidance,style:"heading"},0);
    const p=worldToScreen(camera,view,vessel),next=worldToScreen(camera,view,{x:3+x,y:4+y});
    close(p.x,next.x);
    assert.ok(next.y<p.y);
    close(camera.tilt!,0);
  }
});
