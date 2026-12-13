/* 首页问候语：四种身份状态 × 中英两语言的文案，外加称呼与边界的回落规则。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { greetingFor, isCaptain } from "../src/core/greeting.ts";

const anonymous = { name: "", verified: false };
const traveler = { name: "Linus", verified: false };
const regular = { name: "Linus", verified: true };
const captain = { name: "Linus", verified: true };

test("问候语：未认证说旅行者（中英）", () => {
  assert.equal(greetingFor(anonymous, false, "zh"), "旅行者，去哪颗星？");
  assert.equal(greetingFor(anonymous, false, "en"), "Traveler, where to?");
});

test("问候语：已认证但没执舰资格只叫名字（中英）", () => {
  assert.equal(greetingFor(regular, false, "zh"), "Linus，去哪颗星？");
  assert.equal(greetingFor(regular, false, "en"), "Linus, where to?");
});

test("问候语：有执舰资格加舰长（中英）", () => {
  assert.equal(greetingFor(captain, true, "zh"), "Linus 舰长，去哪颗星？");
  assert.equal(greetingFor(captain, true, "en"), "Captain Linus, where to?");
});

test("问候语：没认证时即便传了资格也只当旅行者", () => {
  assert.equal(greetingFor(traveler, true, "zh"), "旅行者，去哪颗星？");
  assert.equal(greetingFor(traveler, true, "en"), "Traveler, where to?");
});

test("问候语：认证了但姓名是空白，回落成旅行者而不是空称呼", () => {
  assert.equal(greetingFor({ name: "   ", verified: true }, false, "zh"), "旅行者，去哪颗星？");
  assert.equal(greetingFor({ name: "", verified: true }, true, "en"), "Traveler, where to?");
});

test("问候语：姓名前后空格不影响结果", () => {
  assert.equal(greetingFor({ name: "  Ada  ", verified: true }, false, "en"), "Ada, where to?");
});

test("isCaptain：只有认证 + 资格同时成立才算舰长", () => {
  assert.equal(isCaptain(regular, false), false);
  assert.equal(isCaptain(regular, true), true);
  assert.equal(isCaptain(traveler, true), false);
  assert.equal(isCaptain(anonymous, false), false);
});
