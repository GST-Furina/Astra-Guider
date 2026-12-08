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
