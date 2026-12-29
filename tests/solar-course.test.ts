import {test} from "node:test";
import assert from "node:assert/strict";
import "../public/navigation/solar-orbit.js";
import {arrivalTime, courseOptions, courseRates, journey, profileOf, separation, sampleCourse, speedTable} from "../src/core/solar-course.ts";
import {satellites} from "../src/data/solar.ts";
import {ensureSchema} from "../src/core/store.ts";
import {arriveVoyage, emptyBook, sanitizeBook, startVoyage} from "../src/core/orders.ts";
import {loadNavigation, recordArrival} from "../src/core/navigation.ts";
import {officialTrip, solarLeg} from "../src/core/voyage-link.ts";
import {nextLeg} from "../src/core/itinerary.ts";

const epoch=Date.UTC(2026,11,29);
const settings=profileOf({},epoch);
const near=(a:number,b:number,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+" vs "+b);

test("行星交会使用出发与到达日期，母星平移不混入近轨距离",()=>{
  const {position,distance}=globalThis.SolarOrbit;
  for(const date of [epoch,Date.UTC(2086,10,4)]){
    const a=position("earth",date)!,b=position("jupiter",date+6*86400000)!;
    near(separation("earth","jupiter",date,6),distance(a,b));
    assert.ok(Math.abs(separation("earth","jupiter",date)-distance(a,b))>1000);
    for(const m of satellites)near(separation(m.planet,m.id,date,.73),m.axisKm,.001);
  }
});
test("逐段推进和节奏独立于倍速，三条地月航线在能耗与等待上可区分",()=>{
  const [normal,eco,fast]=courseOptions("earth","moon",settings);
  assert.ok(normal.seconds>=20 && normal.seconds<=22);
  assert.ok(fast.seconds<normal.seconds&&normal.seconds<eco.seconds);
  assert.ok(fast.fuel>normal.fuel&&normal.fuel>eco.fuel);
  assert.equal(new Set([normal,eco,fast].map(l=>l.laneId)).size,3);
  for(const rate of courseRates)assert.deepEqual(courseOptions("earth","moon",{...settings,rate})[0],normal);
  assert.ok(courseOptions("earth","moon",{...settings,pace:0})[0].seconds<normal.seconds);
  assert.ok(courseOptions("earth","moon",{...settings,pace:2})[0].seconds>normal.seconds);
  const profile=profileOf({overrides:[{leg:1,drive:1,variant:2}]},epoch);
  const [first,second]=journey(["earth","moon","triton"],profile);
  assert.deepEqual(first,normal);
  assert.equal(second.start,first.start+first.days*86400000);
  assert.equal(second.drive,1);
  assert.equal(second.variant,2);
  assert.ok(!second.local);
});
test("速度表可复现、单调、起止减速，任意播放步长都以相同地点交会",()=>{
  for(const row of journey(["home","europa","earth","moon","triton","sun"],settings)){
    const table=speedTable(row);
    assert.equal(sampleCourse(table,-.01),0);
    assert.equal(sampleCourse(table,1.2),1);
    assert.deepEqual(table,speedTable(row));
    assert.ok(sampleCourse(table,.05)<.01&&sampleCourse(table,.95)>.99);
    for(let i=1;i<=900;i++)assert.ok(sampleCourse(table,i/900)>sampleCourse(table,(i-1)/900));
    assert.equal(solarLeg(row.from,row.to,epoch,0,row).flight.duration,row.seconds);
  }
});
test("改航保留已飞航段，重载后订单、灵动岛与星舰进度一致，正式抵达只推进本账户的日期",()=>{
  const store=new Map<string,string>();
  Object.assign(globalThis,{window:{localStorage:{getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v)}}});
  ensureSchema();
  const owner="test";
  const profile=profileOf({rate:10,variant:1,drive:2},epoch);
  const route={fromId:"home",waypoints:["europa"],toId:"triton",owner,planKind:"solar",course:profile};
  const book=startVoyage(emptyBook(),{...route,mode:"official"},epoch);
  const current=nextLeg({...book.current!,redirect:"mars"})!;
  const path=["home","europa","mars"];
  const last=journey(path,profile)[1];
  current.elapsed=last.seconds*.37;
  const saved=sanitizeBook(JSON.parse(JSON.stringify({current})));
  assert.deepEqual(saved.current!.course,profile);
  const live=officialTrip(saved.current,owner,"home")!;
  assert.equal(live.to,"mars");
  near(live.ratio,.37);
  near(live.progress,sampleCourse(speedTable(last),.37));
  assert.equal(officialTrip(saved.current,"other","home"),null);
  const done=arriveVoyage(saved,epoch+10000).history[0];
  assert.ok(recordArrival({...done,mode:"simulation"}));
  assert.equal(loadNavigation(owner).simTimeMs,undefined);
  assert.ok(recordArrival(done)&&recordArrival(done));
  assert.equal(loadNavigation(owner).simTimeMs,arrivalTime(path,profile));
  assert.equal(loadNavigation(owner).dock,"mars");
  assert.equal(loadNavigation("other").simTimeMs,undefined);
});
test("无效倍速、推进和超出范围的分段配置会退回默认值",()=>{
  const safe=profileOf({rate:1e6,date:NaN,drive:7,variant:-1,pace:null,overrides:[null,{}, {leg:13}]},epoch);
  assert.deepEqual(safe,settings);
});
