import test from "node:test";
import assert from "node:assert/strict";
import {available,canUndo,cr,day,execute,fresh,planPrice,premium,previewReroute,quote,restricted,ticketKey} from "../src/core/operations.ts";
import {runLab,newLab} from "../src/core/lab.ts";
import {transferred} from "../src/core/market.ts";
import {repairQuote} from "../src/core/yard.ts";
function setup(){
 const s=execute(fresh("test",0,3),{op:"issue"},1);
 s.balance=cr(5000);
 return s;
}
test("P1-01 expired blocked retirement can be unlocked without erasing assets",()=>{
 for(const patch of [{insured:true},{bought:1},{dock:"earth"},{antiNg:1},{fold:true},{spares:1},{stored:true},{}]){
  const s=setup(),v=s.fleet[0];
  Object.assign(v,patch,{retire:2});
  if(!Object.keys(patch).length)s.debt=1n;
  assert.throws(()=>execute(s,{op:"remove"},3));
  assert.ok(canUndo(s,0,3));
  const a=execute(s,{op:"undo"},3);
  assert.deepEqual(a.fleet[0],{...v,retire:0});
 }
});
test("P1-02 holds cannot be overwritten or split into negative fares",()=>{
 const a=runLab(newLab(0),{op:"book",mode:"ride",to:"earth"},1);
 assert.throws(()=>runLab(a,{op:"labFunds",name:"0",to:"10"},2),/holds/);
 const b=setup();
 b.balance=0n;b.iuc=cr(5000);
 b.jobs.push({...quote(b,"remote",0,"earth",false,2),fee:cr(1)});
 assert.ok(available(b)<0n);
 assert.throws(()=>execute(b,{op:"book",mode:"ride",to:"earth",combine:true},3),/Holds/);
});
test("24h deadline, archived model cooldown independent of log",()=>{
 const a=execute(setup(),{op:"retire"},2);
 assert.throws(()=>execute(a,{op:"undo"},day+2));
 const b=execute(a,{op:"remove"},day+2);
 b.log=[];
 assert.throws(()=>execute(b,{op:"issue"},day+3));
 assert.equal(execute(b,{op:"issue"},31*day+2).fleet.length,1);
});
test("reject dirty fuel and preserve 1 ng through exam",()=>{
 const a=setup();a.fleet[0].bought=.0000001;
 assert.throws(()=>execute(a,{op:"sellAll",confirm:true},3));
 a.anti=.000001;
 assert.equal(execute(a,{op:"exam",n:5,confirm:true},3).anti,1.000001);
});
test("transfer retains anonymous claim surcharge",()=>{
 const v=setup().fleet[0];
 v.services=[{health:70,at:1,age:2,covered:true,fee:cr(9)}];
 const w=transferred(v);
 assert.equal(premium(w),premium(v));
 assert.equal(w.services![0].fee,0n);
 assert.equal(w.services![0].claimed,true);
});
test("upgrades apply remaining paid plan value once",()=>{
 const a=execute(setup(),{op:"subscribe",to:"1",n:100},2);
 const b=execute(a,{op:"refresh"},2+5*day);
 assert.equal(planPrice(b,2,100).credit,cr(1));
 const c=execute(b,{op:"subscribe",to:"2",n:100},b.clock);
 assert.equal(c.valid,c.years+100);
 assert.equal(c.balance,b.balance-cr(4)+cr(.5));
 assert.throws(()=>execute(c,{op:"subscribe",to:"1",n:100},c.clock));
});
test("reward lots survive both exchange directions and mixed cancellation",()=>{
 let s=execute(fresh("test",0),{op:"starter"},1);
 s=execute(s,{op:"exchange",n:9.999999,confirm:true},2);
 assert.throws(()=>execute(s,{op:"reverse",n:1},3));
 s=execute(s,{op:"reverse",n:.000001,confirm:true},3);
 assert.equal(restricted(s,"cr"),cr(.000002));
 s=execute(s,{op:"book",mode:"ride",to:"earth",combine:true},4);
 s=execute(s,{op:"cancel",n:s.jobs[0].id},5);
 assert.equal(restricted(s,"iuc"),s.iuc);
 assert.equal(restricted(s,"cr"),s.balance);
});
test("ticket locks route and offline flag at identical fare",()=>{
 const a=setup(),j=quote(a,"pilot",0,"earth",false,2);
 assert.throws(()=>execute(a,{op:"book",mode:"pilot",to:"earth",offline:true,ticketToken:ticketKey(j,false)},3),/Fare/);
});
test("private reroute at stop preserves flown prefix and does not move passenger early",()=>{
 let s=execute(setup(),{op:"book",mode:"pilot",stops:["earth"],to:"europa"},2);
 const n=s.jobs[0].id;
 s=execute(s,{op:"skipLeg",n},3);
 s=execute(s,{op:"redirect",n,to:"mars",confirm:true,ticketToken:previewReroute(s,n,"mars",4).token},4);
 assert.equal(s.loc,"home");assert.deepEqual(s.jobs[0].stops,["earth"]);
 s=execute(s,{op:"skip",n},5);
 s=execute(s,{op:"finish",n},6);
 assert.equal(s.loc,"mars");assert.equal(s.fleet[0].dock,"mars");
});
test("overseas custody is local and non-replayable",()=>{
 const a=setup(),v=a.fleet[0];v.dock="station-tianshu";v.antiNg=9;
 const b=execute(a,{op:"depositAM",confirm:true},2);
 b.fleet[0].dock="supply-altair";
 assert.throws(()=>execute(b,{op:"collectAM",confirm:true},3));
 b.fleet[0].dock=v.dock;
 const c=execute(b,{op:"collectAM",confirm:true},4);
 assert.equal(c.fleet[0].antiNg,9);
 assert.throws(()=>execute(c,{op:"collectAM",confirm:true},5));
});
test("IUC refill applies fuel discount without debiting CR",()=>{
 const a=setup();a.fleet[0].gift=999000;a.iuc=cr(4);
 const b=execute(a,{op:"refillIUC",confirm:true},2);
 assert.equal(b.balance,a.balance);assert.equal(b.iuc,cr(.872));
});
test("term cover expires, mission cover is capped at completed damage",()=>{
 const a=execute(setup(),{op:"termCover",confirm:true},2);
 assert.equal(execute(a,{op:"refresh"},2+10*day).fleet[0].insured,false);
 let b=execute(setup(),{op:"missionCover",confirm:true},2);
 b=execute(b,{op:"book",mode:"pilot",to:"earth"},3);
 const n=b.jobs[0].id;
 b=execute(b,{op:"skip",n},4);
 b=execute(b,{op:"finish",n},5);
 const v=b.fleet[0], benefit=repairQuote(v).benefit;
 assert.ok(benefit>0n);v.health-=5;
 assert.equal(repairQuote(v).benefit,benefit);
});

