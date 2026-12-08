/* 坐标换算：赤经、赤纬、距离 → 直角坐标（光年），以及两星之间的直线距离。
   纯函数，不碰 DOM，也不持有任何状态。 */

export interface Star {
  id: string;
  nameZh: string;
  nameEn: string;
  raDeg: number;
  decDeg: number;
  distanceLy: number;
  source: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

const DEG = Math.PI / 180;

/**
 * 赤道坐标转直角坐标，单位光年，原点在太阳。
 * 约定：x 指向春分点，z 指向北天极，y 补齐右手系。
 */
export function toCartesian(star: Star): Vec3 {
  const ra = star.raDeg * DEG;
  const dec = star.decDeg * DEG;
  const r = star.distanceLy;

  return {
    x: r * Math.cos(dec) * Math.cos(ra),
    y: r * Math.cos(dec) * Math.sin(ra),
    z: r * Math.sin(dec),
  };
}

/** 两星的三维直线距离（光年）。 */
export function distanceLy(a: Star, b: Star): number {
  const p = toCartesian(a);
  const q = toCartesian(b);

  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
}

/** 俯视投影：取赤道面（x/y）作为星图的平面坐标。 */
export function projectTopDown(star: Star): Vec2 {
  const { x, y } = toCartesian(star);

  return { x, y };
}
