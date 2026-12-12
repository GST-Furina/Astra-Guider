/* 航线几何：把星图上的折线变成可采样的轨迹，给出「在哪」和「朝哪」。
   纯函数，不碰 DOM。

   约定：舰头在图片上方（-Y）。headingDeg 是旋转角，0° 表示舰头朝画布上方，
   顺时针为正 —— 正东为 90°，正南 180°，正西 270°。 */

export interface Point2 {
  x: number;
  y: number;
}

export interface Track {
  /** 折线顶点（拷贝自传入的点，外部再改动不影响轨迹） */
  points: Point2[];
  /** 每段长度；lengths[i] 是 points[i] → points[i + 1] */
  lengths: number[];
  totalLength: number;
}

export interface TrackSample {
  x: number;
  y: number;
  /** 舰头应旋转到的角度（度） */
  headingDeg: number;
  /** 所在航段下标 */
  leg: number;
}

/** 从 from 指向 to 的方向角，已经换算成「舰头朝上」的旋转角。 */
export function headingDeg(from: Point2, to: Point2): number {
  return (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI + 90;
}

/** 世界坐标（y 向上）里的方向角：先把 y 取反，再按屏幕坐标的约定算。
    正北 0°、正东 90°、正南 180°、正西 270°。 */
export function headingWorldDeg(from: Point2, to: Point2): number {
  const angle = headingDeg({ x: from.x, y: -from.y }, { x: to.x, y: -to.y });
  return ((angle % 360) + 360) % 360;
}

/** 建轨迹；少于两个点或总长为 0 时返回 null。 */
export function buildTrack(points: readonly Point2[]): Track | null {
  if (points.length < 2) return null;

  const lengths: number[] = [];
  let totalLength = 0;
  for (let i = 1; i < points.length; i += 1) {
    const length = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    lengths.push(length);
    totalLength += length;
  }

  if (!(totalLength > 0)) return null;

  return {
    points: points.map((point) => ({ x: point.x, y: point.y })),
    lengths,
    totalLength,
  };
}

/**
 * 按进度 0→1 采样位置与朝向。
 * progress 会被夹到 [0, 1]；0 落在第一个点，1 精确落在最后一个点。
 */
export function sampleTrack(track: Track, progress: number): TrackSample | null {
  const { points, lengths, totalLength } = track;
  if (points.length < 2 || totalLength <= 0) return null;

  const ratio = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  let remain = ratio * totalLength;
  let lastHeading: number | null = null;

  for (let i = 0; i < lengths.length; i += 1) {
    const length = lengths[i];
    // 零长度航段没有方向，跳过（不影响位置）
    if (length <= 0) continue;

    const heading = headingDeg(points[i], points[i + 1]);
    lastHeading = heading;

    if (remain <= length) {
      const t = remain / length;
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t,
        headingDeg: heading,
        leg: i,
      };
    }

    remain -= length;
  }

  // 浮点余量把 remain 推过终点时，停在终点，朝向沿用最后一段
  const last = points[points.length - 1];
  return { x: last.x, y: last.y, headingDeg: lastHeading ?? 0, leg: lengths.length - 1 };
}

/** 两个角度之间的最短带符号差，范围 [-180, 180)：正好 180° 的差取 -180，所以同一个
    方向永远只有一个结果，插值不会来回跳。 */
export function shortestDeltaDeg(from: number, to: number): number {
  return (((to - from) % 360) + 540) % 360 - 180;
}

/** 朝目标角度插值一步；factor 0→1，1 表示直接对齐。用于转角的平滑过渡。 */
export function easeAngleDeg(current: number, target: number, factor: number): number {
  const f = Math.min(1, Math.max(0, factor));
  return current + shortestDeltaDeg(current, target) * f;
}
