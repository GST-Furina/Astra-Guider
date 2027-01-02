import { trafficMap } from "./traffic-map.ts";
import { crossingCamera, crossingPose, ease } from "../core/flight-scene.ts";
import {atAnchor,interpolateView,restoreDuration,releaseDistance,response,approachScale,arrowRange,cueForTurn,shortTurn} from "../core/flight-camera.ts";
import { createPassage, starLight } from "./flight-scene.ts";
import { inPilotView, markerGeometry, markerLength, pilotKey, plumeColor } from "./pilot-view.ts";
import { conditions } from "../core/traffic.ts";
import { aimCamera, mapFold, mapTransit } from "../core/route-guidance.ts";
import { lightPass, attitude, flightVisuals } from "./express.ts";
import { guidance, saveGuidance } from "./route-navigation.ts";
import { orbitalView } from "./orbital-view.ts";
import {arrivalBridge,systemDetail,type Handoff} from "./system-detail.ts";
import { radiusKm } from "../data/solar.ts";
import { buildHeadingLegs, facingLeg, headingOf, type HeadingLeg } from "../core/heading.ts";
import { schematicPoints } from "../core/atlas.ts";
import { loadNavigation, rememberView } from "../core/navigation.ts";
/* 全屏星图：首页与路线页共用同一个实例。
   世界坐标（光年）由 core/camera 换算成屏幕坐标，缩放/拖动只改相机，不动几何。
   远景星点随缩放微调，系内视图单独绘制光球。文字与舰体按屏幕像素绘制。
   航行时共享航程时钟，暂停操作只在相机缓动期间重画。 */

import {
  fitPoints,
  panBy,
  turnCamera,
  screenToWorld,
  slideCamera as slideCameraAt,
  worldToScreen,
  zoomAt,
  zoomLimits,
  type Camera,
  type ViewSize,
  type ZoomLimits,
} from "../core/camera.ts";
import {
  FX_IDLE,
  beginFxRun,
  endFxRun,
  pulseFor,
  resumeFxRun,
  type FxRunState,
} from "../core/flight-fx.ts";
import { distanceLy, projectTopDown, type Star, type Vec2 } from "../core/coords.ts";
import { addPin, loadPins, nearestStar, savePins, type Pin } from "../core/pins.ts";
import { buildTrack, sampleTrack, type Track, type TrackSample } from "../core/track.ts";
import { entryPoint, layoutSystem, type SystemLayout } from "../core/system.ts";
import { WORM_SWITCH_SECONDS, type FlightFrame } from "../core/flight.ts";
import type { ShieldKind, TailColor } from "../core/shipfx.ts";
import { formatDistance } from "../core/units.ts";
import { spriteOf, type Ship, type ShipSprite, type ShipState } from "../data/ships.ts";
import { targetLabel, targetsFor, type SystemTarget } from "../data/systems.ts";
import { isEnglish, onLangChange } from "./lang.ts";
import { createWormholeSvg } from "./wormhole-icon.ts";
import { getUnit } from "./settings.ts";
import type { WormholeKind } from "../core/router.ts";

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/** 全图适配时的留白，给边缘恒星的名字用 */
const PADDING = 88;
/** 点选星点的命中半径（屏幕像素） */
const HIT_RADIUS = 13;
/** 移动超过这个距离算拖动，不触发点击 */
const DRAG_THRESHOLD = 4;
/** 星舰舰身的默认像素长度；设置页可改 36/48/64。 */
let shipLength = 48;
/** 标签避让的外扩距离 */
const LABEL_GAP = 2;

/** 虫洞口的实际尺度（光年）：图标外那圈虚线范围环按它换算像素 */
export const WORMHOLE_RANGE_LY = 0.3;
/** 范围环小于这个像素数就不画，免得一屏全是碎点 */
const WORMHOLE_RING_MIN_PX = 10;
/** 穿越时镜头滑动的时长：按屏幕上入口→出口的距离换算，夹在 0.9–1.2 秒 */
const SLIDE_MIN_SECONDS = 0.9;
const SLIDE_PX_PER_SECOND = 700;
/** 口上局部闪光的半径与时长（秒） */
const WORM_FLASH_PX = 60;
const WORM_FLASH_SECONDS = 0.4;
const WORM_FLASH_PEAK = 0.6;

export function routeCamera(segments: readonly SceneSegment[], unknownExitId: string | null,
  worldPoints: ReadonlyMap<string, Vec2>, view: ViewSize, padding: number): Camera {
  const points: Vec2[] = [];
  for (const segment of segments) {
    const a = worldPoints.get(segment.from);
    const b = worldPoints.get(segment.to);
    if (a) points.push(a);
    if (b) points.push(b);
  }
  const entrance = unknownExitId && worldPoints.get(unknownExitId);
  if (entrance) points.push(entrance);
  else if (points.length < 2) {
    points.push(...worldPoints.values());
  }
  return fitPoints(points, view, padding);
}

export interface SceneSegment {
  from: string;
  to: string;
  type: string;
  distanceLy?:number;
}

/** 一条方案在航线层里的节点，复用时不重建。 */
interface RoutePlanNodes {
  group: SVGGElement;
  arrows: SVGPathElement;
  paths: SVGPathElement[];
  hits: SVGPathElement[];
}

/** 航线层的节点缓存；key 不变就只更新几何。 */
interface RouteNodes {
  key: string;
  direct: SVGPathElement | null;
  label: SVGTextElement | null;
  plans: (RoutePlanNodes | undefined)[];
}

/** 标记层的节点缓存。 */
interface PinNodes {
  key: string;
  nodes: { halo: SVGCircleElement; dot: SVGCircleElement }[];
}

/** 一条虫洞的一端的图标：非游隙两端各一个，游隙只有入口。 */
export interface WormholeMarker {
  id: string;
  kind: WormholeKind;
  /** 图标所在的端点恒星 id */
  starId: string;
  /** 本端是虫洞的哪一端（游隙只有 from=入口） */
  side: "from" | "to";
  /** 对端恒星 id；游隙没有 */
  peerId?: string;
  /** 限制级且当前用户没有权限：右下角挂锁 */
  locked?: boolean;
  /** 自选序列里的序号（1 起），未选中时省略 */
  order?: number;
}

interface WormNode {
  g: SVGGElement;
  marker: WormholeMarker;
  offset: Vec2;
}

export interface StarMapHooks {
  getFrom(): string;
  getTo(): string;
  setFrom(id: string): void;
  setTo(id: string): void;
  /** 点了地图上的虫洞图标（仅路线页）：side 是用户点的那一端 */
  onWormholeClick?(wormholeId: string, side: "from" | "to"): void;
  /** 点了地图上的航线：切换方案 */
  selectPlan(index: number): void;
  planTitle?(index:number):string;
  /** 用户拖动/缩放地图后自动关闭跟随时通知 HUD */
  onFollowChange?(following: boolean): void;
  /** 镜头真的变了才回调一次（世界坐标中心 + 缩放），远景视差靠它，不要每帧都调 */
  onCameraMove?(cx: number, cy: number, scale: number): void;
}

export interface StarMapHandle {
  nextTurn(leg:number):ReturnType<typeof cueForTurn>|undefined;
  handoff():Handoff|null;
  focusObject(starId: string | null): void;
  /** 更新全部方案（selected 高亮）、三维直线距离与需要常显标签的星，随后重画 */
  setPlans(plans: SceneSegment[][], selected: number, directDistanceLy: number, labels: Iterable<string>): void;
  /** 按进度摆放星舰，返回轨迹采样（没有航线时为 null）；保留给非飞行动画的旧路径 */
  place(progress: number): TrackSample | null;
  /** 按飞行帧摆船、画转场并处理镜头跟随 */
  placeFlight(frame: FlightFrame, dtSec?: number, lookAhead?: FlightFrame): void;
  currentZoom():number;
  watchTransfer():void;
  finishWatching():void;
  /** 清掉飞行帧与转场特效，回到按 progress 的静态摆船 */
  clearFlight(): void;
  /** 只清转场/提示状态，不丢当前飞行帧；出发重建时间线时用 */
  resetFlightFx(): void;
  /** 起飞时调用：换一轮特效（resetFlightFx 关轮，这里开新一轮） */
  startFlightFx(): void;
  /** 暂停后继续时调用：把同一轮特效重新打开 */
  resumeFlightFx(): void;
  /** 把整条选中方案放进视口（出发时用） */
  fitRoute(padding?: number): void;
  /** 开关“跟随星舰”；打开时立即把镜头移到星舰 */
  setFollow(on: boolean): void;
  follows(): boolean;
  /** 换星舰贴图或待机/启动态 */
  setShip(ship: Ship, state: ShipState): void;
  /** 设置舰身像素长度；立即重算贴图几何 */
  setShipSize(px: number): void;
  /** 尾焰强度 0–1 与护盾预留状态（shield 本步只接收不绘制） */
  setShipFx(fx: { tail: number; tailColor: TailColor; shield: ShieldKind }): void;
  /** 星图上所有虫洞图标（始终显示）与当前方案用到的虫洞 id（高亮） */
  setWormholes(markers: readonly WormholeMarker[], activeIds: readonly string[]): void;
  /** 目的地未知的游隙（游隙入口旁画 “?”）；null 表示没有 */
  setUnknownExit(starId: string | null): void;
  /** 语言、单位变化后重刷文案（卡片打开时也一起更新） */
  refresh(): void;
}

interface StarNode {
  star: Star;
  /** 当前投影坐标。只有俯视投影以光年计。 */
  world: Vec2;
  /** 当前屏幕坐标 */
  screen: Vec2;
  circle: SVGCircleElement;
  glow: SVGCircleElement;
  weight: number;
  label: SVGTextElement;
  labelWidth: number;
  labelLeft?: boolean;
}

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

