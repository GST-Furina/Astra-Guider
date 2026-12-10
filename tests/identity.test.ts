import test from "node:test";
import assert from "node:assert/strict";

import { EMPTY_ACCOUNT, loadAccount, sanitize, type AccountState } from "../src/core/account.ts";
import {
  digitsOnly,
  makeAccountNo,
  makeSmsCode,
  validCardNumber,
  validName,
  validPhone,
  validTaxId,
} from "../src/core/identity.ts";
import { boardingMissing, commandMissing, type EligibilityInput } from "../src/core/eligibility.ts";

test("姓名只允许英文字母与单个空格", () => {
  assert.equal(validName("ZHANG SAN"), true);
  assert.equal(validName("Li Na"), true);
  assert.equal(validName("张三"), false);
  assert.equal(validName("ZHANG3"), false);
  assert.equal(validName(" ZHANG SAN "), true);
  assert.equal(validName("ZHANG  SAN"), false);
  assert.equal(validName("A"), false);
});

test("税号只允许字母数字，长度 5–20", () => {
  assert.equal(validTaxId("A12345678"), true);
  assert.equal(validTaxId("12345"), true);
  assert.equal(validTaxId("1234"), false);
  assert.equal(validTaxId("A-12345"), false);
  assert.equal(validTaxId("税号123"), false);
});

test("卡号与电话的字符限制", () => {
  assert.equal(validCardNumber("4242424242424242"), true);
  assert.equal(validCardNumber("4242 4242 4242 4242"), true);
  assert.equal(validCardNumber("4242-4242-4242-4242"), true);
  assert.equal(validCardNumber("4242"), false);
  assert.equal(validCardNumber("4242abcd42424242"), false);
  assert.equal(validPhone("+8613800000000"), true);
  assert.equal(validPhone("13800000000"), true);
  assert.equal(validPhone("138abc"), false);
  assert.equal(validPhone("123"), false);
});

test("输入框只保留数字并截断", () => {
  assert.equal(digitsOnly("12a34", 10), "1234");
  assert.equal(digitsOnly("123456", 3), "123");
});

test("演示编号格式", () => {
  assert.match(makeAccountNo(), /^AG-\d{4}-\d{4}$/);
  assert.match(makeSmsCode(), /^\d{6}$/);
});

test("localStorage 白名单：敏感字段一律被丢弃", () => {
  const input = {
    ...EMPTY_ACCOUNT,
    verified: true,
    accountNo: "AG-1234-5678",
    name: "ZHANG SAN",
    nationality: "CN",
    role: "captain",
    planId: "captain-pro",
    command: false,
    // 下面这些都不允许落盘
    cardNo: "4242424242424242",
    taxId: "A12345678",
    phone: "+8613800000000",
    cvv: "123",
    passcode: "246810",
    fingerprint: "hash",
  } as Partial<AccountState> & Record<string, unknown>;

  const stored = sanitize(input);
  assert.deepEqual(Object.keys(stored).sort(), [
    "accountNo",
    "command",
    "name",
    "nationality",
    "planId",
    "role",
    "verified",
  ]);
  const json = JSON.stringify(stored);
  for (const secret of ["4242424242424242", "A12345678", "+8613800000000", "246810", "hash"]) {
    assert.equal(json.includes(secret), false);
  }
});

test("协议外的取值回退为默认", () => {
  const stored = sanitize({ role: "pilot", verified: "yes" } as unknown as Partial<AccountState>);
  assert.equal(stored.role, null);
  assert.equal(stored.verified, true);
  assert.deepEqual(loadAccount(), EMPTY_ACCOUNT);
});

const FULL: EligibilityInput = {
  verified: true,
  planId: "captain-pro",
  ecard: true,
  ticket: true,
  driverLicense: true,
  starshipLicense: true,
};

test("前置条件：全部满足时没有缺项", () => {
  assert.deepEqual(boardingMissing(FULL), []);
  assert.deepEqual(commandMissing(FULL), []);
});

test("登舰资格需要票据与订阅，执舰资格不需要票据", () => {
  assert.deepEqual(boardingMissing({ ...FULL, ticket: false }), ["ticket"]);
  assert.deepEqual(boardingMissing({ ...FULL, planId: null }), ["plan"]);
  assert.deepEqual(commandMissing({ ...FULL, ticket: false }), []);
  assert.deepEqual(commandMissing({ ...FULL, verified: false, ecard: false, driverLicense: false, starshipLicense: false }), [
    "identity",
    "ecard",
    "driver",
    "starship",
  ]);
});
