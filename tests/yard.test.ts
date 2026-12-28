import test from "node:test";
import assert from "node:assert/strict";
import { available,cr,execute,fresh,quote,type State } from "../src/core/operations.ts";
import { damageOf,wear,yardFrame,yardPlan,yardToken } from "../src/core/yard.ts";
import { planRescue } from "../src/core/rescue.ts";

function setup(health=80) {
  const s=execute(fresh("pilot",0,2),{op:"issue"},1);
  s.fleet[0].health=health;
  s.balance=cr(100);
  return s;
}
function book(s:State) {
  const q=yardPlan(s,0,s.clock+1);
  return execute(s,{op:"repair",confirm:true,yardQuote:yardToken(q)},q.start);
}
function finish(s:State,n=s.yardOrders![0].id) {
  return execute(s,{op:"finishYard",n,confirm:true},s.clock+120000);
}
test("旧存档保持总损伤，推进、供电和舰体分项累积",()=>{
  const v=setup(90).fleet[0];
  const before=damageOf(v);
  for (const key of ["drive","power","hull"] as const) wear(v,1,key);
  const d=damageOf(v);
  assert.equal(d.drive+d.power+d.hull,100-v.health);
  assert.equal(d.drive,before.drive+1);
  assert.equal(d.power,before.power+1);
  assert.equal(d.hull,before.hull+1);
});
test("审核期撤销全额解冻，开工后不可撤销或提前结算",()=>{
  const s=setup(),a=book(s),o=a.yardOrders![0];
  assert.equal(available(a),s.balance-cr(2));
  assert.equal(yardFrame(o,o.start+o.reviewMs).phase,"work");
  const b=execute(a,{op:"cancelYard",n:o.id},o.start+o.reviewMs-1);
  assert.equal(available(b),s.balance);
  assert.deepEqual(s.fleet,b.fleet);
  assert.throws(()=>execute(a,{op:"cancelYard",n:o.id},o.start+o.reviewMs));
  assert.throws(()=>execute(a,{op:"finishYard",n:o.id,confirm:true},o.start+o.ms-1));
  assert.throws(()=>finish(b,o.id));
});
test("重建保留原编号、改件、能源、历史，重复结算失败",()=>{
  const s=setup(0),v=s.fleet[0];
  Object.assign(v,{name:"Ark",fold:true,bought:9,gift:12345,power:6,antiNg:42,spares:2,age:408,
    services:[{at:0,age:41,health:90,covered:false,fee:cr(1)}]});
  const a=book(s),b=finish(structuredClone(a)),w=b.fleet[0];
  assert.equal(b.balance,cr(90));
  assert.equal(w.services?.length,2);
  assert.equal(w.services?.[1].order?.rebuild,true);
  assert.deepEqual({...w,services:v.services},{...v,health:100,age:0});
  assert.throws(()=>finish(b,a.yardOrders![0].id));
});
test("严重损伤先拖航，普通损伤允许驻地维修",()=>{
  const s=setup(20);
  s.fleet[0].dock="mars";
  assert.throws(()=>book(s));
  assert.equal(planRescue(s,0,"tow",-1,2).destination,"station-tianshu");
  s.fleet[0].dock="station-tianshu";
  assert.ok(yardPlan(s,0,2).rebuild);
  s.fleet[0].dock="mars";
  s.fleet[0].health=21;
  assert.equal(yardPlan(s,0,2).rebuild,false);
});
test("工单锁定航行、救援、发电和重复申请",()=>{
  const a=book(setup());
  assert.throws(()=>quote(a,"remote",0,"mars",false,3));
  assert.throws(()=>book(a));
  assert.throws(()=>execute(a,{op:"battery",n:1},3));
  assert.throws(()=>execute(a,{op:"store"},3));
  assert.throws(()=>execute(a,{op:"name",name:"B"},3));
  assert.throws(()=>planRescue(a,0,"tow",-1,3));
});
test("周期维护不消耗保单，超期不强制报废",()=>{
  const a=setup(100);
  assert.throws(()=>book(a));
  a.fleet[0].age=120;
  a.fleet[0].insured=true;
  const b=finish(book(a));
  assert.equal(b.fleet[0].insured,true);
  assert.equal(b.fleet[0].age,0);
  assert.equal(b.balance,a.balance);
});
test("旧舰首次进厂登记编号，过期报价及余额不足拒绝受理",()=>{
  const s=setup();
  delete s.fleet[0].serial;
  assert.throws(()=>execute(s,{op:"repair",confirm:true,yardQuote:"old"},2));
  const a=book(s);
  assert.ok(a.fleet[0].serial);
  assert.equal(finish(a).fleet[0].serial,a.fleet[0].serial);
  s.balance=0n;
  assert.throws(()=>book(s));
});
