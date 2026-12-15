/**
 * 虫洞图标的图形库（第 10 步：四种类型）。
 *
 * 图形来自用户提供的四张示例图（design/wormhole/types/ 下的 游隙 / 星门 / 限制级虫洞 / 检修中），
 * 处理后的透明底 PNG 放在 public/wormhole/（stable / natural / maintenance / restricted）。
 * 这里把图片当作 SVG <mask> 用，再盖一块 var(--wh-color) 的矩形来上色：
 * 形状是原图，颜色仍走 CSS 变量（深浅色主题自动跟随），不写死色值。
 */
import type { WormholeKind } from "../core/router.ts";

export type WormholeIconType = WormholeKind;

/** 每种类型对应的图片（public/wormhole/ 下的透明底 PNG）。 */
const ICON_URL: Record<WormholeIconType, string> = {
  stable: "/wormhole/stable.png",
  natural: "/wormhole/natural.png",
  maintenance: "/wormhole/maintenance.png",
  restricted: "/wormhole/restricted.png",
};

/** 按类型取图片地址；未知类型回落到 stable，画面上不会出现空洞。 */
export function wormholeIconOf(type: WormholeIconType): string {
  return ICON_URL[type] ?? ICON_URL.stable;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";
let maskSeq = 0;

export interface WormholeSvgOptions {
  /** 显示尺寸（px），默认 24 */
  size?: number;
  /** 没有权限时在右下角加一个小锁（限制级） */
  locked?: boolean;
  /** 悬停提示（SVG <title>） */
  title?: string;
}

/** 在星图 / 方案卡 / 图例里创建一枚虫洞图标。 */
export function createWormholeSvg(type: WormholeIconType, options: WormholeSvgOptions = {}): SVGSVGElement {
  const kind: WormholeIconType = ICON_URL[type] ? type : "stable";
  const size = options.size ?? 24;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "-16 -16 32 32");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("class", "wh-icon");
  svg.setAttribute("data-kind", kind);
  if (options.title) {
    svg.setAttribute("role", "img");
    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = options.title;
    svg.appendChild(title);
  } else {
    svg.setAttribute("aria-hidden", "true");
  }

  // 图片当遮罩用：mask 里画 <image>，外面盖一块 var(--wh-color) 的矩形
  const maskId = `whmask-${++maskSeq}`;
  const defs = document.createElementNS(SVG_NS, "defs");
  const mask = document.createElementNS(SVG_NS, "mask");
  mask.setAttribute("id", maskId);
  mask.setAttribute("maskUnits", "userSpaceOnUse");
  mask.setAttribute("x", "-16");
  mask.setAttribute("y", "-16");
  mask.setAttribute("width", "32");
  mask.setAttribute("height", "32");
  const image = document.createElementNS(SVG_NS, "image");
  image.setAttribute("x", "-15.5");
  image.setAttribute("y", "-15.5");
  image.setAttribute("width", "31");
  image.setAttribute("height", "31");
  image.setAttribute("preserveAspectRatio", "xMidYMid meet");
  image.setAttribute("href", wormholeIconOf(kind));
  image.setAttributeNS(XLINK_NS, "xlink:href", wormholeIconOf(kind));
  mask.appendChild(image);
  defs.appendChild(mask);
  svg.appendChild(defs);

  const glyph = document.createElementNS(SVG_NS, "rect");
  glyph.setAttribute("class", "wh-glyph wh-img");
  glyph.setAttribute("x", "-15.5");
  glyph.setAttribute("y", "-15.5");
  glyph.setAttribute("width", "31");
  glyph.setAttribute("height", "31");
  glyph.setAttribute("mask", `url(#${maskId})`);
  svg.appendChild(glyph);

  if (options.locked) {
    const lock = document.createElementNS(SVG_NS, "g");
    lock.setAttribute("class", "wh-lock");
    const bg = document.createElementNS(SVG_NS, "circle");
    bg.setAttribute("class", "wh-lock-bg");
    bg.setAttribute("cx", "9.4");
    bg.setAttribute("cy", "9.6");
    bg.setAttribute("r", "4.6");
    const body = document.createElementNS(SVG_NS, "path");
    body.setAttribute("class", "wh-shape wh-lock-body");
    body.setAttribute("d", "M 6.6 7.4 h 5.6 v 4.8 h -5.6 z");
    const shackle = document.createElementNS(SVG_NS, "path");
    shackle.setAttribute("class", "wh-shape wh-lock-shackle");
    shackle.setAttribute("d", "M 8 7.4 v -1.2 a 1.4 1.4 0 0 1 2.8 0 v 1.2");
    lock.appendChild(bg);
    lock.appendChild(body);
    lock.appendChild(shackle);
    svg.appendChild(lock);
  }

  return svg;
}
