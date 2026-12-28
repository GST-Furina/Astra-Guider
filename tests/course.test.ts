import test from "node:test";
import assert from "node:assert/strict";
import {available,cr,cruise,distance,elapsed,execute,fresh,legEnds,phase,previewQueue,previewReroute,recoverPlayback,completedStop} from "../src/core/operations.ts";
import {frame} from "../src/core/locator.ts";
import {arc,sample} from "../src/core/flight-course.ts";

function paused(mode="remote",to="earth",stops=[],offline=true,time=2000){
  const a=execute(fresh("pilot",0,3),{op:"issue"},1);
  a.balance=cr(1000);
  a.fold=a.fleet[0].fold=true;
  const s=execute(a,{op:"book",mode,to,stops,offline},2);
  return execute(s,{op:"pause",n:s.jobs[0].id},2+time);
}
function queue(s,to,direct=false){
  const n=s.jobs[0].id;
  const plan=previewQueue(s,n,to,s.clock+1,direct);
  return execute(s,{op:"queueReroute",n,to,direct,ticketToken:plan.token,confirm:true},s.clock+2);
}
function act(s,op,ms=1){
  const j=s.jobs[0];
  return execute(s,{op,n:j.id,requestId:j.request?.id,confirm:true},s.clock+ms);
}
test("飞行中改航按指定点暂停，不能越过、提前执行或重复结算",()=>{
  const s=paused(),old=structuredClone(s),j=s.jobs[0];
  const q=queue(s,"saturn"),x=q.jobs[0],at=x.request.at;
  assert.deepEqual(old,s);
  assert.equal(x.to,"earth");assert.equal(x.version,1);
  assert.equal(q.log[0].reroute.status,"queued");
  assert.ok(j.elapsed<at && at<j.ms);
  assert.equal(phase(x,q.clock+1),"running");
  assert.throws(()=>act(q,"applyReroute"),/not reached/);
  const ready=act(q,"skipLeg");
  assert.equal(phase(ready.jobs[0],999999),"reroute");
  assert.equal(elapsed(ready.jobs[0],999999),at);
  for (const op of ["finish","resume","skip","cancel","continueLeg"]) assert.throws(()=>act(ready,op));
  const previous=frame(x,999999);
  const out=act(ready,"applyReroute");
  const update=out.jobs[0],b=update.course.bends[0];
  assert.equal(update.to,"saturn");assert.equal(update.version,2);
  assert.equal(out.log[0].reroute.status,"applied");
  assert.equal(out.log[0].reroute.requestId,x.request.id);
  assert.equal(update.id,j.id);
  assert.equal(phase(update,999999),"paused");
  assert.equal(b.fraction,previous.progress);
  assert.ok(frame(update,out.clock).progress<1e-10);
  assert.ok(b.angle>179 && b.turnKg>0 && b.kg>b.turnKg);
  assert.ok(update.kg>b.kg);assert.deepEqual(out.fleet,s.fleet);
  assert.throws(()=>act(out,"applyReroute"));
  const done=act(act(out,"skip"),"finish");
  assert.equal(done.loc,"home");assert.equal(done.fleet[0].dock,"saturn");
  assert.equal(done.log[0].voyage.turnKg,b.turnKg);
  assert.equal(done.log[0].voyage.fuelKg,update.kg);
  assert.ok(done.fleet[0].distanceLy>distance("home","saturn"));
  assert.throws(()=>execute(done,{op:"finish",n:j.id},done.clock+1));
});
test("等待和跳过在同一位置执行改航，倍速不影响航向、用量或库存",()=>{
  const s=paused();
  const q=queue(s,"saturn");
  const slow=act(q,"applyReroute",100000);
  const fast=act(act(queue(execute(s,{op:"speed",n:s.jobs[0].id,speed:16},s.clock+1),"saturn"),"skip"),"applyReroute");
  assert.equal(fast.jobs[0].speed,16);
  assert.equal(slow.jobs[0].kg,fast.jobs[0].kg);
  assert.deepEqual(slow.jobs[0].course,fast.jobs[0].course);
  assert.ok(slow.jobs[0].playedMs>fast.jobs[0].playedMs);
  const straight=queue(s,"venus").log[0].reroute.bend;
  assert.ok(straight.turnKg<slow.jobs[0].course.bends[0].turnKg);
  const short=queue(s,"europa").log[0].reroute.bend;
  assert.ok(short.before>0 && short.after<=short.before);
});
test("撤回保留原单，拒绝过期或篡改预览及重放的撤回请求",()=>{
  const s=paused(),n=s.jobs[0].id;
  const plan=previewQueue(s,n,"saturn",s.clock+1);
  const cmd={op:"queueReroute",n,to:"saturn",confirm:true,ticketToken:plan.token};
  for (const patch of [{confirm:false},{ticketToken:""},{direct:true},{to:"venus"}])
    assert.throws(()=>execute(s,{...cmd,...patch},s.clock+2));
  assert.throws(()=>execute({...s,rev:s.rev+1},cmd,s.clock+2));
  const q=queue(s,"saturn");
  assert.throws(()=>queue(q,"mars"));
  assert.throws(()=>previewReroute(q,n,"mars",q.clock+1));
  const w=act(q,"withdrawReroute");
  assert.equal(w.log[0].reroute.status,"withdrawn");
  assert.equal(w.jobs[0].to,"earth");assert.equal(w.jobs[0].version,1);
  assert.equal(w.jobs[0].kg,s.jobs[0].kg);assert.deepEqual(w.fleet,s.fleet);
  const next=queue(w,"mars");
  assert.throws(()=>execute(next,{op:"withdrawReroute",n,requestId:q.jobs[0].request.id,confirm:true},next.clock+1));
  const after=act(next,"withdrawReroute",100000);
  assert.equal(after.jobs[0].request,undefined);
  assert.equal(act(act(after,"skip"),"finish").fleet[0].dock,"earth");
});
test("保留下一站，或明确跳过后在航段内调整，离线和前台均不越过决策点",()=>{
  for(const offline of [false,true]){
    const s=paused("pilot","mars",["earth","europa"],offline,380);
    const q=queue(s,"venus");
    assert.equal(q.jobs[0].request.at,legEnds(s.jobs[0])[0]);
    const saved=recoverPlayback(q,"new","old",q.clock,q.clock+99999);
    assert.equal(saved.jobs[0].request.id,q.jobs[0].request.id);
    const updated=act(act(saved,"skip"),"applyReroute");
    assert.deepEqual(updated.jobs[0].stops,["earth","europa"]);
    assert.equal(updated.jobs[0].nextStop,1);
    assert.equal(updated.jobs[0].elapsed,legEnds(updated.jobs[0])[0]);
    const direct=queue(s,"saturn",true);
    assert.ok(direct.jobs[0].request.at<legEnds(s.jobs[0])[0]);
    assert.deepEqual(act(direct,"applyReroute",100000).jobs[0].stops,[]);
  }
});
test("星门出口转常规飞行，原星门只计费与扣电一次，撤回可正常结算原单",()=>{
  const s=paused("gate","altair"),j=s.jobs[0];
  assert.equal(j.kg,100);assert.equal(j.energy,.2);
  const q=queue(s,"supply-altair");
  assert.equal(q.log[0].reroute.point,"gate");
  assert.equal(q.jobs[0].request.at,j.ms);
  assert.equal(phase(q.jobs[0],100000),"reroute");
  assert.throws(()=>act(q,"finish",100000));
  const w=act(q,"withdrawReroute",100000);
  assert.equal(act(w,"finish").loc,"altair");
  const a=act(q,"applyReroute",100000);
  assert.equal(a.jobs[0].energy,.2);
  assert.equal(a.jobs[0].kg,100+cruise(distance("altair","supply-altair")).kg);
  assert.equal(available(a),available(s));
  const done=act(act(a,"skip"),"finish");
  assert.equal(done.loc,"supply-altair");
  assert.equal(done.fleet[0].power,11.8);
  assert.equal(done.balance,s.balance-j.fee);
  assert.deepEqual(done.log[0].voyage.route,["home","altair","supply-altair"]);
});
test("折跃完成当前目的地后才换线，保留中间冷却和最后冷却",()=>{
  const s=paused("fold","proxima");
  const q=queue(s,"barnard",true);
  assert.equal(q.log[0].reroute.point,"fold");
  assert.equal(q.jobs[0].request.at,s.jobs[0].ms);
  const a=act(act(q,"skip"),"applyReroute");
  assert.deepEqual(a.jobs[0].stops,["proxima"]);
  assert.ok(a.jobs[0].foldStats.jumps>s.jobs[0].foldStats.jumps);
  assert.ok(a.jobs[0].kg>s.jobs[0].kg);
  const done=act(act(a,"skip"),"finish");
  assert.ok(done.fleet[0].foldReady>done.clock);
  assert.equal(done.loc,"barnard");
});
test("同一航段再次转向不退还此前用量，剩余燃料不足时保留订单",()=>{
  const a=act(queue(paused(),"saturn"),"applyReroute",10000);
  const b=act(act(a,"resume"),"pause",400);
  const c=act(queue(b,"earth"),"applyReroute",10000);
  const bends=c.jobs[0].course.bends;
  assert.equal(bends.length,2);
  assert.deepEqual(bends[0],a.jobs[0].course.bends[0]);
  assert.ok(c.jobs[0].kg>bends[0].kg+bends[1].kg);
  const s=paused();
  s.fleet[0].gift=s.jobs[0].kg;
  const snapshot=structuredClone(s);
  assert.throws(()=>queue(s,"saturn"),/Insufficient fuel/);
  assert.deepEqual(s,snapshot);
});
test("常规轨迹的加速、巡航、制动与耗油连续，始末速度归零",()=>{
  for(const to of ["earth","proxima","altair"]){
    const path=arc("home",to,0);
    let last=0;
    for(let i=0;i<=100;i++){
      const f=sample(path,i/100);
      assert.ok(f.fraction>=last && f.fraction<=1);
      assert.ok(Math.abs(f.fraction+sample(path,1-i/100).fraction-1)<1e-8);
      last=f.fraction;
    }
    assert.equal(sample(path,0).delta,0);
    assert.equal(sample(path,1).delta,0);
    assert.ok(Math.abs(sample(path,1).kg-path.kg)<.000002);
  }
});

