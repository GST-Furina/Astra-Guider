/* 支付密码：6 位数字，只在内存中，刷新或退出即失效。
 * 本模块刻意不引用 store —— 密码不写入 localStorage，也不上传任何地方。 */

export const PASSCODE_LENGTH = 6;

const DIGITS = /^\d{6}$/;

export type PasscodeError = "format" | "mismatch" | "wrong" | "empty";

let passcode: string | null = null;

export function isPasscodeSet(): boolean {
  return passcode !== null;
}

export function passcodeFormatOk(value: string): boolean {
  return DIGITS.test(value);
}

/** 设置密码；成功返回 null，失败返回错误码 */
export function setPasscode(next: string, confirm: string): PasscodeError | null {
  if (!next || !passcodeFormatOk(next)) return "format";
  if (next !== confirm) return "mismatch";
  passcode = next;
  return null;
}

/** 修改密码：先验旧密码 */
export function changePasscode(current: string, next: string, confirm: string): PasscodeError | null {
  if (!current) return "empty";
  if (passcode === null || current !== passcode) return "wrong";
  if (!passcodeFormatOk(next)) return "format";
  if (next !== confirm) return "mismatch";
  passcode = next;
  return null;
}

export function verifyPasscode(input: string): boolean {
  return passcode !== null && input === passcode;
}

/** 仅用于演示数据重置与测试 */
export function clearPasscode(): void {
  passcode = null;
}
