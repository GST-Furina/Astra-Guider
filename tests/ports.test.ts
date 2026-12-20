import test from "node:test";
import assert from "node:assert/strict";
import { available, cr, distance, execute, fresh, locations, quote, type State } from "../src/core/operations.ts";
import { market, nearestPort, planPort, portFrame, ports, portToken, type Fill } from "../src/core/ports.ts";
import { planRescue, rescueToken, rescuePosition } from "../src/core/rescue.ts";

const station="station-tianshu";
function setup() {
  let s=execute(fresh("pilot",0,2),{op:"issue"},1);
  s=execute(s,{op:"issue"},2);
  s.balance=cr(5000);
  for (const v of s.fleet) Object.assign(v,{dock:station,gift:500000,power:7.5});
  return s;
}
function order(s:State,fill:Fill="both",i=0,now=s.clock+1) {
  const o=planPort(s,i,fill,now);
  return execute(s,{op:"orderPort",i,fill,confirm:true,portQuote:portToken(o)},now);
}
function finish(s:State,n=s.portOrders![0].id,now=s.clock+60000) {
  return execute(s,{op:"finishPort",n,confirm:true},now);
}
test("外港有实际航务目的地，区域单价和设备速度不同",()=>{
  const s=setup();
  const quotes=ports.map(p=>{
    assert.ok(locations.includes(p.id));
    s.fleet[0].dock=p.id;
    return planPort(s,0,"small",10);
  });
  assert.equal(new Set(quotes.map(q=>q.price)).size,5);
  assert.equal(quotes[0].ms,3320);
  assert.equal(quotes[4].ms,3960);
  assert.equal(quotes[0].fuelCost,cr(3.4629));
  s.fleet[0].dock="mars";
  assert.throws(()=>order(s));
});
test("库存上限、订单冻结和并行输送，重开只入账一次",()=>{
  const s=setup(), a=order(s), o=a.portOrders![0];
  assert.deepEqual([o.fuel,o.power,o.ms],[300000,4.5,18000]);
  assert.equal(available(a),s.balance-o.price);
  assert.deepEqual(a.fleet,s.fleet);
  assert.equal(market(a,station,4)!.stock.fuel,0);
  assert.throws(()=>finish(a,o.id,o.start+o.ms-1));
  const b=finish(structuredClone(a),o.id,o.start+o.ms);
  assert.deepEqual([b.fleet[0].gift,b.fleet[0].bought,b.fleet[0].power],[500000,300000,12]);
  assert.equal(b.balance,s.balance-o.price);
  assert.equal(b.bank,s.bank);
  assert.equal(b.loc,"home");
  assert.throws(()=>finish(b,o.id));
});
test("补给舰禁止调遣、维修、救援、接收转移和重复下单",()=>{
  const s=setup();
  s.fleet[1].bought=10;
  const a=order(s,"power");
  assert.throws(()=>quote(a,"remote",0,"mars",false,4));
  assert.throws(()=>execute(a,{op:"cover"},4));
  assert.throws(()=>planRescue(a,0,"tow",-1,4));
  assert.throws(()=>execute(a,{op:"send",i:1,to:"0",n:1},4));
  assert.throws(()=>order(a));
});
test("锁库存、价格随库存调整，撤销不会重算另一艘的报价",()=>{
  const s=setup(), a=order(s), first=a.portOrders![0];
  assert.throws(()=>order(a,"fuel",1));
  const b=order(a,"power",1), second=b.portOrders![1];
  assert.equal(second.demand,120);
  assert.equal(portFrame(first,first.start+3000).cancel,false);
  assert.throws(()=>execute(b,{op:"cancelPort",n:first.id},first.start+3000));
  const c=execute(b,{op:"cancelPort",n:first.id},first.start+2999);
  assert.equal(market(c,station,c.clock)!.demand,100);
  assert.equal(finish(c).balance,s.balance-second.price);
  assert.equal(market(c,station,c.clock)!.stock.power,43.5);
  assert.deepEqual(c.fleet,s.fleet);
});
test("跨日订单保留旧价格，上一日取消不增加今日库存",()=>{
  const a=order(setup(),"both",0,86399900);
  const b=order(a,"power",1,86400010);
  const c=execute(b,{op:"cancelPort",n:a.portOrders![0].id},86400020);
  assert.deepEqual(market(c,station,c.clock)!.stock,{day:1,fuel:300000,power:43.5});
  assert.equal(finish(a).balance,a.balance-a.portOrders![0].price);
});
test("旧报价、低余额和无缺口拒绝受理，少量补给不超舱容",()=>{
  const s=setup();
  assert.throws(()=>execute(s,{op:"orderPort",confirm:true,portQuote:"old"},3));
  s.balance=0n;
  assert.throws(()=>order(s));
  assert.equal(s.stocks,undefined);
  Object.assign(s.fleet[0],{gift:999999.75,power:11.75});
  const o=planPort(s,0,"small",3);
  assert.deepEqual([o.fuel,o.power],[0.25,0.25]);
  s.fleet[0].power=12;
  assert.throws(()=>planPort(s,0,"reserve",3));
});
test("最近安全港会排除缺货站，木星卫星仍就近使用 HOME",()=>{
  const s=setup();
  const near=(id:string)=>nearestPort(s,id,3,distance);
  assert.equal(near("europa"),"home");
  assert.equal(near("mars"),station);
  assert.equal(near("barnard"),"supply-barnard");
  assert.throws(()=>planRescue(s,0,"tow",-1,3));
  s.stocks={[station]:{day:0,fuel:999,power:48}};
  assert.equal(near("mars"),"supply-yuanxing");
  s.stocks["supply-yuanxing"]={day:0,fuel:500000,power:0};
  assert.equal(near("mars"),"home");
});
test("救援受理后锁定目的地，即使库存变化也不改航，旧单回 HOME",()=>{
  const s=setup();
  Object.assign(s.fleet[0],{dock:"mars",health:99});
  const r=planRescue(s,0,"tow",-1,3);
  const a=execute(s,{op:"dispatchRescue",rescueQuote:rescueToken(r),confirm:true},3);
  a.stocks={[station]:{day:0,fuel:0,power:0}};
  const settle=()=>execute(a,{op:"settleRescue",n:r.id,confirm:true},60000);
  assert.equal(rescuePosition(r,0,"mars",60000).to,station);
  assert.equal(settle().fleet[0].dock,station);
  delete a.rescues![0].destination;
  assert.equal(settle().fleet[0].dock,"home");
});
