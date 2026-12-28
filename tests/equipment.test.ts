import test from "node:test";
import assert from "node:assert/strict";
import { execute, fresh, quote, cr, transferPart, transferShip, type State, type Command } from "../src/core/operations.ts";
import { batteryLimit, tankLimit, loadout, fitProblem, part, type Model } from "../src/core/equipment.ts";
import { refillPlan, fusionPlan, emergencyPlan } from "../src/core/energy.ts";
import { wear } from "../src/core/yard.ts";
import { planPort } from "../src/core/ports.ts";

const step=(s:State,op:string,c:Partial<Command>={})=>execute(s,{op,confirm:true,...c},s.clock+1);
function setup() {
  const s=step(step(fresh("a",1,2),"issue"),"issue");
  s.balance=cr(500);
  return s;
}
function fit(s:State,model:Model,i=0) {
  const a=step(s,"buyPart",{model});
  return step(a,"installPart",{tradeId:a.depot!.at(-1)!.id,i});
}
test("旧核心和备件入个人仓库，跨舰重装不重复购买",()=>{
  const s=setup();
  Object.assign(s.fleet[0],{fold:true,spares:2});
  const a=step(step(s,"collectParts"),"detach");
  assert.equal(a.depot?.length,3);
  assert.equal(new Set(a.depot!.map(m=>m.id)).size,3);
  assert.throws(()=>step(a,"collectParts"));
  const opts={tradeId:a.depot![0].id,i:1};
  assert.throws(()=>step(a,"installPart",opts));
  const b=step(step(a,"license"),"installPart",opts);
  assert.equal(b.balance,s.balance);
  assert.equal(b.fleet[1].fold,true);
  assert.equal(b.fleet[1].parts![0].origin,"legacy");
  assert.equal(b.depot?.length,2);
  assert.throws(()=>step(b,"installPart",opts));
});
test("扩容不刷新库存，满仓不得拆卸，超额退仓保持能源总数",()=>{
  const s=fit(fit(setup(),"B-25"),"T-15"),v=s.fleet[0];
  assert.deepEqual([v.power,v.gift,batteryLimit(v),tankLimit(v)],[12,1000000,15,1150000]);
  s.bank=150000;s.electric=3;
  const a=step(s,"refill");
  for (const model of ["B-25","T-15"] as Model[]) assert.throws(()=>step(a,"stripPart",{model}));
  const b=step(a,"returnExcess");
  assert.deepEqual([b.bank,b.electric,b.fleet[0].power,b.fleet[0].gift],[150000,3,12,1000000]);
  assert.throws(()=>step(b,"returnExcess"));
  const c=step(step(b,"stripPart",{model:"T-15"}),"stripPart",{model:"B-25"});
  assert.equal(c.depot?.length,2);
  assert.deepEqual(refillPlan(c,c.fleet[0]).price,0n);
});
test("外港和应急发电按新容量计算，聚变功率改变充电时长",()=>{
  const s=fit(fit(setup(),"R-10"),"B-25"),v=s.fleet[0];
  assert.ok(fusionPlan(v).hours<15);
  v.antiNg=1000000000;
  assert.ok(emergencyPlan(v).q>0);
  assert.equal(step(s,"generate").fleet[0].power,15);
  v.dock="supply-yuanxing";
  assert.equal(planPort(s,0,"both",20).power,3);
  assert.throws(()=>step(s,"stripPart",{model:"R-10"}));
});
test("同型、结构、空间、散热和任务占用校验",()=>{
  const s=fit(fit(setup(),"T-15"),"R-10"),v=s.fleet[0];
  s.fold=true;
  assert.deepEqual(loadout(v),[70,75,30,55]);
  assert.match(fitProblem(s,v,"R-10"),/Slot/);
  assert.match(fitProblem(s,v,"F-03"),/Mass/);
  assert.match(fitProblem(s,v,"B-25"),/Space/);
  const b=fit(fit(step(setup(),"license"),"F-03"),"R-10");
  assert.match(fitProblem(b,b.fleet[0],"B-25"),/Cooling/);
  const a=step(s,"book",{mode:"remote",to:"mars"});
  assert.throws(()=>step(a,"stripPart",{model:"T-15"}));
  assert.throws(()=>step(s,"retire"));
});
test("磨损设备需检修，回收只入账一次",()=>{
  const s=fit(setup(),"B-25");
  wear(s.fleet[0],300,"drive");
  const a=step(s,"stripPart",{model:"B-25"}),opts={tradeId:a.depot![0].id,i:1};
  assert.throws(()=>step(a,"installPart",opts));
  const b=step(a,"repairPart",opts);
  assert.equal(b.balance,a.balance-cr(4.2));
  assert.equal(b.depot![0].health,100);
  const c=step(b,"sellPart",opts);
  assert.equal(c.balance,b.balance+cr(7));
  assert.throws(()=>step(c,"sellPart",opts));
});
test("实购燃料不转成受限燃料，不能转入基础仓超出上限",()=>{
  const s=fit(setup(),"T-15");
  s.fleet[0].bought=150000;s.fleet[0].gift=0;
  assert.throws(()=>step(s,"send",{n:1,to:"1"}));
  s.fleet[0].bought=1100000;
  assert.throws(()=>step(s,"returnExcess"));
  assert.throws(()=>step(s,"stripPart",{model:"T-15"}));
});
test("设备挂牌后禁止装卸与回收，过户后保留标识、来源、磨损且不重复扣款",()=>{
  const s=setup(),m=part("R-10");
  m.health=83;s.depot=[m];
  const a=step(s,"listPart",{tradeId:m.id,n:9}),id=a.depot![0].listing!.id;
  for(const op of ["installPart","repairPart","sellPart"]) assert.throws(()=>step(a,op,{tradeId:m.id}));
  const b=fresh("b",0,2);b.balance=cr(10);
  assert.throws(()=>transferPart(a,b,id,8,20));
  const cancelled=step(a,"withdrawPart",{tradeId:m.id,to:id});
  assert.throws(()=>transferPart(cancelled,b,id,9,20));
  const {from,to}=transferPart(a,b,id,9,20);
  assert.equal(from.balance+to.balance,a.balance+b.balance);
  assert.equal(to.balance,cr(1));
  assert.deepEqual(to.depot,[{...m,transfers:1}]);
  assert.equal(from.depot?.length,0);
  assert.throws(()=>transferPart(from,to,id,9,21));
});
test("整舰交易保留已装设备及容量，个人备件留给卖家",()=>{
  const s=fit(setup(),"B-25");
  s.fleet[0].power=15;s.depot=[part("R-10")];
  const a=step(s,"listShip",{n:105});
  const b=fresh("b",1,2);b.balance=cr(200);
  const {from,to}=transferShip(a,b,a.fleet[0].offer!.id,105,20);
  assert.equal(batteryLimit(to.fleet[0]),15);
  assert.equal(to.fleet[0].parts![0].id,s.fleet[0].parts![0].id);
  assert.deepEqual(from.depot,s.depot);
  assert.equal(to.depot,undefined);
  assert.equal(to.fleet[0].gift,0);
  assert.throws(()=>quote(to,"remote",0,"mars",false,21),/Insufficient fuel/);
  const ready=step(to,"buy",{n:500});
  assert.ok(quote(ready,"remote",0,"mars",false,22));
});
