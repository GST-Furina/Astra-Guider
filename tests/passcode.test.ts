import test from "node:test";
import assert from "node:assert/strict";

import {
  PASSCODE_LENGTH,
  changePasscode,
  clearPasscode,
  isPasscodeSet,
  passcodeFormatOk,
  setPasscode,
  verifyPasscode,
} from "../src/core/passcode.ts";

test("支付密码只接受 6 位数字", () => {
  assert.equal(PASSCODE_LENGTH, 6);
  assert.equal(passcodeFormatOk("123456"), true);
  assert.equal(passcodeFormatOk("000000"), true);
  assert.equal(passcodeFormatOk("12345"), false);
  assert.equal(passcodeFormatOk("1234567"), false);
  assert.equal(passcodeFormatOk("12345a"), false);
  assert.equal(passcodeFormatOk("１２３４５６"), false);
  assert.equal(passcodeFormatOk(""), false);
});

test("设置密码：格式错误与两次不一致分别给出错误码", () => {
  clearPasscode();
  assert.equal(setPasscode("12345", "12345"), "format");
  assert.equal(setPasscode("123456", "654321"), "mismatch");
  assert.equal(isPasscodeSet(), false);
});

test("设置后可验证，错误密码不通过", () => {
  clearPasscode();
  assert.equal(setPasscode("246810", "246810"), null);
  assert.equal(isPasscodeSet(), true);
  assert.equal(verifyPasscode("246810"), true);
  assert.equal(verifyPasscode("246811"), false);
  assert.equal(verifyPasscode(""), false);
});

test("修改密码需要旧密码正确", () => {
  clearPasscode();
  assert.equal(setPasscode("111111", "111111"), null);
  assert.equal(changePasscode("", "222222", "222222"), "empty");
  assert.equal(changePasscode("999999", "222222", "222222"), "wrong");
  assert.equal(changePasscode("111111", "22222", "22222"), "format");
  assert.equal(changePasscode("111111", "222222", "333333"), "mismatch");
  assert.equal(changePasscode("111111", "222222", "222222"), null);
  assert.equal(verifyPasscode("111111"), false);
  assert.equal(verifyPasscode("222222"), true);
});

test("清除后不可验证", () => {
  clearPasscode();
  setPasscode("135790", "135790");
  clearPasscode();
  assert.equal(isPasscodeSet(), false);
  assert.equal(verifyPasscode("135790"), false);
});

test("支付密码不写入 localStorage", () => {
  const writes: string[] = [];
  const storage = {
    getItem: (): string | null => null,
    setItem: (key: string): void => {
      writes.push(key);
    },
    removeItem: (): void => undefined,
  };
  const scope = globalThis as unknown as { localStorage?: typeof storage };
  const previous = scope.localStorage;
  scope.localStorage = storage;
  try {
    clearPasscode();
    setPasscode("864209", "864209");
    verifyPasscode("864209");
    changePasscode("864209", "975310", "975310");
    clearPasscode();
    assert.deepEqual(writes, []);
  } finally {
    if (previous === undefined) delete scope.localStorage;
    else scope.localStorage = previous;
  }
});