import {distance} from "../src/core/operations.ts";
import {planPort,portToken} from "../src/core/ports.ts";
test("scheduled shipment reserves source stock and charges once after transit",()=>{
 const a=setup(),supplier="supply-altair",delay=60000;
 Object.assign(a.fleet[0],{dock:"station-tianshu",gift:999000});
 const o=planPort(a,0,"both",2,supplier,delay,distance);
 const b=execute(a,{op:"orderPort",confirm:true,supplier,delay,portQuote:portToken(o)},2);
 assert.ok(o.freight!>0n);
 assert.equal(b.stocks![supplier].fuel,79000);
 const finish={op:"finishPort",confirm:true,n:o.id};
 assert.throws(()=>execute(b,finish,o.start+o.ms-1));
 const c=execute(b,finish,o.start+o.ms);
 assert.equal(c.fleet[0].bought,1000);
 assert.equal(c.balance,a.balance-o.price);
 assert.throws(()=>execute(c,finish,c.clock));
 const cancelled=execute(b,{op:"cancelPort",n:o.id},1000);
 assert.equal(cancelled.stocks![supplier].fuel,80000);
 assert.equal(available(cancelled),a.balance);
 b.fleet[0].gift=1000000;
 assert.throws(()=>execute(b,finish,o.start+o.ms));
 assert.equal(available(execute(b,{op:"cancelPort",n:o.id},o.start+o.ms)),a.balance);
});
test("a port contract is account scoped even during delivery",()=>{
 const a=setup(); Object.assign(a.fleet[0],{dock:"station-tianshu",gift:999000});
 const o=planPort(a,0,"both",2);
 const b=execute(a,{op:"orderPort",confirm:true,portQuote:portToken(o)},2);
 const c=execute(b,{op:"contract",confirm:true},3);
 assert.equal(c.contracts!["station-tianshu"],3+30*day);
 assert.equal(c.portOrders![0].price,o.price);
});
