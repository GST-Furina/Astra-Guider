/**
 * 虫洞图标的图形库。
 *
 * 现在只有 "stable"（稳定虫洞）一种，画的就是星图上一直在用的那圈螺旋环：
 * 以恒星点为原点，内半径 3.5px、外半径 11.5px、转 2.4 圈，屏幕尺寸固定，
 * 由 CSS 负责着色、旋转和呼吸。以后要加虫洞类型时，在这里加一个键即可，
 * 不要改 "stable" 的几何，否则星图上的既有视觉会跟着变。
 */
export type WormholeIconType = "stable";

export interface WormholeGlyph {
  /** 螺旋环的 path d，坐标原点在恒星点 */
  readonly d: string;
}

function spiralPath(turns: number, steps: number, inner: number, outer: number): string {
  const parts: string[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = t * turns * Math.PI * 2;
    const radius = inner + (outer - inner) * t;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    parts.push(`${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  return parts.join(" ");
}

const STABLE: WormholeGlyph = { d: spiralPath(2.4, 44, 3.5, 11.5) };

const GLYPHS: Record<WormholeIconType, WormholeGlyph> = { stable: STABLE };

/** 按类型取虫洞图标；未知类型回落到 stable，画面上不会出现空洞。 */
export function wormholeIconOf(type: WormholeIconType): WormholeGlyph {
  return GLYPHS[type] ?? STABLE;
}
