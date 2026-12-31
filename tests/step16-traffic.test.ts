import {test} from "node:test";
import assert from "node:assert/strict";
import {STARS} from "../src/data/catalog.ts";
import {SYSTEMS,findTarget} from "../src/data/systems.ts";
import facts from "../src/data/planet-details.json" with {type:"json"};
import {chartLinks,conditions,interval,trafficReport,trafficLabel} from "../src/core/traffic.ts";
import {planRoutes} from "../src/core/planner.ts";
import {addCorridors,rankCorridors} from "../src/core/route-guidance.ts";
import {fleetTraffic} from "../src/core/fleet-guidance.ts";
import {execute,fresh,cr} from "../src/core/operations.ts";
import {courseOptions,profileOf} from "../src/core/solar-course.ts";

const epoch=Date.UTC(2026,11,29);
const sample={from:"sun",to:"sirius",type:"cruise",distanceLy:8.6} as const;

test("天体资料与星图 ID 一一对应，质量下限和半径估计保留语义",()=>{
 const ids=SYSTEMS.filter(t=>t.kind==="planet").map(t=>t.id);
 assert.deepEqual(Object.keys(facts).sort(),ids.sort());
 for(const [id,row] of Object.entries(facts)){
  const p=findTarget(id)!;
  assert.ok(p.periodDays!>0&&p.orbitAu!>0);
  if("archive" in row){
   assert.ok(row.massEarth>0&&row.radiusEstimate>0&&row.eccentricity>=0&&row.eccentricity<1);
   assert.equal(typeof row.minimum,"boolean");
  }else assert.equal(p.starId,"sun");
 }
 assert.equal(facts["proxima-b"].minimum,true);
 assert.equal(facts["epsind-b"].minimum,false);
 assert.equal(facts["gj725a-b"].archive,"Gl 725 A b");
 assert.ok(facts.venus.rotation<0&&facts.uranus.rotation<0);
 assert.ok(Math.abs(findTarget("earth")!.periodDays!-365.256)<.01);
});
test("图层按真实空间距离稀疏连线，方向对称，一段时间内可重复",()=>{
 const lines=chartLinks(STARS);
 assert.ok(lines.length>=STARS.length);
 assert.equal(new Set(lines.map(l=>l.from+"|"+l.to)).size,lines.length);
 for(const line of lines){
  assert.ok(line.from<line.to&&line.distanceLy<=9&&line.distanceLy>0);
  const state=conditions(line,epoch);
  assert.deepEqual(conditions({...line,from:line.to,to:line.from},epoch+interval-1),state);
  assert.ok(state.until>epoch&&state.until<=epoch+3*interval);
  assert.ok(trafficLabel(state)&&trafficLabel(state,true));
 }
});
test("事件持续至时间窗结束，近轨高风险显著少于星际，折跃和虫洞有专属事件",()=>{
 const seen=new Set<string>();
 let quiet=0,localAlerts=0,starAlerts=0,specialAlerts=0;
 for(let i=0;i<2400;i++){
  const t=epoch+i*interval;
  const a=conditions(sample,t,"satellite"),b=conditions(sample,t);
  if(!a.level)quiet++;
  if(a.level===2)localAlerts++;
  if(b.level===2)starAlerts++;
  for(const type of ["cruise","fold","wormhole"] as const){
   const p={...sample,type},c=conditions(p,t);
   assert.ok(c.risk>0&&c.density>=0&&c.density<=1);
   assert.equal(conditions(p,c.until-1).event,c.event);
   if(type==="fold"&&c.level===2)specialAlerts++;
   seen.add(c.event);
  }
 }
 assert.ok(quiet>2100&&localAlerts>0&&starAlerts>localAlerts*2&&specialAlerts>starAlerts);
 assert.deepEqual([...seen].sort(),["busy","clear","control","dust","flare","fold","gate"]);
});
test("安全优先按全程风险排序，不增删候选，不暴露未知出口",()=>{
 const supplyStars=new Set<string>(),planetStars=new Set<string>();
 const options={radiusLy:9,wormholes:null,supplyStars,planetStars};
 const plans=addCorridors(STARS,"sun","sirius",options,planRoutes(STARS,"sun","sirius",options));
 const before=structuredClone(plans);
 for(let i=0;i<64;i++){
  const at=epoch+i*interval;
  const ranked=rankCorridors(plans,"safe",()=>0,supplyStars,planetStars,at);
  assert.equal(ranked.length,plans.length);
  const scores=ranked.map(p=>trafficReport(p,at)!.risk);
  assert.deepEqual(scores,[...scores].sort((a,b)=>a-b));
  assert.ok(ranked.every(p=>plans.includes(p)));
 }
 const unknown={...plans[0],adventure:{} as NonNullable<typeof plans[0]["adventure"]>};
 assert.equal(trafficReport(unknown,epoch),undefined);
 assert.deepEqual(plans,before);
});
test("太阳系预报与候选航道、私舰提示共用事件，试算不改订单",()=>{
 const a=execute(fresh("captain",0,7),{op:"issue"},1);
 a.balance=cr(10000);
 const state=execute(a,{op:"book",mode:"pilot",to:"europa"},10);
 const j=state.jobs[0],before=structuredClone(j);
 for(let i=0;i<96;i++){
  const at=epoch+i*interval;
  const row=courseOptions("home","europa",profileOf({},at))[0];
  const f=fleetTraffic(j,0,at);
  assert.equal(row.risk,f.risk);
  if(f.level)assert.equal(row.incident,f.label);
  assert.deepEqual(courseOptions("home","europa",profileOf({rate:100},at))[0],row);
 }
 assert.deepEqual(j,before);
});
