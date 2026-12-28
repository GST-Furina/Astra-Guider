import test from "node:test";
import assert from "node:assert/strict";
import {
  available, cr, execute, fresh, legEnds, phase, previewQueue, previewReroute, previewWork,
  recoverPlayback, type Command, type State
} from "../src/core/operations.ts";
import { kg6 } from "../src/core/energy.ts";
import { market } from "../src/core/ports.ts";
import { frame } from "../src/core/locator.ts";
import type { StopPlan } from "../src/core/stop-tasks.ts";

function account() {
  const s=execute(fresh("captain",0,3),{op:"issue"},1);
  s.balance=cr(5000);
  return s;
}
function book(stops:string[],tasks?:StopPlan[],patch:Partial<Command>={},s=account()) {
  return execute(s,{op:"book",mode:"pilot",to:"mars",stops,tasks,confirm:true,...patch},s.clock+1);
}
function act(s:State,op:string,patch:Partial<Command>={},dt=1) {
  return execute(s,{op,n:s.jobs[0].id,...patch},s.clock+dt);
}
function start(s:State) {
  const {token}=previewWork(s,s.jobs[0].id,s.clock+1);
  return act(s,"startWork",{ticketToken:token,confirm:true},2);
}
function accept(s:State) {
  const w=s.jobs[0].work!;
  return act(s,"finishWork",{requestId:w.id,confirm:true},w.start+w.ms-s.clock);
}
function complete(s:State) {
  const arrived=act(s,"skip");
  assert.equal(phase(arrived.jobs[0],arrived.clock),"arrival");
  return act(arrived,"finish");
}
function aboard(s:State) {return kg6(s.fleet[0].gift+s.fleet[0].bought)}

test("途经任务 · 校验任务数量、停靠能力、组合和等待时长",()=>{
  const s=account(),before=structuredClone(s);
  for (const tasks of [
    [{actions:["observe"]},{actions:[]}], [{actions:["refuel"]}],
    [{actions:["dock","flyby"]}], [{actions:["observe","observe"]}],
    [{actions:["wait"]}], [{actions:["wait"],seconds:3}], [{actions:["unknown"]}],
  ]) assert.throws(()=>book(["earth"],tasks as StopPlan[],{},s));
  assert.throws(()=>book(["earth"],[{actions:["dock"]}],{mode:"seat"},s));
  assert.deepEqual(s,before);
});

test("途经任务 · 自动站与无任务旧档沿用原有前台和离线行为",()=>{
  for (const tasks of [undefined,[{actions:[]}]]) {
    const online=book(["earth"],tasks);
    assert.equal(complete(online).loc,"mars");
    const offline=book(["earth"],tasks,{offline:true});
    delete offline.jobs[0].version;
    delete offline.jobs[0].tasks;
    const old=recoverPlayback(offline,"new","previous",30,90000);
    const at=act(old,"skip");
    assert.equal(phase(at.jobs[0],at.clock),"stop");
    assert.equal(complete(act(at,"continueLeg")).loc,"mars");
  }
});

test("途经任务 · 飞越与观测自动记入报告，中转和停靠依次等待确认",()=>{
  for (const offline of [false,true]) {
    const s=book(["saturn","uranus","neptune"],[
      {actions:["flyby","observe"]},{actions:["transfer"]},{actions:["dock"]}
    ],{offline,mode:"remote"});
    const first=act(s,"skip"),j=first.jobs[0];
    assert.equal(phase(j,first.clock),"stop");
    assert.equal(j.elapsed,legEnds(j)[1]);
    assert.equal(frame(j,first.clock).to,"uranus");
    assert.equal(first.loc,"home");
    assert.throws(()=>act(first,"finish"));
    const second=act(act(first,"continueLeg"),"skip");
    assert.equal(frame(second.jobs[0],second.clock).to,"neptune");
    const done=complete(act(second,"continueLeg"));
    assert.equal(done.loc,"home");
    assert.equal(done.fleet[0].dock,"mars");
    const reports=done.log[0].voyage!.reports!;
    assert.deepEqual(reports.map(r=>r.dock),["saturn","uranus","neptune"]);
    assert.deepEqual(reports[0].actions,["flyby","observe"]);
    assert.ok(reports[0].speed!>0);
    assert.equal(done.log[0].voyage!.fuelKg,j.kg);
    assert.equal(aboard(done),kg6(aboard(s)-j.kg));
  }
});

