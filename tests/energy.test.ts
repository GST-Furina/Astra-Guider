import { yardPlan, yardToken } from "../src/core/yard.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { cr, execute, fresh, quote, type State } from "../src/core/operations.ts";
import { containment, emergencyPlan, fuelPrice, fusionPlan, gwh, kg6, powerPrice, refillPlan, reserves } from "../src/core/energy.ts";

function setup() {
  const s = execute(fresh("pilot",0,2),{op:"issue"},1);
  s.balance = cr(5000);
  s.anti = 1;
  return s;
}
function step(s: State, op:string, n=0) {
  return execute(s, {op,n,confirm:true},s.clock+1);
}

test("主电与隔离电量分开计算，设备不能越过底线",()=>{
  const s=setup(), r=reserves(s.fleet[0]);
  assert.deepEqual([r.main,r.backup,r.normalHours,r.sleepHours,r.backupHours],[9.6,2.4,96,480,120]);
  const low=step(s,"battery",9600);
  assert.equal(reserves(low.fleet[0]).main,0);
  assert.throws(()=>step(low,"battery",1));
  assert.equal(low.fleet[0].power,2.4);
});

test("HOME 补满先用奖励再购买，固定精度、按来源入库、失败不变",()=>{
  const s=setup(), f=s.fleet[0];
  f.gift=999997.999999; f.power=9; s.bank=1; s.electric=1;
  const q=refillPlan(s,f);
  assert.equal(q.bought,1.000001);
  assert.equal(q.price,3298003298000n + 3528000000000n);
  assert.equal(fuelPrice(1000),cr(3.298));
  assert.equal(powerPrice(1),cr(.001764));
  const paid=step(s,"refill");
  assert.equal(paid.balance,s.balance-q.price);
  assert.equal(paid.bank+paid.electric,0);
  assert.equal(paid.fleet[0].bought,1.000001);
  assert.equal(kg6(paid.fleet[0].gift+paid.fleet[0].bought),1e6);
  assert.throws(()=>step(paid,"refill"));
  assert.throws(()=>step(paid,"sell",2));
  assert.throws(()=>step({...paid,debt:1n},"sell",1));
  s.balance=0n;
  const copy=structuredClone(s);
  assert.throws(()=>step(s,"refill"));
  assert.deepEqual(s,copy);
});
test("充电只结算仓库缺口；聚变补电扣燃料和任务时长，不重复收电费",()=>{
  const s=step(setup(),"battery",1000);
  s.electric=0.25;
  const charged=step(s,"charge");
  assert.equal(s.balance-charged.balance,powerPrice(.75));
  assert.equal(charged.electric,0);
  assert.equal(charged.fleet[0].gift,1e6);
  const plan=fusionPlan(s.fleet[0]), generated=step(s,"generate");
  assert.ok(Math.abs(plan.hours-5)<1e-12);
  assert.equal(generated.fleet[0].gift,kg6(1e6-plan.kg));
  assert.equal(generated.balance,s.balance);
  assert.equal(generated.fleet[0].power,12);
  assert.ok(generated.fleet[0].age>0);
  s.fleet[0].dock="earth";
  for (const op of ["charge","refill","loadAnti","buy","load"]) assert.throws(()=>step(s,op,1));
});
test("纳克装卸守恒，未开启舱无负载，封存和回收前需卸载",()=>{
  const s=setup();
  assert.equal(containment(s.fleet[0],50).fieldKg,0);
  assert.throws(()=>step(s,"loadAnti",1e-7));
  assert.throws(()=>step(s,"loadAnti",2));
  const a=step(s,"loadAnti",0.000001);
  assert.equal(a.fleet[0].antiNg,1);
  assert.equal(a.anti,.999999);
  assert.throws(()=>step(a,"store"));
  assert.throws(()=>step(a,"retire"));
  assert.equal(step(a,"unloadAnti",.000001).anti,1);
});
test("磁约束按任务时长锁定，私舰与平台隔离，跳过不免耗",()=>{
  const s=setup(), a=step(s,"loadAnti",1);
  const base=quote(s,"pilot",0,"earth",false,10,["io"]);
  const booked=execute(a,{op:"book",mode:"pilot",to:"earth",stops:["io"]},10), j=booked.jobs[0];
  assert.equal(j.fieldGWh,gwh(1010*j.years*8766/1e6));
  assert.equal(j.kg,kg6(base.kg+j.fieldKg!));
  assert.ok(j.fieldKg!>0);
  assert.equal(quote(a,"seat",0,"earth",false,10).fieldKg,undefined);
  for(const op of ["unloadAnti","generate","repair","battery","refill"]) assert.throws(()=>step(booked,op,1));
  const pending=step(booked,"skip",j.id);
  assert.equal(pending.fleet[0].gift,1e6);
  const done=step(pending,"finish",j.id);
  assert.equal(done.fleet[0].gift,kg6(1e6-j.kg));
  assert.equal(done.log[0].voyage?.fieldKg,j.fieldKg);
  assert.equal(done.balance,s.balance);
  assert.throws(()=>step(done,"finish",j.id));
});
test("应急发电使用纯反物质，不超容量、不越权、余额不变",()=>{
  const a=step(setup(),"loadAnti",1);
  assert.throws(()=>step(a,"emergencyPower"));
  const s=step(a,"battery",1), q=emergencyPlan(s.fleet[0]);
  assert.ok(q.used>0 && q.used<1e6);
  assert.throws(()=>execute(s,{op:"emergencyPower"},4));
  const done=step(s,"emergencyPower");
  assert.equal(done.fleet[0].power,12);
  assert.equal(done.fleet[0].antiNg,1e6-q.used);
  assert.equal(done.balance,s.balance);
  assert.throws(()=>step(done,"emergencyPower"));
});
test("维修险不被无效整备消耗，随舰记录实际维修",()=>{
  const s=step(setup(),"cover");
  assert.throws(()=>step(s,"repair"));
  s.fleet[0].health=70;
  s.fleet[0].age=41;
  const q=yardPlan(s,0,3);
  const pending=execute(s,{op:"repair",yardQuote:yardToken(q),confirm:true},3);
  const done=execute(pending,{op:"finishYard",n:q.id,confirm:true},3+q.ms);
  assert.equal(done.balance,s.balance);
  assert.equal(done.fleet[0].health,100);
  assert.equal(done.fleet[0].age,0);
  assert.equal(done.fleet[0].insured,false);
  assert.deepEqual(done.fleet[0].services,[{at:3+q.ms,order:q,age:41,health:70,covered:true,fee:0n}]);
  assert.throws(()=>step(done,"repair"));
});