type Selection = { kind: "star"; id: string } | { kind: "pin"; id: string } | null;

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] {
  return document.createElementNS(SVG_NS, tag);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function overlap(a: Box, b: Box): boolean {
  return a.x1 < b.x2 + LABEL_GAP && a.x2 + LABEL_GAP > b.x1
    && a.y1 < b.y2 + LABEL_GAP && a.y2 + LABEL_GAP > b.y1;
}

/** 贴图在屏幕上的尺寸与偏移：让 sprite.anchor 那个像素正好落在原点。 */
function geometryOf(sprite: ShipSprite, length:number) {
  const scale = length / Math.max(sprite.hullLen, 1);
  const width = sprite.w * scale;
  const height = sprite.h * scale;
  return {
    width,
    height,
    x: -sprite.anchor[0] * width,
    y: -sprite.anchor[1] * height,
  };
}

function applySprite(art: SVGImageElement, source: ShipSprite): void {
  const {sprite,length}=markerGeometry(source);
  const geometry = geometryOf(sprite,length||shipLength);
  art.setAttribute("href", sprite.url);
  art.setAttributeNS(XLINK_NS, "xlink:href", sprite.url);
  art.setAttribute("x", geometry.x.toFixed(2));
  art.setAttribute("y", geometry.y.toFixed(2));
  art.setAttribute("width", geometry.width.toFixed(2));
  art.setAttribute("height", geometry.height.toFixed(2));
}

function raText(deg: number): string {
  const total = (deg / 15) * 3600;
  const hours = Math.floor(total / 3600) % 24;
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m ${seconds.toFixed(1)}s`;
}

function decText(deg: number): string {
  const sign = deg < 0 ? "−" : "+";
  const abs = Math.abs(deg);
  const whole = Math.floor(abs);
  const minutes = Math.floor((abs - whole) * 60);
  return `${sign}${whole}° ${String(minutes).padStart(2, "0")}′`;
}

export function initStarMap(
  svg: SVGSVGElement,
  stars: Star[],
  nameOf: (star: Star) => string,
  hooks: StarMapHooks,
  ship: Ship,
): StarMapHandle {
  const stage = svg.parentElement ?? svg;
  const main = svg.closest("main");

  const projection = document.querySelector<HTMLButtonElement>("#projection")!;
  const projectionName = document.querySelector<HTMLElement>("#projection-name")!;
  const magnification = document.querySelector<HTMLElement>("#magnification")!;
  const dust = document.querySelector<HTMLElement>("#dust")!;
  const diagram = schematicPoints(stars);
  const actual = new Map<string, Vec2>(
    stars.map((star) => [star.id, projectTopDown(star)]),
  );

  let view: ViewSize = { w: 1, h: 1 };
  let fitCamera: Camera = { cx: 0, cy: 0, scale: 1 };
  let limits: ZoomLimits = { min: 1, max: 1 };
  let camera: Camera = { cx: 0, cy: 0, scale: 1 };
  let fitted = false;

  let plans: SceneSegment[][] = [];
  let planShape = "", markerShape = "";
  let selectedPlan = 0;
  let directDistanceLy = 0;
  let sceneLabels = new Set<string>();
  let track: Track | null = null;
  let progress = 0;
  let currentShip = ship;
  let shipState: ShipState = "idle";
  let artKey = "";
  let selection: Selection = null;
  let page = "home";
  let inspectTimer = 0;
  document.addEventListener("pointerdown", () => clearTimeout(inspectTimer), true);
  document.addEventListener("keydown", () => clearTimeout(inspectTimer), true);
  let schematic = true;
  let worldPoints = diagram;
  let pins = loadPins(schematic);
  function overviewCamera(): Camera {
    if (!schematic) return fitPoints([...actual.values()], view, PADDING);
    return { cx: 0, cy: -.72, scale: Math.max(1, Math.min(view.w / 32, (view.h - 142) / 14.5, view.h / 18)) };
  }
  let blockContext = false;
  let pending: { id: number; x: number; y: number; dragged: boolean; rotate: boolean } | null = null;
  let suppressPointer = false;

  svg.replaceChildren();
  const passage=createPassage(svg);

  const pinLayer = svgEl("g");
  const routeLayer = svgEl("g");
  const starLayer = svgEl("g");
  const effectLayer = svgEl("g");
  const shipGroup = svgEl("g");
  // 折跃消失只拉长舰体，蓄能/绽开的小环挂在舰体之外，不跟着变形
  const shipBody = svgEl("g");
  const shipCharge = svgEl("circle");
  const shipBurst = svgEl("circle");
  const shipAura = svgEl("ellipse");
  const shipShield = svgEl("ellipse");
  const shipTail = svgEl("path");
  const shipArt = svgEl("image");

  shipGroup.setAttribute("id", "ship");
  shipAura.setAttribute("class", "ship-aura");
  shipAura.setAttribute("fill", "url(#ship-aura-grad)");
  shipShield.setAttribute("class", "ship-shield");
  shipShield.setAttribute("cx", "0");
  shipShield.setAttribute("cy", "0");
  shipTail.setAttribute("class", "ship-tail");
  shipTail.setAttribute("fill", "url(#ship-tail-grad)");
  shipArt.setAttribute("id", "ship-art");
  // 光晕 → 护盾 → 尾焰 → 贴图：护盾在舰体下层，不遮住舰身
  shipBody.append(shipAura, shipShield, shipTail, shipArt);
  shipCharge.setAttribute("class", "ship-charge");
  shipBurst.setAttribute("class", "ship-burst");
  shipGroup.append(shipCharge, shipBurst, shipBody);
  const defs = svgEl("defs");
  // 舰体光晕改成静态径向渐变：原来用 filter: blur(3px)，光晕跟着舰身每帧移动，
  // 浏览器每帧都要重算一次滤镜区域并重新栅格化，属于飞行中最典型的逐帧大开销。
  const auraGradient = svgEl("radialGradient");
  auraGradient.setAttribute("id", "ship-aura-grad");
  const auraCore = svgEl("stop");
  auraCore.setAttribute("offset", "58%");
  const auraEdge = svgEl("stop");
  auraEdge.setAttribute("offset", "100%");
  auraGradient.append(auraCore, auraEdge);

  const tailGradient = svgEl("radialGradient");
  tailGradient.setAttribute("id", "ship-tail-grad");
  tailGradient.setAttribute("cx", "50%");
  tailGradient.setAttribute("cy", "0%");
  tailGradient.setAttribute("r", "75%");
  const tailHot = svgEl("stop");
  tailHot.setAttribute("offset", "0%");
  tailHot.setAttribute("stop-color", "#eaf7ff");
  tailHot.setAttribute("stop-opacity", "0.95");
  const tailCool = svgEl("stop");
  tailCool.setAttribute("offset", "100%");
  tailCool.setAttribute("stop-color", "#8ecbff");
  tailCool.setAttribute("stop-opacity", "0");
  tailGradient.append(tailHot, tailCool);

  // 折跃与虫洞各一套尾焰配色；换色只改 fill，不重建节点
  const tailPalette: [string, string, string][] = [
    ["fold", "#defdff", "#36cdef"],
    ["worm", "#f2e0ff", "#9334e6"],
  ];
  const extraTail: SVGRadialGradientElement[] = [];
  for (const [key, hot, cool] of tailPalette) {
    const gradient = svgEl("radialGradient");
    gradient.setAttribute("id", `ship-tail-${key}`);
    gradient.setAttribute("cx", "50%");
    gradient.setAttribute("cy", "0%");
    gradient.setAttribute("r", "75%");
    const hotStop = svgEl("stop");
    hotStop.setAttribute("offset", "0%");
    hotStop.setAttribute("stop-color", hot);
    hotStop.setAttribute("stop-opacity", "0.95");
    const coolStop = svgEl("stop");
    coolStop.setAttribute("offset", "100%");
    coolStop.setAttribute("stop-color", cool);
    coolStop.setAttribute("stop-opacity", "0");
    gradient.append(hotStop, coolStop);
    extraTail.push(gradient);
  }

  // 护盾：边缘柔和的淡色圆，不透明度峰值交给 CSS
  const shieldPalette: [string, string][] = [
    ["fold", "#66edff"],
    ["worm", "#c58af9"],
  ];
  const shieldGradients: SVGRadialGradientElement[] = [];
  for (const [key, color] of shieldPalette) {
    const gradient = svgEl("radialGradient");
    gradient.setAttribute("id", `ship-shield-${key}`);
    const core = svgEl("stop");
    core.setAttribute("offset", "60%");
    core.setAttribute("stop-color", color);
    core.setAttribute("stop-opacity", "0.45");
    const edge = svgEl("stop");
    edge.setAttribute("offset", "100%");
    edge.setAttribute("stop-color", color);
    edge.setAttribute("stop-opacity", "0");
    gradient.append(core, edge);
    shieldGradients.push(gradient);
  }

  // 虫洞口局部闪光：白心、外缘透明的径向渐变，靠半径与不透明度做一次扩散
  const flashGradient = svgEl("radialGradient");
  flashGradient.setAttribute("id", "worm-flash-grad");
  const flashCore = svgEl("stop");
  flashCore.setAttribute("offset", "0%");
  flashCore.setAttribute("stop-color", "#fff");
  flashCore.setAttribute("stop-opacity", "1");
  const flashMid = svgEl("stop");
  flashMid.setAttribute("offset", "45%");
  flashMid.setAttribute("stop-color", "#e6d5ff");
  flashMid.setAttribute("stop-opacity", "0.55");
  const flashEdge = svgEl("stop");
  flashEdge.setAttribute("offset", "100%");
  flashEdge.setAttribute("stop-color", "#c58af9");
  flashEdge.setAttribute("stop-opacity", "0");
  flashGradient.append(flashCore, flashMid, flashEdge);

  defs.append(auraGradient, tailGradient, flashGradient, ...extraTail, ...shieldGradients);
  // 虫洞图标层落在星点之下：螺旋环正好绕着恒星，不会盖住星点和标签
  const wormLayer = svgEl("g");
  // 折跃航段线：只在折跃段出现，自己一层，免得被转场特效的清理带走
  const foldLayer = svgEl("g");
  const foldLine = svgEl("path");
  foldLine.setAttribute("class", "fx-fold-line");
  foldLine.style.display = "none";
  foldLayer.append(foldLine);
  // 穿越阶段的航线高亮与拉丝：跟着镜头走，所以每帧重写坐标，不重建节点
  const slideLayer = svgEl("g");
  const slideLine = svgEl("path");
  slideLine.setAttribute("class", "fx-worm-slide-line");
  const slideStreaks = svgEl("path");
  slideStreaks.setAttribute("class", "fx-worm-slide-streaks");
  slideLayer.append(slideLine, slideStreaks);
  const mouths=[0,1].map(side=>{
    const g=svgEl("g"),disc=svgEl("circle"),ring=svgEl("ellipse"),texture=svgEl("image");
    disc.setAttribute("r","17");
    disc.style.fill="#090817";disc.style.stroke=side?"#f6c1ff":"#aaa1ff";
    disc.style.strokeWidth="1.5";
    texture.setAttribute("href","/wormhole/natural.png");
    texture.setAttribute("x","-15");texture.setAttribute("y","-15");
    texture.setAttribute("width","30");texture.setAttribute("height","30");
    ring.setAttribute("rx","28");ring.setAttribute("ry","5");
    ring.style.fill="none";ring.style.stroke=side?"#ffb9a4":"#abbfff";ring.style.strokeWidth="1.4";
    g.append(disc,texture,ring);g.setAttribute("class","crossing-mouth");slideLayer.append(g);
    return g;
  });
  const flyThrough=svgEl("g"),tail=svgEl("path"),craft=svgEl("image");
  tail.setAttribute("fill","url(#ship-tail-worm)");
  flyThrough.append(tail,craft);
  flyThrough.setAttribute("class","worm-runner");
  slideLayer.append(flyThrough);
  slideLayer.style.display = "none";

  // 虫洞口的局部径向闪光（入口一次、出口一次），以恒星为圆心
  const flashLayer = svgEl("g");
  const wormFlash = svgEl("circle");
  wormFlash.setAttribute("class", "fx-worm-flash");
  wormFlash.setAttribute("fill", "url(#worm-flash-grad)");
  wormFlash.setAttribute("r", "0");
  wormFlash.setAttribute("opacity", "0");
  flashLayer.append(wormFlash);
  flashLayer.style.display = "none";

  // 未知出口标记（游隙入口旁的 “?”，出口揭晓前只画到入口）
  const unknownLayer = svgEl("g");
  const unknownMark = svgEl("g");
  unknownMark.setAttribute("class", "worm-unknown");
  const unknownCircle = svgEl("circle");
  unknownCircle.setAttribute("r", "10");
  const unknownText = svgEl("text");
  unknownText.setAttribute("text-anchor", "middle");
  unknownText.setAttribute("dy", "0.35em");
  unknownText.textContent = "?";
  unknownMark.append(unknownCircle, unknownText);
  unknownMark.style.display = "none";
  unknownLayer.append(unknownMark);

  starLayer.classList.add("star-field");
  routeLayer.classList.add("route-ink");
  wormLayer.classList.add("route-ink");
  const roadLayer=svgEl("g");
  const projectLane=(id:string)=>worldToScreen(camera,view,worldPoints.get(id)!);
  const drawTraffic=trafficMap(stars,nameOf,roadLayer,()=>render(),(from,to,side)=>{
    if(page!=="home")return;
    const a=projectLane(from),b=projectLane(to);
    const width=Math.max(120,view.w-side-170);
    const height=Math.max(90,view.h-(side?250:330));
    const factor=Math.min(width/Math.max(1,Math.abs(a.x-b.x)),height/Math.max(1,Math.abs(a.y-b.y)),4);
    const center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    camera=zoomAt(camera,view,center,factor,limits);
    camera=panBy(camera,(view.w-side)/2-center.x,view.h/2+(side?0:50)-center.y);
    closeOverlays();render();saveCamera();
  });
  svg.append(defs, roadLayer, pinLayer, routeLayer, wormLayer, foldLayer, starLayer, unknownLayer, flashLayer, effectLayer, slideLayer, shipGroup);
  const lightsFX=lightPass(svg,slideLayer),bank=attitude(shipBody,shipArt,shipTail);

  // 飞行动画状态：转场光环、白闪、出口提示与跟随开关
  let flightFrame: FlightFrame | null = null;
  let flightHeading = 0;
  let headingLegs: HeadingLeg[] = [];
  function refreshHeadings(): void {
    // 舰首与插值位置共用当前投影，换段时直接对齐，避免舰体侧移。
    headingLegs = buildHeadingLegs(plans[selectedPlan] ?? [], id => {
      const p = worldPoints.get(id);
      if (!p) return null;
      const q = worldToScreen({ ...camera, cx: 0, cy: 0, scale: 1 }, { w: 0, h: 0 }, p);
      return {x: q.x, y: -q.y};
    });
  }
  let following = true;
  let orbit:{angle:number;tilt:number}|null=null;
  let nudge={x:0,y:0},lastPose=0,settle=0;
  let recovery:{from:Camera;start:number;duration:number}|null=null;
  let anchor:Vec2|null=null;
  function clearGesture(){
    cancelAnimationFrame(settle);settle=0;orbit=null;recovery=null;
    nudge={x:0,y:0};anchor=null;
  }
  function animateInput(ms=640){
    cancelAnimationFrame(settle);
    const stop=performance.now()+ms;
    function apply(now:number){
      const frame=flightFrame;
      if(!following||!frame||!fxRun.open||page!=="route"||frame.arrived||document.hidden)return;
      const world=shipWorldOf(frame);
      if(world&&now-lastPose>23&&frame.phase!=="worm-switch"){
        camera=guide(frame,world,Math.min(.04,(now-lastPose)*.001));
        lastPose=now;render();
      }
      if(now<stop)settle=requestAnimationFrame(apply);
    }
    settle=requestAnimationFrame(apply);
  }
  let returnView:Camera|null = null;
  let projectedCourse:FlightFrame|undefined;
  let nextRelayout = 0;
  const futureLine = svgEl("path");
  const forecast = svgEl("path"),futurePoint=svgEl("circle");
  forecast.setAttribute("class","nav-forecast");
  futurePoint.setAttribute("class","nav-prediction");
  futurePoint.setAttribute("r","5");
  const pastLine = svgEl("path");
  futureLine.setAttribute("class","r-flow");
  pastLine.setAttribute("class","r-progress");
  let toastKey = "";
  let flightLabel: string | null = null;
  let tailLevel = 0;
  let pulseKey = "";
  /** 特效轮次：停止/清空时关轮，起飞时换轮。关着的轮次连残留帧都不渲染 */
  let fxRun: FxRunState = FX_IDLE;
  let pulseTimer: number | null = null;
  let pulsing: string[] = [];
  let bodyScale = "1.000 1.000";
  let chargeOn = false;
  let burstOn = false;
  let shieldFx: ShieldKind = null;
  let tailColor: TailColor = "normal";
  // 虫洞穿越的镜头滑动：由阶段进度驱动，暂停/跳过/停止都不会留下半截动画
  let slide: { to: Vec2; start: Camera; seconds: number; legIndex: number } | null = null;
  // 虫洞常驻图标：wormKey 变了才重建节点，平移/缩放只改 translate
  let wormMarkers: readonly WormholeMarker[] = [];
  let wormActive = new Set<string>();
  let wormKey = "";
  let unknownExitId: string | null = null;
  const wormNodes = new Map<string, WormNode[]>();
  const wormRanges = new Map<string, SVGCircleElement>();
  let toastTimer: number | null = null;

  const toast = document.createElement("div");
  toast.className = "map-toast";
  toast.hidden = true;
  stage.append(toast);

  const hues=[...new Set(stars.map(s=>starLight(s.id)[2]))];
  for (const [i, color] of hues.entries()) {
    const gradient = svgEl("radialGradient");
    gradient.id = "starlight-" + i;
    for (const [offset, opacity] of [[0, .98], [.12, .64], [.23, .27], [.52, .09], [1, 0]]) {
      const stop = svgEl("stop");
      stop.setAttribute("offset", String(offset));
      stop.setAttribute("stop-color", color);
      stop.setAttribute("stop-opacity", String(opacity));
      gradient.append(stop);
    }
    defs.append(gradient);
  }
  const nodes: StarNode[] = stars.map(star => {
    const world = worldPoints.get(star.id) ?? { x: 0, y: 0 };
    const circle = svgEl("circle");
    const label = svgEl("text");
    label.setAttribute("class", "map-label");
    const [weight,power,color]=starLight(star.id);
    circle.style.fill=color;
    circle.dataset.star = star.id;
    const glow = svgEl("circle");
    glow.setAttribute("class", "star-glow");
    glow.setAttribute("opacity",String(power));
    glow.style.fill = "url(#starlight-" + hues.indexOf(color) + ")";
    starLayer.append(glow, circle, label);
    return { star, weight, world, screen: { x: 0, y: 0 }, circle, glow, label, labelWidth: 0 };
  });

  // —— 卡片与右键菜单，挂在 stage 上，和 SVG 同级 ——
  const card = document.createElement("div");
  card.className = "map-card";
  card.hidden = true;

  const menu = document.createElement("div");
  menu.className = "map-menu";
  menu.hidden = true;

  stage.append(card, menu);

  /** 页面隐藏时尺寸为 0，此时不能把视口压成 1×1，否则回来会丢失缩放。 */
  function measure(): ViewSize | null {
    return measureViewport(svg);
  }

  function syncView(): void {
    const next = measure();
    if (!next) return;
    if (next.w === view.w && next.h === view.h) return;

    const wasFull = !camera.angle && !camera.tilt && camera.scale === fitCamera.scale && camera.cx === fitCamera.cx && camera.cy === fitCamera.cy;
    view = next;
    for (const node of nodes) node.labelWidth = 0;
    fitCamera = overviewCamera();
    limits = zoomLimits(fitCamera);

    if (!fitted || wasFull) {
      camera = { ...fitCamera };
      fitted = true;
    } else {
      camera = { ...camera, scale: clamp(camera.scale, limits.min, limits.max) };
    }

    svg.setAttribute("viewBox", `0 0 ${view.w} ${view.h}`);
    reframe();
    render();
  }

  function closeOverlays(): void {
    selection = null;
    card.hidden = true;
    menu.hidden = true;
    render();
  }

  function setPage(next: string): void {
    if (page !== next) for (const node of nodes) node.labelWidth = 0;
    page = next;
    if (main) main.dataset.page = next;
    selection = null;
    card.hidden = true;
    menu.hidden = true;

    const mapPage = next === "home" || next === "route";
    if(next!=="route"){passage.clear();lightsFX.clear()}
    for(const layer of [slideLayer,foldLayer,flashLayer,effectLayer])layer.style.visibility=next==="route"?"":"hidden";
    routeLayer.style.display = next === "route" ? "" : "none";
    shipGroup.style.display = next === "route" ? "" : "none";
    pinLayer.style.display = mapPage ? "" : "none";
    starLayer.style.display = mapPage ? "" : "none";
    const legend = document.querySelector<HTMLElement>("#map-legend");
    if (legend) legend.hidden = next !== "route";

    if (!mapPage) {
      effectLayer.replaceChildren();
      flashLayer.style.display = "none";
      toast.hidden = true;
    }
    if (mapPage) syncView();
    render();
  }

  /** 标签位置与避让：先放常显的，再放次要的，撞上就隐藏。 */
  function layoutLabels(forced: Set<string>): void {
    const boxes: Box[] = nodes.map(({ screen: { x, y } }) => ({
      x1: x - 5, x2: x + 5, y1: y - 5, y2: y + 5,
    }));
    if (page === "home" && !schematic) {
      boxes.push({ x1: 0, x2: view.w, y1: 0, y2: 65 },
        { x1: 0, x2: view.w, y1: view.h - 108, y2: view.h });
    }
    const obstacles: Box[] = [];
    if (page === "route") {
      for (const overlay of document.querySelectorAll("#route-panel, #map-legend, #fit, #flight-hud:not([hidden])")) {
        const r = overlay.getBoundingClientRect();
        if (r.width) obstacles.push({ x1: r.left, x2: r.right, y1: r.top, y2: r.bottom });
      }
    }
    const ordered = [...nodes].sort((a, b) => {
      const aForced = forced.has(a.star.id) ? 0 : 1;
      const bForced = forced.has(b.star.id) ? 0 : 1;
      return aForced - bForced;
    });

    // Apply text and visibility changes as a batch before measuring SVG labels.
    for (const node of ordered) {
      const text = nameOf(node.star);
      if (node.label.textContent !== text) {
        node.label.textContent = text;
        node.labelWidth = 0;
      }

      if (!node.labelWidth) node.label.style.display = "";
    }
    for (const node of ordered) {
      if (node.labelWidth === 0) {
        const text = nameOf(node.star);
        let width = 0;
        try {
          width = node.label.getComputedTextLength();
        } catch {
          width = 0;
        }
        node.labelWidth = width > 0 ? width : text.length * 12 + 6;
      }

    }
    for (const node of ordered) {
      node.label.style.display = "";
      const width = node.labelWidth;
      const { x, y } = node.screen;
      if (schematic && page === "home") {
        const top = Math.max(65, view.w * .05);
        const bottom = view.h - (view.h <= 660 || view.w <= 740 ? 85 : 108);
        const dockWidth = Math.min(view.w/2, 380);
        const placements = [y + (view.w < 1200 ? 27 : 34), y - 16].flatMap(baseline =>
          [x, x - 12, x + 12].map(center => ({
            x1: center - width / 2 - 3, x2: center + width / 2 + 3, y1: baseline - 16, y2: baseline + 5,
          })));
        // Near the Dock, a longer translated name may only fit beside its star.
        for (const left of [x + 13, x - 13 - width]) {
          placements.push({ x1: left, x2: left + width, y1: y - 10, y2: y + 10 });
        }
        const box = placements.find(b => b.x1 > 2 && b.x2 < view.w - 2 && b.y1 >= top && b.y2 < view.h - 3
          && (b.y2 < bottom || b.x2 < view.w / 2 - dockWidth || b.x1 > view.w / 2 + dockWidth)
          && !boxes.some(p => overlap(p, b)));
        if (!box) {
          node.label.style.display = "none";
          continue;
        }
        const baseline = box.y2 - 5;
        node.label.setAttribute("x", ((box.x1 + box.x2) / 2).toFixed(2));
        node.label.setAttribute("y", baseline.toFixed(2));
        node.label.setAttribute("text-anchor", "middle");
        boxes.push(box);
        continue;
      }
      const options = [x + 9, x - 9 - width].map(left => ({
        x1: left, x2: left + width, y1: y - 8, y2: y + 8,
      })).filter(box => box.x1 >= 6 && box.x2 <= view.w - 6
        && box.y1 >= 0 && box.y2 <= view.h && !obstacles.some(p => overlap(p, box)));
      const box = options.find(b => !boxes.some(p => overlap(p, b)))
        ?? (forced.has(node.star.id) ? options[0] : undefined);
      if (!box) {
        node.label.style.display = "none";
        continue;
      }
      node.labelLeft = box.x1 < x;
      node.label.setAttribute("x", (node.labelLeft ? box.x2 : box.x1).toFixed(2));
      node.label.setAttribute("y", (y + 4).toFixed(2));
      node.label.setAttribute("text-anchor", node.labelLeft ? "end" : "start");
      boxes.push(box);
    }
  }

  /** 快速路径：相机平移时只更新标签坐标，不在每帧做碰撞避让。 */
  function positionLabels(): void {
    for (const node of nodes) {
      if (node.label.style.display === "none") continue;
      const flip = node.labelLeft;
      const x = flip ? node.screen.x - 9 : node.screen.x + 9;
      const y = node.screen.y + 4;
      node.label.setAttribute("x", x.toFixed(2));
      node.label.setAttribute("y", y.toFixed(2));

    }
  }

  /** 虫洞段画成弧线：以两端中点为基准，沿法线方向鼓出去，便于和直线航线区分。 */
  function arcPath(p1: Vec2, p2: Vec2, index: number): string {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.max(Math.hypot(dx, dy), 1);
    const bend = Math.min(70, 12 + len * 0.08) * (index % 2 === 0 ? 1 : -1);
    const cx = (p1.x + p2.x) / 2 + (-dy / len) * bend;
    const cy = (p1.y + p2.y) / 2 + (dx / len) * bend;
    return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  /** 航线层已建好的节点；跟随飞行每帧只改几何，方案/选中/起终点变了才重建。 */
  let routeNodes: RouteNodes | null = null;
  /** 标记层已建好的节点，按 pin id 列表判定是否需要重建。 */
  let pinNodes: PinNodes | null = null;

  /** 一条方案的所有航段；wormhole 弧线，fold 虚线，cruise 实线。
      reuse 非空时复用上一帧的节点，只更新 d 与 class。 */
  function planGroup(
    plan: SceneSegment[],
    index: number,
    selected: boolean,
    reuse: RoutePlanNodes | null,
  ): RoutePlanNodes {
    const group = reuse?.group ?? svgEl("g");
    if (!reuse) routeLayer.append(group);
    group.setAttribute("class", selected ? "plan sel" : "plan dim");
    const paths: SVGPathElement[] = [];
    const hits: SVGPathElement[] = [];
    const arrows=reuse?.arrows??svgEl("path");
    const marks:string[]=[];
    const flying=!!flightFrame&&fxRun.open;
    group.classList.toggle("flying",flying);
    const stamp=Date.now();

    plan.forEach((segment, legIndex) => {
      const a = worldPoints.get(segment.from);
      const b = worldPoints.get(segment.to);
      if (!a || !b) return;

      const p1 = worldToScreen(camera, view, a);
      const p2 = worldToScreen(camera, view, b);
      // Spread only unselected, matching lanes. Never alter the selected path
      // or the world coordinates from which the ship's position is derived.
      const shares=!selected&&!flying&&segment.type==="cruise"&&plans.some((legs,i)=>
        (i===selectedPlan||i<index)&&legs.some(l=>l.from===segment.from&&l.to===segment.to));
      const d = segment.type === "wormhole"||shares
        ? arcPath(p1, p2, index + legIndex)
        : `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;

      const path = reuse?.paths[legIndex] ?? svgEl("path");
      if (!reuse?.paths[legIndex]) group.append(path);
      path.setAttribute("d", d);
      const traveled=selected && flightFrame && legIndex<flightFrame.legIndex;
      path.setAttribute("class", "r "+segment.type+(traveled?" traveled":""));
      path.classList.toggle("on-leg",!!(selected&&flying&&legIndex===flightFrame?.legIndex));
      if(selected&&!traveled&&segment.type==="cruise"&&segment.distanceLy!==undefined&&flying){
        const road=conditions({...segment,distanceLy:segment.distanceLy,type:"cruise"},stamp);
        path.dataset.risk=String(road.level);
      }else delete path.dataset.risk;
      if(selected&&!traveled){
        const dx=p2.x-p1.x,dy=p2.y-p1.y,len=Math.hypot(dx,dy)||1;
        const bend=segment.type==="wormhole"?Math.min(70,12+len*.08)*((index+legIndex)%2===0?1:-1):0;
        const onLeg=flying&&flightFrame?.legIndex===legIndex;
        const speed=onLeg?Math.min(1,(flightFrame?.speedLyPerSec??0)*(guidance.cruiseSpeed||1)*.7):0;
        const gap=clamp(68-7*Math.log2(camera.scale/fitCamera.scale)-speed*9,34,82);
        const offset=onLeg&&!reducedMotion()&&flightFrame?(flightFrame.pathT*len*.42)%gap:0;
        const range=arrowRange(p1,p2,view,Math.abs(bend)+22);
        const progress=flightFrame?.phase==="worm-switch"&&mapTransit(guidance)?ease(flightFrame.phaseT):flightFrame?.pathT??0;
        const start=Math.max(16,(range?.lo??1)*len,onLeg?progress*len+markerLength(shipLength)*.62:0);
        const finish=Math.min(len-16,(range?.hi??0)*len);
        for(let n=offset+gap*(.5+Math.ceil((start-offset)/gap-.5));n<=finish;n+=gap){
          const u=n/len;
          const x=p1.x+dx*u-dy/len*2*bend*u*(1-u),y=p1.y+dy*u+dx/len*2*bend*u*(1-u);
          if(x<0||y<0||x>view.w||y>view.h)continue;
          const a=Math.atan2(dy,dx)+Math.atan2(2*bend*(1-2*u),len);
          const size=onLeg?3.3+speed*.9:2.8;
          const c=Math.cos(a)*size,s=Math.sin(a)*size;
          marks.push("M"+(x-c+s)+" "+(y-s-c)+"L"+(x+c)+" "+(y+s)+" "+(x-c-s)+" "+(y-s+c));
        }
      }
      paths[legIndex] = path;

      // 透明加粗的命中层：点哪一段都能选中这条方案
      const hit = reuse?.hits[legIndex] ?? svgEl("path");
      if (!reuse?.hits[legIndex]) {
        hit.setAttribute("data-plan", String(index));
        hit.addEventListener("pointerdown", (event) => {
          if(event.button!==0 || event.shiftKey || fxRun.open)return;
          event.stopPropagation();
          const overlap=plans.flatMap((rows,i)=>rows.some(other=>
            other.from===segment.from && other.to===segment.to && other.type===segment.type)?[i]:[]);
          if(overlap.length>1)showChoices(overlap,event);
          else hooks.selectPlan(index);
        });
        group.append(hit);
      }
      hit.setAttribute("d", d);
      hit.setAttribute("class", "r-hit");
      hits[legIndex] = hit;
    });

    if(!reuse){arrows.setAttribute("class","lane-arrows");group.append(arrows)}
    arrows.setAttribute("d",marks.join(" "));
    return { group, paths, hits, arrows };
  }

  function showChoices(indices:number[],event:PointerEvent) {
    closeOverlays();
    const choices=indices.map(i=>{
      const b=document.createElement("button");
      b.type="button";
      b.textContent=(i===selectedPlan?"✓ ":"")+(hooks.planTitle?.(i)??String(i+1));
      b.onclick=()=>{menu.hidden=true;hooks.selectPlan(i)};
      return b;
    });
    menu.replaceChildren(...choices);
    menu.hidden=false;
    const p=localPoint(event);
    menu.style.left=clamp(p.x,6,Math.max(6,view.w-menu.offsetWidth-6))+"px";
    menu.style.top=clamp(p.y,6,Math.max(6,view.h-menu.offsetHeight-6))+"px";
  }

  /** 航线层的结构签名：方案集合、选中项、起终点或页面变了才重建节点。 */
  function routeKey(from: string, to: string): string {
    return `${page}|${from}|${to}|${selectedPlan}|${planShape}`;
  }

  function paintRoute(relayout = true): void {
    const from = hooks.getFrom();
    const to = hooks.getTo();
    const forced = new Set<string>([from, to, "sun", ...sceneLabels]);
    if (selection?.kind === "star") forced.add(selection.id);

    const points: Vec2[] = [];
    const key = routeKey(from, to);
    if (!routeNodes || routeNodes.key !== key) {
      routeLayer.replaceChildren();
      routeNodes = { key, direct: null, label: null, plans: [] };
    }
    const layer = routeNodes;

    if (page === "route") {
      // 先画三维直线，再画方案；方案盖在直线上
      const a = worldPoints.get(from);
      const b = worldPoints.get(to);
      if (a && b) {
        const p1 = worldToScreen(camera, view, a);
        const p2 = worldToScreen(camera, view, b);
        if (!layer.direct) {
          const direct = svgEl("path");
          direct.setAttribute("class", "r direct");
          routeLayer.append(direct);
          layer.direct = direct;
        }
        layer.direct.setAttribute(
          "d",
          `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
        );

        // 标签沿法线偏出去一点，别压在航线上
        const len = Math.max(Math.hypot(p2.x - p1.x, p2.y - p1.y), 1);
        const nx = -(p2.y - p1.y) / len;
        const ny = (p2.x - p1.x) / len;
        if (!layer.label) {
          const text = svgEl("text");
          text.setAttribute("class", "map-direct");
          routeLayer.append(text);
          layer.label = text;
        }
        const labelX = (p1.x + p2.x) / 2 + nx * 14;
        const edge = view.w > 780 ? 400 : Math.min(285, view.w * .45) + 78;
        const flipLabel = nx < 0 && labelX < edge + 120;
        layer.label.style.display = labelX < edge || labelX > view.w - 8 ? "none" : "";
        layer.label.setAttribute("x", (flipLabel ? labelX - nx * 28 : labelX).toFixed(2));
        layer.label.setAttribute("y", (((p1.y + p2.y) / 2) + ny * 14 - 4).toFixed(2));
        layer.label.setAttribute("text-anchor", flipLabel || (nx >= 0 && labelX < view.w - 120) ? "start" : "end");
        const caption = `${isEnglish() ? "3D direct" : "三维直线"} ${formatDistance(directDistanceLy, getUnit())}`;
        if (layer.label.textContent !== caption) layer.label.textContent = caption;
      }

      // 未选中的先画，选中的最后画，保证高亮在顶层
      const order = plans.map((_, index) => index).filter((index) => index !== selectedPlan);
      if (plans[selectedPlan]) order.push(selectedPlan);

      for (const index of order) {
        const plan = plans[index];
        if (!plan) continue;
        layer.plans[index] = planGroup(plan, index, index === selectedPlan, layer.plans[index] ?? null);
      }
    }

    const selected = plans[selectedPlan] ?? [];
    for (const segment of selected) {
      const a = worldPoints.get(segment.from);
      const b = worldPoints.get(segment.to);
      if (!a || !b) continue;

      const p1 = worldToScreen(camera, view, a);
      const p2 = worldToScreen(camera, view, b);
      if (points.length === 0) points.push(p1);
      points.push(p2);
    }

    track = points.length >= 2 ? buildTrack(points) : null;

    const stellarSize=4.5+2.8*ease(Math.log2(currentZoom())/5);
    for (const node of nodes) {
      const r=stellarSize*node.weight;
      node.circle.setAttribute("r",r.toFixed(2));
      node.glow.setAttribute("r",(r*6.8).toFixed(1));
      node.glow.setAttribute("cx", node.screen.x.toFixed(2));
      node.glow.setAttribute("cy", node.screen.y.toFixed(2));
      node.circle.setAttribute("cx", node.screen.x.toFixed(2));
      node.circle.setAttribute("cy", node.screen.y.toFixed(2));
      const starClass = [
        node.star.id === from || node.star.id === to ? "end" : "",
        selection?.kind === "star" && selection.id === node.star.id ? "sel" : "",
      ].filter(Boolean).join(" ");
      if (node.circle.getAttribute("class") !== starClass) node.circle.setAttribute("class",starClass);
    }

    if (relayout || (schematic && page === "home")) layoutLabels(forced);
    else positionLabels();
    const pose=page==="route"&&flightFrame?.visible?shipWorldOf(flightFrame):null;
    const marker=pose?worldToScreen(camera,view,pose):null;
    const pad=markerLength(shipLength)*.65+8;
    for(const node of nodes){
      const dx=marker?Math.abs(marker.x-node.screen.x):Infinity;
      const dy=marker?Math.abs(marker.y-node.screen.y):Infinity;
      const portal=(flightFrame?.type==="wormhole"&&mapTransit(guidance)||flightFrame?.type==="fold"&&mapFold(guidance))&&fxRun.open&&
        (node.star.id===flightFrame.from||node.star.id===flightFrame.to);
      const shift=portal?(node.screen.y<100?-52:57):
        dy<pad&&dx<pad+node.labelWidth?pad*(1-ease((dx-12)/Math.max(pad,node.labelWidth)))*(1-ease(dy/pad)):0;
      if(Math.abs(shift)>1)node.label.setAttribute("transform","translate(0 "+(-shift).toFixed(1)+")");
      else node.label.removeAttribute("transform");
    }
    placeShip();
    positionCard();
  }

  const WORM_KIND_LABEL: Record<WormholeKind, { zh: string; en: string }> = {
    stable: { zh: "星门", en: "Star Gate" },
    natural: { zh: "游隙", en: "Drift Rift" },
    maintenance: { zh: "检修门", en: "Maintenance Gate" },
    restricted: { zh: "限制级虫洞", en: "Restricted Wormhole" },
  };

  /** 图标悬停提示（SVG title），中英文都按虫洞类型给具体文案。 */
  function wormholeTitle(marker: WormholeMarker, self: Star, byId: Map<string, Star>): string {
    const en = isEnglish();
    const peer = marker.peerId ? byId.get(marker.peerId) : undefined;
    const label = WORM_KIND_LABEL[marker.kind];
    const selfName = nameOf(self);
    if (marker.kind === "natural") {
      return en ? `${label.en}: entry ${selfName}, exit unknown` : `${label.zh}：入口 ${selfName}，出口未知`;
    }
    const peerName = peer ? nameOf(peer) : marker.peerId ?? "";
    const fromName = marker.side === "from" ? selfName : peerName;
    const toName = marker.side === "from" ? peerName : selfName;
    const span = peer ? formatDistance(distanceLy(self, peer), getUnit()) : "";
    const endpoints = `${fromName} ↔ ${toName}`;
    if (marker.kind === "stable") {
      return en ? `${label.en}: ${endpoints}, span ${span}` : `${label.zh}：${endpoints}，跨度 ${span}`;
    }
    if (marker.kind === "maintenance") {
      return en
        ? `${label.en}: ${endpoints}, under maintenance, unavailable`
        : `${label.zh}：${endpoints}，维护中，暂不可用`;
    }
    return en
      ? `${label.en}: ${endpoints}, ${marker.locked ? "requires Grade U command qualification" : "Grade U captains and the official fleet only"}`
      : `${label.zh}：${endpoints}，${marker.locked ? "需要 U 级执舰资格" : "仅限 U 级舰长和官方舰队"}`;
  }

  /** 每个虫洞（及其端点方向）常驻一个图标；数据、语言或单位变了才重建，平时只移动。 */
  function buildWormholes(): void {
    const key = `${markerShape}|${isEnglish() ? "en" : "zh"}|${getUnit()}`;
    if (key === wormKey) return;
    wormKey = key;

    wormLayer.replaceChildren();
    wormNodes.clear();
    wormRanges.clear();
    if (wormMarkers.length === 0) return;

    const byId = new Map(stars.map((star) => [star.id, star]));
    const groups = new Map<string, WormholeMarker[]>();
    for (const marker of wormMarkers) {
      if (!byId.has(marker.starId)) continue;
      const list = groups.get(marker.starId);
      if (list) list.push(marker);
      else groups.set(marker.starId, [marker]);
    }

    const kindOrder: Record<WormholeKind, number> = { stable: 0, restricted: 1, maintenance: 2, natural: 3 };
    for (const [starId, list] of groups) {
      const self = byId.get(starId);
      if (!self) continue;
      list.sort((a, b) => {
        const ao = a.order ?? 99;
        const bo = b.order ?? 99;
        if (ao !== bo) return ao - bo;
        const ak = kindOrder[a.kind] - kindOrder[b.kind];
        if (ak !== 0) return ak;
        return `${a.id}|${a.side}`.localeCompare(`${b.id}|${b.side}`);
      });

      // 每个恒星一个范围环，画在恒星中心
      const range = svgEl("circle");
      range.setAttribute("class", "worm-range");
      range.setAttribute("r", "1");
      wormLayer.append(range);
      wormRanges.set(starId, range);

      const nodes: WormNode[] = [];
      const n = list.length;
      list.forEach((marker, index) => {
        const angle = n === 1 ? 0 : (-90 + (index * 360) / n) * (Math.PI / 180);
        const offset: Vec2 = n === 1
          ? { x: 0, y: 0 }
          : { x: Math.cos(angle) * 13, y: Math.sin(angle) * 13 };

        const title = wormholeTitle(marker, self, byId);
        const g = svgEl("g");
        g.setAttribute("class", "worm-icon");
        g.dataset.kind = marker.kind;
        g.dataset.id = marker.id;
        g.dataset.side = marker.side;
        g.setAttribute("tabindex", "0");
        g.setAttribute("role", "button");
        g.setAttribute("aria-pressed", String(marker.order !== undefined));
        g.setAttribute("aria-label", title);
        g.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          hooks.onWormholeClick?.(marker.id, marker.side);
        });
        g.append(createWormholeSvg(marker.kind, { size: 26, locked: marker.locked, title }));

        const hit = svgEl("circle");
        hit.setAttribute("class", "worm-hit");
        hit.setAttribute("r", "13");
        hit.addEventListener("click", (event) => {
          event.stopPropagation();
          hooks.onWormholeClick?.(marker.id, marker.side);
        });
        g.append(hit);

        if (marker.order !== undefined) {
          const badge = svgEl("g");
          badge.setAttribute("class", "worm-order");
          const bg = svgEl("circle");
          bg.setAttribute("cx", "9");
          bg.setAttribute("cy", "-9");
          bg.setAttribute("r", "6");
          const num = svgEl("text");
          num.setAttribute("x", "9");
          num.setAttribute("y", "-9");
          num.setAttribute("dy", "0.35em");
          num.setAttribute("text-anchor", "middle");
          num.textContent = String(marker.order);
          badge.append(bg, num);
          g.append(badge);
        }

        wormLayer.append(g);
        nodes.push({ g, marker, offset });
      });
      wormNodes.set(starId, nodes);
    }
  }

  /** 跟着相机走：位置与范围环半径每帧重算，只在半径够大时露出虚线环。图标始终显示。 */
  function paintWormholes(): void {
    const visible = (page === "home" && !schematic) || page === "route";
    wormLayer.style.display = visible ? "" : "none";
    unknownLayer.style.display = visible && page === "route" ? "" : "none";
    if (!visible) return;

    buildWormholes();
    const transit = fxRun.open && page === "route" && flightFrame?.type === "wormhole"
      && flightFrame.phase.startsWith("worm-") ? flightFrame : null;
    const mouth = transit?.phase === "worm-switch" ? null
      : (transit?.phase === "worm-exit" || transit?.phase === "worm-settle") ? transit.to : transit?.from;
    const ringPx = WORMHOLE_RANGE_LY * camera.scale;
    wormLayer.classList.toggle("diagram", schematic);
    for (const [id, list] of wormNodes) {
      const world = worldPoints.get(id);
      if (!world) continue;
      const screen = worldToScreen(camera, view, world);

      const range = wormRanges.get(id);
      if (range) {
        if (!transit && ringPx >= WORMHOLE_RING_MIN_PX) {
          range.setAttribute("transform", `translate(${screen.x.toFixed(2)} ${screen.y.toFixed(2)})`);
          range.setAttribute("r", ringPx.toFixed(1));
          range.style.display = "";
        } else {
          range.style.display = "none";
        }
      }

      const pulsingHere = pulsing.includes(id);
      for (const node of list) {
        // Isolate the current mouth even when several gates share a star.
        const hide = transit && (id !== mouth || node.marker.id !== transit.wormholeId);
        node.g.style.display = hide ? "none" : "";
        if (hide) {
          node.g.classList.remove("pulse");
          continue;
        }
        node.g.setAttribute(
          "transform",
          `translate(${(screen.x + (transit ? 0 : node.offset.x)).toFixed(2)} ${(screen.y + (transit ? 0 : node.offset.y)).toFixed(2)})`,
        );
        // 亮起动画期间不要覆盖掉 pulse 类，否则出来按帧刷新会把绽开效果冲掉
        const cls = `worm-icon${wormActive.has(node.marker.id) ? " on" : ""}${node.marker.order !== undefined ? " selected" : ""}${pulsingHere ? " pulse" : ""}`;
        if (node.g.getAttribute("class") !== cls) node.g.setAttribute("class", cls);
      }
    }

    if (unknownExitId) {
      const world = worldPoints.get(unknownExitId);
      if (world) {
        const screen = worldToScreen(camera, view, world);
        unknownMark.setAttribute("transform", `translate(${(screen.x + 12).toFixed(2)} ${(screen.y - 12).toFixed(2)})`);
        unknownMark.style.display = "";
      } else {
        unknownMark.style.display = "none";
      }
    } else {
      unknownMark.style.display = "none";
    }
  }

  /** 虫洞图标列表与当前方案用到的虫洞 id；同一次渲染里只重建一次节点。 */
  function setWormholes(markers: readonly WormholeMarker[], activeIds: readonly string[]): void {
    wormMarkers = markers;
    markerShape = markers.map(m =>
      `${m.id}:${m.kind}:${m.starId}:${m.side}:${m.peerId ?? ""}:${m.locked ? 1 : 0}:${m.order ?? ""}`
    ).join(",");
    wormActive = new Set(activeIds);
    paintWormholes();
  }

  function setUnknownExit(starId: string | null): void {
    if (unknownExitId === starId) return;
    unknownExitId = starId;
    paintWormholes();
  }

  function paintPins(): void {
    if (page !== "home" && page !== "route") {
      if (pinNodes) {
        pinLayer.replaceChildren();
        pinNodes = null;
      }
      return;
    }

    const key = pins.map((pin) => pin.id).join(",");
    if (!pinNodes || pinNodes.key !== key) {
      pinLayer.replaceChildren();
      const made: PinNodes["nodes"] = [];
      for (let i = 0; i < pins.length; i += 1) {
        const halo = svgEl("circle");
        halo.setAttribute("r", "8");
        const dot = svgEl("circle");
        dot.setAttribute("r", "3");
        dot.setAttribute("class", "pin-dot");
        pinLayer.append(halo, dot);
        made.push({ halo, dot });
      }
      pinNodes = { key, nodes: made };
    }

    const layer = pinNodes;
    pins.forEach((pin, index) => {
      const node = layer.nodes[index];
      if (!node) return;
      const screen = worldToScreen(camera, view, { x: pin.x, y: pin.y });
      const cx = screen.x.toFixed(2);
      const cy = screen.y.toFixed(2);
      node.halo.setAttribute("cx", cx);
      node.halo.setAttribute("cy", cy);
      node.halo.setAttribute(
        "class",
        selection?.kind === "pin" && selection.id === pin.id ? "pin-halo sel" : "pin-halo",
      );
      node.dot.setAttribute("cx", cx);
      node.dot.setAttribute("cy", cy);
    });
  }

  /** 光环、尾焰的几何随舰身大小重算；尾焰在舰体下层，不遮住贴图。 */
  function applyShipDecor(): void {
    const length = markerLength(shipLength);
    const aura = length * 0.62;
    shipAura.setAttribute("rx", aura.toFixed(2));
    shipAura.setAttribute("ry", (aura * 0.78).toFixed(2));
    shipAura.setAttribute("cx", "0");
    shipAura.setAttribute("cy", "0");

    const half = length * 0.13;
    shipTail.setAttribute(
      "d",
      inPilotView?`M ${-half} ${length*.31} Q 0 ${length*.5} ${half} ${length*.31} L0 ${length*1.95} Z`:
      `M ${(-half).toFixed(2)} ${(length * 0.34).toFixed(2)}`
      + ` Q 0 ${(length * 0.82).toFixed(2)} ${half.toFixed(2)} ${(length * 0.34).toFixed(2)}`
      + ` Q 0 ${(length * 1.18).toFixed(2)} ${(-half).toFixed(2)} ${(length * 0.34).toFixed(2)} Z`,
    );
    // 蓄能与绽开的小环：只比舰身略大
    shipCharge.setAttribute("r", (length * 0.72).toFixed(2));
    shipBurst.setAttribute("r", (length * 0.62).toFixed(2));

    // 护盾：半径约舰长的 0.75 倍，略微压扁，跟着舰身大小走
    const shield = length * 0.75;
    shipShield.setAttribute("rx", shield.toFixed(2));
    shipShield.setAttribute("ry", (shield * 0.94).toFixed(2));

    shipTail.style.opacity = tailLevel.toFixed(3);
    stage.style.setProperty("--ship-size", `${length}px`);
  }

  function syncArt(): void {
    const key = `${currentShip.id}:${shipState}:${pilotKey()}`;
    if (key === artKey) return;

    const sprite = spriteOf(currentShip.id, shipState);
    applySprite(shipArt, sprite);
    applySprite(craft,sprite);
    applyShipDecor();
    tailCool.setAttribute("stop-color",plumeColor());
    tail.setAttribute("d",`M-6 8 L0 ${markerLength(shipLength)*2.4} L6 8 Z`);
    artKey = key;
  }

  const reducedMotion = (): boolean =>
    document.documentElement.dataset.motion==="off" || typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function stopFollowing(): void {
    clearGesture();
    passage.clear();
    returnView=null;
    if (!following) return;
    following = false;
    hooks.onFollowChange?.(false);
  }

  /** 飞行帧对应的世界坐标：巡航在两端之间插值，转场取起点或终点。 */
  function shipWorldOf(frame: FlightFrame): Vec2 | null {
    const a = worldPoints.get(frame.from);
    const b = worldPoints.get(frame.to);
    if (!a || !b) return null;
    if (frame.atTo) return b;
    return { x: a.x + (b.x - a.x) * frame.pathT, y: a.y + (b.y - a.y) * frame.pathT };
  }

  function placeFlightShip(): void {
    if (!flightFrame || page !== "route") {
      lightsFX.clear();
      shipGroup.style.display = "none";
      return;
    }

    const world = shipWorldOf(flightFrame);
    if (!world) {
      shipGroup.style.display = "none";
      return;
    }

    // 虫洞口就在恒星上：不再做「口前 48px」的屏幕位移，否则看起来像在往后退
    const face = facingLeg(headingLegs,flightFrame.legIndex,flightFrame.atTo);
    const direction = headingLegs[face];
    flightHeading = headingOf(direction,flightHeading);
    const placed = worldToScreen(camera, view, world);
    const sweep=flightFrame.type==="wormhole"&&mapTransit(guidance);
    const rapidFold=flightFrame.type==="fold"&&mapFold(guidance);
    const quiet=reducedMotion();
    const origin=worldPoints.get(flightFrame.from),dest=worldPoints.get(flightFrame.to);
    if(origin&&dest&&fxRun.open&&!quiet){
      const a=worldToScreen(camera,view,origin),b=transitEnd(a,dest,flightFrame);
      const phase=flightFrame.phase;
      if(sweep&&(phase==="worm-entry"||phase==="worm-switch"||phase==="worm-exit")){
        lightsFX.draw(view,flightFrame,"gate",a,b,selectedPlan+flightFrame.legIndex);
        if(phase==="worm-entry"){
          const heading=crossingPose(a,b,selectedPlan+flightFrame.legIndex,0).angle*180/Math.PI+90;
          flightHeading+=shortTurn((heading-flightHeading)*Math.PI/180)*180/Math.PI*ease(flightFrame.phaseT*3);
        }
      }else if(rapidFold&&(phase==="fold-charge"||phase==="fold-vanish"||phase==="fold-appear")){
        lightsFX.draw(view,flightFrame,"fold",a,b,0);
      }else if(phase==="cruise"&&following){
        lightsFX.draw(view,flightFrame,"dust",a,b,0,Math.min(1,tailLevel*(.33+.12*guidance.rate)));
      }else lightsFX.clear();
    }else lightsFX.clear();
    bank(flightHeading,flightFrame,tailLevel,quiet);
    const fullSize=sweep&&flightFrame.phase!=="worm-switch";
    shipGroup.style.display = flightFrame.visible ? "" : "none";
    syncArt();
    applyFoldStretch(flightFrame);
    shipGroup.setAttribute("opacity", fullSize?"1":flightFrame.opacity.toFixed(2));
    shipGroup.setAttribute(
      "transform",
      `translate(${placed.x.toFixed(2)} ${placed.y.toFixed(2)}) rotate(${flightHeading.toFixed(2)}) scale(${fullSize?1:flightFrame.scale.toFixed(3)})`,
    );

    forecast.removeAttribute("d");futurePoint.style.display="none";
    if(flightFrame.type==="cruise" && fxRun.open){
      const start=worldPoints.get(flightFrame.from),end=worldPoints.get(flightFrame.to);
      const group=routeNodes?.plans[selectedPlan]?.group;
      if(start&&end&&group){
        if(pastLine.parentNode!==group)group.append(pastLine,futureLine,forecast,futurePoint);
        const a=worldToScreen(camera,view,start),b=worldToScreen(camera,view,end);
        pastLine.setAttribute("d","M "+a.x+" "+a.y+" L "+placed.x+" "+placed.y);
        futureLine.setAttribute("d","M "+placed.x+" "+placed.y+" L "+b.x+" "+b.y);
        futureLine.setAttribute("stroke-dashoffset",reducedMotion()?"0":String(-flightFrame.legT*365));
        const look=projectedCourse;
        if(look&&!unknownExitId&&look.legIndex>=flightFrame.legIndex){
          let path="M "+placed.x+" "+placed.y;
          let marker=placed;
          for(let i=flightFrame.legIndex;i<=look.legIndex;i++){
            const leg=plans[selectedPlan]?.[i];
            if(!leg||leg.type!=="cruise")break;
            const next=i===look.legIndex?shipWorldOf(look):worldPoints.get(leg.to);
            if(!next)break;
            marker=worldToScreen(camera,view,next);
            path+=" L "+marker.x+" "+marker.y;
          }
          if(Math.hypot(marker.x-placed.x,marker.y-placed.y)>markerLength(shipLength)*.7){
            forecast.setAttribute("d",path);
            futurePoint.setAttribute("cx",String(marker.x));futurePoint.setAttribute("cy",String(marker.y));
            futurePoint.style.display="";
          }
        }
      }
    } else { pastLine.remove();futureLine.remove(); }
    placeFoldLine(flightFrame);
    passage.draw(flightFrame,view,visibleBounds,fxRun.open&&following&&!reducedMotion()&&
      (flightFrame.type==="fold"?!rapidFold:!mapTransit(guidance)));
    paintSlideFx(flightFrame);
    paintWormFlash(flightFrame);
    updateEffects();
  }

  /** 让虫洞图标亮一下：进洞只亮入口，出洞时只亮出口。 */
  function pulseWormIcons(ids: readonly string[]): void {
    for (const id of pulsing) {
      for (const node of wormNodes.get(id) ?? []) node.g.classList.remove("pulse");
    }
    pulsing = [...new Set(ids)];
    for (const id of pulsing) {
      for (const node of wormNodes.get(id) ?? []) if (!node.g.style.display) node.g.classList.add("pulse");
    }
    if (pulseTimer !== null) window.clearTimeout(pulseTimer);
    pulseTimer = window.setTimeout(() => {
      for (const id of pulsing) {
        for (const node of wormNodes.get(id) ?? []) node.g.classList.remove("pulse");
      }
      pulsing = [];
      pulseTimer = null;
    }, 1000);
  }



  /** 折跃的舰上表现：蓄能小环脉动、消失时拉长变细、出现时小环绽开。
      星舰本体在舰体子组里，拉伸不会带到两个环上。 */
  function applyFoldStretch(frame: FlightFrame): void {
    const fold = frame.type === "fold";
    let sy = 1;
    let sx = 1;
    if (fold && frame.phase === "fold-vanish") {
      const t = clamp(frame.phaseT, 0, 1);
      sy = 1 + 1.8 * t;
      sx = 1 - 0.72 * t;
    }
    const next = `${sx.toFixed(3)} ${sy.toFixed(3)}`;
    if (next !== bodyScale) {
      bodyScale = next;
      shipBody.setAttribute("transform", `scale(${next})`);
    }

    const charge = fold && frame.phase === "fold-charge";
    if (charge !== chargeOn) {
      chargeOn = charge;
      shipCharge.setAttribute("class", charge ? "ship-charge on" : "ship-charge");
    }

    const burst = fold && frame.phase === "fold-appear";
    if (burst !== burstOn) {
      burstOn = burst;
      shipBurst.setAttribute("class", burst ? "ship-burst on" : "ship-burst");
    }
    if (burst) {
      const t = clamp(frame.phaseT, 0, 1);
      shipBurst.setAttribute("transform", `scale(${(0.6 + 1.1 * t).toFixed(3)})`);
      shipBurst.setAttribute("opacity", (0.6 * (1 - t)).toFixed(3));
    }
  }

  /** 折跃航段线：消失时 0.2 秒从起点长到终点，出现时在终点淡出。 */
  function placeFoldLine(frame: FlightFrame): void {
    if (frame.type !== "fold" || (frame.phase !== "fold-vanish" && frame.phase !== "fold-appear")) {
      if (foldLine.style.display !== "none") foldLine.style.display = "none";
      return;
    }
    const a = worldPoints.get(frame.from);
    const b = worldPoints.get(frame.to);
    if (!a || !b) return;

    const pa = worldToScreen(camera, view, a);
    const pb = worldToScreen(camera, view, b);
    const length = Math.max(1, Math.hypot(pb.x - pa.x, pb.y - pa.y));
    const t = clamp(frame.phaseT, 0, 1);
    foldLine.style.display = "";
    foldLine.setAttribute("d", `M ${pa.x.toFixed(2)} ${pa.y.toFixed(2)} L ${pb.x.toFixed(2)} ${pb.y.toFixed(2)}`);
    foldLine.setAttribute("stroke-dasharray", length.toFixed(2));
    if (frame.phase === "fold-vanish") {
      foldLine.setAttribute("stroke-dashoffset", (length * (1 - t)).toFixed(2));
      foldLine.setAttribute("opacity", "1");
    } else {
      foldLine.setAttribute("stroke-dashoffset", "0");
      foldLine.setAttribute("opacity", (1 - t).toFixed(3));
    }
  }

  /** 转场光环、白闪和出口提示；只在阶段切换时重建，不每帧堆节点。 */
  function updateEffects(): void {
    const frame = flightFrame;
    // 关着的轮次（停止后残留的一次重摆船、清空后的预览帧）一律不渲染特效
    if (!frame || page !== "route" || !fxRun.open) {
      effectLayer.replaceChildren();
      return;
    }

    // 虫洞口由常驻图标承担：进出口不再额外画紫色圆环
    // 进洞只亮入口约 1 秒，出洞时出口图标再绽开一次
    const pulse = frame.type === "wormhole" ? pulseFor(fxRun, frame) : null;
    if (pulse && pulseKey !== pulse.key) {
      pulseKey = pulse.key;
      pulseWormIcons(pulse.ids);
    }

    // 出口提示：每次虫洞出口只弹一次，2 秒后收起
    if (frame.type === "wormhole" && frame.phase === "worm-exit") {
      const key = `${frame.legIndex}:exit`;
      if (toastKey !== key) {
        toastKey = key;
        const star = stars.find((entry) => entry.id === frame.to);
        const name = star ? nameOf(star) : frame.to;
        // “牛郎星”后面不再叠一个“星”，读作“牛郎星系”
        const systemName = name.endsWith("星") ? name.slice(0, -1) : name;
        const kind = frame.wormholeKind ?? "stable";
        toast.textContent =
          kind === "natural"
            ? isEnglish()
              ? `The Drift Rift brought you to ${name}`
              : `游隙把你送到了${name}`
            : isEnglish()
              ? `Crossed to ${name} (${WORM_KIND_LABEL[kind].en})`
              : `已穿越至${systemName}星系（${WORM_KIND_LABEL[kind].zh}）`;
        toast.hidden = false;
        if (toastTimer !== null) window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => {
          toast.hidden = true;
          toastTimer = null;
        }, 2000);
      }
    }
  }

  function placeShip(): TrackSample | null {
    if (page !== "route") {
      shipGroup.style.display = "none";
      return null;
    }

    if (flightFrame) {
      placeFlightShip();
      return null;
    }

    const sample = track ? sampleTrack(track, progress) : null;
    if (!sample) {
      shipGroup.style.display = "none";
      return null;
    }

    shipGroup.style.display = "";
    syncArt();
    shipGroup.setAttribute(
      "transform",
      `translate(${sample.x.toFixed(2)} ${sample.y.toFixed(2)}) rotate(${sample.headingDeg.toFixed(2)})`,
    );
    return sample;
  }

  function nearestPin(screen: Vec2): Pin | null {
    let best: Pin | null = null;
    let bestDistance = HIT_RADIUS;

    for (const pin of pins) {
      const point = worldToScreen(camera, view, { x: pin.x, y: pin.y });
      const distance = Math.hypot(point.x - screen.x, point.y - screen.y);
      if (distance <= bestDistance) {
        best = pin;
        bestDistance = distance;
      }
    }

    return best;
  }

  function starAt(screen: Vec2): Star | null {
    let best: Star | null = null;
    let bestDistance = HIT_RADIUS;

    for (const node of nodes) {
      const distance = Math.hypot(node.screen.x - screen.x, node.screen.y - screen.y);
      if (distance <= bestDistance) {
        best = node.star;
        bestDistance = distance;
      }
    }

    return best;
  }

  function selectedStar(): Star | null {
    if (selection?.kind !== "star") return null;
    return stars.find((star) => star.id === selection?.id) ?? null;
  }

  function selectedPin(): Pin | null {
    if (selection?.kind !== "pin") return null;
    return pins.find((pin) => pin.id === selection?.id) ?? null;
  }

  function cardButton(label: string, action: () => void, danger = false): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    if (danger) button.className = "danger";
    button.addEventListener("click", action);
    return button;
  }

  function buildStarCard(star: Star): void {
    card.replaceChildren();

    const head = document.createElement("div");
    head.className = "head";

    const name = document.createElement("strong");
    name.className = "name";
    name.textContent = nameOf(star);

    const close = cardButton("×", () => closeOverlays());
    close.className = "close";
    close.setAttribute("aria-label", isEnglish() ? "Close" : "关闭");
    head.append(name, close);

    const distance = document.createElement("div");
    distance.className = "meta";
    const distanceLabel = document.createElement("span");
    distanceLabel.textContent = isEnglish() ? "From the Sun" : "距太阳";
    const distanceValue = document.createElement("span");
    distanceValue.textContent = formatDistance(star.distanceLy, getUnit());
    distance.append(distanceLabel, distanceValue);

    const coords = document.createElement("div");
    coords.className = "meta";
    const coordsLabel = document.createElement("span");
    coordsLabel.textContent = isEnglish() ? "RA / Dec" : "赤经 / 赤纬";
    const coordsValue = document.createElement("span");
    coordsValue.textContent = `${raText(star.raDeg)} · ${decText(star.decDeg)}`;
    coords.append(coordsLabel, coordsValue);

    const acts = document.createElement("div");
    acts.className = "acts";
    acts.append(
      cardButton(isEnglish() ? "Set as origin" : "设为起点", () => {
        hooks.setFrom(star.id);
        closeOverlays();
      }),
      cardButton(isEnglish() ? "Set as destination" : "设为终点", () => {
        hooks.setTo(star.id);
        closeOverlays();
      }),
    );

    card.append(head, distance, coords, acts);
    card.hidden = false;
  }

  function buildPinCard(pin: Pin): void {
    card.replaceChildren();

    const head = document.createElement("div");
    head.className = "head";

    const name = document.createElement("strong");
    name.className = "name";
    name.textContent = isEnglish() ? "Saved pin" : "收藏点";

    const close = cardButton("×", () => closeOverlays());
    close.className = "close";
    close.setAttribute("aria-label", isEnglish() ? "Close" : "关闭");
    head.append(name, close);

    const nearest = nearestStar({ x: pin.x, y: pin.y }, stars, worldPoints);

    const note = document.createElement("p");
    note.className = "note";
    note.textContent = isEnglish()
      ? "A pin has no depth coordinate. Navigating here sets the destination to the nearest star in this projection."
      : "收藏点没有深度坐标，「导航到这里」会把终点设为当前投影上最近的那颗星。";

    const target = document.createElement("div");
    target.className = "meta";
    const targetLabel = document.createElement("span");
    targetLabel.textContent = isEnglish() ? "Nearest star" : "最近的星";
    const targetValue = document.createElement("span");
    targetValue.textContent = nearest ? nameOf(nearest) : "—";
    target.append(targetLabel, targetValue);

    const acts = document.createElement("div");
    acts.className = "acts";

    if (nearest) {
      acts.append(cardButton(isEnglish() ? "Navigate here" : "导航到这里", () => {
        hooks.setTo(nearest.id);
        closeOverlays();
      }));
    }

    acts.append(cardButton(isEnglish() ? "Delete pin" : "删除标记", () => {
      pins = pins.filter((entry) => entry.id !== pin.id);
      savePins(pins, schematic);
      closeOverlays();
    }, true));

    card.append(head, note, target, acts);
    card.hidden = false;
  }

  function buildCard(): void {
    const star = selectedStar();
    if (star) {
      card.dataset.key = `star:${star.id}`;
      buildStarCard(star);
      return;
    }

    const pin = selectedPin();
    if (pin) {
      card.dataset.key = `pin:${pin.id}`;
      buildPinCard(pin);
      return;
    }

    card.hidden = true;
  }

  function positionCard(): void {
    if (card.hidden) return;

    const anchor = cardAnchor();
    if (!anchor) return;

    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const rect = stage.getBoundingClientRect();

    let left = anchor.x + 16;
    if (left + width > rect.width - 8) left = anchor.x - 16 - width;
    left = clamp(left, 8, Math.max(8, rect.width - width - 8));

    let top = anchor.y - height / 2;
    top = clamp(top, 8, Math.max(8, rect.height - height - 8));

    card.style.left = `${left.toFixed(1)}px`;
    card.style.top = `${top.toFixed(1)}px`;
  }

  function cardAnchor(): Vec2 | null {
    if (selection?.kind === "star") {
      const node = nodes.find((entry) => entry.star.id === selection?.id);
      return node ? node.screen : null;
    }

    if (selection?.kind === "pin") {
      const pin = pins.find((entry) => entry.id === selection?.id);
      return pin ? worldToScreen(camera, view, { x: pin.x, y: pin.y }) : null;
    }

    return null;
  }

  function showMenu(point: Vec2, star: Star | null, pin: Pin | null, world: Vec2): void {
    menu.replaceChildren();

    if (star) {
      const from = document.createElement("button");
      from.type = "button";
      from.textContent = isEnglish() ? "Set as origin" : "设为起点";
      from.addEventListener("click", () => {
        hooks.setFrom(star.id);
        menu.hidden = true;
      });

      const to = document.createElement("button");
      to.type = "button";
      to.textContent = isEnglish() ? "Set as destination" : "设为终点";
      to.addEventListener("click", () => {
        hooks.setTo(star.id);
        menu.hidden = true;
      });

      menu.append(from, to);
    }

    if (pin) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "danger";
      remove.textContent = isEnglish() ? "Delete pin" : "删除此标记";
      remove.addEventListener("click", () => {
        pins = pins.filter((entry) => entry.id !== pin.id);
        savePins(pins, schematic);
        menu.hidden = true;
        render();
      });
      menu.append(remove);
    }

    const add = document.createElement("button");
    add.type = "button";
    add.textContent = isEnglish() ? "Mark this spot" : "在此标记";
    add.addEventListener("click", () => {
      const created: Pin = {
        id: `pin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        x: world.x,
        y: world.y,
      };
      pins = addPin(pins, created);
      savePins(pins, schematic);
      selection = { kind: "pin", id: created.id };
      menu.hidden = true;
      buildCard();
      render();
    });
    menu.append(add);

    menu.hidden = false;

    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const rect = stage.getBoundingClientRect();
    const left = clamp(point.x, 4, Math.max(4, rect.width - width - 4));
    const top = clamp(point.y, 4, Math.max(4, rect.height - height - 4));

    menu.style.left = `${left.toFixed(1)}px`;
    menu.style.top = `${top.toFixed(1)}px`;
  }

  function localPoint(event: PointerEvent | WheelEvent | MouseEvent): Vec2 {
    const rect = svg.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  /** 上一次通知出去的镜头；只有变化时才喊 onCameraMove。 */
  let notifiedCamera = "";

  let headingAngle = 0, headingTilt = 0;
  function render(relayout = true): void {
    if (headingAngle !== (camera.angle ?? 0) || headingTilt !== (camera.tilt ?? 0)) {
      headingAngle = camera.angle ?? 0;
      headingTilt = camera.tilt ?? 0;
      refreshHeadings();
    }
    const viewBox = `0 0 ${view.w.toFixed(2)} ${view.h.toFixed(2)}`;
    if (svg.getAttribute("viewBox") !== viewBox) svg.setAttribute("viewBox", viewBox);

    const zoom = (camera.scale / fitCamera.scale).toFixed(2) + "×";
    const orientation = document.getElementById("chart-bearing");
    const readout = zoom + " · " + Math.round(headingAngle*180/Math.PI) + "° / " + Math.round(headingTilt*180/Math.PI) + "°";
    if (orientation && orientation.textContent !== readout) orientation.textContent = readout;
    if (magnification.textContent !== zoom) magnification.textContent = zoom;
    const cameraKey = `${camera.cx.toFixed(3)},${camera.cy.toFixed(3)},${camera.scale.toFixed(4)}`;
    if (hooks.onCameraMove && cameraKey !== notifiedCamera) {
      notifiedCamera = cameraKey;
      dust.style.transform = "translate(" + clamp(-camera.cx * 3, -30, 30) + "px," + clamp(camera.cy * 3, -30, 30) + "px)";
      hooks.onCameraMove(camera.cx, camera.cy, camera.scale);
    }

    for (const node of nodes) {
      node.screen = worldToScreen(camera, view, node.world);
    }

    drawTraffic(page,projectLane);
    paintPins();
    paintWormholes();
    if (selection) {
      const key = `${selection.kind}:${selection.id}`;
      if (card.hidden || card.dataset.key !== key) buildCard();
    } else {
      card.hidden = true;
    }
    paintRoute(relayout);
  }

  // —— 页面切换：只有首页与路线页显示星图 ——
  applyShipDecor();
  const initialPage = main?.dataset.page === "route" ? "route" : "home";
  setPage(initialPage);
  document.addEventListener("astra:page", (event) => {
    const detail = (event as CustomEvent<string>).detail;
    if (typeof detail === "string") setPage(detail);
  });

  // —— 尺寸：viewBox 跟随元素实际像素，窗口变化不重置相机 ——
  const observer = new ResizeObserver(() => syncView());
  observer.observe(svg);
  function reframe(){
    if(page!=="route"||!fxRun.open||!following||!flightFrame||flightFrame.arrived)return;
    const world=shipWorldOf(flightFrame);
    if(world&&!(flightFrame.phase==="worm-switch"&&!mapTransit(guidance)))camera=guide(flightFrame,world,0);
  }
  const occlusion=new ResizeObserver(()=>{
    if(page==="route"){reframe();render()}
  });
  for(const box of document.querySelectorAll("#route-panel,#flight-hud"))occlusion.observe(box);
  syncView();

  const restore = document.querySelector<HTMLButtonElement>("#restore-view")!;
  let previousView = loadNavigation().lastView;
  restore.hidden = !previousView;
  let saveTimer = 0;
  function saveCamera(): void {
    clearTimeout(saveTimer);
    saveTimer = 0;
    rememberView({ x: camera.cx, y: camera.cy, zoom: camera.scale / fitCamera.scale, angle: camera.angle, tilt: camera.tilt, schematic });
  }
  function describeProjection(): void {
    stage.classList.toggle("schematic", schematic);
    projectionName.textContent = schematic
      ? (isEnglish() ? "Nearby stars · Schematic" : "近邻恒星 · 示意投影")
      : (isEnglish() ? "Nearby stars · Top-down" : "近邻恒星 · 俯视投影");
    projection.title = isEnglish() ? "Switch projection" : "切换示意 / 俯视投影";
  }
  function switchProjection(next: boolean): void {
    if (schematic === next) return;
    if (saveTimer) saveCamera();
    schematic = next;
    for (const node of nodes) node.labelWidth = 0;
    worldPoints = schematic ? diagram : actual;
    refreshHeadings();
    for (const node of nodes) node.world = worldPoints.get(node.star.id)!;
    pins = loadPins(schematic);
    fitCamera = overviewCamera();
    limits = zoomLimits(fitCamera);
    camera = { ...fitCamera };
    describeProjection();
  }
  document.getElementById("chart-bearing")?.addEventListener("click", () => {
    camera = { ...camera, angle: 0, tilt: 0 };
    render();
    saveCamera();
  });
  describeProjection();
  onLangChange(describeProjection);
  projection.onclick = () => {
    stopFollowing();
    switchProjection(!schematic);
    closeOverlays();
    saveCamera();
  };
  window.addEventListener("pagehide", () => { if (saveTimer) saveCamera(); });
  restore.addEventListener("click", () => {
    if (!previousView) return;
    stopFollowing();
    switchProjection(previousView.schematic === true);
    camera = { cx: previousView.x, cy: previousView.y, angle: previousView.angle, tilt: previousView.tilt,
      scale: clamp(previousView.zoom * fitCamera.scale, limits.min, limits.max) };
    closeOverlays();
    saveCamera();
  });
  // Keep the interstellar camera alive beneath the system chart. Return to
  // the same pointer anchor, orientation and neighbourhood on zoom out.
  function enterSystem(event: MouseEvent) {
    if (page !== "home" || document.querySelector("dialog[open]")) return false;
    const star=starAt(localPoint(event));
    if (!star || !targetsFor(star.id).length) return false;
    clearTimeout(inspectTimer);
    closeOverlays();
    saveCamera();
    document.dispatchEvent(new CustomEvent("astra:zoom-system", {detail:{
      star:star.id, title:star.nameZh, x:event.clientX, y:event.clientY,
      angle:camera.angle??0, tilt:camera.tilt??0,
    }}));
    return true;
  }
  svg.addEventListener("dblclick", event => {
    clearTimeout(inspectTimer);
    if (enterSystem(event)) return;
    stopFollowing();
    camera = zoomAt(camera, view, localPoint(event), 1.65, limits);
    closeOverlays();
    saveCamera();
  });

  // —— 缩放：以鼠标位置为中心 ——
  svg.addEventListener("wheel", (event) => {
    event.preventDefault();
    menu.hidden = true;
    const raw = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    const factor = Math.exp(-clamp(raw, -300, 300) * 0.0016);
    if(page==="route" && following && flightFrame && fxRun.open && !flightFrame.arrived){
      if(guidance.auto)guidance.bias=clamp(guidance.bias*factor,.05,20);
      else guidance.zoom=clamp(guidance.zoom*factor,.05,160);
      saveGuidance();
      const ship=shipWorldOf(flightFrame);
      recovery=null;
      if(reducedMotion()||!ship||flightFrame.phase==="worm-switch"){
        camera=zoomAt(camera,view,ship?worldToScreen(camera,view,ship):localPoint(event),factor,limits);
        render();
      }else animateInput(880);
      return;
    }
    stopFollowing();
    const enter=page==="home" && factor>1 && camera.scale*factor>=fitCamera.scale*5.5 && starAt(localPoint(event));
    if (enter && enterSystem(event)) return;
    camera = zoomAt(camera, view, localPoint(event), factor, limits);
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveCamera, 220);
    fitted = true;
    render();
  }, { passive: false });

  // —— 拖动与点选 ——
  svg.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 && event.button !== 2) return;
    blockContext = false;

    // 某些 WebView / 合成事件下 capture 会抛 NotFoundError；捕获失败不影响拖动本身
    try {
      svg.setPointerCapture(event.pointerId);
    } catch {
      // 没有捕获时 pointermove 仍会冒泡到 SVG，只是拖出元素后会断，属于可接受的降级
    }
    const point = localPoint(event);
    pending = { id: event.pointerId, x: point.x, y: point.y, dragged: false, rotate: event.button === 2 || event.shiftKey };
    suppressPointer = false;
    svg.classList.add("dragging");
  });

  svg.addEventListener("pointermove", (event) => {
    if (!pending || pending.id !== event.pointerId) return;

    const point = localPoint(event);
    const dx = point.x - pending.x;
    const dy = point.y - pending.y;

    if (!pending.dragged && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      pending.dragged = true;
      suppressPointer = true;
      menu.hidden = true;
      recovery=null;
      if(page!=="route"||!fxRun.open||!flightFrame||flightFrame.arrived)stopFollowing();
    }

    if (!pending.dragged) return;

    const focus=following&&flightFrame?shipWorldOf(flightFrame):null;
    if(focus&&pending.rotate){
      const rotated=turnCamera(camera,dx,dy);
      orbit={angle:rotated.angle??0,tilt:rotated.tilt??0};
      camera=atAnchor(rotated,view,focus,worldToScreen(camera,view,focus));
    }else{
      if(focus){
        nudge.x+=dx;nudge.y+=dy;
        if(Math.hypot(nudge.x,nudge.y)>releaseDistance(view))stopFollowing();
      }
      camera = pending.rotate ? turnCamera(camera, dx, dy) : panBy(camera, dx, dy);
    }
    blockContext = pending.rotate;
    fitted = true;
    pending.x = point.x;
    pending.y = point.y;
    render();
  });

  const finishPointer = (event: PointerEvent): void => {
    if (!pending || pending.id !== event.pointerId) return;

    const dragged = pending.dragged;
    pending = null;
    svg.classList.remove("dragging");

    if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);

    if(dragged&&following)animateInput();
    else if(dragged)saveCamera();
    if (dragged || suppressPointer || event.button === 2) {
      suppressPointer = false;
      return;
    }

    const point = localPoint(event);
    const star = starAt(point);
    const pin = star ? null : nearestPin(point);

    if (star) {
      if (page === "home") {
        clearTimeout(inspectTimer);
        inspectTimer = window.setTimeout(() => {
          if (page === "home") document.dispatchEvent(new CustomEvent("astra:inspect", { detail: star.id }));
        }, 260);
        return;
      }
      selection = { kind: "star", id: star.id };
      menu.hidden = true;
      render();
      return;
    }

    if (pin) {
      selection = { kind: "pin", id: pin.id };
      menu.hidden = true;
      render();
      return;
    }

    closeOverlays();
  };

  svg.addEventListener("pointerup", finishPointer);
  svg.addEventListener("pointercancel", () => {
    pending = null;
    if(following)animateInput();
    suppressPointer = false;
    svg.classList.remove("dragging");
  });

  // —— 右键菜单 ——
  svg.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    if (blockContext) { blockContext = false; return; }

    const point = localPoint(event);
    const star = starAt(point);
    const pin = star ? null : nearestPin(point);
    const world = screenToWorld(camera, view, point);

    selection = null;
    card.hidden = true;
    showMenu(point, star, pin, world);
  });

  // —— Esc 关闭卡片与菜单 ——
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeOverlays();
  });

  // —— 回到全图 ——
  const fitButton = document.getElementById("fit");
  fitButton?.addEventListener("click", () => {
    stopFollowing();
    if (saveTimer) saveCamera();
    previousView = loadNavigation().lastView;
    restore.hidden = !previousView;
    camera = overviewCamera();
    fitted = true;
    render();
  });

  onLangChange(() => {
    render();
    if (!card.hidden) buildCard();
  });

  /** 虫洞穿越：镜头从当前位置滑到「出口星在视口中心」，缩放不变。
      进度只由阶段进度驱动（不看挂钟），暂停就停在同一处，跳过/停止随阶段一起消失。 */
  function beginSlide(frame: FlightFrame): void {
    const fromWorld = worldPoints.get(frame.from);
    const toWorld = worldPoints.get(frame.to);
    if (!fromWorld || !toWorld) {
      slide = null;
      return;
    }
    const a = worldToScreen(camera, view, fromWorld);
    const b = worldToScreen(camera, view, toWorld);
    const px = Math.hypot(b.x - a.x, b.y - a.y);
    slide = {
      to: toWorld,
      start: camera,
      seconds: mapTransit(guidance)?WORM_SWITCH_SECONDS:clamp(px / SLIDE_PX_PER_SECOND, SLIDE_MIN_SECONDS, WORM_SWITCH_SECONDS),
      legIndex: frame.legIndex,
    };
  }

  /** 把镜头推到当前进度。缓动与落点都在 core/camera 的 slideCamera 里：
      先慢后快再慢，progress 到 1 时镜头中心正好落在出口星上（视口正中）。 */
  function slideCamera(frame: FlightFrame): boolean {
    if (!slide || slide.legIndex !== frame.legIndex) return false;
    const progress = reducedMotion() || slide.seconds <= 0
      ? 1
      : clamp((frame.phaseT * WORM_SWITCH_SECONDS) / slide.seconds, 0, 1);
    const next = slideCameraAt(slide.start, slide.to, progress);
    if (Math.abs(next.cx - camera.cx) < 1e-9 && Math.abs(next.cy - camera.cy) < 1e-9) return false;
    camera = { ...camera, cx: next.cx, cy: next.cy };
    return true;
  }

  /** 穿越阶段：沿入口→出口这条直线高亮航线，并叠几条平行拉丝表现速度。 */
  // A blind rift ends in a local swirl until the exit is revealed. Its bearing
  // and distance are independent of the destination and hidden flight legs.
  function transitEnd(a:Vec2,dest:Vec2,frame:FlightFrame){
    if(frame.from!==frame.to||!unknownExitId||!mapTransit(guidance))return worldToScreen(camera,view,dest);
    const bounds=visibleBounds();
    return {x:(bounds.left+bounds.right)*.5,y:a.y>(bounds.top+bounds.bottom)/2?bounds.top+58:bounds.bottom-58};
  }
  function paintSlideFx(frame: FlightFrame): void {
    const on = fxRun.open && frame.type === "wormhole" && frame.phase === "worm-switch";
    const a = on ? worldPoints.get(frame.from) : null;
    const b = on ? worldPoints.get(frame.to) : null;
    if (!a || !b) {
      if (slideLayer.style.display !== "none") slideLayer.style.display = "none";
      return;
    }
    const pa = worldToScreen(camera, view, a);
    const pb = transitEnd(pa,b,frame);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    const rapid=mapTransit(guidance);
    slideLayer.classList.toggle("rapid",rapid);
    for(const [i,g] of mouths.entries()){
      const p=i?pb:pa;
      g.style.display=rapid&&reducedMotion()?"":"none";
      if(rapid&&reducedMotion()){
        const rotation=reducedMotion()?0:(frame.phaseT-.5)*32;
        g.setAttribute("transform",`translate(${p.x} ${p.y}) rotate(${i?rotation-18:-rotation+14})`);
      }
    }
    const path=arcPath(pa,pb,selectedPlan+frame.legIndex);
    slideLine.setAttribute("d",rapid?path:`M ${pa.x} ${pa.y} L ${pb.x} ${pb.y}`);
    flyThrough.style.display=rapid&&!reducedMotion()?"":"none";
    slideLine.style.display=rapid&&!reducedMotion()?"none":"";
    if(rapid&&!reducedMotion()){
      const u=ease(frame.phaseT);
      const {x,y,angle}=crossingPose(pa,pb,selectedPlan+frame.legIndex,u);
      flyThrough.setAttribute("transform","translate("+x+" "+y+") rotate("+(angle*180/Math.PI+90)+") scale("+(1+.20*Math.sin(Math.PI*u))+")");
      tail.setAttribute("opacity",String(Math.sin(Math.PI*u)*.94));
      slideStreaks.style.display="none";slideLayer.style.display="";return;
    }
    const strands: string[] = [];
    for (const offset of [-12, -6, 6, 12]) {
      const ox = nx * offset;
      const oy = ny * offset;
      const x1 = pa.x + dx * 0.16 + ox;
      const y1 = pa.y + dy * 0.16 + oy;
      const x2 = pa.x + dx * 0.84 + ox;
      const y2 = pa.y + dy * 0.84 + oy;
      strands.push(`M ${x1.toFixed(2)} ${y1.toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)}`);
    }
    slideStreaks.setAttribute("d",rapid?path:strands.join(" "));
    slideStreaks.style.strokeDashoffset=String(-frame.phaseT*245);
    slideStreaks.style.display = reducedMotion() ? "none" : "";
    slideLayer.style.display = "";
  }

  /** 虫洞口的局部径向闪光：入口一次、出口一次，各 0.4 秒、峰值 0.6。 */
  function paintWormFlash(frame: FlightFrame): void {
    const entry = frame.phase === "worm-entry";
    const exit = frame.phase === "worm-exit";
    const world = entry
      ? worldPoints.get(frame.from)
      : exit
        ? worldPoints.get(frame.to)
        : null;
    if (frame.type !== "wormhole" || !world || reducedMotion() || mapTransit(guidance)) {
      if (flashLayer.style.display !== "none") flashLayer.style.display = "none";
      return;
    }
    const point = worldToScreen(camera, view, world);
    // 入口/出口阶段都是 1.0 秒，所以 phaseT 的前 0.4 就是闪光窗口
    const u = clamp(frame.phaseT / WORM_FLASH_SECONDS, 0, 1);
    const eased = 1 - Math.pow(1 - u, 3);
    const radius = WORM_FLASH_PX * (0.25 + 0.75 * eased);
    const opacity = WORM_FLASH_PEAK * Math.pow(1 - u, 1.4);
    wormFlash.setAttribute("cx", point.x.toFixed(2));
    wormFlash.setAttribute("cy", point.y.toFixed(2));
    wormFlash.setAttribute("r", radius.toFixed(2));
    wormFlash.setAttribute("opacity", opacity.toFixed(3));
    flashLayer.style.display = "";
  }

  function visibleBounds(){
    const panel=document.getElementById("route-panel")!;
    const hud=document.getElementById("flight-hud")!;
    const bounds=panel.getBoundingClientRect();
    const left=inPilotView||panel.classList.contains("folded")?78:Math.min(view.w-124,Math.max(76,bounds.right+12));
    const right=view.w-(view.w>780||inPilotView?75:12);
    const box=hud.getBoundingClientRect();
    const bottom=box.width&&box.top>100?box.top-14:view.h-28;
    const top=view.w<=780&&!inPilotView?112:72;
    return {left,right,top,bottom:Math.max(top+80,bottom)};
  }
  function guide(frame:FlightFrame,world:Vec2,dt:number) {
    const start=worldPoints.get(frame.from)??world;
    const end=worldPoints.get(frame.to)??world;
    const finish=frame.atTo?world:end;
    const dx=finish.x-world.x,dy=finish.y-world.y;
    const segment=Math.hypot(end.x-start.x,end.y-start.y);
    const peek=projectedCourse && projectedCourse.legIndex>=frame.legIndex?shipWorldOf(projectedCourse):null;
    const upcoming=peek && projectedCourse?.type==="cruise"?{x:peek.x-world.x,y:peek.y-world.y}:{x:0,y:0};
    const reach=Math.hypot(upcoming.x,upcoming.y);
    const imminent=frame.type==="cruise"&&projectedCourse&&projectedCourse.legIndex>frame.legIndex;
    const face=plans[selectedPlan]?.[facingLeg(headingLegs,frame.legIndex,frame.atTo)];
    const bowFrom=face?worldPoints.get(face.from)??start:start;
    const bowTo=face?worldPoints.get(face.to)??end:end;
    const course=guidance.style==="heading"
      ? {x:bowTo.x-bowFrom.x,y:bowTo.y-bowFrom.y}
      : imminent&&reach>segment*.04?upcoming:{x:end.x-start.x,y:end.y-start.y};
    const arriving=frame.type==="cruise"?clamp((frame.pathT-.68)/.32,0,1):1;
    // At low speed view a sizeable portion of the current leg. At high speed
    // include several turns, without ever deriving the ship's pose from them.
    const alignment=reach&&segment?clamp(((end.x-start.x)*upcoming.x+(end.y-start.y)*upcoming.y)/(reach*segment),-1,1):1;
    const turnRoom=imminent?1+.48*(1-alignment):1;
    const windowSize=frame.type==="cruise"?Math.max(.04,segment*(.11-.087*arriving),reach*1.9)*turnRoom:Math.max(.08,segment*.09);
    const ahead=frame.type==="cruise"&&Math.hypot(dx,dy)<windowSize&&!imminent?{x:dx,y:dy}:upcoming;
    const bounds=visibleBounds();
    const soft=!reducedMotion();
    const highRate=clamp((guidance.rate-2)/8,0,1);
    const speed=clamp(reach/Math.max(.01,segment)*12,0,1);
    const input={...guidance,anchor:clamp(guidance.anchor+(soft?(speed*6-arriving*9):0),40,78)};
    const sec=soft?dt*(1-highRate*.38):dt;
    let guided=aimCamera(camera,view,bounds,limits,fitCamera.scale,world,course,ahead,
      windowSize,sec,input,arriving,!soft);
    const goal=worldToScreen(guided,view,world);
    if(!input.auto&&soft&&dt>0){
      guided.scale=camera.scale*Math.exp(Math.log(guided.scale/camera.scale)*response(dt,15));
    }
    if(orbit)Object.assign(guided,orbit);
    if(!pending?.dragged){
      const decay=soft?1-response(dt,13):0;
      nudge.x*=decay;nudge.y*=decay;
    }
    if(soft&&anchor&&dt>0){
      const delta=response(dt,7);
      goal.x=clamp(anchor.x+(goal.x-anchor.x)*delta,bounds.left+24,bounds.right-24);
      goal.y=clamp(anchor.y+(goal.y-anchor.y)*delta,bounds.top+24,bounds.bottom-24);
    }
    anchor=goal;
    guided=atAnchor(guided,view,world,{x:goal.x+nudge.x,y:goal.y+nudge.y});
    if(recovery){
      const progress=(performance.now()-recovery.start)/recovery.duration;
      guided=interpolateView(recovery.from,guided,view,world,progress);
      if(progress>=1)recovery=null;
    }
    if(guidance.auto&&frame.from!==frame.to&&((frame.type==="wormhole"&&mapTransit(guidance))||
      (frame.type==="fold"&&mapFold(guidance)))){
      const amount=frame.phase==="worm-entry"?Math.min(1,frame.phaseT*3.7):frame.phase==="fold-charge"?frame.phaseT:
        frame.phase==="worm-switch"||frame.phase==="fold-vanish"?1:
        frame.phase==="worm-exit"||frame.phase==="fold-appear"?1-frame.phaseT:0;
      const shot=crossingCamera(guided,view,bounds,limits,start,end,amount);
      if(soft&&flightVisuals.shake&&(frame.phase==="worm-exit"||frame.phase==="fold-appear")){
        const shake=.85*Math.sin(frame.phaseT*26)*amount**3;
        return panBy(shot,shake,shake*.65);
      }
      return shot;
    }
    return guided;
  }

  function placeFlight(frame: FlightFrame, dtSec = 0, lookAhead?:FlightFrame): void {
    lastPose=performance.now();
    projectedCourse=lookAhead??(flightFrame?.overall===frame.overall?projectedCourse:undefined);
    const previous = flightFrame ? `${flightFrame.legIndex}:${flightFrame.phase}` : "";
    // 只在「新的一帧换段/换阶段」时解除静默：停止后残留的一次 tick 会重放同一帧，
    // 不能让那次重放把图标重新点亮
    flightFrame = frame;
    if (page !== "route") return;

    const world = shipWorldOf(frame);
    const switchKey = `${frame.legIndex}:worm-switch`;
    const inSwitch = frame.type === "wormhole" && frame.phase === "worm-switch";
    if (inSwitch && previous !== switchKey) beginSlide(frame);
    if (!inSwitch) slide = null;

    let moved = false;
    const before=camera;
    if (following && world) {
      if (inSwitch) {
        // 穿越：镜头沿航线滑到出口，结束后 followEase 从这里接手，不会再跳一次
        if(mapTransit(guidance)&&frame.from!==frame.to&&guidance.auto){
          camera=crossingCamera(camera,view,visibleBounds(),limits,worldPoints.get(frame.from)!,world,1);
          moved=true;
        }else moved = slideCamera(frame);
      } else {
        if(dtSec>0 || frame.arrived){
          camera=guide(frame,world,dtSec);
          moved=true;
        }
      }
    }

    if(moved&&previous===frame.legIndex+":"+frame.phase&&frame.type==="wormhole"&&mapTransit(guidance)&&
      Math.hypot(before.cx-camera.cx,before.cy-camera.cy)*camera.scale<.03&&
      Math.abs(camera.scale/before.scale-1)<.00002&&before.angle===camera.angle&&before.tilt===camera.tilt){
      camera=before;moved=false;
    }
    if (moved) {
      const now=performance.now();
      const relayout=previous !== `${frame.legIndex}:${frame.phase}` || now>=nextRelayout;
      if(relayout)nextRelayout=now+240;
      render(relayout);
    }
    else {
      if (previous !== `${frame.legIndex}:${frame.phase}`) paintWormholes();
      if(fxRun.open&&!following)paintRoute(false);
      else placeFlightShip();
    }

    if (frame.type === "wormhole" && frame.phase === "worm-exit" && flightLabel !== frame.to) {
      // 出口星标签强制显示，让玩家知道到了哪
      sceneLabels.add(frame.to);
      flightLabel = frame.to;
      render();
    }
  }

  function resetFlightFx(): void {
    clearGesture();
    passage.clear();
    foldLine.style.display="none";
    effectLayer.replaceChildren();
    returnView=null;
    pastLine.remove();
    futureLine.remove();
    forecast.remove();futurePoint.remove();projectedCourse=undefined;
    toast.hidden = true;
    toastKey = "";
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = null;
    // 停止/重飞同一段时把图标绽开状态也清掉，否则下一次的首次绽开会被吞掉
    if (pulseTimer !== null) window.clearTimeout(pulseTimer);
    pulseTimer = null;
    for (const list of wormNodes.values()) {
      for (const node of list) node.g.classList.remove("pulse");
    }
    pulsing = [];
    pulseKey = "";
    // 关轮：此后任何残留帧都不再渲染特效；新一轮由 startFlightFx 打开
    fxRun = endFxRun(fxRun);
    lightsFX.clear();
    paintWormholes();
    // 镜头滑动与局部闪光都挂在阶段上，阶段没了就一起收走，不留残影
    slide = null;
    slideLayer.style.display = "none";
    flashLayer.style.display = "none";
    wormFlash.setAttribute("r", "0");
    wormFlash.setAttribute("opacity", "0");
    if (flightLabel) {
      sceneLabels.delete(flightLabel);
      flightLabel = null;
    }
  }

  /** 起飞：换一轮特效。resetFlightFx 之后必须调一次，否则本轮不渲染任何图标绽开。 */
  function startFlightFx(): void {
    fxRun = beginFxRun(fxRun);
    lightsFX.start();
  }

  /** 暂停后继续：同一轮重新打开（已经亮过的图标不重复点亮）。 */
  function resumeFlightFx(): void {
    fxRun = resumeFxRun(fxRun);
    paintWormholes();
  }

  function clearFlight(): void {
    flightFrame = null;
    resetFlightFx();
    placeShip();
  }

  function fitRoute(padding = 80): void {
    camera = routeCamera(plans[selectedPlan] ?? [], unknownExitId, worldPoints, view, padding);
    fitted = true;
    render();
  }

  function setFollow(on: boolean): void {
    const restore=!following||!!orbit;
    clearGesture();
    returnView=null;
    following = on;
    hooks.onFollowChange?.(on);
    if(!on)passage.clear();
    if (!on || !flightFrame) return;
    const world = shipWorldOf(flightFrame);
    if (world) {
      if(restore&&!reducedMotion()&&fxRun.open&&flightFrame.phase==="cruise"){
        recovery={from:{...camera},start:performance.now(),duration:restoreDuration(camera,view,world)};
        animateInput(1080);
      }
      camera = guide(flightFrame,world,0);
      render();
    }
  }

  function watchTransfer(){
    const before={...camera};
    setFollow(true);
    returnView=before;
  }
  function finishWatching(){
    if(!returnView)return;
    camera=returnView;
    stopFollowing();
    render();
  }
  function currentZoom(){return clamp(camera.scale/fitCamera.scale,.05,160)}
  function follows(): boolean {
    return following;
  }

  function setPlans(
    next: SceneSegment[][],
    selected: number,
    directLy: number,
    labels: Iterable<string>,
  ): void {
    plans = next;
    planShape = next.map(plan => plan.map(s => `${s.from}>${s.to}:${s.type}`).join(",")).join("|");
    selectedPlan = clamp(selected, 0, Math.max(0, next.length - 1));
    refreshHeadings();
    directDistanceLy = directLy;
    sceneLabels = new Set(labels);
    render();
  }

  function place(next: number): TrackSample | null {
    progress = clamp(next, 0, 1);
    return placeShip();
  }

  function setShipSize(px: number): void {
    const next = clamp(Number.isFinite(px) ? px : 48, 24, 96);
    if (Math.abs(next - shipLength) < 0.01) return;
    shipLength = next;
    artKey = "";
    applyShipDecor();
    syncArt();
    if (flightFrame) placeFlightShip();
    else placeShip();
  }

  function setShipFx(fx: { tail: number; tailColor: TailColor; shield: ShieldKind }): void {
    tailLevel = clamp(Number.isFinite(fx.tail) ? fx.tail : 0, 0, 1);
    shipBody.classList.toggle("engine-idle",tailLevel===0&&fxRun.open&&flightFrame?.type==="cruise"&&!flightFrame.arrived);
    shipTail.style.opacity = tailLevel.toFixed(3);
    if (fx.tailColor !== tailColor) {
      tailColor = fx.tailColor;
      shipTail.setAttribute(
        "fill",
        tailColor === "normal" ? "url(#ship-tail-grad)" : `url(#ship-tail-${tailColor})`,
      );
    }
    if (fx.shield !== shieldFx) {
      shieldFx = fx.shield;
      shipShield.setAttribute(
        "class",
        shieldFx === null ? "ship-shield" : `ship-shield ${shieldFx}`,
      );
      shipShield.setAttribute(
        "fill",
        shieldFx === null ? "none" : `url(#ship-shield-${shieldFx})`,
      );
    }
  }

  function setShip(next: Ship, state: ShipState): void {
    currentShip = next;
    shipState = state;
    syncArt();
  }

  function refresh(): void {
    render();
    if (!card.hidden) buildCard();
  }

  function focusObject(starId: string | null): void {
    svg.querySelector("[data-focused]")?.removeAttribute("data-focused");
    const node = nodes.find(n => n.star.id === starId);
    if (!node) return;
    if (saveTimer) saveCamera();
    node.circle.setAttribute("data-focused", "");
    const scale = clamp(fitCamera.scale * 2.3, limits.min, limits.max);
    camera = { cx: node.world.x, cy: node.world.y + view.h * .17 / scale, scale };
    closeOverlays();
  }

  function handoff(){
    const world=flightFrame&&shipWorldOf(flightFrame);
    if(!world||!following)return null;
    const p=worldToScreen(camera,view,world);
    return {...p,angle:flightHeading};
  }
  function nextTurn(index:number){
    const now=plans[selectedPlan]?.[index],next=plans[selectedPlan]?.[index+1];
    if(unknownExitId||now?.type!=="cruise"||next?.type!=="cruise")return;
    const a=worldPoints.get(now.from),b=worldPoints.get(now.to),c=worldPoints.get(next.to);
    if(a&&b&&c)return cueForTurn(worldToScreen(camera,view,a),worldToScreen(camera,view,b),worldToScreen(camera,view,c));
  }
  return { handoff,nextTurn,currentZoom,watchTransfer,finishWatching,focusObject, setPlans, place, placeFlight, clearFlight, resetFlightFx, startFlightFx, resumeFlightFx, fitRoute, setFollow, follows, setShip, setShipSize, setShipFx, setWormholes, setUnknownExit, refresh };
}

