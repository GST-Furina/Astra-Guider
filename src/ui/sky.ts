/* 首页/路线页共用的远景星空（第八步D）：一张真实全天星图，镜头一动就跟着挪一点点。
 * 位移 = 镜头世界坐标 × 很小的系数；只在镜头变化时写一次 transform，不逐帧重画。 */

/** 每光年的视差位移（px）；写死成常量，方便一眼看出「很小」。 */
const PARALLAX_PX_PER_LY = 3;
/** 位移上限（px），免得拖到远处时图片边缘露出来。 */
const PARALLAX_MAX_PX = 48;

let layer: HTMLElement | null = null;

function clampPx(value: number): number {
  return Math.max(-PARALLAX_MAX_PX, Math.min(PARALLAX_MAX_PX, value));
}

export function initSky(): void {
  layer = document.querySelector<HTMLElement>("#sky");
}

/** 星图镜头变化时调用；每轴限幅后写成一次 translate3d。 */
export function moveSky(cx: number, cy: number): void {
  if (!layer) return;
  const x = clampPx(-cx * PARALLAX_PX_PER_LY);
  const y = clampPx(-cy * PARALLAX_PX_PER_LY);
  layer.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
}
