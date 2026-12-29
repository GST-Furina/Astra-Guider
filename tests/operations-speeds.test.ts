import test from "node:test";
import assert from "node:assert/strict";
import {
  cr, elapsed, execute, fresh, legEnds, meetingRemaining, phase, playbackRates,
  playbackRemaining, previewMeeting, recoverPlayback, type State,
} from "../src/core/operations.ts";
import { pickupLeft } from "../src/core/dispatch.ts";

function fleet() {
  const base=execute(fresh("test",0,5),{op:"issue"},1);
  base.balance=cr(10000);
  return execute(base,{op:"issue"},2);
}
function parallel(){
  const a=execute(fleet(),{op:"book",mode:"remote",i:0,to:"earth"},3);
  return execute(a,{op:"book",mode:"remote",i:1,to:"mars"},3);
}
const progress=(s:State,t:number)=>s.jobs.map(j=>elapsed(j,t));

test("单舰独立、全局同步、恢复独立调速都从同一帧开始",()=>{
  const s=parallel();
  const [a,b]=s.jobs;
  const fast=execute(s,{op:"speed",n:a.id,speed:10},103);
  assert.deepEqual(progress(fast,203),[1100,200]);
  const both=execute(fast,{op:"speedAll",speed:10},203);
  assert.equal(both.globalSpeed,10);
  assert.throws(()=>execute(both,{op:"speed",n:b.id,speed:.5},204));
  assert.deepEqual(progress(both,303),[2100,1200]);
  const slow=execute(both,{op:"speedAll",speed:.25},303);
  assert.deepEqual(progress(slow,403),[2125,1225]);
  const back=execute(slow,{op:"speedIndependent"},403);
  assert.deepEqual(back.jobs.map(j=>j.speed),[10,1]);
  assert.deepEqual(progress(back,503),[3125,1325]);
  assert.equal(back.globalSpeed,undefined);
  assert.deepEqual(progress(s,503),[500,500]);
  assert.deepEqual(back.fleet,s.fleet);
  assert.equal(back.balance,s.balance);
});

test("全局倍速应用于后续新订单，离线恢复保留手动暂停及到站确认",()=>{
  const fast=execute(fleet(),{op:"speedAll",speed:50},3);
  const a=execute(fast,{op:"book",mode:"remote",i:0,to:"earth",offline:true,stops:["io"]},4);
  const b=execute(a,{op:"book",mode:"remote",i:1,to:"mars",startPaused:true},4);
  assert.deepEqual(b.jobs.map(j=>j.speed),[50,50]);
  const restored=recoverPlayback(b,"new","old",214,100000);
  const changed=execute(restored,{op:"speedAll",speed:100},100000);
  const [one,two]=changed.jobs;
  assert.equal(phase(one,100001),"stop");
  assert.equal(phase(two,100001),"paused");
  assert.equal(elapsed(one,100001),legEnds(one)[0]);
  assert.equal(elapsed(two,100001),0);
  const back=execute(changed,{op:"speedIndependent"},100002);
  assert.deepEqual(back.jobs.map(j=>j.speed),[1,1]);
  const resume=execute(back,{op:"continueLeg",n:one.id},110002);
  assert.equal(elapsed(resume.jobs[0],110012),legEnds(one)[0]+10);
});

test("8 档倍速中，计时、费用与一次性库存结算一致",()=>{
  const s=execute(fleet(),{op:"book",mode:"remote",i:0,to:"earth"},4);
  const {id,ms}=s.jobs[0];
  assert.deepEqual(playbackRates,[.25,.5,1,2,5,10,50,100]);
  const before=structuredClone(s);
  for(const speed of [0,-1,3,NaN,Infinity,250]) {
    assert.throws(()=>execute(s,{op:"speedAll",speed},4));
    assert.throws(()=>execute(s,{op:"speed",n:id,speed},4));
  }
  let settled: State|undefined;
  for(const speed of playbackRates) {
    const fast=execute(s,{op:"speed",n:id,speed},4);
    const eta=playbackRemaining(fast.jobs[0],4);
    assert.equal(eta,ms/speed);
    const arrival=4+Math.ceil(eta);
    assert.throws(()=>execute(fast,{op:"finish",n:id},arrival-1));
    const done=execute(fast,{op:"finish",n:id},arrival);
    assert.equal(done.log[0].voyage?.playedMs,eta);
    settled??=done;
    assert.deepEqual(done.fleet,settled.fleet);
    assert.equal(done.balance,settled.balance);
    assert.throws(()=>execute(done,{op:"finish",n:id},arrival+1));
  }
  assert.deepEqual(s,before);
});

test("会合双方联动调速，独立暂停，先到方等待后统一结算",()=>{
  const s=fleet();
  s.loc="earth";
  const {token}=previewMeeting(s,0,"mars",false,4);
  const booked=execute(s,{op:"meet",i:0,to:"mars",confirm:true,ticketToken:token},5);
  const [a,b]=booked.jobs;
  const hold=execute(booked,{op:"pause",n:b.id},10);
  const fast=execute(hold,{op:"speed",n:a.id,speed:100},20);
  assert.deepEqual(fast.jobs.map(j=>j.speed),[100,100]);
  assert.equal(meetingRemaining(fast.jobs,a.id,40),null);
  assert.equal(phase(fast.jobs[0],5000),"arrival");
  assert.throws(()=>execute(fast,{op:"finish",n:a.id},5000));
  assert.equal(fast.loc,s.loc);
  const resumed=execute(fast,{op:"resume",n:b.id},5001);
  const eta=meetingRemaining(resumed.jobs,a.id,5001)!;
  assert.equal(eta,(b.ms-5)/100);
  const end=5001+Math.ceil(eta);
  assert.throws(()=>execute(resumed,{op:"finish",n:a.id},end-1));
  const done=execute(resumed,{op:"finish",n:a.id},end);
  assert.equal(done.loc,"mars");
  assert.equal(done.fleet[0].dock,"mars");
  assert.equal(done.log.filter(l=>l.voyage?.meeting===a.id).length,2);
  assert.throws(()=>execute(done,{op:"finish",n:b.id},end+1));
});

test("接驾进度按当前倍速保存，掉线恢复不偷跑，到站后仍须登舰",()=>{
  const s=fleet();
  s.loc="saturn";
  const ride=execute(s,{op:"book",mode:"ride",to:"mars"},4);
  const j=ride.jobs[0],plan=j.dispatch!;
  j.session="last";
  const fast=execute(ride,{op:"speed",n:j.id,speed:5},104);
  const saved=recoverPlayback(fast,"other","last",204,2000);
  assert.equal(pickupLeft(saved.jobs[0],5000),plan.ms-600);
  assert.equal(pickupLeft(ride.jobs[0],4),plan.ms);
  const slow=execute(saved,{op:"speedAll",speed:.5},5000);
  const resumed=execute(slow,{op:"resumePickup",n:j.id},6000);
  const eta=playbackRemaining(resumed.jobs[0],6000);
  assert.equal(eta,(plan.ms-600)*2);
  assert.throws(()=>execute(resumed,{op:"board",n:j.id},6000+eta-1));
  assert.equal(elapsed(resumed.jobs[0],16000+eta),0);
  const boarded=execute(resumed,{op:"board",n:j.id},6000+eta);
  assert.equal(elapsed(boarded.jobs[0],6200+eta),100);
  assert.equal(boarded.jobs[0].playedMs,0);
});
