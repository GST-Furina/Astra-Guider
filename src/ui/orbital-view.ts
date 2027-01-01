import { panBy, turnCamera, worldToScreen, zoomAt, type Camera } from "../core/camera.ts";
import type { Vec2 } from "../core/coords.ts";

// The original local layouts have Y pointing down. Keep conversion in one place
// so the route, vessel, hit targets and labels all use the same projection.
export function orbitalView(svg: SVGSVGElement, manual: () => void, reset: () => void,
  steer?:(kind:"orbit"|"pan"|"wheel"|"release",dx:number,dy:number)=>boolean) {
  let camera: Camera = { cx: 0, cy: 0, scale: 1 };
  let drag: { id: number; x: number; y: number; turn: boolean } | null = null;
  const size = () => ({ w: svg.clientWidth, h: svg.clientHeight });
  svg.addEventListener("pointerdown", e => {
    if (drag || (e.button !== 0 && e.button !== 2)) return;
    svg.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, turn: e.button === 2 || e.shiftKey };
  });
  svg.addEventListener("lostpointercapture", e => {
    if (e.pointerId === drag?.id) {drag=null;steer?.("release",0,0)}
  });
  svg.addEventListener("pointermove", e => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if(steer?.(drag.turn?"orbit":"pan",dx,dy))return;
    camera = drag.turn ? turnCamera(camera, dx, dy) : panBy(camera, dx, dy);
    manual();
  });
  svg.addEventListener("contextmenu", e => e.preventDefault());
  svg.addEventListener("dblclick", reset);
  svg.addEventListener("wheel", e => {
    e.preventDefault();
    const rect = svg.getBoundingClientRect();
    const amount = Math.max(-300, Math.min(300, e.deltaY * (e.deltaMode === 1 ? 16 : 1)));
    if(steer?.("wheel",amount,0))return;
    camera = zoomAt(camera, size(), { x:e.clientX - rect.left, y:e.clientY - rect.top },
      Math.exp(-amount * .002), { min:.05, max:160 });
    manual();
  }, {passive:false});
  return {
    get scale() { return camera.scale; },
    get flatten() { return Math.cos(camera.tilt ?? 0); },
    turn(dx:number,dy:number){camera=turnCamera(camera,dx,dy)},
    center(p: Vec2, offsetX = 0, scale = camera.scale, offsetY=0) {
      camera = panBy({ ...camera, cx:p.x, cy:-p.y, scale }, offsetX, offsetY);
    },
    reset(p: Vec2, scale = 1) {
      camera = { cx:p.x, cy:-p.y, scale };
    },
    projection() {
      const view = size();
      svg.setAttribute("viewBox", [0, 0, view.w, view.h].join(" "));
      return (p: Vec2) => worldToScreen(camera, view, { x:p.x, y:-p.y });
    },
  };
}
