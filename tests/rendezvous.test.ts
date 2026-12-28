import test from "node:test";
import assert from "node:assert/strict";
import { fresh, execute, quote, previewMeeting, available, cr, day, phase, recoverPlayback,
  previewQueue, previewReroute, type State } from "../src/core/operations.ts";
import { pickupLeft } from "../src/core/dispatch.ts";
import { subject } from "../src/core/locator.ts";
import { kg6 } from "../src/core/energy.ts";

function base(){
  const s=execute(fresh("test",1,3),{op:"issue"},2);
  s.balance=cr(50000);
  s.loc="earth";
  s.fleet[0].dock="europa";
  return s;
}
function meet(s:State,to:string,offline=false){
  const {token}=previewMeeting(s,0,to,offline,3);
  return execute(s,{op:"meet",i:0,to,offline,confirm:true,ticketToken:token},4);
}

for(const to of ["europa","earth","mars"]){
  test("Rendezvous at "+to+" reserves both sides and settles each real leg once",()=>{
    const s=base(), booked=meet(s,to), [person,craft]=booked.jobs;
    const n=booked.jobs.find(j=>!j.waiting)!.id;
    assert.equal(!!person.waiting,to==="earth");
    assert.equal(!!craft.waiting,to==="europa");
    assert.equal(subject(booked,-1).trip?.id,person.waiting?undefined:person.id);
    assert.equal(subject(booked,0).trip?.id,craft.waiting?undefined:craft.id);
    assert.equal(available(booked),s.balance-person.fee);
    assert.equal(booked.balance,s.balance);
    assert.throws(()=>execute(booked,{op:"book",mode:"ride",to:"saturn"},6));
    assert.throws(()=>execute(booked,{op:"book",mode:"remote",to:"saturn"},6));
    assert.throws(()=>execute(booked,{op:"finish",n},6));
    assert.throws(()=>execute(booked,{op:"cancel",n},6));
    const arrived=execute(booked,{op:"skip",n},7);
    assert.equal(arrived.loc,s.loc);
    assert.equal(arrived.fleet[0].dock,s.fleet[0].dock);
    const end=execute(arrived,{op:"finish",n},8);
    assert.equal(end.loc,to);
    assert.equal(end.fleet[0].dock,to);
    assert.equal(end.jobs.length,0);
    assert.equal(end.balance,available(booked));
    assert.equal(end.log.filter(e=>e.voyage?.meeting===person.id).length,to==="mars"?2:1);
    assert.throws(()=>execute(end,{op:"finish",n},9));
    const normal=execute(booked,{op:"finish",n},day);
    assert.equal(normal.balance,end.balance);
    assert.deepEqual(normal.fleet,end.fleet);
    if(craft.waiting)assert.deepEqual(s.fleet,end.fleet);
    if(person.waiting)assert.ok(Math.abs(end.years-(8-1)*10/day)<1e-15);
    assert.equal(end.fleet[0].gift,kg6(s.fleet[0].gift-craft.kg));
  });
}

test("Meeting cannot bypass changed terms, low balance, unavailable ship or a single early arrival",()=>{
  const s=base(), token=previewMeeting(s,0,"mars",false,4).token;
  assert.throws(()=>execute(s,{op:"meet",i:0,to:"mars",offline:true,confirm:true,ticketToken:token},5));
  assert.throws(()=>meet({...s,balance:0n},"mars"));
  const unavailable=structuredClone(s);
  unavailable.fleet[0].stored=true;
  assert.throws(()=>meet(unavailable,"europa"));
  let pair=meet(s,"mars",true);
  const [a,b]=pair.jobs;
  pair=execute(pair,{op:"pause",n:b.id},9);
  assert.equal(phase(pair.jobs[0],day),"arrival");
  assert.throws(()=>execute(pair,{op:"finish",n:a.id},day));
  assert.throws(()=>previewQueue(pair,b.id,"saturn",day));
  assert.throws(()=>previewReroute(pair,b.id,"saturn",day));
  const staged=execute(pair,{op:"skip",n:a.id},day);
  staged.fleet[0].gift=0;
  const before=structuredClone(staged);
  assert.throws(()=>execute(staged,{op:"finish",n:a.id},day));
  assert.deepEqual(staged,before);
});

