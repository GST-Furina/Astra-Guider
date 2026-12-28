import test from "node:test";
import assert from "node:assert/strict";
import { available, cr, execute, fresh, legEnds, phase, previewReroute } from "../src/core/operations.ts";
import { frame } from "../src/core/locator.ts";

function stop(mode="pilot", offline=false) {
  const account=execute(fresh("captain",0,3),{op:"issue"},1);
  account.balance=cr(5000);
  let s=execute(account,{op:"book",mode,offline,to:"mars",stops:["earth","moon"]},2);
  const n=s.jobs[0].id;
  s=execute(s,{op:"speed",n,speed:4},3);
  return execute(s,{op:"skipLeg",n},4);
}
function review(s, to, at, stops?) {
  const n=s.jobs[0].id;
  const plan=previewReroute(s,n,to,at,stops);
  return {op:"redirect",n,to,stops,confirm:true,ticketToken:plan.token};
}
test("改航只读预览，保留已飞航段、剩余站、订单号和倍速，流水记录版本与确认人",()=>{
  const s=stop(), initial=structuredClone(s),j=s.jobs[0];
  const command=review(s,"europa",5);
  assert.deepEqual(s,initial);
  const out=execute(s,command,6),next=out.jobs[0];
  assert.equal(next.id,j.id);
  assert.equal(next.version,2);
  assert.equal(next.speed,4);
  assert.equal(next.playedMs,j.playedMs);
  assert.deepEqual(next.stops,["earth","moon"]);
  assert.equal(next.elapsed,legEnds(next)[0]);
  assert.equal(phase(next,999999),"paused");
  assert.equal(frame(next,8).to,"earth");
  assert.equal(frame(next,8).progress,1);
  assert.deepEqual(out.fleet,s.fleet);
  assert.equal(out.loc,s.loc);
  assert.equal(out.balance,s.balance);
  const r=out.log[0].reroute;
  assert.equal(r.operator,s.owner);
  assert.equal(r.position,"earth");
  assert.equal(r.flown,1);
  assert.deepEqual(r.oldRoute,["home","earth","moon","mars"]);
  assert.deepEqual(r.route,["home","earth","moon","europa"]);
  assert.equal(r.hold-r.oldHold,available(s)-available(out));
});
test("改航明确放弃剩余站，连续修改后到港只结算一次，远程调遣不移动本人",()=>{
  let s=stop("remote");
  const n=s.jobs[0].id;
  s=execute(s,review(s,"europa",5),6);
  s=execute(s,review(s,"mars",7,[]),8);
  assert.deepEqual(s.jobs[0].stops,["earth"]);
  assert.equal(s.jobs[0].version,3);
  assert.equal(s.log[1].reroute.version,2);
  const kg=s.jobs[0].kg;
  s=execute(s,{op:"skip",n},9);
  s=execute(s,{op:"finish",n},10);
  assert.equal(s.log[0].voyage.fuelKg,kg);
  assert.equal(s.log[0].voyage.version,3);
  assert.deepEqual(s.log[0].voyage.route,["home","earth","mars"]);
  assert.equal(s.fleet[0].dock,"mars");
  assert.equal(s.loc,"home");
  assert.throws(()=>execute(s,{op:"finish",n},11));
});
test("未确认、变更路线、过期报价与重复请求均拒绝，不改变原订单",()=>{
  const s=stop(), cmd=review(s,"europa",5),initial=structuredClone(s);
  for(const patch of [{confirm:false},{ticketToken:undefined},{to:"venus"},{stops:[]}]){
    assert.throws(()=>execute(s,{...cmd,...patch},6),/Review the reroute/);
  }
  assert.throws(()=>execute({...s,rev:s.rev+1},cmd,6),/Review the reroute/);
  assert.throws(()=>execute({...s,owner:"other"},cmd,6),/Review the reroute/);
  assert.throws(()=>execute(execute(s,cmd,6),cmd,7));
  assert.deepEqual(s,initial);
});
test("离线改航仍停在下一决策点，拒绝飞行中、半程暂停和无变化的改航",()=>{
  let s=stop("pilot",true);
  const n=s.jobs[0].id;
  assert.throws(()=>review(s,"mars",5),/unchanged/);
  s=execute(s,review(s,"europa",5),6);
  assert.equal(s.jobs[0].nextStop,1);
  s=execute(s,{op:"resume",n},7);
  assert.throws(()=>review(s,"venus",8));
  assert.throws(()=>review(execute(s,{op:"pause",n},9),"venus",10));
  assert.equal(phase(s.jobs[0],100000),"stop");
  const cmd=review(s,"venus",100000);
  const out=execute(s,cmd,100001);
  assert.equal(out.log[0].reroute.position,"moon");
  assert.equal(out.jobs[0].nextStop,2);
  assert.equal(out.jobs[0].offline,true);
});
test("待命星门订单保持在原地，重新核价时拒绝过期优惠，撤销后解除冻结",()=>{
  const a=execute(fresh("captain",0,3),{op:"issue"},1);
  a.balance=cr(1000);a.tier=3;a.valid=a.years+0.001;
  const s=execute(a,{op:"book",mode:"gate",to:"altair",offline:true,startPaused:true},2);
  const j=s.jobs[0],n=j.id;
  assert.equal(j.version,1);
  assert.equal(phase(j,100000),"paused");
  assert.equal(j.fee,cr(40));
  const cmd=review(s,"supply-altair",3);
  assert.throws(()=>execute(s,cmd,20000),/Review the reroute/);
  assert.equal(available(s),cr(960));
  const changed=execute(s,review(s,"supply-altair",20000),20001);
  const r=changed.log[0].reroute;
  assert.equal(r.hold-r.oldHold,cr(10));
  assert.equal(r.position,"home");
  assert.equal(r.flown,0);
  assert.equal(available(changed),cr(950));
  const cancelled=execute(changed,{op:"cancel",n},20002);
  assert.equal(available(cancelled),a.balance);
  assert.equal(cancelled.fleet[0].gift,a.fleet[0].gift);
  assert.equal(cancelled.fleet[0].dock,"home");
  assert.equal(cancelled.log[0].voyage.fuelKg,0);
});
test("待命限私舰非组合付款，燃料不足拒绝改航且旧版订单仍可从 v1 升级",()=>{
  const a=execute(fresh("captain",0,3),{op:"issue"},1);
  a.balance=cr(1);a.iuc=cr(1000);
  assert.throws(()=>execute(a,{op:"book",mode:"gate",to:"altair",startPaused:true,combine:true},2),/Standby/);
  assert.throws(()=>execute(a,{op:"book",mode:"seat",to:"earth",startPaused:true},2),/Standby/);
  const s=stop();
  delete s.jobs[0].version;
  assert.equal(execute(s,review(s,"europa",5),6).jobs[0].version,2);
  s.fleet[0].gift=s.jobs[0].kg;
  s.fleet[0].bought=0;
  const original=structuredClone(s);
  assert.throws(()=>review(s,"europa",5),/Insufficient fuel/);
  assert.deepEqual(s,original);
});
