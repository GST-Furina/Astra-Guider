/* 订阅数据的形状测试：这一步不卖东西，只保证 8 条、id 唯一、顺序和空价格都对。
   价格或权益一旦被谁偷偷填上数字，这里会先炸。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PLAN_CATEGORIES,
  PLAN_PERK_PENDING,
  PLAN_TIERS,
  PLANS,
  plansOf,
} from "../src/data/plans.ts";

const TIER_ORDER = ["free", "standard", "pro", "ultra"];

test("共 8 条：两类 × 四档", () => {
  assert.equal(PLANS.length, 8);
  assert.equal(PLAN_CATEGORIES.length, 2);
  assert.equal(PLAN_TIERS.length, 4);
});

test("id 唯一，且等于 `${category}-${tier}`", () => {
  const ids = PLANS.map((plan) => plan.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const plan of PLANS) assert.equal(plan.id, `${plan.category}-${plan.tier}`);
});

test("两类各含四档，顺序都是 free、standard、pro、ultra", () => {
  for (const category of ["user", "captain"] as const) {
    const plans = plansOf(category);
    assert.equal(plans.length, 4);
    assert.deepEqual(
      plans.map((plan) => plan.tier),
      TIER_ORDER,
    );
    // PLANS 的整体顺序也按类别分块，界面上两行不会交错
    assert.deepEqual(
      PLANS.filter((plan) => plan.category === category).map((plan) => plan.id),
      TIER_ORDER.map((tier) => `${category}-${tier}`),
    );
  }
});

test("价格一律为空，界面才会显示「待补充」", () => {
  for (const plan of PLANS) assert.equal(plan.price, "");
});

test("权益只有占位那一句，没有编造的具体内容", () => {
  for (const plan of PLANS) {
    assert.equal(plan.perks.length, 1);
    assert.deepEqual(plan.perks[0], PLAN_PERK_PENDING);
  }
});
