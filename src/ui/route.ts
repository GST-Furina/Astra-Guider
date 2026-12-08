/* 路线页：三条示意路径的切换、飞船沿路径移动、状态行文案。
   星图坐标与路径形状都写在 index.html 的 SVG 里；这里只做进度推算与文案，
   不做任何寻路计算（真正的最短路径留给后面的步骤）。 */

import { formatDistance } from "../core/units";
import { ROUTE_MESSAGES, ROUTE_OPTIONS, type Bilingual } from "../data/sample";
import { isEnglish, onLangChange, t } from "./lang";
import { getUnit } from "./settings";

let selected = 0;
/** 飞船沿当前路径的进度，0 → 1 */
let progress = 0;
let timer: number | null = null;
let message: Bilingual | null = null;

const paths: SVGPathElement[] = [];
let ship: SVGTextElement | null = null;
let map: SVGSVGElement | null = null;
let info: HTMLElement | null = null;

/** 按当前进度把飞船摆到路径上。 */
export function place(): void {
  const path = paths[selected];
  if (!path || !ship) return;

  const point = path.getPointAtLength(path.getTotalLength() * progress);
  ship.setAttribute("x", String(point.x - 12));
  ship.setAttribute("y", String(point.y - 8));
}

/** 停表并去掉流动虚线。 */
function stop(): void {
  if (timer !== null) {
    window.clearInterval(timer);
    timer = null;
  }
  map?.classList.remove("run");
}

/** 刷新状态行：有临时消息就显示消息，否则显示「里程 + 路况」。 */
export function renderInfo(): void {
  if (!info) return;

  if (message) {
    info.textContent = t(message);
    return;
  }

  const option = ROUTE_OPTIONS[selected];
  const distance =
    option.distanceLy === null
      ? ""
      : formatDistance(option.distanceLy, getUnit()) + (isEnglish() ? ", " : "，");

  info.textContent = distance + t(option.status);
}

export function initRoute(): void {
  map = document.querySelector<SVGSVGElement>("#map");
  ship = document.querySelector<SVGTextElement>("#ship");
  info = document.querySelector<HTMLElement>("#info");
  paths.push(...Array.from(document.querySelectorAll<SVGPathElement>("path.r")));

  const options = document.querySelectorAll<HTMLButtonElement>("[data-r]");

  options.forEach((button) => {
    button.addEventListener("click", () => {
      stop();
      selected = Number(button.dataset.r);
      progress = 0;
      message = null;

      options.forEach((other) => other.classList.toggle("on", other === button));
      paths.forEach((path, index) => path.classList.toggle("on", index === selected));

      place();
      renderInfo();
    });
  });

  // 叫船：只给一句模拟反馈
  document.querySelector("#call")?.addEventListener("click", () => {
    message = ROUTE_MESSAGES.shipAssigned;
    renderInfo();
  });

  // 开始 / 暂停
  document.querySelector("#go")?.addEventListener("click", () => {
    if (timer !== null) {
      stop();
      return;
    }

    if (progress >= 1) progress = 0;
    message = null;
    renderInfo();
    map?.classList.add("run");

    timer = window.setInterval(() => {
      progress = Math.min(1, progress + 0.008);
      place();

      if (progress === 1) {
        stop();
        message = ROUTE_MESSAGES.arrived;
        renderInfo();
      }
    }, 50);
  });

  // 切语言后状态行要重新拼（它不在 data-en 机制里）
  onLangChange(renderInfo);

  place();
  renderInfo();
}
