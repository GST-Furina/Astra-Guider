import { test } from "node:test";
import assert from "node:assert/strict";
import { findTarget, targetsFor } from "../src/data/systems.ts";
import { moonsOf, planetRadii, satellites } from "../src/data/solar.ts";
import { fact, searchAtlas } from "../src/core/atlas-search.ts";
import { solarLeg } from "../src/core/voyage-link.ts";

test("近邻恒星系的行星资料可检索，轨道半长轴和周期取自同一来源",()=>{
  const ids=["proxima","barnard","epseri","lalande","ross128","gj1061","teegarden","yzcet","luytens","epsind","gj725a"];
  const planets=ids.flatMap(targetsFor).filter(t=>t.kind==="planet");
  assert.equal(planets.length,23);
  for(const p of planets){
    assert.ok(p.orbitAu!>0 && p.periodDays!>0 && !p.fictional,p.id);
    assert.match(p.source,/^https:\/\/exoplanetarchive\.ipac\.caltech\.edu\//);
    const hit=searchAtlas(p.nameZh)[0];
    assert.equal(hit.id,p.id);
    assert.ok(fact(hit,false).includes(p.periodDays+" 天"));
  }
  assert.equal(findTarget("epsind-b")?.orbitAu,15.76);
  assert.equal(findTarget("gj725a-b")?.periodDays,11.2201);
  assert.equal(findTarget("barnard-e")?.periodDays,6.7392);
  assert.equal(findTarget("luytens-c")?.orbitAu,.036467);
});

test("太阳系的具名卫星都有独立 ID、母星、半径、轨道和可规划目标", () => {
  const count = [0,0,1,2,57,63,27,14];
  const planets=targetsFor("sun").filter(b=>b.kind==="planet");
  assert.deepEqual(planets.map(p=>moonsOf(p.id).length),count);
  assert.equal(new Set(satellites.map(m=>m.id)).size,164);
  assert.equal(new Set(satellites.map(m=>m.nameZh)).size,164);
  assert.equal(targetsFor("sun").filter(t=>t.kind==="moon").length,164);
  for(const m of satellites){
    const t=findTarget(m.id);
    assert.ok(t && t.parentId===m.planet && t.kind==="moon" && !t.fictional);
    assert.ok(m.radiusKm>0 && m.axisKm>planetRadii[m.planet] && Number.isFinite(m.days) && m.days!==0,m.id);
    assert.equal(searchAtlas(m.nameZh)[0].id,m.id);
    assert.equal(searchAtlas(m.name)[0].id,m.id);
  }
});
test("保留原始木卫二别名，支持按编号和中英文查卫星",()=>{
  for(const q of ["木卫2","木卫二","muweier","europa"])assert.equal(searchAtlas(q)[0].id,"europa");
  for(const q of ["海卫1","海卫一","Triton"])assert.equal(searchAtlas(q)[0].id,"triton");
  assert.ok(moonsOf("neptune").find(m=>m.id==="triton")!.days<0);
});
test("卫星所属母星决定日心航段距离，同一行星的卫星间保留局部距离",()=>{
  const length=(a:string,b:string)=>solarLeg(a,b,500).flight.legs[0].distanceLy;
  const local=length("home","europa");
  assert.ok(local>0 && local<.01);
  assert.ok(length("io","europa")>local);
  assert.ok(length("moon","triton")>28);
  assert.equal(length("triton","moon"),length("moon","triton"));
  assert.ok(solarLeg("moon","triton",500).flight.duration>solarLeg("home","europa",500).flight.duration);
});
