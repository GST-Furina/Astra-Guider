import test from "node:test";
import assert from "node:assert/strict";
import {cr,day,execute,fresh,quote,type State} from "../src/core/operations.ts";
import {berths,berthToken,expired,maxBays,occupant,rentCR} from "../src/core/hangar.ts";
import {planRescue} from "../src/core/rescue.ts";
import {yardPlan} from "../src/core/yard.ts";

const port="station-tianshu";
function setup() {
  const s=execute(execute(fresh("pilot",0,2),{op:"issue"},1),{op:"issue"},2);
  s.balance=cr(500);
  return s;
}
function pay(s:State,op="rentBay",to=port,n=1,now=s.clock+1) {
  return execute(s,{op,to,n,confirm:true,berthQuote:berthToken(s,op,to,n)},now);
}
const park=(s:State,to:string,i=0)=>execute(s,{op:"parkBay",to,i},s.clock+1);
const release=(s:State,to:string,i=0,now=s.clock+1)=>execute(s,{op:"releaseBay",to,i},now);

test("旧存档默认两位，免费封存不占位，启封不补给",()=>{
  const s=setup();
  s.fleet[0].gift=27;s.fleet[0].power=3;
  const a=execute(s,{op:"store"},3);
  assert.equal(berths(a,4).length,2);
  assert.equal(occupant(a,"H-1"),undefined);
  assert.throws(()=>park(a,"H-1"));
  const b=execute(a,{op:"store"},4);
  assert.deepEqual(b.fleet,s.fleet);
  assert.equal(b.balance,s.balance);
});
test("私人泊位排他，封存开关不能绕过，停放期间锁定舰船",()=>{
  const a=park(setup(),"H-1");
  assert.throws(()=>park(a,"H-1",1));
  assert.throws(()=>park(a,"H-2"));
  assert.throws(()=>release(a,"H-1",1));
  for(const op of ["store","name","refill","retire","listShip","cover"])
    assert.throws(()=>execute(a,{op,n:100,name:"New",confirm:true},5));
  assert.throws(()=>quote(a,"remote",0,"mars",false,5));
  const b=release(a,"H-1");
  assert.throws(()=>release(b,"H-1"));
  assert.ok(quote(b,"remote",0,"mars",false,6));
});
test("永久扩建上限、预留余额和重放保护",()=>{
  let s=setup();
  const token=berthToken(s,"expandBay","home",0);
  s=pay(s,"expandBay","home",0);
  assert.throws(()=>execute(s,{op:"expandBay",to:"home",n:0,confirm:true,berthQuote:token},4));
  for(let n=3;n<maxBays;n++) s=pay(s,"expandBay","home",0);
  assert.equal(s.balance,cr(470));
  assert.throws(()=>pay(s,"expandBay","home",0));
  s.balance=cr(1);
  assert.throws(()=>pay(s));
  assert.equal(s.balance,cr(1));
});
test("各港租约独立计数，非法期限、港口与过期空约不可续",()=>{
  let s=setup();
  assert.equal(rentCR("supply-altair",30),42);
  for(const d of [0,-1,1.2,8,Infinity]) assert.throws(()=>pay(s,"rentBay",port,d));
  assert.throws(()=>pay(s,"rentBay","mars"));
  for(let n=0;n<3;n++) s=pay(s);
  assert.throws(()=>pay(s));
  s=pay(s,"rentBay","supply-yuanxing");
  assert.equal(s.leases?.length,4);
  const first=s.leases![0];
  assert.throws(()=>pay(s,"renewBay",first.id,7,first.until!));
  assert.equal(berths(s,s.clock+day).length,2);
});
test("到期前续租叠加，过期保管续租从当前起算，提前取舰复用",()=>{
  const s=setup();s.fleet[0].dock=port;
  const a=pay(s),id=a.leases![0].id;
  const b=pay(a,"renewBay",id,7);
  assert.equal(b.leases![0].until,a.clock+8*day);
  const c=park(release(park(b,id),id),id);
  assert.equal(c.balance,cr(491.6));
  const later=a.clock+11*day;
  assert.ok(expired(berths(c,later)[2],later));
  const d=pay(c,"renewBay",id,1,later);
  assert.equal(d.leases![0].until,later+day);
  assert.equal(d.balance,cr(490.55));
  assert.equal(d.fleet[0].berth,id);
});
test("重载到期后余额为零和冻结舰长卡仍可取舰，不扣租金不传送",()=>{
  const s=setup();Object.assign(s.fleet[0],{dock:port,health:90,age:37,power:4,gift:7});
  const a=pay(s),id=a.leases![0].id;
  const b=structuredClone(park(a,id));
  b.balance=0n;b.active=-1;b.debt=cr(2);
  const c=release(b,id,0,b.clock+60*day);
  assert.deepEqual(c.fleet,s.fleet);
  assert.equal(c.loc,"home");
  assert.equal(c.balance,0n);
  assert.equal(c.debt,cr(2));
  assert.equal(c.leases?.length,0);
  assert.equal(c.log[0].berth?.id,id);
});
test("租约不调舰，外港停放与救援、整备、补给互斥",()=>{
  const a=pay(setup()),id=a.leases![0].id;
  assert.throws(()=>park(a,id));
  a.fleet[0].dock=port;a.fleet[0].health=70;
  const b=park(a,id);
  assert.throws(()=>yardPlan(b,0,9));
  b.fleet[1].dock="mars";
  assert.throws(()=>planRescue(b,1,"tow",0,10));
  assert.throws(()=>execute(b,{op:"orderPort",confirm:true},12));
  assert.equal(b.fleet[0].dock,port);
});
test("危险能源、挂牌和执行中的任务不允许入库",()=>{
  const s=setup();
  s.fleet[0].antiNg=1;
  assert.throws(()=>park(s,"H-1"));
  s.fleet[0].antiNg=0;
  assert.throws(()=>park(execute(s,{op:"listShip",n:100,confirm:true},4),"H-1"));
  assert.throws(()=>park(execute(s,{op:"book",mode:"remote",to:"mars",confirm:true},4),"H-1"));
});