test("途经任务 · 观测和等待支持恢复，执行中禁止绕过、提前验收和重放",()=>{
  const s=book(["earth"],[{actions:["observe","wait"],seconds:5}]);
  const id=s.jobs[0].id;
  assert.throws(()=>previewWork(s,id,s.clock));
  const at=act(s,"skip");
  assert.equal(phase(at.jobs[0],at.clock),"stop");
  assert.throws(()=>act(at,"continueLeg"));
  const original=structuredClone(at),p=previewWork(at,id,at.clock);
  assert.deepEqual(at,original);
  assert.ok(p.work.ms>=5000);
  assert.equal(p.work.fee,0n);
  assert.throws(()=>act(at,"startWork",{confirm:true,ticketToken:"stale"}));
  assert.throws(()=>act(at,"startWork",{ticketToken:p.token}));
  const running=start(at),w=running.jobs[0].work!;
  const confirm={requestId:w.id,confirm:true};
  assert.throws(()=>previewWork(running,id,running.clock));
  assert.throws(()=>previewReroute(running,id,"saturn",running.clock));
  for(const op of ["skip","continueLeg","finish","skipWork"]) assert.throws(()=>act(running,op,confirm));
  assert.throws(()=>act(running,"finishWork",confirm,w.ms-1));
  assert.throws(()=>act(running,"finishWork",{...confirm,requestId:w.id+1},w.ms));
  const recovered=recoverPlayback(structuredClone(running),"new","old",running.clock,running.clock+w.ms);
  const done=accept(recovered);
  assert.equal(done.jobs[0].reports!.length,1);
  assert.equal(done.jobs[0].reports![0].seconds,5);
  assert.throws(()=>act(done,"finishWork",confirm));
  assert.throws(()=>start(done));
  assert.equal(complete(act(done,"continueLeg")).log[0].voyage!.reports!.length,1);
});

test("途经任务 · 跳过未开始的作业只留跳过记录，不冻结资金或领用库存",()=>{
  const at=act(book(["station-tianshu"],[{actions:["refuel","repair"]}]),"skip");
  assert.throws(()=>act(at,"skipWork"));
  assert.throws(()=>act(at,"skipWork",{confirm:true,stopIndex:1}));
  const skipped=act(at,"skipWork",{confirm:true,stopIndex:0});
  assert.equal(available(skipped),available(at));
  assert.deepEqual(skipped.stocks,at.stocks);
  assert.deepEqual(skipped.fleet,at.fleet);
  assert.throws(()=>act(skipped,"skipWork",{confirm:true}));
  const done=complete(act(skipped,"continueLeg"));
  assert.equal(done.log[0].voyage!.reports![0].skipped,true);
  assert.equal(done.balance,at.balance);
});