test("旧档在水星停靠的精确时间仍被识别成已飞航段",()=>{
  const s=paused("pilot","sirius",["mercury"],false,10);
  const j=s.jobs[0];
  delete j.version;
  // This precise playback time was persisted by the previous version.
  j.elapsed=37.44788511413024;
  assert.equal(legEnds(j)[0],j.elapsed);
  assert.equal(completedStop(j,s.clock),1);
  assert.throws(()=>previewQueue(s,j.id,"earth",s.clock+1,true));
  const freshPlan=previewReroute(s,j.id,"earth",s.clock+1,[]);
  assert.deepEqual(freshPlan.next.stops,["mercury"]);
  assert.equal(freshPlan.next.version,2);
});

test("母港飞往木星时，返航与改飞木卫二保留各自的距离、航向和耗油",()=>{
  const s=paused("remote","jupiter",[],true,1000);
  const via=act(queue(s,"europa"),"applyReroute",2000);
  const back=act(queue(s,"home"),"applyReroute",2000);
  const first=via.jobs[0],second=back.jobs[0];
  const moon=arc("home","europa",0,first.course);
  const home=arc("home","home",0,second.course);
  assert.ok(moon.length>distance("home","jupiter")*.8);
  assert.equal(home.length,second.course.bends[0].distance);
  assert.equal(second.course.bends[0].angle,180);
  assert.ok(first.course.bends[0].angle<90);
  assert.ok(first.kg>second.kg && first.elapsed<first.ms/2);
  assert.ok(moon.travel>home.travel);
  const done=act(act(via,"skip"),"finish");
  assert.equal(done.fleet[0].distanceLy,moon.travel);
  assert.equal(done.fleet[0].dock,"europa");
  assert.equal(done.loc,"home");
});
