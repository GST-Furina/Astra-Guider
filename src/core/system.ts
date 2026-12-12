/* 恒星系视图的布局：纯几何，不碰 DOM、不读时钟。
   输入是某颗恒星下的细分目标与视口尺寸，输出每个天体画在哪、标签放不放。

   轨道半径用压缩映射 r = a + b·log(1+AU)：太阳系里 0.387 AU 到 30 AU 差 78 倍，
   线性映射会把四颗内行星挤成一个点。没有 orbitAu 的条目（例如其他恒星的
   真实行星，来源页没给半长轴）按条目顺序等距排在外侧，卫星画在所属行星旁边。

   全部坐标是屏幕坐标（y 向下），角度 0 = 右、π/2 = 下。 */

import type { SystemKind, SystemTarget } from "../data/systems.ts";

export interface Point {
  x: number;
  y: number;
}

export interface SystemViewport {
  width: number;
  height: number;
}

export interface SystemBodyLayout {
  id: string;
  kind: SystemKind;
  fictional: boolean;
  /** 屏幕坐标 */
  x: number;
  y: number;
  /** 轨道圈的像素半径；卫星没有轨道圈，为 null */
  orbitRadius: number | null;
  /** 有效轨道半径（AU）：有 orbitAu 用真实值，否则按同一压缩映射反推 */
  au: number;
  parentId: string | null;
  /** 初始角度（弧度） */
  angle: number;
  /** 标签位置（屏幕坐标，锚在文字中心） */
  labelX: number;
  labelY: number;
  /** 过密时次要标签会隐藏；选中目标的标签始终显示 */
  labelVisible: boolean;
}

export interface SystemLayout {
  starId: string;
  center: Point;
  /** 最外侧轨道圈的像素半径 */
  maxRadius: number;
  /** 每条轨道圈一个像素半径，严格递增（互不相交） */
  orbits: number[];
  /** 与 bodies 同序 */
  bodies: SystemBodyLayout[];
  /** 有效 AU 上限（最外侧主天体） */
  maxAu: number;
  /** 像素半径 → AU 的换算参数：au = expm1(log1p(auMin) + (r - rIn) / b) */
  auScale: { rIn: number; b: number; auLogMin: number };
}