test("Pickup waits for the carrier, honors offline setting and reuses its final dock",()=>{
  const s=base();s.loc="saturn";
  const booked=execute(s,{op:"book",mode:"ride",to:"mars"},4),j=booked.jobs[0],n=j.id;
  const plan=j.dispatch!;
  assert.ok(plan.ms>2000);
  assert.throws(()=>execute(booked,{op:"board",n},5));
  assert.throws(()=>execute(booked,{op:"skip",n},5));
  j.session="last";
  const stopped=recoverPlayback(booked,"new","last",1004,day);
  assert.equal(pickupLeft(stopped.jobs[0],day),plan.ms-1000);
  assert.equal(stopped.jobs[0].paused,true);
  assert.equal(pickupLeft(j,4),plan.ms);
  const resumed=execute(stopped,{op:"resumePickup",n},day);
  const arrival=day+plan.ms-1000;
  assert.throws(()=>execute(resumed,{op:"board",n},arrival-1));
  const boarded=execute(resumed,{op:"board",n},arrival);
  assert.equal(boarded.jobs[0].dispatch?.metAt,arrival);
  assert.equal(subject(boarded,-1).trip?.from,"saturn");
  const done=execute(boarded,{op:"finish",n},day*2);
  assert.equal(done.carriers?.[plan.id],"mars");
  assert.equal(done.log[0].voyage?.pickup,j.pickup);
  const next=quote(done,"ride",0,"earth",false,day*2);
  assert.equal(next.dispatch?.id,plan.id);
  assert.equal(next.dispatch?.ms,0);
  const offline=execute(s,{op:"book",mode:"ride",to:"mars",offline:true},4);
  assert.equal(pickupLeft(recoverPlayback(offline,"new","last",1004,day).jobs[0],day),0);
  assert.equal(subject(offline,-1).trip,undefined);
  const fast=execute(booked,{op:"skipPickup",n},5);
  assert.equal(fast.jobs[0].boarded,false);
  const cancelled=execute(fast,{op:"cancel",n},6);
  assert.equal(cancelled.balance,s.balance-j.pickup);
  assert.equal(cancelled.loc,s.loc);
});

test("Default offline preference is local, new orders can override it",()=>{
  const s=base(), next=execute(s,{op:"offlineDefault",offline:true},5);
  assert.ok(next.offlineDefault);
  assert.ok(!s.offlineDefault);
  assert.equal(execute(next,{op:"book",mode:"ride",to:"mars"},6).jobs[0].offline,true);
  assert.equal(execute(next,{op:"book",mode:"ride",to:"mars",offline:false},6).jobs[0].offline,false);
  assert.throws(()=>execute(next,{op:"offlineDefault"},6));
});

test("跨星系接驾中途取消只结算实际比例，抵达未登舰保留接驾舰位置",()=>{
  const s=base();
  s.loc="proxima";s.balance=cr(1);s.iuc=cr(100000);
  const booked=execute(s,{op:"book",mode:"ride",to:"earth",combine:true},4);
  const j=booked.jobs[0],n=j.id,d=j.dispatch!;
  assert.ok(d.surcharge>0 && j.split>0n);
  const part=execute(booked,{op:"cancel",n},4+Math.floor(d.ms/2));
  const paid=part.log[0].voyage!.pickup!;
  assert.ok(paid>cr(0.02) && paid<j.pickup);
  assert.equal(s.balance+s.iuc-part.balance-part.iuc,paid);
  assert.equal(part.carriers?.[d.id],undefined);
  assert.equal(part.loc,"proxima");
  const ready=execute(booked,{op:"cancel",n},4+d.ms);
  assert.equal(ready.log[0].voyage?.pickup,j.pickup);
  assert.equal(ready.carriers?.[d.id],s.loc);
  assert.throws(()=>execute(part,{op:"cancel",n},day));
});
