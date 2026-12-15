/**
 * 虫洞图标的图形库（第 10 步：四种类型，全部静态）。
 *
 * 设计依据：design/wormhole/types/ 下的四张示例图（游隙 / 星门 / 限制级虫洞 / 检修中）。
 * 坐标统一在 viewBox "-16 -16 32 32" 里（原点居中，显示尺寸默认 24px），
 * 颜色一律走 CSS 变量（由 .wh-icon[data-kind] 指定），这里不写死色值。
 * 以后若要加动画，只需在 CSS 里给 .wh-shape 加 transform/animation，
 * 并保留 prefers-reduced-motion 的关闭规则即可。
 */
import type { WormholeKind } from "../core/router.ts";

export type WormholeIconType = WormholeKind;

export type WormholeShape =
  | { kind: "circle"; className: string; cx: number; cy: number; r: number }
  | { kind: "ellipse"; className: string; cx: number; cy: number; rx: number; ry: number; rotate?: number }
  | { kind: "line"; className: string; x1: number; y1: number; x2: number; y2: number }
  | { kind: "path"; className: string; d: string };

export interface WormholeGlyph {
  readonly shapes: readonly WormholeShape[];
}

/** 三到四条渐细旋臂（游隙）：每条是一条闭合的螺旋带，中心留空。 */
function spiralArm(startDeg: number, sweepDeg: number, inner: number, outer: number, width: number, steps: number): string {
  const side = (offset: number): string[] => {
    const pts: string[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const angle = ((startDeg + sweepDeg * t) * Math.PI) / 180;
      // 外宽内窄：靠近外端逐渐收尖，靠近中心也收尖，中段最宽
      const taper = Math.sin(Math.PI * t);
      const radius = inner + (outer - inner) * t;
      const half = (width * taper) / 2;
      const r = radius + offset * half;
      pts.push(`${(Math.cos(angle) * r).toFixed(2)} ${(Math.sin(angle) * r).toFixed(2)}`);
    }
    return pts;
  };
  const outerEdge = side(1);
  const innerEdge = side(-1).reverse();
  return `M ${outerEdge[0]} ${outerEdge.slice(1).map((p) => `L ${p}`).join(" ")} L ${innerEdge[0]} ${innerEdge.slice(1).map((p) => `L ${p}`).join(" ")} Z`;
}

const NATURAL_ARMS: WormholeShape[] = [0, 120, 240].map((start) => ({
  kind: "path" as const,
  className: "wh-arm",
  d: spiralArm(start - 90, 190, 4.4, 11.6, 3.2, 18),
}));

const STABLE: WormholeGlyph = {
  shapes: [
    { kind: "circle", className: "wh-ring", cx: 0, cy: 0, r: 8.6 },
    { kind: "ellipse", className: "wh-band", cx: 0, cy: 0, rx: 12.2, ry: 3.3, rotate: -18 },
  ],
};

const NATURAL: WormholeGlyph = {
  shapes: NATURAL_ARMS,
};

const MAINTENANCE: WormholeGlyph = {
  shapes: [
    { kind: "circle", className: "wh-ring", cx: 0, cy: 0, r: 8.4 },
    { kind: "ellipse", className: "wh-band wh-band-flat", cx: 0, cy: 0, rx: 13, ry: 2.1, rotate: 0 },
    // 很小的扳手：圆头 + 斜柄（右下角，提示“维护中”）
    { kind: "circle", className: "wh-wrench", cx: 5.4, cy: 5.4, r: 2 },
    { kind: "line", className: "wh-wrench", x1: 6.9, y1: 6.9, x2: 10.7, y2: 10.7 },
  ],
};

const RESTRICTED: WormholeGlyph = {
  shapes: [
    { kind: "circle", className: "wh-ring", cx: 0, cy: 0, r: 8.8 },
    { kind: "line", className: "wh-slash", x1: -13.2, y1: -13.2, x2: 13.2, y2: 13.2 },
  ],
};

const GLYPHS: Record<WormholeIconType, WormholeGlyph> = {
  stable: STABLE,
  natural: NATURAL,
  maintenance: MAINTENANCE,
  restricted: RESTRICTED,
};

/** 按类型取虫洞图标；未知类型回落到 stable，画面上不会出现空洞。 */
export function wormholeIconOf(type: WormholeIconType): WormholeGlyph {
  return GLYPHS[type] ?? STABLE;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export interface WormholeSvgOptions {
  /** 显示尺寸（px），默认 24 */
  size?: number;
  /** 没有权限时在右下角加一个小锁（限制级） */
  locked?: boolean;
  /** 悬停提示（SVG <title>） */
  title?: string;
}

/** 在星图 / 方案卡 / 图例里创建一枚虫洞图标（静态 SVG，全部走 CSS 变量）。 */
export function createWormholeSvg(type: WormholeIconType, options: WormholeSvgOptions = {}): SVGSVGElement {
  const glyph = wormholeIconOf(type);
  const size = options.size ?? 24;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "-16 -16 32 32");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("class", "wh-icon");
  svg.setAttribute("data-kind", type);
  if (options.title) {
    svg.setAttribute("role", "img");
    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = options.title;
    svg.appendChild(title);
  } else {
    svg.setAttribute("aria-hidden", "true");
  }

  const group = document.createElementNS(SVG_NS, "g");
  group.setAttribute("class", "wh-glyph");
  for (const shape of glyph.shapes) {
    let el: SVGElement;
    if (shape.kind === "circle") {
      el = document.createElementNS(SVG_NS, "circle");
      el.setAttribute("cx", String(shape.cx));
      el.setAttribute("cy", String(shape.cy));
      el.setAttribute("r", String(shape.r));
    } else if (shape.kind === "ellipse") {
      el = document.createElementNS(SVG_NS, "ellipse");
      el.setAttribute("cx", String(shape.cx));
      el.setAttribute("cy", String(shape.cy));
      el.setAttribute("rx", String(shape.rx));
      el.setAttribute("ry", String(shape.ry));
      if (shape.rotate) el.setAttribute("transform", `rotate(${shape.rotate})`);
    } else if (shape.kind === "line") {
      el = document.createElementNS(SVG_NS, "line");
      el.setAttribute("x1", String(shape.x1));
      el.setAttribute("y1", String(shape.y1));
      el.setAttribute("x2", String(shape.x2));
      el.setAttribute("y2", String(shape.y2));
    } else {
      el = document.createElementNS(SVG_NS, "path");
      el.setAttribute("d", shape.d);
    }
    el.setAttribute("class", `wh-shape ${shape.className}`);
    group.appendChild(el);
  }

  svg.appendChild(group);

  if (options.locked) {
    const lock = document.createElementNS(SVG_NS, "g");
    lock.setAttribute("class", "wh-lock");
    const body = document.createElementNS(SVG_NS, "path");
    body.setAttribute("class", "wh-shape wh-lock-body");
    body.setAttribute("d", "M 6.6 7.4 h 5.6 v 4.8 h -5.6 z");
    const shackle = document.createElementNS(SVG_NS, "path");
    shackle.setAttribute("class", "wh-shape wh-lock-shackle");
    shackle.setAttribute("d", "M 8 7.4 v -1.2 a 1.4 1.4 0 0 1 2.8 0 v 1.2");
    lock.appendChild(body);
    lock.appendChild(shackle);
    svg.appendChild(lock);
  }

  return svg;
}
