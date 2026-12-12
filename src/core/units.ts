/* 单位换算。只做「光年 → 展示单位」这一件事，不涉及距离计算与寻路。 */

export type DistanceUnit = "ly" | "km";

/** 1 光年 ≈ 9.4607e12 km */
export const LY_IN_KM = 9.4607e12;

/**
 * 把光年值格式化成界面文案。
 * ly 保留两位小数并去掉末尾的 0，km 用科学计数法两位小数。
 */
export function formatDistance(lightYears: number, unit: DistanceUnit): string {
  if (unit === "km") return `${(lightYears * LY_IN_KM).toExponential(2)} km`;

  return `${Number(lightYears.toFixed(2))} ly`;
}

/** 1 天文单位 ≈ 1.495978707e8 km */
export const AU_IN_KM = 1.495978707e8;

/** 千分位；系内 km 动辄上亿，指数记数法读不出来。 */
function groupThousands(value: number, digits: number): string {
  const [whole, frac] = value.toFixed(digits).split(".");
  const head = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${head}.${frac}` : head;
}

/**
 * 系内距离（天文单位）的界面文案。
 * 10 AU 以内保留两位小数（系内航行几 AU 都看得见），更远改成一位；
 * km 模式用千分位，不再用指数记数法（1.42e+9 没法一眼读成多少公里）。
 */
export function formatSystemDistance(au: number, unit: DistanceUnit): string {
  const value = Number.isFinite(au) ? Math.max(0, au) : 0;
  if (unit === "km") {
    const km = value * AU_IN_KM;
    return `${groupThousands(km, km >= 1000 ? 0 : 1)} km`;
  }

  const digits = value >= 10 ? 1 : 2;
  return `${Number(value.toFixed(digits))} AU`;
}
