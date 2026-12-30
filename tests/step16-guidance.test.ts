import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {changeNextLane,upcomingLanes,approveBypass,profileOf,journey,speedTable,sampleCourse,arrivalTime} from "../src/core/solar-course.ts";
import {fleetCourse,fleetPosition} from "../src/core/fleet-guidance.ts";
import {execute, fresh, cr, legEnds, phase} from "../src/core/operations.ts";
import {frame} from "../src/core/locator.ts";

const code=readFileSync(new URL("../public/navigation/engine.js",import.meta.url),"utf8");
const {bypassLine,track}=runInNewContext(code+"\nmodule.exports",{module:{exports:{}}});
test("旁路保留分流前和会合后的完整位置及切线，绕行中角度连续",()=>{
  const base=track([[0,40],[130,16],[300,4],[390,0]]);
  for(const side of [-1,1]){
    const alt=bypassLine(base,side);
    for(const f of [0,.09,.35,.38,.81,.9,1])assert.deepEqual(alt.at(f),base.at(f));
    assert.ok((alt.at(.595).y-base.at(.595).y)*side>25);
    for(let i=1;i<=2000;i++)assert.ok(Math.abs(alt.at(i/2000).heading-alt.at((i-1)/2000).heading)<.03);
  }
});
test("本地预警可复现，只有当前航道在分流前能通过确认，其他航段与交会时刻不变",()=>{
  const path=["home","europa","mars"];
  let critical=0,quiet=0;
  for(let i=0;i<200;i++){
    const p=profileOf({},Date.UTC(2026,1,1+i));
    const [leg,second]=journey(path,p);
    const t=leg.seconds*.25;
    const f=sampleCourse(speedTable(leg),.25);
    assert.ok(f>.045&&f<.36);
    assert.equal(approveBypass(path,p,0,t,"fake"),undefined);
    assert.equal(approveBypass(path,p,0,leg.seconds*.8,leg.laneId),undefined);
    const next=approveBypass(path,p,0,t,leg.laneId);
    if(!leg.warning){quiet++;assert.equal(next,undefined);continue}
    if(leg.warning===2)critical++;
    assert.ok(next);
    const restored=profileOf(JSON.parse(JSON.stringify(next)));
    assert.deepEqual(journey(path,restored)[0],{...leg,bypassed:true});
    assert.equal(approveBypass(path,restored,0,t,leg.laneId),undefined);
    assert.deepEqual(journey(path,next)[1],second);
    assert.equal(arrivalTime(path,next),arrivalTime(path,p));
  }
  assert.ok(critical>0&&quiet>160);
  assert.deepEqual(profileOf({bypasses:[1,1,-1,.2,13,"4"]}).bypasses,[1]);
});
test("下一段换线只接受对应航段的备选，保留推进方式、当前进度与历史旁路",()=>{
  const path=["home","europa","mars","earth"];
  const p=profileOf({overrides:[{leg:1,drive:2,variant:0}],bypasses:[0]}, Date.UTC(2026,2,1));
  const rows=journey(path,p);
  const choices=upcomingLanes(path,p,0);
  assert.equal(choices.length,3);
  assert.ok(choices.every((r,i)=>r.start===rows[1].start&&(!i||r.warning>=choices[i-1].warning)));
  for(const row of choices){
    const changed=changeNextLane(path,p,0,row.laneId);
    if(row.variant===0){assert.equal(changed,undefined);continue}
    assert.ok(changed);
    assert.deepEqual(changed.bypasses,[0]);
    const after=journey(path,profileOf(JSON.parse(JSON.stringify(changed))));
    assert.deepEqual(after[0],rows[0]);
    assert.deepEqual(after[1],row);
    assert.equal(after[1].drive,2);
    assert.equal(after[2].variant,rows[2].variant);
    assert.notEqual(after[2].start,rows[2].start);
  }
  assert.equal(changeNextLane(path,p,0,"fake"),undefined);
  assert.equal(changeNextLane(path,p,2,rows[1].laneId),undefined);
  assert.deepEqual(journey(path,p),rows);
});
test("私舰导航复用实际经停边界、倍速、暂停和交付状态，只读试算不改变订单",()=>{
  const a=execute(fresh("captain",0,5),{op:"issue"},1);
  a.balance=cr(10000);
  const s=execute(a,{op:"book",mode:"pilot",to:"earth",stops:["io"]},10);
  const j=s.jobs[0];
  const before=structuredClone(j),rows=fleetCourse(j),ends=legEnds(j);
  assert.equal(rows.length,2);
  assert.equal(rows[0].seconds,ends[0]/1000);
  for(const rate of [1,5,100]){
    const moving={...j,speed:rate};
    for(const u of [.1,.4,.7,.91]){
      const now=j.start+u*j.ms/rate,f=fleetPosition(moving,now),loc=frame(moving,now);
      assert.equal(f.leg,loc.leg);
      assert.ok(Math.abs(sampleCourse(rows[f.leg].table,f.progress)-loc.progress)<.001);
    }
    const paused={...moving,paused:true,elapsed:j.ms*.3};
    assert.deepEqual(fleetPosition(paused,123),fleetPosition(paused,9999999));
    assert.equal(fleetPosition(moving,j.start+j.ms).state,phase(moving,j.start+j.ms));
  }
  assert.deepEqual(j,before);
});
