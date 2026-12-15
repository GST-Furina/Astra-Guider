/* 飞行动画模型：把一条方案的航段展开成带时间的阶段序列。
   纯函数，不碰 DOM、不读时钟；同一个 seed 得到同一条时间线。

   这里只描述「什么时候、在哪、多快、看不看得见」，绘制由 UI 负责。
   速度的单位是光年/秒；显示成光速倍数时用 SIM_YEARS_PER_SECOND 换算。 */

import type { Segment, SegmentType, WormholeKind } from "./router.ts";


/** 演示换算：1 现实秒 = 0.1 模拟年，所以 0.1 ly/s 记为 1c。
    这不是物理常量，只是让 HUD 上的光速倍数落在好看的区间。 */
export const SIM_YEARS_PER_SECOND = 0.1;

/** 1× 下全部方案的总时长范围（秒）。 */
export const MIN_FLIGHT_SECONDS = 15;
export const MAX_FLIGHT_SECONDS = 60;

/** 单次 advance 最多推进的时间；极大 dt 会被截断，避免一帧跳过整段。 */
export const MAX_STEP_SECONDS = 0.1;

/** 阶段边界容差（秒）。只用来决定「贴边时把 t 吸附到边界」，
    绝不参与「当前处于哪个阶段」的判定 —— 否则贴边时会把整个下一阶段当成当前阶段，
    推进时直接越过它。 */
export const PHASE_EPS = 1e-9;

/** 巡航阶段的固定形状参数。 */
const CRUISE_RAMP = 0.22;
const CRUISE_RIPPLE = 0.16;
const CRUISE_MIN_SECONDS = 1.2;

/** 折跃：减速待命 → 蓄能 → 消失 → 出现 → 稳定。 */
const FOLD_DECEL_RAW = 0.8;
const FOLD_CHARGE_SECONDS = 0.8;
const FOLD_VANISH_SECONDS = 0.2;
const FOLD_APPEAR_SECONDS = 0.4;
const FOLD_SETTLE_RAW = 0.4;

/** 虫洞：等待放行 → 入口缩入 → 穿越（镜头滑动）→ 出口浮现 → 稳定。
    等待放行阶段原地不动：任何沿弦线的位移都会被看成「星舰往后退」。 */
export const WORM_APPROACH_SECONDS = 1.2;
const WORM_ENTRY_SECONDS = 1.0;
/** 穿越阶段的时长上限：镜头滑动按屏幕距离在 0.9–1.2 秒内完成，滑完就停在出口，不空等。 */
export const WORM_SWITCH_SECONDS = 1.2;
const WORM_EXIT_SECONDS = 1.0;
const WORM_SETTLE_RAW = 0.4;

export type FlightPhase =
  | "cruise"
  | "fold-decel"
  | "fold-charge"
  | "fold-vanish"
  | "fold-appear"
  | "fold-settle"
  | "worm-approach"
  | "worm-entry"
  | "worm-switch"
  | "worm-exit"
  | "worm-settle";

export interface FlightPhaseSpan {
  phase: FlightPhase;
  /** 相对本航段起点的秒数 */
  start: number;
  duration: number;
}

export interface FlightLeg {
  index: number;
  type: SegmentType;
  from: string;
  to: string;
  distanceLy: number;
  /** 本航段总时长（秒） */
  duration: number;
  /** 相对整条航线的起点（秒） */
  start: number;
  phases: FlightPhaseSpan[];
  /** 巡航速度形状的积分（离散采样），用于把位置归一化到航段长度 */
  shapeIntegral: number;
  shapePhase: number;
  shapeCycles: number;
  /** 虫洞航段的虫洞类型 / id（其余航段没有） */
  wormholeKind?: WormholeKind;
  wormholeId?: string;
}

export interface Flight {
  seed: number;
  legs: FlightLeg[];
  /** 全部航段总时长；1× 下即在 15–60 秒之间 */
  duration: number;
  /** 真正飞过的距离（巡航 + 折跃，虫洞不计） */
  travelDistanceLy: number;
}

