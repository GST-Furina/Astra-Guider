import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_ACCOUNT } from "../src/core/account.ts";
import { requestChange, nextLeg, validTrip } from "../src/core/itinerary.ts";
import { sanitizeBook, type VoyageOrder } from "../src/core/orders.ts";
import { planRoutes } from "../src/core/planner.ts";
import { findRoute } from "../src/core/router.ts";

const stars = ["a","b","c"].map((id,i) => ({ id, nameZh:id, nameEn:id, raDeg:0, decDeg:0, distanceLy:1+i*4, source:"test" }));
const order: VoyageOrder = { id:"v", owner:"guest", mode:"official", planKind:"solar", status:"flying",
  fromId:"home", waypoints:["io","europa"], toId:"mars", createdAt:1, updatedAt:1, elapsed:2 };

test("多站往返保留顺序，候选方案均经过指定站点", () => {
  const plans = planRoutes(stars,"a","a",{radiusLy:9,waypoints:["c","b"]});
  assert.ok(plans.length);
  for (const p of plans) {
    const seq = p.segments.map(s=>s.to);
    assert.ok(seq.indexOf("c")>=0 && seq.lastIndexOf("b")>seq.indexOf("c"));
    assert.equal(seq[seq.length-1],"a");
  }
});
test("折跃冷却不能由途经点重置，不可达不删点", () => {
  assert.equal(findRoute(stars,"a","c",{radiusLy:3,waypoints:["b"]}),null);
  assert.equal(findRoute(stars,"a","c",{radiusLy:10,waypoints:["missing"]}),null);
  assert.equal(findRoute(stars,"a","c",{radiusLy:10,waypoints:["b","b"]}),null);
});
test("普通用户演示审批保留本航段、未完成指定站，重载后在航段边界生效", () => {
  const result = requestChange(order,"earth",EMPTY_ACCOUNT)!;
  assert.equal(result.channel,"demo");
  const saved = sanitizeBook({current:result.order}).current!;
  assert.equal(saved.elapsed,2);
  assert.equal(saved.toId,"mars");
  assert.equal(requestChange(saved,"venus",EMPTY_ACCOUNT),null);
  const next = nextLeg(saved)!;
  assert.equal(next.legIndex,1);
  assert.deepEqual(next.waypoints,["io","europa"]);
  assert.equal(next.toId,"earth");
  assert.equal(next.elapsed,0);
  assert.equal(nextLeg(nextLeg(next)!),null);
});
test("舰长末段改航保留正在飞的终点，不瞬移", () => {
  const a = {...EMPTY_ACCOUNT,accountNo:"c",command:true,verified:true,role:"captain" as const};
  const current = {...order,owner:"c",legIndex:2};
  const result = requestChange(current,"home",a)!;
  assert.equal(result.channel,"captain");
  assert.deepEqual(nextLeg(result.order)?.waypoints,["io","europa","mars"]);
  assert.equal(requestChange(current,"home",{...a,command:false})?.channel,"demo");
});
test("跨账户、重复终点、非太阳系、模拟改航拒绝且原计划不变", () => {
  for (const id of ["europa","mars","sirius","", "unknown"]) assert.equal(requestChange(order,id,EMPTY_ACCOUNT),null);
  assert.equal(requestChange(order,"home",{...EMPTY_ACCOUNT,accountNo:"x"}),null);
  assert.equal(requestChange({...order,mode:"simulation"},"home",EMPTY_ACCOUNT),null);
  assert.equal(order.redirect,undefined);
  assert.equal(validTrip(["home","io","home"]),true);
});