/* —— 恒星系视图：星图上方叠的一层 SVG ——
   恒星居中、轨道圈、天体点与标签；星舰沿直线从出发点飞向目标。
   视图初始适配全部天体，支持手动转向、定点缩放与舰位跟随：
   位置由路线页逐帧喂进来，和星际段共用同一套贴图与尾焰。 */

export interface SystemShowOptions {
  bodies: readonly SystemTarget[];
  /** 系内目标 id */
  targetId: string;
  starName: string;
  /** 起点星的世界坐标：用来决定系内出发点（星际来路的反方向） */
  from?: Vec2;
  to?: Vec2;
  sameStar: boolean;
  ship: Ship;
}

export interface SystemMapHandle {
  bridge(from:Handoff,duration:number):void;
  follow(on:boolean):void;
  setShip(ship:Ship):void;
  locate(): void;
  /** 算布局与出发点，返回目标到恒星的 AU；不落笔、不出图 */
  setup(starId: string, options: SystemShowOptions): number;
  show(fade: boolean): void;
  hide(): void;
  clear(): void;
  frame(frame: FlightFrame, tail: number,forecastT?:number): void;
  setShipSize(px: number): void;
  refresh(): void;
  distanceAu(): number;
  entryPoint(): Vec2 | null;
  targetPoint(): Vec2 | null;
}

