/* 星图渲染：把星表投影成俯视平面图，画出航线与星舰。
   这里只关心「怎么画」，寻路结果由 route.ts 传进来。

   星舰的位置与朝向都从 core/track.ts 的轨迹采样里来：
   - 位置：舰身中心落在航线插值点上（不是整张贴图的矩形中心）；
   - 朝向：舰头（贴图上方）对准当前航段的走向；
   - 贴图锚点与缩放集中在 spriteOf + geometryOf 里，UI 其他地方不出现魔法数字。 */

import { projectTopDown, type Star } from "../core/coords.ts";
import type { Segment } from "../core/router.ts";
import { buildTrack, easeAngleDeg, sampleTrack, type Track, type TrackSample } from "../core/track.ts";
import { spriteOf, type Ship, type ShipSprite, type ShipState } from "../data/ships.ts";

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/** viewBox 尺寸，与 index.html 里 #map 的 viewBox 保持一致 */
export const VIEW_W = 600;
export const VIEW_H = 340;

/** 边缘留白，给恒星名字用 */
const PADDING = 38;

/** 星图上星舰最长边的目标像素（贴图按 hullLen 缩放到这个尺寸） */
export const SHIP_LENGTH = 26;

/** 转向平滑：每帧朝目标角度靠拢的比例。0 表示不转，1 表示瞬间对齐。 */
const HEADING_EASE = 0.35;

export interface MapPoint {
  x: number;
  y: number;
}

export interface MapModel {
  /** 星舰所在的 <g>；没有航线时为 null */
  group: SVGGElement | null;
  /** 舰身贴图节点 */
  art: SVGImageElement | null;
  /** 当前显示的贴图几何 */
  sprite: ShipSprite | null;
  /** 已写入的贴图键（舰船 id + 状态），避免每帧重复写属性 */
  artKey: string;
  /** 航线轨迹（采样位置与朝向） */
  track: Track | null;
  /** 航线在屏幕上的折线点 */
  points: MapPoint[];
  /** 当前朝向（度），转角处用来平滑 */
  heading: number;
  /** 是否已经摆放过（第一帧直接对齐，不插值） */
  placed: boolean;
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

/** 贴图在画布上的尺寸与偏移：让 sprite.anchor 那个像素正好落在原点。 */
function geometryOf(sprite: ShipSprite) {
  const scale = SHIP_LENGTH / Math.max(sprite.hullLen, 1);
  const width = sprite.w * scale;
  const height = sprite.h * scale;
  return {
    width,
    height,
    x: -sprite.anchor[0] * width,
    y: -sprite.anchor[1] * height,
  };
}

/** 把贴图几何写进 <image>。切换舰船或待机/启动态都走这里。 */
function applySprite(art: SVGImageElement, sprite: ShipSprite): void {
  const geometry = geometryOf(sprite);
  art.setAttribute("href", sprite.url);
  art.setAttributeNS(XLINK_NS, "xlink:href", sprite.url);
  art.setAttribute("x", geometry.x.toFixed(2));
  art.setAttribute("y", geometry.y.toFixed(2));
  art.setAttribute("width", geometry.width.toFixed(2));
  art.setAttribute("height", geometry.height.toFixed(2));
}

/**
 * 重画整张星图。
 * @param labelIds 需要标名字的星（太阳 + 航线上的星）
 * @param ship 星图上要显示哪一艘（默认移动星舰或用户选中的那艘）
 */
export function drawMap(
  svg: SVGSVGElement,
  stars: Star[],
  segments: Segment[],
  nameOf: (star: Star) => string,
  labelIds: ReadonlySet<string>,
  ship: Ship,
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

  if (points.length < 2) {
    return {
      group: null,
      art: null,
      sprite: null,
      artKey: "",
      track: null,
      points,
      heading: 0,
      placed: false,
    };
  }

  const sprite = spriteOf(ship.id, "idle");
  const group = document.createElementNS(SVG_NS, "g");
  group.setAttribute("id", "ship");

  const art = document.createElementNS(SVG_NS, "image");
  art.setAttribute("id", "ship-art");
  art.setAttribute("preserveAspectRatio", "none");
  applySprite(art, sprite);
  group.append(art);
  svg.append(group);

  return {
    group,
    art,
    sprite,
    artKey: `${ship.id}:idle`,
    track: buildTrack(points),
    points,
    heading: 0,
    placed: false,
  };
}

/** 换舰船或换待机/启动态。只换图，锚点与尺寸跟着新贴图走，舰身不会平移。 */
export function setShipArt(model: MapModel, ship: Ship, state: ShipState): void {
  if (!model.art) return;

  const key = `${ship.id}:${state}`;
  if (model.artKey === key) return; // 每帧调用，没变就别反复写属性

  model.artKey = key;
  const sprite = spriteOf(ship.id, state);
  model.sprite = sprite;
  applySprite(model.art, sprite);
}

/**
 * 按进度 0→1 把星舰摆到航线上：舰身中心落在插值点，舰头指向航段走向。
 * 转角处对角度做平滑，跨航段时不会突然翻转。
 * @returns 本次采样（含所在航段），调用方据此决定待机/启动态
 */
export function placeShip(model: MapModel, progress: number): TrackSample | null {
  const { group, track } = model;
  if (!group || !track) return null;

  const sample = sampleTrack(track, progress);
  if (!sample) return null;

  model.heading = model.placed
    ? easeAngleDeg(model.heading, sample.headingDeg, HEADING_EASE)
    : sample.headingDeg;
  model.placed = true;

  group.setAttribute(
    "transform",
    `translate(${sample.x.toFixed(2)} ${sample.y.toFixed(2)}) rotate(${model.heading.toFixed(2)})`,
  );

  return sample;
}