test("途经任务 · 天枢站补给、维修和整备合并冻结，验收扣款且到港只扣剩余航段",()=>{
  const s=account(),station="station-tianshu";
  Object.assign(s.fleet[0],{health:80,age:41,power:8,gift:900000});
  const at=act(book([station],[{actions:["refuel","repair","overhaul"]}],{mode:"remote"},s),"skip");
  const original=structuredClone(at),q=previewWork(at,at.jobs[0].id,at.clock+1);
  assert.deepEqual(at,original);
  const {work}=q;
  assert.ok(work.fee>0n && work.fuelToDate>0 && work.yearsToDate>0);
  assert.equal(work.fee,work.port!.price+work.yard!.fee);
  const scarce=structuredClone(at);
  scarce.balance=work.fee-1n;
  assert.throws(()=>start(scarce));
  assert.deepEqual(scarce.stocks,at.stocks);
  const running=start(at),before=market(at,station,at.clock)!.stock;
  assert.equal(running.balance,s.balance);
  assert.equal(available(running),available(at)-work.fee);
  assert.equal(running.stocks![station].fuel,kg6(before.fuel-work.port!.fuel));
  assert.equal(running.stocks![station].power,before.power-work.port!.power);
  const done=accept(running),ship=done.fleet[0];
  assert.equal(done.balance,s.balance-work.fee);
  assert.equal(available(done),available(running));
  assert.deepEqual(done.stocks,running.stocks);
  assert.equal(ship.dock,"home");
  assert.equal(ship.health,100);
  assert.equal(ship.services!.length,1);
  assert.equal(ship.power,12);
  assert.equal(aboard(done),kg6(aboard(s)-work.fuelToDate+work.port!.fuel));
  const end=complete(act(done,"continueLeg")),voyage=end.log[0].voyage!;
  assert.equal(end.balance,done.balance);
  assert.equal(end.loc,"home");
  assert.equal(end.fleet[0].dock,"mars");
  assert.equal(aboard(end),kg6(aboard(s)+work.port!.fuel-at.jobs[0].kg));
  assert.equal(voyage.fuelKg,at.jobs[0].kg);
  assert.equal(voyage.reports![0].fee,work.fee);
  assert.equal(voyage.reports![0].serviceId,work.yard!.id);
  assert.ok(Math.abs(end.fleet[0].age-(at.jobs[0].years-work.yearsToDate))<1e-8);
});

test("途经任务 · 母港先用托管库存，奖励 CR 补给仍为受限燃料",()=>{
  const s=account();
  Object.assign(s.fleet[0],{dock:"earth",gift:999000,power:10});
  s.loc="earth";
  s.bank=100;s.electric=1;
  s.rewards=[{source:"test",at:1,cr:s.balance,iuc:0n}];
  const at=act(book(["home"],[{actions:["refuel"]}],{},s),"skip");
  const running=start(at),w=running.jobs[0].work!;
  assert.equal(running.bank,0);
  assert.equal(running.electric,0);
  assert.ok(w.home!.bought>0 && w.home!.grid>0);
  const paid=accept(running);
  assert.equal(paid.balance,s.balance-w.fee);
  assert.equal(paid.fleet[0].bought,0);
  assert.equal(paid.fleet[0].gift,1e6);
  const end=complete(act(paid,"continueLeg"));
  assert.equal(end.loc,"mars");
  assert.equal(aboard(end),kg6(1e6-(at.jobs[0].kg-w.fuelToDate)));
});

test("途经任务 · 上一站的跳过指令和报价不能重放到下一站",()=>{
  const first=act(book(["earth","moon"],[{actions:["observe"]},{actions:["observe"]}]),"skip");
  const stale=previewWork(first,first.jobs[0].id,first.clock+1).token;
  const skipped=act(first,"skipWork",{stopIndex:0,confirm:true});
  const second=act(act(skipped,"continueLeg"),"skip");
  assert.throws(()=>act(second,"skipWork",{stopIndex:0,confirm:true}));
  assert.throws(()=>act(second,"startWork",{ticketToken:stale,confirm:true}));
  const done=complete(act(accept(start(second)),"continueLeg"));
  assert.deepEqual(done.log[0].voyage!.reports!.map(r=>[r.dock,!!r.skipped]),[["earth",true],["moon",false]]);
});

