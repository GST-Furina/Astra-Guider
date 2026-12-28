import test from "node:test";
import assert from "node:assert/strict";
import {arc, cruise, distance, flybyLegs, flybyProgress, sample} from "../src/core/flight-course.ts";

test("飞越 · 未选择飞越时保留原有停稳的耗时、燃料和定位",()=>{
  const route=["home","jupiter","io","mars","proxima","barnard"];
  const legs=flybyLegs(route,[]);
  for (const [k,leg] of legs.entries()) {
    const from=route[k],to=route[k+1];
    assert.deepEqual(leg,{...cruise(distance(from,to)),entry:0,exit:0,turnKg:0});
    assert.equal(flybyProgress(from,to,.37,leg),sample(arc(from,to,k),.37).fraction);
  }
});

test("飞越 · 顺向长航段保留过站速度，节省燃料和时间，终点强制停稳",()=>{
  const r=["home","saturn","uranus"];
  const [a,b]=flybyLegs(r,[true,true]);
  const [x,y]=flybyLegs(r,[false]);
  assert.equal(a.entry,0);
  assert.ok(a.exit>0);
  assert.equal(b.entry,a.exit);
  assert.equal(b.exit,0);
  assert.equal(b.turnKg,0);
  assert.ok(a.years+b.years<x.years+y.years);
  assert.ok(a.kg+b.kg<x.kg+y.kg);
});

test("飞越 · 改终点不重算前段，返航与短距离制动在出站段计耗",()=>{
  const [a,b]=flybyLegs(["home","earth","home"],[true]);
  const [x,y]=flybyLegs(["home","earth","moon"],[true]);
  assert.deepEqual(a,x);
  assert.equal(a.turnKg,0);
  assert.ok(b.turnKg>y.turnKg && y.turnKg>0);
  assert.ok(y.entry>0 && y.entry<x.exit);
  assert.ok(y.kg>y.turnKg);
  assert.equal(y.exit,0);
});

test("飞越 · 连续飞越后停靠，后段从静止起步，近距与星际定位连续单调",()=>{
  const r=["home","jupiter","europa","saturn","proxima","sirius","earth"];
  const legs=flybyLegs(r,[true,true,false,true,true]);
  assert.equal(legs[1].entry,legs[0].exit);
  assert.ok(legs[1].turnKg>0 && legs[1].exit>0);
  assert.equal(legs[2].exit,0);
  assert.equal(legs[3].entry,0);
  assert.equal(legs[3].turnKg,0);
  for (const [k,leg] of legs.entries()) {
    assert.ok(leg.kg>=leg.turnKg && leg.turnKg>=0 && leg.years>0);
    let previous=0;
    assert.equal(flybyProgress(r[k],r[k+1],0,leg),0);
    for (let i=1;i<=100;i++) {
      const f=flybyProgress(r[k],r[k+1],i/100,leg);
      assert.ok(Number.isFinite(f) && f>previous && f<=1);
      previous=f;
    }
    assert.equal(previous,1);
  }
});
