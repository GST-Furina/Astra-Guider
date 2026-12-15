/* 虫洞权限占位：类型规则、占位函数恒 false、默认方案过滤。
   开发环境的 localStorage 模拟只在 Vite 开发构建里生效，Node 测试里不触发。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canUseWormhole,
  defaultRouteWormholes,
  hasGradeU,
  isOfficialFleet,
} from "../src/core/access.ts";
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

test("restricted 目前一律不可用，原因是需要 U 级执舰资格", () => {
  assert.deepEqual(canUseWormhole("restricted", EMPTY_ACCOUNT), {
    ok: false,
    reason: "需要 U 级执舰资格",
  });
  assert.deepEqual(canUseWormhole("restricted", null), { ok: false, reason: "需要 U 级执舰资格" });
});

test("占位函数：hasGradeU / isOfficialFleet 恒为 false", () => {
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
