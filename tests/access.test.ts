/* 虫洞权限、卡片状态、默认方案过滤。
   开发环境的 localStorage 模拟只在 Vite 开发构建里生效，Node 测试里不触发。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canUseWormhole,
  defaultRouteWormholes,
  hasGradeU,
  isOfficialFleet,
} from "../src/core/access.ts";
import { fresh, execute, quote } from "../src/core/operations.ts";
import { EMPTY_ACCOUNT } from "../src/core/account.ts";
import { WORMHOLES } from "../src/data/catalog.ts";

test("stable 与 natural 始终可用", () => {
  assert.deepEqual(canUseWormhole("stable", EMPTY_ACCOUNT), { ok: true });
  assert.deepEqual(canUseWormhole("natural", EMPTY_ACCOUNT), { ok: true });
  assert.deepEqual(canUseWormhole("stable", null), { ok: true });
});

test("maintenance 不可用，原因是维护中", () => {
  assert.deepEqual(canUseWormhole("maintenance", EMPTY_ACCOUNT), { ok: false, reason: "维护中" });
});

test("未持卡时 restricted 不可用，原因是需要 U 级执舰资格", () => {
  assert.deepEqual(canUseWormhole("restricted", EMPTY_ACCOUNT), {
    ok: false,
    reason: "需要 U 级执舰资格",
  });
  assert.deepEqual(canUseWormhole("restricted", null), { ok: false, reason: "需要 U 级执舰资格" });
});

test("无账户不得使用 U 级与官方权限", () => {
  assert.equal(hasGradeU(EMPTY_ACCOUNT), false);
  assert.equal(isOfficialFleet(EMPTY_ACCOUNT), false);
  assert.equal(hasGradeU(null), false);
  assert.equal(isOfficialFleet(null), false);
});

test("默认方案过滤：稳定星门可用，检修门/限制级/游隙不进默认方案", () => {
  const usable = defaultRouteWormholes(WORMHOLES, EMPTY_ACCOUNT);
  assert.ok(usable.length > 0);
  assert.equal(usable.every((hole) => hole.kind === "stable"), true);
  assert.equal(usable.some((hole) => hole.kind === "maintenance"), false);
  assert.equal(usable.some((hole) => hole.kind === "restricted"), false);
  assert.equal(usable.some((hole) => hole.kind === "natural"), false);
});

test("受限星门核对持卡账户、当前卡和挂失状态，维护星门始终关闭",()=>{
  const s=execute(fresh("captain-1",1,8),{op:"issue"},2);
  const a={...EMPTY_ACCOUNT,accountNo:s.owner,verified:true,clearance:s};
  assert.ok(hasGradeU(a));
  assert.ok(defaultRouteWormholes(WORMHOLES,a).some(g=>g.kind==="restricted"));
  assert.equal(canUseWormhole("maintenance",a).ok,false);
  assert.equal(quote(s,"gate",0,"epsind",false,3).kg,100);
  for(const changed of [{...a,accountNo:"other"},{...a,verified:false},{...a,clearance:undefined}])
    assert.equal(canUseWormhole("restricted",changed).ok,false);
  for(const clearance of [execute(s,{op:"lock"},3),execute(s,{op:"card",n:7},3),{...s,lockedCards:[8]}]){
    assert.equal(hasGradeU({...a,clearance}),false);
    assert.throws(()=>quote(clearance,"gate",0,"epsind",false,4));
  }
});