test("途经任务 · 飞越后排队改航在下一停靠点执行，不能越过待处理的观测",()=>{
  const j=book(["saturn","uranus","neptune"],[
    {actions:["flyby","observe"]},{actions:["observe"]},{actions:["transfer"]},
  ],{offline:true});
  const paused=act(j,"pause",{},20);
  const n=paused.jobs[0].id,to="earth";
  const plan=previewQueue(paused,n,to,paused.clock+1,true);
  assert.equal(plan.at,legEnds(paused.jobs[0])[1]);
  const q=act(paused,"queueReroute",{to,direct:true,confirm:true,ticketToken:plan.token});
  const ready=act(q,"skip");
  const changed=act(ready,"applyReroute",{confirm:true,requestId:ready.jobs[0].request!.id});
  assert.equal(phase(changed.jobs[0],changed.clock),"stop");
  assert.deepEqual(changed.jobs[0].stops,["saturn","uranus"]);
  assert.deepEqual(changed.jobs[0].tasks!.map(p=>p.actions),[["flyby","observe"],["observe"]]);
  assert.throws(()=>act(changed,"continueLeg"));
  assert.throws(()=>previewReroute(changed,n,"mars",changed.clock+1));
  const done=complete(act(accept(start(changed)),"continueLeg"));
  assert.equal(done.loc,to);
  assert.equal(done.log[0].voyage!.version,2);
  assert.deepEqual(done.log[0].voyage!.reports!.map(r=>r.dock),["saturn","uranus"]);
});

test("途经任务 · 补给后立即改航保留领料与扣款凭证，只扣新路线未飞部分",()=>{
  const s=account();
  const at=act(book(["station-tianshu","moon"],[{actions:["refuel"]},{actions:["wait"],seconds:5}],{},s),"skip");
  const running=start(at),w=running.jobs[0].work!;
  const paid=accept(running),to="saturn";
  const plan=previewReroute(paid,paid.jobs[0].id,to,paid.clock+1,[]);
  const changed=act(paid,"redirect",{confirm:true,to,stops:[],ticketToken:plan.token});
  assert.deepEqual(changed.jobs[0].debited,paid.jobs[0].debited);
  assert.deepEqual(changed.jobs[0].reports,paid.jobs[0].reports);
  const done=complete(changed);
  const v=done.log[0].voyage!;
  assert.deepEqual(v.route,["home","station-tianshu",to]);
  assert.equal(v.reports!.length,1);
  assert.equal(v.reports![0].fuel,w.port!.fuel);
  assert.equal(done.balance,s.balance-w.fee);
  assert.equal(aboard(done),kg6(aboard(s)+w.port!.fuel-v.fuelKg!));
});

test("途经任务 · 中转站直接改航也要留下该站记录",()=>{
  const at=act(book(["earth"],[{actions:["transfer"]}]),"skip");
  const to="saturn";
  const plan=previewReroute(at,at.jobs[0].id,to,at.clock+1);
  const changed=act(at,"redirect",{confirm:true,to,ticketToken:plan.token});
  const done=complete(changed);
  assert.deepEqual(done.log[0].voyage!.reports?.map(r=>[r.dock,r.actions]),[["earth",["transfer"]]]);
});

test("途经任务 · 连续两站补给与进厂，只结转各自航段的消耗和舰龄",()=>{
  const initial=account();
  Object.assign(initial.fleet[0],{gift:750000,bought:30000,health:91});
  let s=book(["station-tianshu","supply-yuanxing"],[
    {actions:["refuel","repair"]},{actions:["refuel","overhaul"]},
  ],{to:"saturn"},initial);
  let spent=0n,received=0,priorYears=0;
  for (let index=0;index<2;index++) {
    const running=start(act(s,"skip")),w=running.jobs[0].work!;
    assert.equal(w.index,index);
    assert.ok(Math.abs(w.yard!.age-(w.yearsToDate-priorYears))<1e-8);
    priorYears=w.yearsToDate;
    spent+=w.fee;
    received+=w.port!.fuel;
    s=act(accept(running),"continueLeg");
    assert.equal(aboard(s),kg6(aboard(initial)+received-w.fuelToDate));
  }
  const done=complete(s),v=done.log[0].voyage!;
  assert.equal(done.balance,initial.balance-spent);
  assert.equal(aboard(done),kg6(aboard(initial)+received-v.fuelKg!));
  assert.equal(kg6(v.giftKg!+v.boughtKg!),v.fuelKg);
  assert.equal(done.fleet[0].services!.length,2);
  assert.ok(Math.abs(done.fleet[0].totalYears!-v.years!)<1e-8);
  assert.ok(Math.abs(done.fleet[0].age-(v.years!-priorYears))<1e-8);
});
