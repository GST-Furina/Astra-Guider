/* 星图渲染：把星表投影成俯视平面图，画出航线与飞船。
   这里只关心「怎么画」，寻路结果由 route.ts 传进来。 */

import { projectTopDown, type Star } from "../core/coords.ts";
import type { Segment } from "../core/router.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

/** viewBox 尺寸，与 index.html 里 #map 的 viewBox 保持一致 */
export const VIEW_W = 600;
export const VIEW_H = 340;

/** 边缘留白，给恒星名字用 */
const PADDING = 38;

export interface MapPoint {
  x: number;
  y: number;
}

export interface MapModel {
  /** 飞船节点；没有航线时为 null */
  ship: SVGTextElement | null;
  /** 航线在屏幕上的折线点 */
  points: MapPoint[];
}

/** 把所有星投到画布坐标：太阳在正中，赤道面俯视。 */
function layout(stars: Star[]): Map<string, MapPoint> {
  const raw = stars.map((star) => {
    const { x, y } = projectTopDown(star);
    return { id: star.id, x, y };
  });

  const farthest = raw.reduce((max, point) => Math.max(max, Math.hypot(point.x, point.y)), 0);
  const scale = (Math.min(VIEW_W, VIEW_H) / 2 - PADDING) / Math.max(farthest, 1);
  const cx = VIEW_W / 2;
  const cy = VIEW_H / 2;

  return new Map(
    raw.map((point) => [point.id, { x: cx + point.x * scale, y: cy - point.y * scale }]),
  );
}

/**
 * 重画整张星图。
 * @param labelIds 需要标名字的星（太阳 + 航线上的星）
 */
export function drawMap(
  svg: SVGSVGElement,
  stars: Star[],
  segments: Segment[],
  nameOf: (star: Star) => string,
  labelIds: ReadonlySet<string>,
): MapModel {
  const positions = layout(stars);
  svg.replaceChildren();

  const points: MapPoint[] = [];
  for (const segment of segments) {
    const from = positions.get(segment.from);
    const to = positions.get(segment.to);
    if (!from || !to) continue;

    if (points.length === 0) points.push(from);
    points.push(to);

    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", `M${from.x.toFixed(1)} ${from.y.toFixed(1)}L${to.x.toFixed(1)} ${to.y.toFixed(1)}`);
    path.setAttribute("class", segment.type === "wormhole" ? "r warp on" : "r on");
    svg.append(path);
  }

  for (const star of stars) {
    const point = positions.get(star.id);
    if (!point) continue;

    const labeled = labelIds.has(star.id);
    const dot = document.createElementNS(SVG_NS, "circle");
    dot.setAttribute("cx", point.x.toFixed(1));
    dot.setAttribute("cy", point.y.toFixed(1));
    dot.setAttribute("r", labeled ? "5" : "2.5");
    if (!labeled) dot.setAttribute("class", "dim");
    svg.append(dot);

    if (!labeled) continue;

    const text = document.createElementNS(SVG_NS, "text");
    text.setAttribute("x", (point.x + 9).toFixed(1));
    text.setAttribute("y", (point.y + 4).toFixed(1));
    text.textContent = nameOf(star);
    svg.append(text);
  }

  if (points.length < 2) return { ship: null, points };

  const ship = document.createElementNS(SVG_NS, "text");
  ship.setAttribute("id", "ship");
  ship.textContent = "🚀";
  svg.append(ship);

  return { ship, points };
}

/** 按进度 0→1 把飞船摆到航线上。 */
export function placeShip(model: MapModel, progress: number): void {
  const { ship, points } = model;
  if (!ship || points.length < 2) return;

  const lengths: number[] = [];
  let totalLength = 0;
  for (let i = 1; i < points.length; i++) {
    const length = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    lengths.push(length);
    totalLength += length;
  }

  let remain = Math.max(0, Math.min(1, progress)) * totalLength;
  for (let i = 0; i < lengths.length; i++) {
    if (remain <= lengths[i] || i === lengths.length - 1) {
      const ratio = lengths[i] === 0 ? 0 : remain / lengths[i];
      const x = points[i].x + (points[i + 1].x - points[i].x) * ratio;
      const y = points[i].y + (points[i + 1].y - points[i].y) * ratio;
      ship.setAttribute("x", (x - 12).toFixed(1));
      ship.setAttribute("y", (y - 8).toFixed(1));
      return;
    }
    remain -= lengths[i];
  }
}
