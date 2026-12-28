import test from "node:test";
import assert from "node:assert/strict";
import {execute,cr,day,fresh,premium,available} from "../src/core/operations.ts";
import {planPort,market,portToken} from "../src/core/ports.ts";
function pilot(){
  const s=execute(fresh("pilot",0,2),{op:"issue"},1);
  s.balance=cr(90);
  return s;
}
test("HOME custody conserves nanograms and blocks replay",()=>{
  const s=pilot();
  s.anti=.000002;
  s.fleet[0].antiNg=1;
  const move={op:"custody",confirm:true};
  assert.throws(()=>execute(s,{op:"custody"},2));
  const a=execute(s,move,2);
  assert.equal(a.anti,.000003);
  assert.equal(a.fleet[0].antiNg,0);
  assert.throws(()=>execute(a,move,3));
  s.fleet[0].dock="earth";
  assert.throws(()=>execute(s,move,2));
});
test("Risk premium, cancellation, no implicit benefit or refund",()=>{
  const s=pilot(), v=s.fleet[0];
  assert.equal(premium(v),cr(2));
  v.fold=true; v.dock="station-tianshu"; v.totalYears=5;
  assert.ok(premium(v)>cr(2));
  const a=execute(s,{op:"cover"},2);
  assert.equal(s.balance-a.balance,premium(v));
  assert.throws(()=>execute(a,{op:"cover"},3));
  const b=execute(a,{op:"endCover",confirm:true},3);
  assert.equal(b.balance,a.balance);
  assert.equal(b.fleet[0].coverHealth,undefined);
  assert.equal(b.fleet[0].insured,false);
});
test("Fractional paid fuel liquidation never credits restricted stock",()=>{
  const s=pilot();
  Object.assign(s.fleet[0],{gift:99,bought:.000001});
  const sell={op:"sellAll",confirm:true};
  const a=execute(s,sell,2);
  assert.equal(a.balance-s.balance,2800000n);
  assert.equal(a.fleet[0].gift,99);
  assert.throws(()=>execute(a,sell,3));
});
test("Retirement rechecks debt after grace period and keeps permanent history",()=>{
  const a=execute(pilot(),{op:"retire"},2);
  const remove={op:"remove"};
  assert.throws(()=>execute(a,remove,day+1));
  a.debt=1n;
  assert.throws(()=>execute(a,remove,day+2));
  a.debt=0n;
  const b=execute(a,remove,day+2);
  assert.equal(b.retired![0].vessel.serial,a.fleet[0].serial);
  assert.equal(b.fleet.length,0);
  assert.throws(()=>execute(b,{op:"issue"},31*day+1));
  assert.equal(execute(b,{op:"issue"},31*day+2).fleet.length,1);
});
const station="station-tianshu";
function portPilot(){
  const s=pilot();
  Object.assign(s.fleet[0],{dock:station,gift:100});
  s.stocks={[station]:{day:0,fuel:2000,power:1}};
  return s;
}
test("Contract is port specific, paid once and expires exactly",()=>{
  const s=portPilot(), cmd={op:"contract",confirm:true};
  assert.equal(market(s,station,1)!.demand,120);
  const a=execute(s,cmd,2);
  assert.equal(a.balance,cr(89));
  assert.throws(()=>execute(a,cmd,3));
  a.stocks![station].day=30;
  assert.equal(market(a,station,30*day+1)!.demand,100);
  assert.equal(market(a,station,30*day+2)!.demand,120);
});
test("Ending a contract leaves the price and reservation intact",()=>{
  const a=execute(portPilot(),{op:"contract",confirm:true},2);
  const q=planPort(a,0,"small",3);
  const b=execute(a,{op:"orderPort",fill:"small",confirm:true,portQuote:portToken(q)},3);
  const c=execute(b,{op:"endContract",confirm:true},4);
  assert.equal(available(c),cr(89)-q.price);
  const d=execute(c,{op:"finishPort",n:q.id,confirm:true},60000);
  assert.equal(d.balance,available(c));
  assert.equal(d.fleet[0].bought,1000);
});