/** 系内视图的舰身光晕/尾焰渐变：id 与主星图区分开，两套 defs 互不干扰。 */
function systemDefs(): SVGDefsElement {
  const defs = svgEl("defs");
  const aura = svgEl("radialGradient");
  aura.setAttribute("id", "sys-aura-grad");
  const auraCore = svgEl("stop");
  auraCore.setAttribute("offset", "58%");
  const auraEdge = svgEl("stop");
  auraEdge.setAttribute("offset", "100%");
  aura.append(auraCore, auraEdge);

  const tail = svgEl("radialGradient");
  tail.setAttribute("id", "sys-tail-grad");
  tail.setAttribute("cx", "50%");
  tail.setAttribute("cy", "0%");
  tail.setAttribute("r", "75%");
  const tailHot = svgEl("stop");
  tailHot.setAttribute("offset", "0%");
  tailHot.setAttribute("stop-color", "#eaf7ff");
  tailHot.setAttribute("stop-opacity", "0.95");
  const tailCool = svgEl("stop");
  tailCool.setAttribute("offset", "100%");
  tailCool.setAttribute("stop-color", "#8ecbff");
  tailCool.setAttribute("stop-opacity", "0");
  tail.append(tailHot, tailCool);

  defs.append(aura, tail);
  return defs;
}

