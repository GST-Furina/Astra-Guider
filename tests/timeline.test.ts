import test from "node:test";
import assert from "node:assert/strict";
import { timeline } from "../src/core/timeline.ts";

test("探索的时光按实际目的地归组，不累计母星、途经点或其他账号",()=>{
  const order = {owner:"guest",mode:"official",status:"arrived",updatedAt:1,fromId:"home",toId:"earth",subId:"moon",waypoints:["mars"]};
  const result=timeline("guest",undefined,[order,{...order,updatedAt:3},{...order,owner:"someone"},
    {...order,status:"cancelled"},{...order,mode:"simulation"}]);
  assert.deepEqual([...result.arrivals.keys()],["moon"]);
  assert.deepEqual(result.arrivals.get("moon").map(e=>e.at),[3,1]);
  assert.equal(result.departures.get("home").length,2);
  assert.equal(result.total,2);
});

test("只统计个人完结航程，旧凭据匹配订票方式，港口单列",()=>{
  const route=["station-tianshu","mars"];
  const finish=(id,mode)=>({action:"finish",at:id,voyage:{id,mode,route}});
  const state={owner:"guest",log:[finish(1,"seat"),finish(2,"remote"),finish(3),finish(4),finish(5),
    {action:"book",note:"#3 remote home → mars"},{action:"book",note:"#4 pilot station-tianshu → mars"},
    {...finish(6,"seat"),action:"cancel"}]};
  const result=timeline("guest",state,[]);
  assert.deepEqual(result.departures.get("station-tianshu").map(e=>e.at),[4,1]);
  assert.equal(result.arrivals.get("mars").length,2);
  assert.equal(timeline("another",state,[]).total,0);
});
