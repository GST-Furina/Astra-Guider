import test from "node:test";
import assert from "node:assert/strict";
import {cr, execute, fresh, legEnds, previewQueue, previewReroute, previewWork, quote, ticketKey, type Command, type State} from "../src/core/operations.ts";
import {gwh,kg6} from "../src/core/energy.ts";
import type {DriveRequest} from "../src/core/operations-drive.ts";

function account(){
  const s=execute(fresh("captain",0,5),{op:"issue"},1);
  s.balance=cr(10000);
  s.fleet[0].power=12;
  return s;
}
const on:DriveRequest={rhythm:"standard",assist:[true]};
function command(s:State,c:Command,dt=1){
  return execute(s,{n:s.jobs[0]?.id,...c},s.clock+dt);
}
function book(s:State,station?:string){
  const stops=station?[station]:[];
  const drive:DriveRequest={rhythm:"standard",assist:stops.map(()=>true).concat(true)};
  const tasks=stops.map(()=>({actions:["refuel" as const]}));
  const j=quote(s,"remote",0,"mars",false,s.clock,stops,undefined,tasks,undefined,drive);
  return command(s,{op:"book",mode:"remote",i:0,to:"mars",tasks,stops,drive,confirm:true,ticketToken:ticketKey(j,false)});
}

test("本地私舰的节奏只影响播放时间，地月航行三档分别为 8/20/45 秒",()=>{
  const s=account();
  s.fleet[0].dock=s.loc="earth";
  const legs=(["fast","standard","immersive"] as const).map(rhythm=>
    quote(s,"pilot",0,"moon",false,3,[],undefined,[],undefined,{rhythm,assist:[false]}));
  assert.deepEqual(legs.map(j=>j.ms),[8000,20000,45000]);
  assert.ok(legs.every(j=>j.years===legs[0].years && j.kg===legs[0].kg && j.energy===0));
  const old=quote(s,"pilot",0,"moon",false,3);
  assert.equal(old.propulsion,undefined);
  assert.equal(old.kg,legs[0].kg);
  const via=quote(s,"pilot",0,"mars",false,3,["moon"],undefined,[],undefined,{rhythm:"standard",assist:[false,true]});
  assert.deepEqual(legEnds(via),[20000,via.ms]);
  const [first,last]=via.propulsion!.segments;
  assert.equal(first.power,0);
  assert.ok(last.power>0 && last.power===via.energy);
});
test("系内电力辅助按主电池容量核价，保护应急电量且不能复用其他推进报价",()=>{
  const s=account();
  const basic=quote(s,"remote",0,"mars",false,3);
  const q=()=>quote(s,"remote",0,"mars",false,3,[],undefined,[],undefined,on);
  const active=q();
  assert.ok(active.energy>0 && active.energy<=2.4 && active.kg<basic.kg);
  assert.equal(kg6(basic.kg-active.kg),active.propulsion!.segments[0].savedKg);
  assert.throws(()=>command(s,{op:"book",i:0,mode:"remote",to:"mars",drive:on,confirm:true,ticketToken:ticketKey(basic,false)}));
  assert.throws(()=>quote(s,"seat",0,"mars",false,3,[],undefined,[],undefined,on));
  assert.throws(()=>quote(s,"remote",0,"proxima",false,3,[],undefined,[],undefined,on));
  assert.throws(()=>quote(s,"remote",0,"mars",false,3,["earth"],undefined,[],undefined,on));
  s.fleet[0].power=3;
  assert.throws(q,/Reserve/);
  s.fleet[0].power=12;s.fleet[0].powerMode="sleep";
  assert.throws(q,/normal power/);
});
test("电力辅助和联动倍速下抵达只结算一次，预留电量不会随调速变化",()=>{
  const s=account();
  const booked=book(s);
  const {kg,energy,id}=booked.jobs[0];
  const accelerated=command(booked,{op:"speedAll",speed:50});
  const end=command(accelerated,{op:"finish"},5000);
  assert.equal(end.fleet[0].power,gwh(s.fleet[0].power-energy));
  assert.equal(end.log[0].voyage!.fuelKg,kg);
  assert.equal(end.log[0].voyage!.energy,energy);
  assert.throws(()=>command(end,{op:"finish",n:id}));
});
test("途经补给按前段电量和聚变燃料补满，改航保留已付凭证",()=>{
  const s=account();
  s.fleet[0].gift=950000;
  const booked=book(s,"station-tianshu");
  const at=command(booked,{op:"skip"});
  const job=at.jobs[0];
  const first=job.propulsion!.segments[0];
  const plan=previewWork(at,job.id,at.clock+1);
  assert.equal(plan.work.powerToDate,first.power);
  assert.equal(plan.work.port?.power,first.power);
  const working=command(at,{op:"startWork",confirm:true,ticketToken:plan.token});
  const work=working.jobs[0].work!;
  const paid=command(working,{op:"finishWork",confirm:true,requestId:work.id},work.ms+1);
  assert.equal(paid.jobs[0].debited?.power,first.power);
  assert.equal(paid.jobs[0].energy,gwh(job.energy-first.power));
  assert.equal(paid.fleet[0].power,12);
  const reroute=previewReroute(paid,job.id,"earth",paid.clock+1);
  const changed=command(paid,{op:"redirect",to:"earth",confirm:true,ticketToken:reroute.token});
  assert.equal(changed.jobs[0].energy,0);
  assert.deepEqual(changed.jobs[0].debited,paid.jobs[0].debited);
  const end=command(command(changed,{op:"skip"}),{op:"finish"});
  assert.equal(end.log[0].voyage!.energy,first.power);
  assert.equal(end.fleet[0].power,12);
  assert.equal(kg6(end.fleet[0].gift+end.fleet[0].bought),kg6(1000000-changed.jobs[0].kg+work.fuelToDate));
});
test("助推阶段排队改航不会清零已消耗的电量",()=>{
  const paused=command(book(account()),{op:"pause"},2500);
  const job=paused.jobs[0];
  const plan=previewQueue(paused,job.id,"earth",paused.clock+1,true);
  assert.ok(plan.next.energy>0 && plan.next.energy<=job.energy);
  const queued=command(paused,{op:"queueReroute",to:"earth",direct:true,confirm:true,ticketToken:plan.token});
  const reached=command(queued,{op:"skip"});
  const rerouted=command(reached,{op:"applyReroute",confirm:true,requestId:reached.jobs[0].request!.id});
  assert.equal(rerouted.jobs[0].energy,plan.next.energy);
  assert.equal(rerouted.jobs[0].propulsion?.segments[0].assisted,false);
});