export interface FlightState {
  /** 从出发算起的秒数 */
  t: number;
  arrived: boolean;
  /** 本状态对应的时间线；advance/frameOf 只拿 state 也能算出阶段边界 */
  flight: Flight;
}

export interface FlightFrame {
  legIndex: number;
  /** 当前航段类型 */
  type: SegmentType;
  phase: FlightPhase;
  /** 本航段内的进度 0–1（含转场阶段） */
  legT: number;
  /** 巡航位置进度 0–1；转场前为 0，折跃/虫洞切换后为 1 */
  pathT: number;
  /** 当前速度，光年/秒；转场阶段为 0 */
  speedLyPerSec: number;
  /** 剩余需要飞行的距离（巡航 + 折跃） */
  remainingLy: number;
  /** 整条航线的进度 0–1 */
  overall: number;
  visible: boolean;
  scale: number;
  opacity: number;
  /** 折跃/虫洞是否已经切到终点星 */
  atTo: boolean;
  /** 本阶段内进度 0–1，供光环/闪白等效果使用 */
  phaseT: number;
  /** 当前航段两端，UI 用来算朝向和光环位置 */
  from: string;
  to: string;
  /** 虫洞航段的虫洞类型 / id（其余航段没有） */
  wormholeKind?: WormholeKind;
  wormholeId?: string;
  arrived: boolean;
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

const num = (value: number, fallback: number): number =>
  Number.isFinite(value) ? value : fallback;

/** 确定性伪随机：同一 seed 同一序列。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 巡航速度形状：两端平滑归零，中间带一条确定性的缓慢起伏。 */
function cruiseShape(u: number, phase: number, cycles: number): number {
  const rampIn = smoothstep(0, CRUISE_RAMP, u);
  const rampOut = smoothstep(0, CRUISE_RAMP, 1 - u);
  const ripple = 1 + CRUISE_RIPPLE * Math.sin((u * cycles + phase) * Math.PI * 2);
  return Math.max(0, rampIn * rampOut * ripple);
}

function integrateShape(phase: number, cycles: number): number {
  const steps = 256;
  let sum = 0;
  for (let i = 0; i <= steps; i += 1) {
    const weight = i === 0 || i === steps ? 0.5 : 1;
    sum += weight * cruiseShape(i / steps, phase, cycles);
  }
  return Math.max(1e-9, (sum / steps));
}

/** 一个时刻在时间线上的位置：哪个航段、哪个阶段，以及这个阶段的绝对起止。
    advance 与 frameOf 都只从这里取阶段，所以同一个 t 不可能得到两个不同的阶段。 */
interface FlightSlot {
  legIndex: number;
  /** 航段内的阶段下标；航段没有阶段时为 -1 */
  phaseIndex: number;
  /** 当前阶段的起点（相对整条航线） */
  start: number;
  /** 当前阶段的终点；最后一个阶段的终点取航段终点，浮点尾巴不会让推进卡住 */
  end: number;
  span: FlightPhaseSpan | null;
}

/** 航段下标：恰好在航段边界上算下一段。不做 EPS 前移 —— 前移会让推进借用到下一段的终点。 */
function legIndexAt(flight: Flight, t: number): number {
  for (let i = 0; i < flight.legs.length; i += 1) {
    const leg = flight.legs[i];
    if (t < leg.start + leg.duration) return i;
  }
  return flight.legs.length - 1;
}

/** 阶段下标：t 落在 [start, start+duration) 里的那一个；恰好在边界上算下一阶段。
    这里一律用绝对时刻比较（leg.start + span.start + span.duration），
    不先减 leg.start 再比——换成相对时间会多一次舍入，边界上会与绝对时间线差 1 ulp。 */
function phaseIndexAt(leg: FlightLeg, t: number): number {
  for (let i = 0; i < leg.phases.length; i += 1) {
    const span = leg.phases[i];
    if (t < leg.start + span.start + span.duration) return i;
  }
  return leg.phases.length - 1;
}

/** 解析 t 所在的（航段、阶段）。t 超出整条航线时夹到末尾。 */
function slotAt(flight: Flight, t: number): FlightSlot | null {
  if (flight.legs.length === 0) return null;
  const legIndex = legIndexAt(flight, t);
  const leg = flight.legs[legIndex];
  if (!leg) return null;

  const phaseIndex = phaseIndexAt(leg, t);
  const span = phaseIndex >= 0 ? leg.phases[phaseIndex] ?? null : null;
  const lastPhase = phaseIndex === leg.phases.length - 1;
  const start = span ? leg.start + span.start : leg.start;
  const end = span && !lastPhase
    ? leg.start + span.start + span.duration
    : leg.start + leg.duration;
  return { legIndex, phaseIndex, start, end, span };
}

/** 按 seed 建一条飞行时间线。segments 至少有一段，否则时长为 0。 */
export function buildFlight(segments: readonly Segment[], seed: number): Flight {
  const safeSeed = Number.isFinite(seed) ? Math.floor(seed) : 0;
  const rng = mulberry32(safeSeed);

  const raw: { cruise: number; flex: number; fixed: number; type: SegmentType; distanceLy: number; wormholeKind?: WormholeKind; wormholeId?: string }[] = [];
  let travelDistanceLy = 0;

  for (const segment of segments) {
    const distance = Math.max(0, num(segment.distanceLy, 0));
    const visualDistance = segment.type === "wormhole"
      ? Math.max(0, num(segment.spanLy, 0))
      : distance;
    if (segment.type === "cruise") {
      travelDistanceLy += distance;
      const cruise = Math.max(CRUISE_MIN_SECONDS, distance / 1.6);
      raw.push({ cruise, flex: cruise, fixed: 0, type: segment.type, distanceLy: distance });
    } else if (segment.type === "fold") {
      travelDistanceLy += distance;
      raw.push({ cruise: 0, flex: FOLD_DECEL_RAW + FOLD_SETTLE_RAW, fixed: FOLD_CHARGE_SECONDS + FOLD_VANISH_SECONDS + FOLD_APPEAR_SECONDS, type: segment.type, distanceLy: distance });
    } else {
      travelDistanceLy += visualDistance;
      raw.push({
        cruise: 0,
        flex: WORM_SETTLE_RAW,
        fixed: WORM_APPROACH_SECONDS + WORM_ENTRY_SECONDS + WORM_SWITCH_SECONDS + WORM_EXIT_SECONDS,
        type: segment.type,
        distanceLy: visualDistance,
        ...(segment.wormholeKind !== undefined ? { wormholeKind: segment.wormholeKind } : {}),
        ...(segment.wormholeId !== undefined ? { wormholeId: segment.wormholeId } : {}),
      });
    }
  }

  const rawTotal = raw.reduce((sum, entry) => sum + entry.flex + entry.fixed, 0);
  const fixedTotal = raw.reduce((sum, entry) => sum + entry.fixed, 0);
  const flexTotal = raw.reduce((sum, entry) => sum + entry.flex, 0);
  // 只有含巡航段的方案才有 15 秒下限。纯折跃/虫洞方案里每个阶段都是固定时长，
  // 再按比例拉长只会把「等待放行」「入口」这些短阶段一起放大，拖慢节奏。
  const hasCruise = segments.some((segment) => segment.type === "cruise");
  const minTotal = hasCruise ? MIN_FLIGHT_SECONDS : 0;
  const target = clamp(rawTotal, minTotal, MAX_FLIGHT_SECONDS);
  const factor = flexTotal > 0 ? Math.max(0, (target - fixedTotal) / flexTotal) : 0;

  const legs: FlightLeg[] = [];
  let cursor = 0;

  segments.forEach((segment, index) => {
    const entry = raw[index];
    let duration = entry.fixed + entry.flex * factor;
    if (!(duration > 0)) duration = 0.001;

    const phases: FlightPhaseSpan[] = [];
    let phaseCursor = 0;
    const push = (phase: FlightPhase, length: number): void => {
      const safe = Math.max(0, length);
      if (safe <= 0) return;
      phases.push({ phase, start: phaseCursor, duration: safe });
      phaseCursor += safe;
    };

    if (segment.type === "cruise") {
      push("cruise", duration);
    } else if (segment.type === "fold") {
      const flex = entry.flex * factor;
      push("fold-decel", flex * 0.6);
      push("fold-charge", FOLD_CHARGE_SECONDS);
      push("fold-vanish", FOLD_VANISH_SECONDS);
      push("fold-appear", FOLD_APPEAR_SECONDS);
      push("fold-settle", flex * 0.4);
    } else {
      const flex = entry.flex * factor;
      push("worm-approach", WORM_APPROACH_SECONDS);
      push("worm-entry", WORM_ENTRY_SECONDS);
      push("worm-switch", WORM_SWITCH_SECONDS);
      push("worm-exit", WORM_EXIT_SECONDS);
      push("worm-settle", flex * 0.25);
    }

    // 浮点误差可能让阶段和比 duration 短一点点，用最后一个阶段补齐
    const phaseSum = phases.reduce((sum, span) => sum + span.duration, 0);
    if (phaseSum < duration && phases.length > 0) {
      phases[phases.length - 1].duration += duration - phaseSum;
    }

    const shapePhase = rng();
    const shapeCycles = 1.5 + rng() * 1.0;

    legs.push({
      index,
      type: segment.type,
      from: segment.from,
      to: segment.to,
      distanceLy: entry.distanceLy,
      duration,
      start: cursor,
      phases,
      shapeIntegral: integrateShape(shapePhase, shapeCycles),
      shapePhase,
      shapeCycles,
      ...(entry.wormholeKind !== undefined ? { wormholeKind: entry.wormholeKind } : {}),
      ...(entry.wormholeId !== undefined ? { wormholeId: entry.wormholeId } : {}),
    });
    cursor += duration;
  });

  // 浮点累加可能比目标少一点点，补齐到最后一段，保证 1× 时长严格落在区间内
  if (legs.length > 0 && cursor < target) {
    const diff = target - cursor;
    const last = legs[legs.length - 1];
    last.duration += diff;
    if (last.phases.length > 0) last.phases[last.phases.length - 1].duration += diff;
    cursor = target;
  }

  return {
    seed: safeSeed,
    legs,
    duration: cursor,
    travelDistanceLy,
  };
}

/** HUD 速度显示下限（光速倍数）。飞行中速度再慢也不显示成 0：
    等待放行、转场这些阶段真实速度就是 0，显示 0 会让人以为飞行停了。抵达后才归 0。 */
export const HUD_MIN_SPEED_C = 0.02;

/** HUD 上要显示的光速倍数。抵达后是 0，其余情况不低于 HUD_MIN_SPEED_C。 */
export function hudSpeedC(frame: FlightFrame): number {
  if (frame.arrived) return 0;
  const c = frame.speedLyPerSec / SIM_YEARS_PER_SECOND;
  return Number.isFinite(c) ? Math.max(c, HUD_MIN_SPEED_C) : HUD_MIN_SPEED_C;
}

/** 系内航段的时长范围（秒）。比星际段短，但仍然看得出加速、巡航与减速。 */
export const SYSTEM_MIN_SECONDS = 6;
export const SYSTEM_MAX_SECONDS = 20;
/** 每 AU 增加的秒数：太阳系最外圈（30 AU）落在上限附近。 */
const SYSTEM_SECONDS_PER_AU = 0.45;

/** 系内飞行：只有一段巡航，速度形状与星际巡航段完全一致（同一套 ramp / ripple）。
    距离单位是 AU（不是光年）；Flight 里 distanceLy / travelDistanceLy 字段装的就是 AU 数，
    界面自己决定怎么显示。时长落在 6–20 秒，末端速度归零、抵达速度为零。 */
export function buildSystemFlight(
  distanceAu: number,
  seed: number,
  ends: { from?: string; to?: string } = {},
): Flight {
  const safeSeed = Number.isFinite(seed) ? Math.floor(seed) : 0;
  const rng = mulberry32(safeSeed);
  const distance = Math.max(0, num(distanceAu, 0));
  const duration = clamp(
    SYSTEM_MIN_SECONDS + distance * SYSTEM_SECONDS_PER_AU,
    SYSTEM_MIN_SECONDS,
    SYSTEM_MAX_SECONDS,
  );

  const shapePhase = rng();
  const shapeCycles = 1.5 + rng() * 1.0;

  const leg: FlightLeg = {
    index: 0,
    type: "cruise",
    from: ends.from ?? "",
    to: ends.to ?? "",
    distanceLy: distance,
    duration,
    start: 0,
    phases: [{ phase: "cruise", start: 0, duration }],
    shapeIntegral: integrateShape(shapePhase, shapeCycles),
    shapePhase,
    shapeCycles,
  };

  return {
    seed: safeSeed,
    legs: [leg],
    duration,
    travelDistanceLy: distance,
  };
}

export function initialState(flight: Flight): FlightState {
  return { t: 0, arrived: false, flight };
}/** 跳过全部过程，直接到终点。 */
export function skipToEnd(state: FlightState): FlightState {
  return { t: Math.max(state.t, state.flight.duration), arrived: true, flight: state.flight };
}

/** 推进一帧。dt 会被截断到 MAX_STEP_SECONDS；单次最多走到当前阶段的终点。
    只要 dt>0 且尚未到达，返回的 t 一定严格大于输入 t。 */
export function advance(state: FlightState, dtSec: number, timeScale = 1): FlightState {
  if (state.arrived) return state;
  const duration = state.flight.duration;
  if (state.t >= duration) return { ...state, t: duration, arrived: true };

  const dt = clamp(num(dtSec, 0), 0, MAX_STEP_SECONDS);
  if (dt <= 0) return state;

  const scale = clamp(num(timeScale, 1), 0.25, 4);
  let next = state.t + dt * scale;
  if (!Number.isFinite(next)) return state;

  // 用「当前阶段」的终点推进。阶段判定不带 EPS，所以贴着边界时抓到的仍是本阶段，
  // 不会借下一阶段的终点一步跨过去。离终点不足 EPS 时直接吸附到终点，
  // 避免连续几帧只走 1e-12 秒。
  const slot = slotAt(state.flight, state.t);
  if (slot && next > slot.end - PHASE_EPS) next = slot.end;
  next = Math.min(next, duration);

  let t = Math.max(next, state.t);
  if (t <= state.t) {
    // 浮点回舍把 next 压回原值时，至少前进一个 EPS；若已到终点则直接到达。
    t = Math.min(duration, state.t + PHASE_EPS);
    if (t <= state.t) return { ...state, t: duration, arrived: true };
  }
  return { t, arrived: t >= duration, flight: state.flight };
}

/** 由 state 生成可绘制的一帧。t 会被夹到 [0, duration]。
    阶段解析与 advance 共用 slotAt：同一个 t 两个函数必然得到同一个阶段。 */
export function frameOf(state: FlightState): FlightFrame {
  const flight = state.flight;
  const t = clamp(num(state.t, 0), 0, flight.duration);
  const overall = flight.duration > 0 ? t / flight.duration : 1;
  const arrived = state.arrived || t >= flight.duration;

  const slot = slotAt(flight, t);
  const leg = slot ? flight.legs[slot.legIndex] ?? null : null;

  if (!leg || !slot) {
    return {
      legIndex: 0, type: "cruise", phase: "cruise", legT: 1, pathT: 1, speedLyPerSec: 0,
      remainingLy: 0, overall: 1, visible: false, scale: 0, opacity: 0,
      atTo: true, phaseT: 1, from: "", to: "", arrived: true,
    };
  }

  const elapsed = clamp(t - leg.start, 0, leg.duration);
  const legT = leg.duration > 0 ? elapsed / leg.duration : 1;
  const span = slot.span;
  const phase: FlightPhase = span?.phase ?? "cruise";
  const phaseStart = span?.start ?? 0;
  const phaseDuration = span?.duration ?? leg.duration;
  const phaseT = phaseDuration > 0 ? clamp((elapsed - phaseStart) / phaseDuration, 0, 1) : 1;

  let pathT = 1;
  let atTo = false;
  let visible = true;
  let scale = 1;
  let opacity = 1;
  let speed = 0;

  if (leg.type === "cruise") {
    pathT = leg.duration > 0 ? clamp(elapsed / leg.duration, 0, 1) : 1;
    if (leg.duration > 0) {
      const shape = cruiseShape(pathT, leg.shapePhase, leg.shapeCycles);
      // 位置是 shape 的积分 / 总积分；速度 = 距离 * shape / (总积分 * 时长)
      speed = (leg.distanceLy * shape) / (leg.shapeIntegral * leg.duration);
    }
    if (arrived) pathT = 1;
  } else if (leg.type === "fold") {
    const teleportAt = (leg.phases.find((entry) => entry.phase === "fold-decel")?.duration ?? 0)
      + FOLD_CHARGE_SECONDS;
    atTo = elapsed >= teleportAt;
    pathT = atTo ? 1 : 0;
    if (phase === "fold-decel") {
      scale = 1;
      opacity = 1;
    } else if (phase === "fold-charge") {
      scale = 1 - 0.85 * phaseT;
      opacity = 1 - 0.65 * phaseT;
    } else if (phase === "fold-vanish") {
      visible = false;
      scale = 0.15;
      opacity = 0;
    } else if (phase === "fold-appear") {
      scale = 0.15 + 0.85 * phaseT;
      opacity = 0.35 + 0.65 * phaseT;
    } else {
      scale = 1;
      opacity = 1;
    }
  } else {
    const approachEnd = leg.phases.find((entry) => entry.phase === "worm-approach")?.duration ?? 0;
    // 进入“切换”阶段时就已到达出口；切换的 0.4 秒用于隐藏与白闪
    const teleportAt = approachEnd + WORM_ENTRY_SECONDS;
    atTo = elapsed >= teleportAt;
    pathT = atTo ? 1 : 0;
    if (phase === "worm-approach") {
      // 原地等待放行：路径完全不推进，速度归零（HUD 用显示下限兜住，不显示 0）
      pathT = 0;
      speed = 0;
      scale = 1;
      opacity = 1;
    } else if (phase === "worm-entry") {
      pathT = 0;
      scale = 1 - 0.9 * phaseT;
      opacity = 1 - 0.85 * phaseT;
    } else if (phase === "worm-switch") {
      visible = false;
      scale = 0.1;
      opacity = 0;
    } else if (phase === "worm-exit") {
      scale = 0.1 + 0.9 * phaseT;
      opacity = 0.15 + 0.85 * phaseT;
    } else {
      scale = 1;
      opacity = 1;
    }
  }

  // 剩余距离按“已飞过的航段 + 当前航段位置”计算，位置单调，不会回退
  let before = 0;
  let traveled = 0;
  for (const entry of flight.legs) {
    if (entry.index < leg.index) {
      before += entry.distanceLy;
    } else if (entry.index === leg.index) {
      if (entry.type === "cruise") traveled = entry.distanceLy * pathT;
      else if (entry.type === "wormhole") traveled = entry.distanceLy * pathT;
      else if (entry.type === "fold") traveled = atTo ? entry.distanceLy : 0;
    }
  }
  const remaining = Math.max(0, flight.travelDistanceLy - before - traveled);

  return {
    legIndex: leg.index,
    type: leg.type,
    phase,
    legT,
    pathT,
    speedLyPerSec: speed,
    remainingLy: arrived ? 0 : remaining,
    overall: arrived ? 1 : overall,
    visible,
    scale: clamp(scale, 0, 1),
    opacity: clamp(opacity, 0, 1),
    atTo,
    phaseT,
    from: leg.from,
    to: leg.to,
    ...(leg.wormholeKind !== undefined ? { wormholeKind: leg.wormholeKind } : {}),
    ...(leg.wormholeId !== undefined ? { wormholeId: leg.wormholeId } : {}),
    arrived,
  };
}
