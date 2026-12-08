/* 单位换算。只做「光年 → 展示单位」这一件事，不涉及距离计算与寻路。 */

export type DistanceUnit = "ly" | "km";

/** 1 光年 ≈ 9.4607e12 km */
export const LY_IN_KM = 9.4607e12;

/**
 * 把光年值格式化成界面文案。
 * ly 保留原始精度（设计稿里直达是 8.6 ly），km 用科学计数法两位小数。
 */
export function formatDistance(lightYears: number, unit: DistanceUnit): string {
  return unit === "km"
    ? `${(lightYears * LY_IN_KM).toExponential(2)} km`
    : `${lightYears} ly`;
}
