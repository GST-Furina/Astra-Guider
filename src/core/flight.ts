/* 飞行动画模型：把一条方案的航段展开成带时间的阶段序列。
   纯函数，不碰 DOM、不读时钟；同一个 seed 得到同一条时间线。

   这里只描述「什么时候、在哪、多快、看不看得见」，绘制由 UI 负责。
   速度的单位是光年/秒；显示成光速倍数时用 SIM_YEARS_PER_SECOND 换算。 */

import type { Segment, SegmentType } from "./router.ts";

/** 演示换算：1 现实秒 = 0.1 模拟年，所以 0.1 ly/s 记为 1c。
    这不是物理常量，只是让 HUD 上的光速倍数落在好看的区间。 */
export const SIM_YEARS_PER_SECOND = 0.1;

/** 1× 下全部方案的总时长范围（秒）。 */
export const MIN_FLIGHT_SECONDS = 15;
export const MAX_FLIGHT_SECONDS = 60;

/** 单次 advance 最多推进的时间；极大 dt 会被截断，避免一帧跳过整段。 */
export const MAX_STEP_SECONDS = 0.1;

/** 阶段边界容差（秒）。距离边界小于 EPS 时视为已经进入下一阶段，
    避免浮点回舍让 advance 永远停在同一个 t。 */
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

/** 虫洞：接近 → 入口缩入 → 切换 → 出口浮现 → 稳定。 */
const WORM_APPROACH_RAW = 1.2;
/** 虫洞接近阶段最多走完的弦线比例；入口处仍在起点附近，跳跃在切换瞬间发生。 */
const WORM_APPROACH_PATH = 0.12;
const WORM_ENTRY_SECONDS = 1.0;
const WORM_SWITCH_SECONDS = 0.4;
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

/** 本航段里 elapse 时刻所在的阶段；离边界小于 EPS 时算下一阶段。 */
function phaseAt(leg: FlightLeg, elapsed: number): FlightPhaseSpan | null {
  for (const span of leg.phases) {
    if (elapsed + PHASE_EPS < span.start + span.duration) return span;
  }
  return leg.phases[leg.phases.length - 1] ?? null;
}

/** 本航段里 elapse 时刻所在阶段的终点；没有阶段时返回航段终点。 */
function phaseEnd(leg: FlightLeg, elapsed: number): number {
  const span = phaseAt(leg, elapsed);
  return span ? span.start + span.duration : leg.duration;
}

/** 按 seed 建一条飞行时间线。segments 至少有一段，否则时长为 0。 */
export function buildFlight(segments: readonly Segment[], seed: number): Flight {
  const safeSeed = Number.isFinite(seed) ? Math.floor(seed) : 0;
  const rng = mulberry32(safeSeed);

  const raw: { cruise: number; flex: number; fixed: number; type: SegmentType; distanceLy: number }[] = [];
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
      raw.push({ cruise: 0, flex: WORM_APPROACH_RAW + WORM_SETTLE_RAW, fixed: WORM_ENTRY_SECONDS + WORM_SWITCH_SECONDS + WORM_EXIT_SECONDS, type: segment.type, distanceLy: visualDistance });
    }
  }

  const rawTotal = raw.reduce((sum, entry) => sum + entry.flex + entry.fixed, 0);
  const fixedTotal = raw.reduce((sum, entry) => sum + entry.fixed, 0);
  const flexTotal = raw.reduce((sum, entry) => sum + entry.flex, 0);
  const target = clamp(rawTotal, MIN_FLIGHT_SECONDS, MAX_FLIGHT_SECONDS);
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
      push("worm-approach", flex * 0.75);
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

export function initialState(flight: Flight): FlightState {
  return { t: 0, arrived: false, flight };
}

/** 跳过全部过程，直接到终点。 */
export function skipToEnd(state: FlightState): FlightState {
  return { t: Math.max(state.t, state.flight.duration), arrived: true, flight: state.flight };
}

/** 推进一帧。dt 会被截断到 MAX_STEP_SECONDS；单次最多跨过一个阶段边界。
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

  // 找到当前阶段，单次推进不越过下一个阶段边界，避免大 dt 跳过转场。
  // phaseAt 带 EPS：已经在边界上（或离边界不足 EPS）时直接取下一阶段。
  const leg = legAt(state.flight, state.t);
  if (leg) {
    const elapsed = state.t - leg.start;
    const boundary = leg.start + phaseEnd(leg, elapsed);
    next = Math.min(next, boundary);
  }
  next = Math.min(next, duration);

  let t = Math.max(next, state.t);
  if (t <= state.t) {
    // 浮点回舍把 next 压回原值时，至少前进一个 EPS；若已到终点则直接到达。
    t = Math.min(duration, state.t + PHASE_EPS);
    if (t <= state.t) return { ...state, t: duration, arrived: true };
  }
  return { t, arrived: t >= duration, flight: state.flight };
}

function legAt(flight: Flight, t: number): FlightLeg | null {
  for (const leg of flight.legs) {
    if (t + PHASE_EPS < leg.start + leg.duration) return leg;
  }
  return flight.legs[flight.legs.length - 1] ?? null;
}

/** 由 state 生成可绘制的一帧。t 会被夹到 [0, duration]。 */
export function frameOf(state: FlightState): FlightFrame {
  const flight = state.flight;
  const t = clamp(num(state.t, 0), 0, flight.duration);
  const overall = flight.duration > 0 ? t / flight.duration : 1;
  const arrived = state.arrived || t >= flight.duration;

  let leg = flight.legs[flight.legs.length - 1] ?? null;
  for (const entry of flight.legs) {
    if (t + PHASE_EPS < entry.start + entry.duration) {
      leg = entry;
      break;
    }
  }

  if (!leg) {
    return {
      legIndex: 0, type: "cruise", phase: "cruise", legT: 1, pathT: 1, speedLyPerSec: 0,
      remainingLy: 0, overall: 1, visible: false, scale: 0, opacity: 0,
      atTo: true, phaseT: 1, from: "", to: "", arrived: true,
    };
  }

  const elapsed = clamp(t - leg.start, 0, leg.duration);
  const legT = leg.duration > 0 ? elapsed / leg.duration : 1;
  const span = phaseAt(leg, elapsed);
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
      // 缓慢贴近入口：位置平滑减速，入口处速度归零，切换瞬间才跳到出口
      pathT = WORM_APPROACH_PATH * (1 - (1 - phaseT) * (1 - phaseT));
      if (approachEnd > 0) {
        speed = (leg.distanceLy * 2 * WORM_APPROACH_PATH * (1 - phaseT)) / approachEnd;
      }
      scale = 1 - 0.1 * phaseT;
      opacity = 1;
    } else if (phase === "worm-entry") {
      pathT = WORM_APPROACH_PATH;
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
    arrived,
  };
}
