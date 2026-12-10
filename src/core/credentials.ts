/* 仅本次运行有效的演示凭证：电子票据、驾照、星舰驾驶资格卡、生物识别结果。
 * 刻意不持久化 —— 刷新后全部丢失，需要重新出示。 */

export interface DemoCredentials {
  /** 世界身份认证电子卡 */
  ecard: boolean;
  /** 本次登舰电子票据（按次使用） */
  ticket: boolean;
  /** 本国汽车终身驾照（已出示） */
  driverLicense: boolean;
  /** 星舰驾驶资格电子卡（已出示） */
  starshipLicense: boolean;
  /** 舰长用的指纹与面部比对 */
  biometrics: boolean;
}

function empty(): DemoCredentials {
  return { ecard: false, ticket: false, driverLicense: false, starshipLicense: false, biometrics: false };
}

let state: DemoCredentials = empty();

export function credentials(): DemoCredentials {
  return state;
}

export function grant(key: keyof DemoCredentials): void {
  state = { ...state, [key]: true };
}

export function consumeTicket(): void {
  state = { ...state, ticket: false };
}

export function resetCredentials(): void {
  state = empty();
}
