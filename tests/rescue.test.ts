import { yardPlan, yardToken } from "../src/core/yard.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { available, cr, execute, fresh, quote, type State } from "../src/core/operations.ts";
import { allowances, planRescue, repairQuote, rescueFrame, rescuePosition, rescueToken, type Service } from "../src/core/rescue.ts";

function scenario() {
  let s = execute(fresh("a",0,2),{op:"issue"},1);
  s = execute(s,{op:"issue"},2);
  s.balance = cr(500);
  Object.assign(s.fleet[0],{dock:"europa", health:99});
  return s;
}
function send(s:State,service:Service="tow",helper=-1,i=0) {
  const now = s.clock+1;
  const r = planRescue(s,i,service,helper,now);
  return execute(s,{op:"dispatchRescue",i,service,helper,confirm:true,rescueQuote:rescueToken(r)},now);
}
function settle(s:State,n=s.rescues![0].id,delay=100000) {
  return execute(s,{op:"settleRescue",n,confirm:true},s.clock+delay);
}
test("报价变化、重复受理、提前确认及出发后撤销均拒绝",()=>{
  const s=scenario();
  assert.throws(()=>execute(s,{op:"dispatchRescue",confirm:true,rescueQuote:"old"},3));
  const a=send(s), r=a.rescues![0];
  assert.throws(()=>send(a));
  assert.throws(()=>settle(a,r.id,100));
  assert.throws(()=>execute(a,{op:"cancelRescue",n:r.id},a.clock+4000));
  assert.equal(a.used,0);
  const b=execute(a,{op:"cancelRescue",n:r.id},a.clock+3999);
  assert.deepEqual(b.fleet,s.fleet);
  assert.equal(b.used,0);
  assert.equal(available(b),s.balance);
});
test("预留最后一次舰长额度，次单使用账户额度，跨月确认不占新月",()=>{
  const s=scenario();
  s.used=29;
  Object.assign(s.fleet[1],{dock:"mars",health:99});
  const a=send(send(s),"tow",-1,1);
  assert.deepEqual(a.rescues!.map(r=>r.source),["captain","platform"]);
  assert.deepEqual(allowances(a,a.clock),{month:"1970-01",captain:0,platform:0});
  const b=settle(a);
  assert.equal(b.used,30);
  const c=settle(b,b.rescues![0].id,32*86400000);
  assert.equal(c.platformUsed+c.used,0);
  assert.equal(allowances(c,c.clock).platform,1);
});
test("应急欠款只记一次，跳过动画不结算，人员不跟随拖航",()=>{
  const s=scenario();
  Object.assign(s,{used:30,platformUsed:1,balance:cr(3),loc:"io"});
  const a=send(s), n=a.rescues![0].id;
  assert.equal(available(a),0n);
  const b=execute(a,{op:"skipRescue",n},a.clock+1);
  assert.equal(b.balance,cr(3));
  assert.equal(b.fleet[0].dock,"europa");
  const c=settle(structuredClone(b),n,1);
  assert.deepEqual([c.loc,c.fleet[0].dock,c.balance,c.debt],["io","home",0n,cr(42)]);
  assert.throws(()=>settle(c,n));
});
test("赠送燃料受限，同一事故补能和拖航共享一次保障",()=>{
  const s=scenario();
  Object.assign(s.fleet[0],{gift:0,power:2.4});
  const a=settle(send(s,"supply"));
  assert.ok(a.fleet[0].gift>0);
  assert.equal(a.fleet[0].bought,0);
  assert.equal(a.fleet[0].power,2.88);
  assert.throws(()=>send(a,"supply"));
  const b=send(a);
  assert.equal(b.rescues![0].source,"followup");
  assert.equal(settle(b).used,1);
});
test("全价补能计入实购，后续只付拖航费",()=>{
  const s=scenario();
  Object.assign(s,{used:30,platformUsed:1});
  s.fleet[0].gift=0;
  const a=settle(send(s,"supply"));
  assert.ok(a.fleet[0].bought>0);
  assert.equal(send(a).rescues![0].due,cr(30));
});
test("支援舰与求救舰均锁定，定位分段，确认后才扣实际燃料",()=>{
  const s=scenario();
  assert.throws(()=>send(s,"tow",0));
  const a=send(s,"tow",1), r=a.rescues![0];
  for(const i of [0,1]) {
    assert.throws(()=>quote(a,"remote",i,"mars",false,a.clock));
    assert.throws(()=>execute(a,{op:"cover",i},a.clock+1));
  }
  const t=r.start+4000+r.stages[2]/2;
  assert.equal(rescuePosition(r,1,"home",t).progress,0.5);
  assert.equal(rescuePosition(r,0,"europa",t).progress,0);
  const end=r.start+r.stages.reduce((a,b)=>a+b,0);
  assert.equal(rescueFrame(r,end).ready,true);
  for(const i of [0,1]) assert.equal(rescuePosition(r,i,a.fleet[i].dock,end-r.stages[5]/2).progress,0.5);
  const b=settle(a);
  assert.equal(b.fleet[1].gift,1e6-r.burn);
  assert.equal(b.used,0);
  assert.equal(b.balance,s.balance);
  assert.deepEqual(b.fleet.map(v=>v.dock),["home","home"]);
});
test("支援不足不会消耗资源或次数",()=>{
  const s=scenario();
  s.fleet[1].gift=0;
  const before=structuredClone(s);
  assert.throws(()=>send(s,"tow",1));
  assert.deepEqual(s,before);
});
test("维修险排除已有损伤，只赔一次，保留旧保单",()=>{
  const s=scenario();
  const a=execute(s,{op:"cover"},3);
  assert.equal(repairQuote(a.fleet[0]).benefit,0n);
  a.fleet[0].health=90;
  const q=yardPlan(a,0,4);
  const pending=execute(a,{op:"repair",confirm:true,yardQuote:yardToken(q)},4);
  const b=execute(pending,{op:"finishYard",n:q.id,confirm:true},4+q.ms);
  assert.equal(b.balance,a.balance-cr(0.1));
  assert.equal(b.log.find(x=>x.claim)?.claim?.benefit,cr(0.9));
  assert.throws(()=>yardPlan(b,0,b.clock+1));
  s.fleet[0].insured=true;
  assert.equal(repairQuote(s.fleet[0]).benefit,cr(0.1));
});