/** 屏幕坐标下的朝向角：0 = 向上，顺时针为正（SVG rotate 的约定）。 */
function headingBetween(from: Vec2, to: Vec2): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return 0;
  return (Math.atan2(dx, -dy) * 180) / Math.PI;
}

export function initSystemMap(svg: SVGSVGElement,onTrack:(tracking:boolean)=>void): SystemMapHandle {
  const overlay = svg.parentElement;
  const orbitLayer = svgEl("g");
  const bodyLayer = svgEl("g");
  const shipGroup = svgEl("g");
  const shipAura = svgEl("ellipse");
  const shipTail = svgEl("path");
  const shipArt = svgEl("image");

  shipGroup.setAttribute("id", "sys-ship");
  shipAura.setAttribute("class", "ship-aura");
  shipAura.setAttribute("fill", "url(#sys-aura-grad)");
  shipTail.setAttribute("class", "ship-tail");
  shipTail.setAttribute("fill", "url(#sys-tail-grad)");
  shipArt.setAttribute("id", "sys-ship-art");
  shipGroup.style.display = "none";
  shipGroup.append(shipAura, shipTail, shipArt);
  const defs=systemDefs();
  const detail=systemDetail(defs);
  const lane=svgEl("g"),arrived=svgEl("path"),ahead=svgEl("path"),chevrons=svgEl("path");
  lane.setAttribute("class","sys-lane");
  const projected=svgEl("path"),beacon=svgEl("circle");
  let projectedT=0;
  projected.setAttribute("class","nav-forecast");beacon.setAttribute("class","nav-prediction");
  beacon.setAttribute("r","5");lane.append(arrived,ahead,chevrons,projected,beacon);
  svg.append(defs, orbitLayer, lane, bodyLayer, shipGroup);
  const localFX=lightPass(svg,shipGroup),localBank=attitude(shipGroup,shipArt,shipTail);
  const corona=svgEl("radialGradient"),photosphere=svgEl("radialGradient");
  corona.id="sys-corona";photosphere.id="sys-photosphere";
  photosphere.setAttribute("cx","42%");photosphere.setAttribute("cy","40%");
  photosphere.setAttribute("r","63%");
  defs.append(corona,photosphere);
  function lights(id:string){
    const color=starLight(id)[2];
    function stops(g:SVGRadialGradientElement,colors:string[]){
      g.replaceChildren(...colors.map((paint,i)=>{
        const stop=svgEl("stop");
        stop.setAttribute("offset",String(i/(colors.length-1)));
        stop.setAttribute("stop-color",paint);
        return stop;
      }));
    }
    stops(corona,[color+"ec",color+"85",color+"25",color+"00"]);
    stops(photosphere,["#fffdf4",color,color,id==="sun"?"#fa772f":color,"#fffdfc"]);
  }

  let options: SystemShowOptions | null = null;
  let starId = "";
  let layout: SystemLayout | null = null;
  let entry: Vec2 = { x: 0, y: 0 };
  let spot: Vec2 = { x: 0, y: 0 };
  let au = 0;
  let artKey = "";
  let tailLevel = 0;
  let lastFrame: FlightFrame | null = null;
  let tracking = false;
  let magnification=1,scaleBase=1,manualZoom=1,drawScale=1;
  let pauseBridge:(()=>void)|undefined;
  let look={x:0,y:0},last={x:0,y:0,angle:0},settling=0;
  const quiet=()=>document.documentElement.dataset.motion==="off";
  function follow(on:boolean){
    tracking=on;onTrack(on);
    if(!on){cancelAnimationFrame(settling);return}
    look={x:0,y:0};
    placeShip(lastFrame);
  }
  function easeBack(){
    cancelAnimationFrame(settling);
    let before=performance.now();
    function step(now:number){
      if(!tracking||!options||overlay?.hidden)return;
      const mix=quiet()?1:response((now-before)/1000,15);
      before=now;
      look.x*=1-mix;look.y*=1-mix;
      magnification+=(manualZoom-magnification)*mix;
      const done=Math.abs(look.x)+Math.abs(look.y)+Math.abs(manualZoom-magnification)*120<.1;
      if(done){look={x:0,y:0};magnification=manualZoom}
      placeShip(lastFrame);
      if(!done)settling=requestAnimationFrame(step);
    }
    settling=requestAnimationFrame(step);
  }
  let sceneOrigin = { x:0, y:0 };
  const plane = orbitalView(svg, () => {
    if(tracking)follow(false);
    drawScene();
    placeShip(lastFrame);
  }, () => {
    follow(false);
    if (relayout()) { drawScene(); placeShip(lastFrame); }
  }, (kind,dx,dy)=>{
    if(!tracking||!lastFrame)return false;
    pauseBridge?.();
    cancelAnimationFrame(settling);
    if(kind==="release"){easeBack();return true}
    if(kind==="wheel"){
      manualZoom=clamp(manualZoom*Math.exp(-dx*.0018),.22,18);easeBack();return true;
    }
    if(kind==="orbit"){plane.turn(dx,dy);drawScene()}
    else{
      look.x+=dx;look.y+=dy;
      if(Math.hypot(look.x,look.y)>releaseDistance({w:svg.clientWidth,h:svg.clientHeight}))return false;
    }
    placeShip(lastFrame);return true;
  });

  /** 让系内图避开展开的航线面板，保留真实的 SVG 尺寸。 */
  const panelInset = (rect: DOMRect): number => {
    const panel = document.querySelector<HTMLElement>("#route-panel");
    if (!panel || panel.hidden || panel.classList.contains("folded")) return 0;
    const box = panel.getBoundingClientRect();
    if (box.width < 1 || box.left >= rect.right) return 0;
    return Math.min(rect.width - 240, Math.max(0, box.right - rect.left + 8));
  };

  const measure = (): ViewSize | null => {
    return measureViewport(svg);
  };

  /** 标签文字要和布局估算宽度用的是同一份：目标名 · 类型（虚构） */
  const labelOf = (body: SystemTarget): string => targetLabel(body, isEnglish());

  function applyDecor(): void {
    const length = markerLength(shipLength);
    const aura = length * 0.62;
    shipAura.setAttribute("rx", aura.toFixed(2));
    shipAura.setAttribute("ry", (aura * 0.78).toFixed(2));
    shipAura.setAttribute("cx", "0");
    shipAura.setAttribute("cy", "0");

    const half = length * 0.13;
    shipTail.setAttribute(
      "d",
      `M ${(-half).toFixed(2)} ${(length * 0.34).toFixed(2)}`
      + ` Q 0 ${(length * 0.82).toFixed(2)} ${half.toFixed(2)} ${(length * 0.34).toFixed(2)}`
      + ` Q 0 ${(length * 1.18).toFixed(2)} ${(-half).toFixed(2)} ${(length * 0.34).toFixed(2)} Z`,
    );
    shipTail.style.opacity = tailLevel.toFixed(3);
  }

  function syncArt(): void {
    if (!options) return;
    const key = `${options.ship.id}:active:${pilotKey()}`;
    if (key === artKey) return;
    applySprite(shipArt, spriteOf(options.ship.id, "active"));
    applyDecor();
    defs.querySelector("#sys-tail-grad stop:last-child")?.setAttribute("stop-color",plumeColor());
    artKey = key;
  }

  function drawScene(): void {
    if (!options || !layout) return;

    const project = plane.projection();
    const scale = plane.scale;
    drawScale=scale;
    sceneOrigin = project(layout.center);
    const {x:cx, y:cy} = sceneOrigin;
    orbitLayer.removeAttribute("transform");
    bodyLayer.removeAttribute("transform");
    const orbitPath = svgEl("path");
    orbitPath.setAttribute("class", "sys-orbit");
    orbitPath.setAttribute("d",layout.orbits.map(r=>{
      const rx = r*scale, ry = rx*plane.flatten;
      return "M "+(cx+rx)+" "+cy+" a "+rx+" "+ry+" 0 1 0 "+(-2*rx)+" 0 a "+rx+" "+ry+" 0 1 0 "+(2*rx)+" 0";
    }).join(" "));
    const star = svgEl("circle");
    star.setAttribute("class", "sys-star");
    star.setAttribute("cx", String(cx));
    star.setAttribute("cy", String(cy));
    const starRadius = clamp(13*Math.sqrt(scale),4,80);
    star.setAttribute("r", String(starRadius));
    star.style.fill="url(#sys-photosphere)";
    const glow=svgEl("circle");
    glow.style.fill="url(#sys-corona)";
    glow.setAttribute("cx",String(cx));glow.setAttribute("cy",String(cy));
    glow.setAttribute("r",String(starRadius*3.15));
    const starLabel = svgEl("text");
    starLabel.setAttribute("class", "sys-label star");
    starLabel.setAttribute("x", String(cx));
    starLabel.setAttribute("y", String(cy+starRadius+15));
    starLabel.textContent = options.starName;
    orbitLayer.replaceChildren(orbitPath,glow,star,...detail(starId,star,starRadius),starLabel);

    const nodes: SVGElement[] = [];
    const targets = new Map(options.bodies.map(t=>[t.id,t]));
    const occupied = [{x:cx,y:cy+starRadius+15,half:options.starName.length*6}];
    const discs = [{x:cx,y:cy,size:Math.max(starRadius,markerLength(shipLength)*.55)}];
    const labels: {title:string;x:number;y:number;size:number;isTarget:boolean}[] = [];
    const targetId = options.targetId;
    const bodies = [...layout.bodies].sort((a,b)=>Number(b.id===targetId)-Number(a.id===targetId));
    for (const body of bodies) {
      const target = targets.get(body.id);
      if (!target) continue;
      const isTarget = body.id === targetId;
      const km = radiusKm(body.id);
      const moon = body.kind === "moon";
      if (moon && !isTarget && scale<6 && (km??Infinity)<1000) continue;
      const {x,y} = project(body);
      const r = km ? (moon ? Math.max(1.2,2.4*Math.sqrt(km/2600)) : 4.5*(km/6371)**.39) : 4;
      const detailLevel=isTarget?ease((scale-1)/3):0;
      const size = clamp(r*Math.sqrt(scale)*(1+.45*detailLevel),isTarget?4+9*detailLevel:1.6,64);
      const dot = svgEl("circle");
      const classes = ["sys-body", body.kind];
      if (body.fictional) classes.push("fiction");
      if (isTarget) classes.push("target");
      dot.dataset.objectId = body.id;
      dot.setAttribute("class", classes.join(" "));
      dot.setAttribute("cx", String(x));
      dot.setAttribute("cy", String(y));
      dot.setAttribute("r", String(size));
      if(moon&&body.parentId&&(isTarget||scale>2.5)&&size>2.5){
        const parent=layout.bodies.find(p=>p.id===body.parentId);
        if(parent){
          const center=project(parent),ring=svgEl("ellipse");
          const radius=Math.hypot(x-center.x,(y-center.y)/plane.flatten);
          ring.setAttribute("cx",String(center.x));ring.setAttribute("cy",String(center.y));
          ring.setAttribute("rx",String(radius));ring.setAttribute("ry",String(radius*plane.flatten));
          ring.setAttribute("class","sys-orbit sys-moon-track");orbitLayer.append(ring);
        }
      }
      nodes.push(dot,...detail(body.id,dot,size));
      discs.push({x,y,size});

      if (!isTarget && (!body.labelVisible && scale<2 || moon && scale<1.6)) continue;
      labels.push({title:labelOf(target),x,y,size,isTarget});
    }
    // Give the destination first choice, even when a moon projects onto its planet.
    const start=project(entry),end=project(spot);
    for(const {title,x,y,size,isTarget} of labels){
      const half=title.length*(isTarget?6.5:5.5);
      const side=size+half+7;
      const slots=[[x,y+size+16],[x,y-size-16],[x-side,y],[x+side,y],
        [x-half,y-size-16],[x+half,y-size-16],[x-half,y+size+16],[x+half,y+size+16]];
      const free=slots.find(([lx,ly])=>
        !arrowRange({x:start.x-lx+half,y:start.y-ly+11},{x:end.x-lx+half,y:end.y-ly+11},{w:2*half,h:22},3)&&
        !occupied.some(p=>Math.abs(p.x-lx)<half+p.half+4&&Math.abs(p.y-ly)<17)&&
        !discs.some(p=>Math.abs(p.x-lx)<half+p.size+3&&Math.abs(p.y-ly)<p.size+9));
      if(!free&&!isTarget)continue;
      const [lx,ly]=free??slots[0];
      occupied.push({x:lx,y:ly,half});
      const label = svgEl("text");
      label.setAttribute("class", isTarget ? "sys-label on" : "sys-label");
      label.setAttribute("x", String(lx));
      label.setAttribute("y", String(ly));
      label.textContent = title;
      nodes.push(label);
    }
    bodyLayer.replaceChildren(...nodes);
  }

  function placeShip(frame: FlightFrame | null): void {
    lastFrame = frame;
    if (!frame || !options) {
      lane.style.display="none";
      shipGroup.style.display = "none";
      return;
    }
    const t = clamp(frame.pathT, 0, 1);
    const x = entry.x + (spot.x - entry.x) * t;
    const y = entry.y + (spot.y - entry.y) * t;
    if (tracking && svg.clientWidth && layout) {
      const rect=svg.getBoundingClientRect(),inset=panelInset(rect);
      const hud=document.getElementById("flight-hud")?.getBoundingClientRect();
      const bottom=hud?.height&&hud.top>180?hud.top-rect.top:rect.height-18;
      const span=Math.min(rect.width-inset,bottom-56);
      const length=Math.hypot(spot.x-entry.x,spot.y-entry.y);
      scaleBase=guidance.auto&&!quiet()?approachScale(t,length,span):1;
      const scale=clamp(scaleBase*magnification,.15,48);
      const ahead=quiet()?0:Math.min(.16*(1-t),span*.18/Math.max(1,length*scale));
      plane.center({x:x+(spot.x-entry.x)*ahead,y:y+(spot.y-entry.y)*ahead},
        inset/2+look.x,scale,(bottom+56-rect.height)/2+look.y);
      if(Math.abs(Math.log(scale/drawScale))>.035||frame.arrived&&scale!==drawScale)drawScene();
      const center = plane.projection()(layout.center);
      const ratio=scale/drawScale;
      const shift = "translate("+(center.x-sceneOrigin.x*ratio)+" "+(center.y-sceneOrigin.y*ratio)+") scale("+ratio+")";
      orbitLayer.setAttribute("transform",shift);
      bodyLayer.setAttribute("transform",shift);
    }
    const project = plane.projection();
    const marker = project({x,y});
    const a=project(entry),b=project(spot);
    const bearing = headingBetween(a,b);
    localBank(bearing,frame,tailLevel,quiet());
    if(tracking&&!quiet())localFX.draw({w:svg.clientWidth,h:svg.clientHeight},frame,"dust",a,b,0,Math.min(1,tailLevel*(.32+.1*guidance.rate)));
    else localFX.clear();
    last={x:marker.x,y:marker.y,angle:bearing};
    lane.style.display="";
    arrived.setAttribute("d",`M ${a.x} ${a.y} L ${marker.x} ${marker.y}`);
    ahead.setAttribute("d",`M ${marker.x} ${marker.y} L ${b.x} ${b.y}`);
    const distance=Math.hypot(b.x-a.x,b.y-a.y)||1;
    const predicted=projectedT>t&&(projectedT-t)*distance>markerLength(shipLength)*.72;
    projected.style.display=beacon.style.display=predicted?"":"none";
    if(predicted){
      const tx=a.x+(b.x-a.x)*projectedT,ty=a.y+(b.y-a.y)*projectedT;
      projected.setAttribute("d","M "+marker.x+" "+marker.y+" L "+tx+" "+ty);
      beacon.setAttribute("cx",String(tx));beacon.setAttribute("cy",String(ty));
    }
    const ux=(b.x-a.x)/distance,uy=(b.y-a.y)/distance;
    const gap=clamp(44-6*Math.log2(plane.scale),30,75);
    const phase=document.documentElement.dataset.motion==="off"?0:frame.pathT*distance*.58;
    const marks:string[]=[];
    const floor=t*distance+markerLength(shipLength)*.7;
    const width=svg.clientWidth,height=svg.clientHeight;
    for(let n=phase+Math.ceil((floor-phase)/gap)*gap;n<distance-13;n+=gap){
      const x=a.x+n*ux,y=a.y+n*uy;
      if(x<0||y<0||x>width||y>height)continue;
      marks.push(`M ${x-3*ux+3*uy} ${y-3*uy-3*ux} l ${6*ux-3*uy} ${6*uy+3*ux} l ${-6*ux-3*uy} ${-6*uy+3*ux}`);
    }
    chevrons.setAttribute("d",marks.join(" "));
    shipGroup.style.display = frame.visible ? "" : "none";
    shipGroup.setAttribute("opacity", frame.opacity.toFixed(2));
    shipGroup.setAttribute(
      "transform",
      `translate(${marker.x.toFixed(2)} ${marker.y.toFixed(2)}) rotate(${bearing.toFixed(2)}) scale(${frame.scale.toFixed(3)})`,
    );
  }

  /** 按当前尺寸重排一次；视口还没尺寸（隐藏中）就返回 false，等 show 时再排。 */
  function relayout(): boolean {
    const opts = options;
    if (!opts) return false;
    const size = measure();
    if (!size) return false;
    const rect = svg.getBoundingClientRect();
    // 只让布局用窄一点的有效宽度，viewBox 仍是整块视口
    const inset = Math.max(0, panelInset(rect));
    const usable = Math.max(240, size.w - inset);
    layout = layoutSystem(starId, opts.bodies, { width: usable, height: size.h }, {
      selectedId: opts.targetId,
      labelOf,
    });
    plane.reset({x:size.w/2-inset,y:size.h/2});
    entry = entryPoint(layout, { from: opts.from, to: opts.to, sameStar: opts.sameStar });
    const body = layout.bodies.find((item) => item.id === opts.targetId);
    spot = body ? { x: body.x, y: body.y } : { x: layout.center.x, y: layout.center.y };
    au = body ? body.au : 0;
    return true;
  }

  function setup(nextStarId: string, next: SystemShowOptions): number {
    cancelAnimationFrame(settling);pauseBridge?.();manualZoom=magnification=1;look={x:0,y:0};
    lights(nextStarId);
    tracking = false;
    starId = nextStarId;
    options = next;
    layout = null;
    au = 0;
    artKey = "";
    relayout();
    return au;
  }

  function show(fade: boolean): void {
    if (overlay) {
      overlay.hidden = false;
      if (fade) {
        overlay.classList.add("entering");
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => overlay.classList.remove("entering"));
        });
      } else {
        overlay.classList.remove("entering");
      }
    }
    // 隐藏时量不到尺寸，这里补排一次；尺寸变了也顺带跟上
    if (!layout) relayout();
    drawScene();
    syncArt();
    placeShip(lastFrame);
  }

  function hide(): void {
    localFX.clear();
    pauseBridge?.();cancelAnimationFrame(settling);tracking=false;
    if (overlay) {
      overlay.hidden = true;
      overlay.classList.remove("entering");
    }
  }

  function clear(): void {
    pauseBridge?.();tracking=false;cancelAnimationFrame(settling);
    localFX.clear();
    lastFrame = null;
    projectedT=0;
    lane.style.display="none";
    tailLevel = 0;
    shipGroup.style.display = "none";
    shipTail.style.opacity = "0";
  }

  return {
    setup,
    show,
    hide,
    clear,
    follow,
    bridge(from,duration){
      if(!layout||quiet())return;
      pauseBridge?.();
      const origin=plane.projection()(layout.center);
      pauseBridge=arrivalBridge(from,last,[orbitLayer,bodyLayer,lane],shipGroup,origin,duration);
    },
    locate() {
      const before={...last};
      const prior=plane.scale;
      follow(true);
      if(!quiet()&&lastFrame&&!lastFrame.arrived){
        look={x:before.x-last.x,y:before.y-last.y};magnification=prior/scaleBase;
        placeShip(lastFrame);easeBack();
      }
    },
    setShip(ship) {
      if(!options)return;
      options={...options,ship};
      syncArt();
    },
    distanceAu: () => au,
    entryPoint: () => (layout ? { ...entry } : null),
    targetPoint: () => (layout ? { ...spot } : null),
    frame(frame: FlightFrame, tail: number,forecastT?:number): void {
      projectedT=forecastT??(frame.pathT===lastFrame?.pathT?projectedT:0);
      tailLevel = clamp(Number.isFinite(tail) ? tail : 0, 0, 1);
      shipTail.style.opacity = tailLevel.toFixed(3);
      placeShip(frame);
    },
    setShipSize(px: number): void {
      const next = clamp(Number.isFinite(px) ? px : 48, 24, 96);
      if (Math.abs(next - shipLength) < 0.01) return;
      shipLength = next;
      artKey = "";
      applyDecor();
      syncArt();
      placeShip(lastFrame);
    },
    refresh(): void {
      if (!options) return;
      if (relayout()) {
        drawScene();
        placeShip(lastFrame);
      }
    },
  };
}

function measureViewport(svg: SVGSVGElement): ViewSize | null {
  const rect = svg.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  return { w: rect.width, h: rect.height };
}
