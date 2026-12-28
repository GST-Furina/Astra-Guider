import test from "node:test";
import assert from "node:assert/strict";
import {checkClock,publicAnchor,publicYear,foldPlan} from "../src/core/flight-rules.ts";
import {fresh,execute,day,cr,restricted,quote} from "../src/core/operations.ts";
import {dispatchPower} from "../src/core/energy.ts";
import {yardPlan,yardToken} from "../src/core/yard.ts";
import {checkSeller} from "../src/core/market.ts";
function setup(){
 const s=execute(fresh("test",0,3),{op:"issue"},1);
 s.balance=cr(100);
 return s;
}
test("公共纪元不随注册或个人航程变化",()=>{
 assert.equal(publicYear(publicAnchor),10086);
 assert.equal(publicYear(publicAnchor+day),10096);
 assert.throws(()=>checkClock(1000,990,0,true));
 assert.throws(()=>checkClock(0,31*day,0));
 checkClock(0,31*day,0,true);
 checkClock(0,31*day,31*day);
});
test("P0-P3 minimum survives shedding P4-P5",()=>{
 const v=setup().fleet[0];v.antiNg=1e6;
 assert.deepEqual(dispatchPower(v).live,[1010,12000,3000,5000,60000,20000]);
 assert.equal(dispatchPower(v,"sleep").kw,21010);
 v.power=2.4;
 assert.deepEqual(dispatchPower(v).live,[1010,12000,3000,5000,0,0]);
});
test("F-03 short jumps, mass, cooling and charge",()=>{
 const s=setup(),v=s.fleet[0];v.fold=true;
 const a=foldPlan(v,[.2,3,3.01]);
 assert.equal(a.jumps,4);assert.equal(a.wait,Math.max(a.cooling,a.recharge));
 v.gift=1000;assert.ok(foldPlan(v,[.2,3,3.01]).kg<a.kg);
 assert.throws(()=>foldPlan(v,[0]));
});
test("fold reserve cannot bypass cooldown after skip",()=>{
 const s=setup();s.fold=s.fleet[0].fold=true;
 const a=execute(s,{op:"book",mode:"fold",to:"proxima"},2);
 const n=a.jobs[0].id;
 const b=execute(execute(a,{op:"skip",n},3),{op:"finish",n},4);
 const until=b.fleet[0].foldReady!;
 assert.ok(until>4);
 assert.throws(()=>quote(b,"fold",0,"home",false,until-1),/cooling/);
 assert.equal(quote(b,"fold",0,"home",false,until).foldStats?.jumps,2);
});
test("奖励和实付混买的燃料按最小单位拆分",()=>{
 const s=setup();s.fleet[0].gift=0;
 s.rewards=[{source:"test",at:1,cr:cr(.001649),iuc:0n}];
 const a=execute(s,{op:"buy",n:1},2);
 assert.equal(a.fleet[0].gift,.5);assert.equal(a.fleet[0].bought,.5);
 const b=execute(a,{op:"sellAll",confirm:true},3);
 assert.equal(b.balance,s.balance-cr(.003298)+cr(.0014));
 assert.equal(b.fleet[0].gift,.5);
});
test("奖励兑换 IUC 再补给不可转售",()=>{
 let s=execute(setup(),{op:"starter"},2);
 s.bank=0;s.fleet[0].gift=999000;
 s=execute(s,{op:"exchange",n:10,confirm:true},3);
 s=execute(s,{op:"refillIUC",confirm:true},4);
 assert.equal(s.fleet[0].bought,0);assert.equal(s.fleet[0].gift,1e6);
});
test("奖励设备不能挂牌或随舰转让，回收款仍受限",()=>{
 const a=execute(setup(),{op:"starter"},2);
 const b=execute(a,{op:"buyPart",model:"B-25",confirm:true},3);
 const m=b.depot![0];
 assert.ok(m.rewardFunded);
 assert.throws(()=>execute(b,{op:"listPart",n:10,tradeId:m.id,confirm:true},4));
 const c=execute(b,{op:"sellPart",tradeId:m.id,confirm:true},4);
 assert.equal(restricted(c,"cr"),cr(7));
 b.fleet[0].parts=[m];
 assert.throws(()=>checkSeller(b,b.fleet[0]),/reward-funded/);
});
test("claim review holds anomalous records and requires separate waiver",()=>{
 const a=execute(setup(),{op:"cover"},2);
 a.fleet[0].health=90;
 a.fleet[0].damage={power:0,drive:1,hull:2};
 const y=yardPlan(a,0,3);
 assert.ok(y.reviewReason);assert.equal(y.benefit,0n);
 const cmd={op:"repair",confirm:true,yardQuote:yardToken(y)};
 assert.throws(()=>execute(a,cmd,3),/review/);
 const b=execute(a,{...cmd,waiveClaim:true},3);
 const c=execute(b,{op:"finishYard",n:y.id,confirm:true},3+y.ms);
 assert.equal(c.balance,b.balance-y.loss);assert.equal(c.fleet[0].insured,false);
});
function renewal(){
 const s=execute(setup(),{op:"subscribe",n:100,to:"2"},2);
 s.iuc=cr(5);
 return execute(s,{op:"authorizeRenewal",currency:"IUC",confirm:true,n:100,to:"1",planCost:cr(2)},2);
}
test("到期降档仅扣一次，长期离线不追扣",()=>{
 const s=renewal();
 assert.equal(s.tier,2);
 assert.throws(()=>execute(s,{op:"renewOnce"},3));
 const a=execute(s,{op:"renewOnce"},50*day);
 assert.equal(a.iuc,cr(3));assert.equal(a.tier,1);assert.equal(a.valid,a.years+100);
 assert.throws(()=>execute(a,{op:"renewOnce"},100*day));
});
test("暂停、取消、余额不足及限额均不扣款",()=>{
 const s=renewal();
 const frozen=execute(s,{op:"freeze"},3);
 assert.throws(()=>execute(frozen,{op:"renewOnce"},20*day));
 const cancel=execute(s,{op:"cancelRenewal",confirm:true},4);
 assert.throws(()=>execute(cancel,{op:"renewOnce"},20*day));
 for(const a of [Object.assign(structuredClone(s),{iuc:1n}),s]){
   if(a===s)a.renewal!.cap=1n;
   const next=execute(a,{op:"renewOnce"},20*day);
   assert.equal(next.tier,0);assert.equal(next.iuc,a.iuc);assert.equal(next.renewal,undefined);
 }
});
