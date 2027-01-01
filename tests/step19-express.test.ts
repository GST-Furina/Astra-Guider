import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {buildFlight,frameOf,initialState} from "../src/core/flight.ts";
import {playbackDurations,playFor,playbackLeft,rates} from "../src/core/route-guidance.ts";
import {findCommands} from "../src/ui/settings-search.ts";

test("两套航行视图在 0.25–100 倍下使用相同的快掠与跃迁时长，按真实时间跨段",()=>{
  const api={exports:{} as any};
  runInNewContext(readFileSync(new URL("../public/navigation/engine.js",import.meta.url),"utf8"),{module:api});
  const {route,duration}=api.exports;
  const flight=buildFlight([
    {type:"wormhole",wormholeId:"A",wormholeKind:"stable",from:"a",to:"b",spanLy:3,distanceLy:0,cost:1},
    {type:"fold",from:"b",to:"c",distanceLy:7,cost:1},
    {type:"cruise",from:"c",to:"d",distanceLy:1,cost:1},
  ],53);
  const worm=route(3,0).parts[1],fold=route(2,1).parts[2];
  worm.rapid=fold.rapid=true;
  for(const rate of rates){
    const durations=playbackDurations(flight,{pace:"standard",effects:"smart",rate,wormView:"rapid",foldView:"rapid"});
    const close=(n:number,m:number)=>assert.ok(Math.abs(n-m)<1e-6,`${n} ≠ ${m}`);
    close(durations[0],duration(worm,rate,"smart"));close(durations[1],duration(fold,rate,"smart"));
    const begin=initialState(flight);
    const first=playFor(begin,durations,3.1);
    assert.equal(playFor(first,durations,0),first);
    const jump=playFor(first,durations,3.8);
    assert.equal(frameOf(jump).phase,"fold-vanish");
    assert.equal(frameOf(jump).visible,false);
    close(playbackLeft(jump,durations),playbackLeft(begin,durations)-6.9);
    const resume=playFor(jump,durations,.3);
    assert.equal(frameOf(resume).phase,"fold-appear");
    assert.equal(playFor(resume,durations,playbackLeft(resume,durations)).arrived,true);
    const a=playFor(begin,durations,4.55);
    close(frameOf(a).phaseT,.5);
    let b=begin;
    for(let i=0;i<91;i++)b=playFor(b,durations,.05);
    close(a.t,b.t);
  }
});
test("星图流光每趟恰好三次，均在加速前结束，暂停和倒回时光强可重现",()=>{
  const charge=runInNewContext(readFileSync(new URL("../public/navigation/transit.js",import.meta.url),"utf8")+"\nAstraTransit.charge");
  const patterns=new Set();
  for(let seed=0;seed<60;seed++){
    const onsets:number[]=[];
    let on=false,power=0;
    for(let i=0;i<=325;i++){
      const t=i/325,{pulse,drive}=charge(t,seed);
      assert.equal(charge(t,seed).pulse,pulse);
      if(pulse&&!on)onsets.push(i);
      on=pulse>0;
      assert.ok(drive>=power&&drive<=1);
      if(drive>0)assert.equal(pulse,0);
      power=drive;
    }
    assert.equal(onsets.length,3);
    assert.ok(onsets[2]<240&&onsets[0]>=80);
    patterns.add(onsets.join());
    assert.equal(power,1);
  }
  assert.ok(patterns.size>30);
});
test("灵动岛按中文、组合词和英文搜索设置，并优先精确匹配",()=>{
  const lookup=(word:string)=>findCommands(word,[])[0]?.id;
  assert.equal(lookup("壁纸模糊"),"pref-blur");
  assert.equal(lookup("玻璃 靠近范围"),"pref-glass-radius");
  assert.equal(lookup("局部光亮"),"pref-glass-reflection");
  assert.equal(lookup("光斑颜色"),"pref-glass-lightColor");
  assert.equal(lookup("光亮半径"),"pref-glass-lightRadius");
  assert.equal(lookup("reset pointer lighting"),"pref-glass-light-reset");
  assert.equal(lookup("smart zoom"),"pref-guidance-auto");
  assert.equal(lookup("ＦＯＬＤ"),"pref-[data-fold-view]");
  assert.equal(lookup("鼠标"),"pref-pointer-normal");
  assert.equal(lookup("首页设置"),"pref-idle-map");
  assert.equal(lookup("特殊动画"),"pref-guidance-effects");
  assert.equal(lookup("EMPTY-COMMAND-TEST"),undefined);
});
