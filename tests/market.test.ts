import assert from "node:assert/strict";
import test from "node:test";
import { cr, execute, fresh, quote, transferShip, type State } from "../src/core/operations.ts";
import { part } from "../src/core/equipment.ts";
import { valuation } from "../src/core/market.ts";
import { yardPlan } from "../src/core/yard.ts";
import { planRescue } from "../src/core/rescue.ts";

function setup() {
  const a=execute(fresh("seller",0,2),{op:"issue"},1);
  const b=fresh("buyer",0,2);
  b.balance=cr(1000);
  return {a,b};
}
function list(a:State,n=100) {
  return execute(a,{op:"listShip",i:0,n,confirm:true},a.clock+1);
}
function sale(a:State,b:State) {
  const o=a.fleet[0].offer!;
  return transferShip(a,b,o.id,o.ask,Math.max(a.clock,b.clock)+1);
}
test("估值考虑健康、改件、累计航程及实购库存，受限燃料无售价",()=>{
  const {a}=setup(),v=a.fleet[0];
  assert.equal(valuation(v).estimate,100);
  Object.assign(v,{gift:0,fold:true,bought:10000});
  assert.equal(valuation(v).estimate,143);
  Object.assign(v,{health:90,totalYears:100,distanceLy:10});
  assert.equal(valuation(v).estimate,125);
});
test("交易守恒，保留编号和历史，清理舰名、理赔账单及赠油",()=>{
  const {a,b}=setup(),v=a.fleet[0];
  Object.assign(v,{name:"private name",gift:900000,bought:1000,fold:true,power:8,
    services:[{at:1,health:8,age:90,covered:true,fee:cr(5),order:{name:"private name",rebuild:true}}]});
  const s=list(a),{from,to}=sale(s,b),w=to.fleet[0];
  assert.equal(from.fleet.length,0);
  assert.equal(from.balance,cr(100));
  assert.equal(from.balance+to.balance,a.balance+b.balance);
  assert.equal(from.bank,a.bank+v.gift);
  assert.deepEqual([w.serial,w.asset,w.gift,w.bought,w.power,w.fold],[v.serial,s.fleet[0].asset,0,1000,8,true]);
  assert.equal(valuation(w).rebuilds,1);
  assert.equal(w.services?.[0].fee,0n);
  assert.ok(!JSON.stringify(w,(_,x)=>typeof x==="bigint"?String(x):x).includes("private name"));
  assert.equal(w.offer,undefined);
  assert.equal(to.log[0].action,"shipBought");
  assert.equal(from.log[0].action,"shipSold");
  assert.throws(()=>transferShip(from,to,s.fleet[0].offer!.id,100,101));
});
test("异常报价暂停，撤牌后旧报价失效，资产标识不变",()=>{
  const {a,b}=setup();
  for(const n of [-1,0,1.2,NaN,1000001]) assert.throws(()=>list(a,n));
  const s=list(a,201),o=s.fleet[0].offer!;
  assert.ok(o.review);
  assert.throws(()=>sale(s,b));
  const c=execute(s,{op:"unlistShip",tradeId:o.id,confirm:true},3);
  const d=list(c,99);
  assert.equal(d.fleet[0].asset,o.asset);
  assert.throws(()=>transferShip(d,b,o.id,99,5));
  assert.throws(()=>transferShip(d,b,d.fleet[0].offer!.id,100,5));
});
test("挂牌舰锁定航行、支援、维修、装卸与注销，撤销后解除",()=>{
  const {a}=setup();
  const s=list(execute(a,{op:"issue"},2));
  s.fleet[1].dock="mars";
  for (const op of ["name","cover","battery","store","retire","refill","core"]) {
    assert.throws(()=>execute(s,{op,n:1,name:"other",confirm:true},4));
  }
  assert.throws(()=>quote(s,"remote",0,"earth",false,4));
  assert.throws(()=>yardPlan(s,0,4));
  assert.throws(()=>planRescue(s,1,"tow",0,4));
  const c=execute(s,{op:"unlistShip",tradeId:s.fleet[0].offer!.id,confirm:true},4);
  assert.ok(quote(c,"remote",0,"earth",false,5));
});
test("卖方欠款、未结工单、保单、备件与特殊货物阻止挂牌",()=>{
  for(const fields of [{insured:true},{spares:1},{antiNg:1},{dock:"mars"},{health:20},{stored:true}]) {
    const {a}=setup();
    Object.assign(a.fleet[0],fields);
    assert.throws(()=>list(a));
  }
  const {a}=setup();
  a.debt=cr(1);
  assert.throws(()=>list(a));
  a.debt=0n;
  a.fleet[0].health=70;
  const q=yardPlan(a,0,2);
  a.yardOrders=[q];
  assert.throws(()=>list(a));
});
test("禁止自购、余额不足、超舰位、非母港或资格不足，拒绝后双方不变",()=>{
  const {a,b}=setup(),s=list(a),before=structuredClone(s);
  for(const fields of [{balance:cr(99)},{owner:s.owner},{loc:"mars"},{active:1},{debt:cr(1)},
      {fleet:Array(8).fill(a.fleet[0])},{fleet:[s.fleet[0]]}]) {
    const buyer={...b,...fields},copy=structuredClone(buyer);
    assert.throws(()=>sale(s,buyer));
    assert.deepEqual(buyer,copy);
  }
  assert.deepEqual(s,before);
});
test("旧舰登记资产编号，重售保留编号和过户次数",()=>{
  const {a,b}=setup();
  delete a.fleet[0].serial;
  const s=list(a),{from,to}=sale(s,b);
  const second=sale(list(to),from);
  assert.equal(second.to.fleet[0].asset,s.fleet[0].asset);
  assert.equal(second.to.fleet[0].serial,s.fleet[0].serial);
  assert.equal(second.to.fleet[0].transfers,2);
});

test("过户核对挂牌时的燃料、供电和设备编号，异常不扣款",()=>{
  const {a,b}=setup();
  const module=part("R-10");
  a.fleet[0].parts=[module];
  const listed=list(a,110);
  const balance=b.balance;
  for (const key of ["bought","power","health"] as const) {
    const stale=structuredClone(listed);
    stale.fleet[0][key]++;
    assert.throws(()=>sale(stale,b),/Inventory/);
  }
  assert.throws(()=>sale(listed,{...b,depot:[module]}),/Inventory/);
  assert.equal(b.balance,balance);
  assert.equal(sale(listed,b).to.fleet[0].parts![0].id,module.id);
});
