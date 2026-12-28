import assert from "node:assert/strict";
import test from "node:test";
import { available, cr, day, execute, fresh, type State } from "../src/core/operations.ts";
import { ensureAssetIds } from "../src/core/market.ts";
import { dispatchPower, fusionPlan } from "../src/core/energy.ts";
import { planRescue, rescueIssue, rescueToken, starterRescueAvailable } from "../src/core/rescue.ts";
import { portIssue, planPort, portToken, ports } from "../src/core/ports.ts";
import { repairQuote, yardIssue, yardPlan, yardToken } from "../src/core/yard.ts";

function setup(){
  const s=execute(execute(fresh("pilot",0,2),{op:"issue"},1),{op:"issue"},2);
  s.balance=cr(500);
  return s;
}
function send(s:State,helper=-1,service:"tow"|"supply"="tow",i=0){
  const now=s.clock+1,r=planRescue(s,i,service,helper,now);
  return execute(s,{op:"dispatchRescue",i,helper,service,rescueQuote:rescueToken(r),confirm:true},now);
}
function accept(s:State){
  return execute(s,{op:"settleRescue",n:s.rescues![0].id,confirm:true},s.clock+120000);
}
test("新船标识发放即唯一，旧船补登仅一次，未交付的救援和补给仍认原船",()=>{
  const s=setup();
  assert.equal(new Set(s.fleet.map(v=>v.asset)).size,2);
  assert.ok(s.fleet.every(v=>v.asset));
  assert.equal(ensureAssetIds(s),s);
  for(const v of s.fleet) delete v.asset;
  Object.assign(s.fleet[0],{dock:"europa",health:90});
  const old=send(s,1);
  const migrated=ensureAssetIds(old);
  assert.equal(migrated.rev,old.rev+1);
  assert.equal(ensureAssetIds(migrated),migrated);
  assert.equal(migrated.rescues![0].recipientKey,migrated.fleet[0].asset);
  assert.equal(migrated.rescues![0].helperKey,migrated.fleet[1].asset);
  assert.equal(accept(migrated).fleet[0].dock,"home");
  assert.equal(old.fleet[0].asset,undefined);
  Object.assign(s.fleet[0],{dock:ports[0].id,gift:999900});
  const o=planPort(s,0,"fuel",3);
  const a=execute(s,{op:"orderPort",fill:"fuel",portQuote:portToken(o),confirm:true},3);
  const b=ensureAssetIds(a);
  assert.equal(b.portOrders![0].vesselKey,b.fleet[0].asset);
  assert.equal(execute(b,{op:"finishPort",n:o.id,confirm:true},3+o.ms).fleet[0].bought,100);
  a.portOrders![0].vesselKey="stale";
  const stale=ensureAssetIds(a);
  assert.ok(portIssue(stale,stale.portOrders![0]));
});
test("基础礼包救援只预留一次，撤销恢复，同事故继续拖航不扣月额度",()=>{
  const s=execute(setup(),{op:"starter"},3);
  Object.assign(s.fleet[0],{dock:"europa",gift:0,power:2.4});
  Object.assign(s.fleet[1],{dock:"mars",health:90});
  const a=send(s);
  assert.equal(a.rescues![0].source,"starter");
  assert.equal(send(a,-1,"tow",1).rescues![1].source,"captain");
  assert.equal(starterRescueAvailable(a),false);
  const b=execute(a,{op:"cancelRescue",n:a.rescues![0].id},a.clock+200);
  assert.ok(starterRescueAvailable(b));
  const c=accept(send(b,-1,"supply"));
  assert.equal(c.fleet[0].bought,0);
  assert.equal(starterRescueAvailable(c),false);
  const d=send(c);
  assert.equal(d.rescues![0].source,"followup");
  const e=accept(d);
  assert.equal(e.used+e.platformUsed,0);
  assert.equal(e.balance,s.balance);
  const next=execute(e,{op:"refresh"},e.clock+40*day);
  assert.equal(send(next,-1,"tow",1).rescues![0].source,"captain");
});
test("支援途中资源、地点或资产变化时拒绝交付，跳过播放后仍可解锁",()=>{
  const s=setup();
  Object.assign(s.fleet[0],{dock:"europa",gift:0});
  const a=send(s,1,"supply"),r=a.rescues![0];
  for (const field of [{gift:0},{dock:"mars"},{health:0},{asset:"another"}]) {
    const b=execute(a,{op:"skipRescue",n:r.id},a.clock+1);
    Object.assign(b.fleet[1],field);
    assert.ok(rescueIssue(b,r));
    assert.throws(()=>accept(b));
    const c=execute(b,{op:"cancelRescue",n:r.id},b.clock+120000);
    assert.deepEqual(c.fleet,b.fleet);
    assert.equal(c.balance,s.balance);
    assert.equal(c.used,0);
    assert.deepEqual(c.rescues,[]);
  }
});
test("付费救援不将奖励购油变成可售能源，失败可释放完整冻结",()=>{
  const s=setup();
  Object.assign(s.fleet[0],{dock:"europa",gift:0});
  s.used=30;s.platformUsed=1;
  s.rewards=[{source:"test",at:1,cr:cr(100),iuc:0n}];
  const pending=send(s,-1,"supply"),r=pending.rescues![0];
  assert.equal(r.source,"paid");
  assert.equal(available(pending),s.balance-r.due);
  const done=accept(pending);
  assert.equal(done.fleet[0].bought,0);
  assert.equal(done.fleet[0].gift,r.fuel);
  pending.fleet[0].gift=1e6;
  assert.throws(()=>accept(pending));
  const cancelled=execute(pending,{op:"cancelRescue",n:r.id},pending.clock+120000);
  assert.equal(available(cancelled),s.balance);
  assert.equal(cancelled.debt,0n);
});
test("调换同地点同名舰体后，维修和补给不得误交付，撤销退还库存和冻结",()=>{
  const s=setup();
  Object.assign(s.fleet[0],{dock:ports[0].id,health:90,gift:999000,asset:"initial"});
  const p=planPort(s,0,"fuel",3),y=yardPlan(s,0,3);
  const a=execute(s,{op:"orderPort",fill:"fuel",confirm:true,portQuote:portToken(p)},3);
  const b=execute(s,{op:"repair",confirm:true,yardQuote:yardToken(y)},3);
  a.fleet[0].asset=b.fleet[0].asset="changed";
  assert.ok(portIssue(a,p));
  assert.ok(yardIssue(b,y));
  for (const [t,q,id] of [["Port",a,p.id],["Yard",b,y.id]] as const){
    assert.throws(()=>execute(q,{op:"finish"+t,n:id,confirm:true},120000));
    const c=execute(q,{op:"cancel"+t,n:id},120000);
    assert.equal(available(c),s.balance);
    assert.deepEqual(c.fleet,q.fleet);
    if(t==="Port")assert.equal(c.stocks![p.port].fuel,ports[0].fuel);
  }
});
test("未出发即取消不消耗任务险，重订并完成后按实际损伤理赔",()=>{
  const a=execute(setup(),{op:"missionCover",confirm:true},3);
  const b=execute(a,{op:"book",mode:"remote",to:"europa",startPaused:true},4);
  const c=execute(b,{op:"cancel",n:b.jobs[0].id},5);
  assert.deepEqual(c.fleet[0],a.fleet[0]);
  assert.equal(c.balance,a.balance);
  const d=execute(c,{op:"book",mode:"remote",to:"earth"},6);
  const n=d.jobs[0].id;
  assert.equal(d.fleet[0].policy?.job,n);
  const e=execute(execute(d,{op:"skip",n},7),{op:"finish",n},8);
  assert.equal(e.fleet[0].policy,undefined);
  assert.ok(repairQuote(e.fleet[0]).benefit>0n);
});
test("支援任务执行期间长期险生效，过期仅保留任务结束时损失",()=>{
  const s=setup();
  Object.assign(s.fleet[0],{dock:"europa",health:90});
  const a=execute(s,{op:"termCover",i:1,confirm:true},3);
  const b=send(a,1);
  const c=execute(b,{op:"refresh"},b.clock+11*day);
  assert.equal(c.fleet[1].insured,true);
  const d=accept(c);
  assert.equal(d.fleet[1].policy,undefined);
  assert.ok(repairQuote(d.fleet[1]).benefit>0n);
});
test("休眠模式仅切除 P4–P5，聚变发电时计入工时、库存和寿命，航行中不可改",()=>{
  const s=setup(),v=s.fleet[0];
  Object.assign(v,{power:10,totalYears:4,antiNg:1e6});
  const a=execute(s,{op:"powerMode",to:"sleep"},3);
  const x=a.fleet[0],q=fusionPlan(x);
  assert.deepEqual(dispatchPower(x).live,[1010,12000,3000,5000,0,0]);
  assert.ok(q.kg<fusionPlan(v).kg);
  const b=execute(a,{op:"generate"},4);
  assert.equal(b.fleet[0].totalYears,4+q.hours/8766);
  assert.equal(b.fleet[0].age,q.hours/8766);
  const c=execute(b,{op:"book",mode:"remote",to:"earth"},5);
  assert.throws(()=>execute(c,{op:"powerMode",to:"normal"},6));
  assert.throws(()=>execute(a,{op:"powerMode",to:"invalid"},7));
});
test("发电超载时拒绝负值油耗，降低非必要负载后可补满",()=>{
  const s=setup();
  Object.assign(s.fleet[0],{power:10,antiNg:21000e6});
  const q=fusionPlan(s.fleet[0]);
  assert.ok(q.overload);
  assert.ok(Number.isFinite(q.hours) && q.kg>=0);
  assert.throws(()=>execute(s,{op:"generate"},3));
  const a=execute(s,{op:"powerMode",to:"sleep"},4);
  assert.equal(execute(a,{op:"generate"},5).fleet[0].power,12);
});
