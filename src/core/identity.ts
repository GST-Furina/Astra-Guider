/* 身份资料校验与演示编号生成：纯函数，方便测试。
 * 姓名与税号只允许英文字母和数字（姓名可含空格）；电话、卡号只在内存使用。 */

export const NAME_RULE = /^[A-Za-z][A-Za-z ]{1,39}$/;
export const TAX_RULE = /^[A-Za-z0-9]{5,20}$/;
export const CARD_RULE = /^\d{12,19}$/;
export const PHONE_RULE = /^\+?\d{6,15}$/;

export function validName(value: string): boolean {
  const text = value.trim();
  return NAME_RULE.test(text) && !/\s{2,}/.test(text);
}

export function validTaxId(value: string): boolean {
  return TAX_RULE.test(value.trim());
}

export function validCardNumber(value: string): boolean {
  return CARD_RULE.test(value.replace(/[\s-]/g, ""));
}

export function validPhone(value: string): boolean {
  return PHONE_RULE.test(value.trim());
}

export function digitsOnly(value: string, max: number): string {
  return value.replace(/\D/g, "").slice(0, max);
}

function randomBlock(): string {
  return String(Math.floor(Math.random() * 10000)).padStart(4, "0");
}

/** Astra 账户号：AG-1234-5678 */
export function makeAccountNo(): string {
  return `AG-${randomBlock()}-${randomBlock()}`;
}

/** 电子信息卡号：EC-1234-5678-90 */
export function makeEcardNo(): string {
  return `EC-${randomBlock()}-${randomBlock()}-${String(Math.floor(Math.random() * 100)).padStart(2, "0")}`;
}

/** 模拟短信验证码：6 位数字 */
export function makeSmsCode(): string {
  return String(Math.floor(Math.random() * 1000000)).padStart(6, "0");
}
