/* 主按钮的状态与过渡期重入：这层的规则全在纯函数里，直接测，不拉 DOM。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { goAction, goButtonState } from "../src/ui/route.ts";

test("主按钮：未出发是“开始”，飞行中是“暂停”，停下没过终点是“继续”", () => {
  assert.equal(goAction(false, false, false), "begin");
  assert.equal(goAction(true, true, false), "pause");
  assert.equal(goAction(false, true, false), "resume");
});

test("主按钮：过渡期一律 ignore，且置灰但仍显示“开始”", () => {
  // 星际段已抵达、系内段还没起飞：progress 已经是 1
  assert.equal(goAction(false, false, true), "ignore");
  assert.equal(goAction(true, true, true), "ignore");
  assert.deepEqual(goButtonState(false, false, true), { key: "start", disabled: true });
});

test("主按钮：非过渡期的可用状态与文字对得上", () => {
  assert.deepEqual(goButtonState(false, false, false), { key: "start", disabled: false });
  assert.deepEqual(goButtonState(true, true, false), { key: "pause", disabled: false });
  assert.deepEqual(goButtonState(false, true, false), { key: "resume", disabled: false });
});