/** 最内轨道占最大半径的比例，避免行星叠在恒星贴图上。 */
const INNER_FRACTION = 0.14;
/** 没有 orbitAu 的条目最多占用的外圈比例。 */
const OUTER_BAND_MAX = 0.34;
/** 系里只有一颗带 orbitAu 的天体时，把它摆到外圈的这个比例处 */
const SINGLE_ORBIT_FRACTION = 0.66;
const OUTER_BAND_PER_BODY = 0.1;
/** 标签估算：字号与高度。绘制端保持一致即可。 */
export const LABEL_FONT_SIZE = 11;
export const LABEL_HEIGHT = 17;
const LABEL_GAP = 13;
const LABEL_MARGIN = 2;

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/** FNV-1a：同一串文字永远得到同一个数。 */
function hash32(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** [0,1) 的确定性散列值。 */
export function hashUnit(text: string): number {
  return hash32(text) / 4294967296;
}

/** 天体 id → 初始角度。加上恒星 id，避免每个星系的角度分布完全一样。 */
export function initialAngle(starId: string, bodyId: string): number {
  return hashUnit(`${starId}\u0000${bodyId}`) * Math.PI * 2;
}

const isWide = (ch: string): boolean => /[\u2e80-\u9fff\uff00-\uffef]/.test(ch);

/** 标签宽度估算（像素）。中文字宽 = 字号，其余按 0.58 倍。 */
export function estimateLabelWidth(text: string): number {
  let width = 0;
  for (const ch of text) width += isWide(ch) ? LABEL_FONT_SIZE : LABEL_FONT_SIZE * 0.58;
  return Math.ceil(width + LABEL_GAP);
}

function hasOrbit(body: SystemTarget): boolean {
  return typeof body.orbitAu === "number" && Number.isFinite(body.orbitAu) && body.orbitAu > 0;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function overlaps(a: Box, b: Box, margin: number): boolean {
  return !(
    a.right + margin <= b.left
    || b.right + margin <= a.left
    || a.bottom + margin <= b.top
    || b.bottom + margin <= a.top
  );
}

export interface SystemLayoutOptions {
  /** 选中目标：标签始终显示，也优先占位 */
  selectedId?: string | null;
  /** 标签文字。宽度估算要用同一份文字，否则换语言后互不重叠的结论会失真 */
  labelOf?: (body: SystemTarget) => string;
}

/** 系内布局。同一个输入永远得到同一份输出。 */
export function layoutSystem(
  starId: string,
  bodies: readonly SystemTarget[],
  view: SystemViewport,
  options: SystemLayoutOptions = {},
): SystemLayout {
  const width = Math.max(1, view.width);
  const height = Math.max(1, view.height);
  const center: Point = { x: width / 2, y: height / 2 };
  const half = Math.min(width, height) / 2;
  const maxRadius = Math.max(16, half - half * 0.16 - 22);

  // 卫星与主天体分开：卫星没有轨道圈，位置由母行星决定
  const byId = new Map(bodies.map((body) => [body.id, body]));
  const main: SystemTarget[] = [];
  const moons: SystemTarget[] = [];
  for (const body of bodies) {
    const parentId = body.parentId;
    const parent = parentId ? byId.get(parentId) : undefined;
    if (body.kind === "moon" && parent && parent.kind === "planet") moons.push(body);
    else main.push(body);
  }

  const withAu = main.filter(hasOrbit).sort((a, b) => (a.orbitAu ?? 0) - (b.orbitAu ?? 0));
  const withoutAu = main.filter((body) => !hasOrbit(body));

  const band = withoutAu.length > 0
    ? maxRadius * clamp(OUTER_BAND_PER_BODY * withoutAu.length, 0, OUTER_BAND_MAX)
    : 0;
  const auOuter = maxRadius - band;
  const rIn = maxRadius * INNER_FRACTION;

  const auLogMin = withAu.length > 0 ? Math.log1p(withAu[0].orbitAu ?? 1) : 0;
  const auLogMax = withAu.length > 0 ? Math.log1p(withAu[withAu.length - 1].orbitAu ?? 1) : 1;
  const logSpan = Math.max(1e-6, auLogMax - auLogMin);
  const b = (auOuter - rIn) / logSpan;

  const orbitOf = new Map<string, number>();
  withAu.forEach((body) => {
    const value = Math.log1p(body.orbitAu ?? 1);
    // 只有一颗带轨道半径的天体时对数压缩会把半径压到内圈，白白浪费视口
    orbitOf.set(
      body.id,
      withAu.length === 1 ? auOuter * SINGLE_ORBIT_FRACTION : rIn + b * (value - auLogMin),
    );
  });
  withoutAu.forEach((body, index) => {
    orbitOf.set(body.id, auOuter + ((index + 1) / withoutAu.length) * band);
  });

  // 同一 AU 的两条轨道会重合：按输入顺序推开一点点，保证严格递增
  const ranked = main
    .map((body) => ({ id: body.id, radius: orbitOf.get(body.id) ?? rIn }))
    .sort((a, b2) => a.radius - b2.radius);
  let previous = 0;
  for (const entry of ranked) {
    const radius = Math.max(entry.radius, previous + 0.5);
    orbitOf.set(entry.id, radius);
    previous = radius;
  }

  const auAtRadius = (radius: number): number => {
    const scaleB = withAu.length > 0 ? b : (maxRadius - rIn) / 1;
    const base = withAu.length > 0 ? auLogMin : 0;
    return Math.expm1(base + (radius - rIn) / Math.max(1e-6, scaleB));
  };

  const auScale = {
    rIn,
    b: withAu.length > 0 ? b : Math.max(1e-6, maxRadius - rIn),
    auLogMin: withAu.length > 0 ? auLogMin : 0,
  };

  const placed: SystemBodyLayout[] = [];
  const positionOf = new Map<string, Point>();

  for (const body of bodies) {
    const angle = initialAngle(starId, body.id);
    if (moons.includes(body)) {
      const parentId = body.parentId as string;
      const parent = positionOf.get(parentId) ?? center;
      const offset = clamp(maxRadius * 0.09, 8, 18);
      let x = parent.x + Math.cos(angle) * offset;
      let y = parent.y + Math.sin(angle) * offset;
      // 贴边时把卫星往回收，保证仍在视口里
      const limit = Math.min(width, height) / 2 - 8;
      const dx = x - center.x;
      const dy = y - center.y;
      const distance = Math.hypot(dx, dy);
      if (distance > limit && distance > 0) {
        x = center.x + (dx / distance) * limit;
        y = center.y + (dy / distance) * limit;
      }
      positionOf.set(body.id, { x, y });
      placed.push({
        id: body.id,
        kind: body.kind,
        fictional: body.fictional,
        x,
        y,
        orbitRadius: null,
        au: auAtRadius(Math.hypot(x - center.x, y - center.y)),
        parentId,
        angle,
        labelX: x,
        labelY: y,
        labelVisible: true,
      });
      continue;
    }

    const radius = orbitOf.get(body.id) ?? rIn;
    const x = center.x + Math.cos(angle) * radius;
    const y = center.y + Math.sin(angle) * radius;
    positionOf.set(body.id, { x, y });
    placed.push({
      id: body.id,
      kind: body.kind,
      fictional: body.fictional,
      x,
      y,
      orbitRadius: radius,
      au: hasOrbit(body) ? (body.orbitAu as number) : auAtRadius(radius),
      parentId: null,
      angle,
      labelX: x,
      labelY: y,
      labelVisible: true,
    });
  }

  const selected = options.selectedId ?? null;
  const labelPriority = [...placed].sort((a, b2) => {
    if (a.id === selected) return -1;
    if (b2.id === selected) return 1;
    // 主天体先于卫星：卫星的标签最容易挡住行星
    const rank = (entry: SystemBodyLayout): number => (entry.orbitRadius === null ? 1 : 0);
    return rank(a) - rank(b2) || (a.orbitRadius ?? 0) - (b2.orbitRadius ?? 0);
  });

  const byIdLayout = new Map(placed.map((entry) => [entry.id, entry]));
  const boxes: Box[] = [];
  // 标签优先朝外；朝外撞上了就换斜向、再换朝内 —— 比直接隐藏好看得多
  const CANDIDATE_TURNS = [0, 0.62, -0.62, Math.PI, Math.PI - 0.62, Math.PI + 0.62];

  for (const entry of labelPriority) {
    const target = byId.get(entry.id);
    const text = target ? (options.labelOf?.(target) ?? target.nameZh) : entry.id;
    const labelWidth = estimateLabelWidth(text);
    // 标签放在天体朝向恒星的反方向：外侧，和轨道圈不打架
    const outward = entry.orbitRadius === null
      ? entry.angle
      : Math.atan2(entry.y - center.y, entry.x - center.x);
    const gap = entry.orbitRadius === null ? 10 : LABEL_GAP;

    const layoutEntry = byIdLayout.get(entry.id);
    if (!layoutEntry) continue;

    let accepted: { labelX: number; labelY: number; box: Box } | null = null;
    let fallback: { labelX: number; labelY: number; box: Box } | null = null;

    // 先就近，再退远一档；两个天体角度撞在一起时靠这个把它们错开
    for (const scale of [1, 2.2]) {
      for (const turn of CANDIDATE_TURNS) {
        const angle = outward + turn;
        const labelX = entry.x + Math.cos(angle) * gap * scale;
        const labelY = entry.y + Math.sin(angle) * gap * scale;
        const box: Box = {
          left: labelX - labelWidth / 2,
          right: labelX + labelWidth / 2,
          top: labelY - LABEL_HEIGHT / 2,
          bottom: labelY + LABEL_HEIGHT / 2,
        };
        if (!fallback) fallback = { labelX, labelY, box };

        const inside = box.left >= 0 && box.right <= width && box.top >= 0 && box.bottom <= height;
        if (inside && boxes.every((placedBox) => !overlaps(box, placedBox, LABEL_MARGIN))) {
          accepted = { labelX, labelY, box };
          break;
        }
      }
      if (accepted) break;
    }

    // 选中目标始终显示：没有空位就压在原位上
    const chosen = accepted ?? (entry.id === selected ? fallback : null);
    if (!chosen) {
      layoutEntry.labelVisible = false;
      continue;
    }

    layoutEntry.labelX = chosen.labelX;
    layoutEntry.labelY = chosen.labelY;
    layoutEntry.labelVisible = true;
    boxes.push(chosen.box);
  }

  const orbits = [...orbitOf.values()].sort((a, b2) => a - b2);
  const maxAu = placed.reduce((max, entry) => Math.max(max, entry.au), 0);

  return {
    starId,
    center,
    maxRadius,
    orbits,
    bodies: placed,
    maxAu: maxAu > 0 ? maxAu : 1,
    auScale,
  };
}

/** 像素半径 → 有效 AU。与布局用的压缩映射互逆（卫星也用它换算）。 */
export function auAtRadius(layout: SystemLayout, radius: number): number {
  const { rIn, b, auLogMin } = layout.auScale;
  return Math.expm1(auLogMin + (radius - rIn) / Math.max(1e-6, b));
}

export interface EntryOptions {
  /** 出发恒星的世界坐标（y 向上），没有就按同星处理 */
  from?: Point | null;
  /** 本恒星的世界坐标 */
  to?: Point | null;
  /** 起终点是同一颗恒星：从恒星中心出发 */
  sameStar?: boolean;
}

/** 系内飞行的出发点。
    从星际方向进入时取上一段星际航线「反方向」的边缘点 —— 舰船是从来路那侧进来的，
    所以入口落在朝向来路的一边；同星起终点则从恒星中心出发。 */
export function entryPoint(layout: SystemLayout, options: EntryOptions = {}): Point {
  const { from, to, sameStar } = options;
  if (sameStar || !from || !to) return { x: layout.center.x, y: layout.center.y };

  const dx = from.x - to.x;
  const dy = from.y - to.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < 1e-6) return { x: layout.center.x, y: layout.center.y };

  return {
    x: layout.center.x + (dx / length) * layout.maxRadius,
    y: layout.center.y - (dy / length) * layout.maxRadius,
  };
}
