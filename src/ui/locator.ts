import { rescueFor, rescuePosition } from "../core/rescue";
import type { officialTrip } from "../core/voyage-link";
import { frame, hostStar, subject } from "../core/locator";
import { phase, locationName, type State } from "../core/operations";
import { STARS } from "../data/catalog";
import { projectTopDown } from "../core/coords";
import { isEnglish } from "./lang";
import { joveBands, joveRadius, solarChart } from "./harbor";

const tr = (cn: string, en: string) => (isEnglish() ? en : cn);
const title = (id: string) => locationName(id, isEnglish());
export function mountLocator(
  canvas: HTMLCanvasElement,
  s: State,
  index: number,
  legacy: ReturnType<typeof officialTrip> = null,
) {
  const ctx = canvas.getContext("2d")!;
  const { trip, dock } = subject(s, index);
  const rescue = index >= 0 ? rescueFor(s,index) : undefined;
  const solar = solarChart(),
    stars = new Map(STARS.map((star) => [star.id, projectTopDown(star)]));
  const jovian = ["jupiter", "home", "io", "europa", "ganymede", "callisto"];
  const neighbors = jovian.map(id => solar.get(id)!);
  const status = canvas.parentElement!.querySelector("output")!;
  const tag = index < 0 ? tr("本人", "You") : s.fleet[index].name;
  let zoom = 1,
    dx = 0,
    dy = 0,
    grab = false;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    grab = true;
  };
  canvas.onlostpointercapture = () => {
    grab = false;
  };
  canvas.onpointermove = (e) => {
    if (grab) {
      dx += e.movementX;
      dy += e.movementY;
      draw();
    }
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom = Math.max(0.35, Math.min(8, zoom * Math.exp(-e.deltaY * 0.001)));
    draw();
  };
  function draw() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio);
    if (
      canvas.width !== Math.round(w * dpr) ||
      canvas.height !== Math.round(h * dpr)
    ) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const a = legacy ?? (rescue ? rescuePosition(rescue,index,dock,Date.now()) : trip
      ? frame(trip, Date.now())
      : { from: dock, to: dock, progress: 0, leg: 0, ratio: 0 });
    const local = solar.has(a.from) && solar.has(a.to),
      chart = local ? solar : stars;
    const from = local ? a.from : hostStar(a.from),
      to = local ? a.to : hostStar(a.to);
    const p = chart.get(from)!,
      q = chart.get(to)!;
    const vx = q.x - p.x,
      vy = q.y - p.y;
    // Keep the subject centred while fitting the Jovian moons at either end.
    const jove = solar.get("jupiter")!;
    const nearby = local && jovian.includes(from) && jovian.includes(to);
    let fit = 1;
    if (nearby) {
      for (const v of neighbors) {
        const width = Math.max(1, Math.abs(v.x - p.x), Math.abs(v.x - q.x));
        const height = Math.max(1, Math.abs(v.y - p.y), Math.abs(v.y - q.y));
        fit = Math.min(fit, Math.max(1, w / 2 - 14) / width, Math.max(1, h / 2 - 10) / height);
      }
    }
    const k =
      zoom *
      Math.min(
        local ? fit : 24,
        (w * 0.39) / (Math.abs(vx) || 0.001),
        (h * 0.33) / (Math.abs(vy) || 0.001),
      );
    const cx = w / 2 + dx,
      cy = h / 2 + dy;
    const project = (v: { x: number; y: number }) => ({
      x: cx + (v.x - p.x - vx * a.progress) * k,
      y: cy + (v.y - p.y - vy * a.progress) * k,
    });
    const j = project(jove);
    const radius = Math.min(joveRadius * k, h * 0.32, w * 0.25);
    const closeUp = local && radius >= 16 &&
      j.x >= -radius && j.x <= w + radius && j.y >= -radius && j.y <= h + radius;
    if (closeUp) {
      const bands = ctx.createLinearGradient(0, j.y - radius, 0, j.y + radius);
      for (const [offset, color] of joveBands) bands.addColorStop(offset, color);
      ctx.fillStyle = bands;
      ctx.beginPath();
      ctx.arc(j.x, j.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "#a2dcff1c";
    ctx.lineWidth = 1;
    for (let i = 1; !closeUp && i <= 4; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, i * 80, 0, 7);
      ctx.stroke();
    }
    const start = project(p),
      end = project(q);
    ctx.strokeStyle = "#77e5ff";
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.setLineDash([]);
    const labels: { x: number; y: number; half: number }[] = [
      { x: cx, y: cy + 4, half: 22 },
    ];
    ctx.font = "13px system-ui";
    ctx.textAlign = "center";
    for (const id of new Set([from, to, ...chart.keys()])) {
      const { x, y } = project(chart.get(id)!);
      if (x < 0 || x > w || y < 0 || y > h) continue;
      const key = id === from || id === to;
      ctx.fillStyle = key
        ? "#87edff"
        : id === "jupiter"
          ? "#e9ac76"
          : "#bccde5";
      ctx.beginPath();
      const planet = closeUp && id === "jupiter";
      if (!planet) ctx.arc(x, y, closeUp || key ? 5 : 2, 0, 7);
      ctx.fill();
      if (
        !closeUp && !key &&
        (Math.hypot(x - cx, y - cy) < 55 ||
          (h < 250 && !["jupiter", "earth", "sun"].includes(id)))
      )
        continue;
      const text = title(id),
        half = ctx.measureText(text).width / 2 + 5;
      const tx = Math.min(w - half, Math.max(half, x));
      const gap = planet ? radius : 5;
      for (const ty of [y + gap + 20, y - gap - 11, y + gap + 41, y - gap - 31]) {
        if (
          ty < 16 ||
          ty > h - 5 ||
          (closeUp && Math.hypot(Math.max(0, Math.abs(tx - j.x) - half), ty - 5 - j.y) < radius + 8) ||
          labels.some(
            (v) =>
              Math.abs(ty - v.y) < 19 && Math.abs(tx - v.x) < half + v.half,
          )
        )
          continue;
        labels.push({ x: tx, y: ty, half });
        if (closeUp) {
          ctx.strokeStyle = "#040917";
          ctx.lineWidth = 3;
          ctx.strokeText(text, tx, ty);
        }
        ctx.fillStyle = closeUp || key ? "white" : "#b9c8e2";
        ctx.fillText(text, tx, ty);
        break;
      }
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = "#7af3df";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const dockedShip = closeUp && !trip && !rescue && index >= 0;
    if (!dockedShip) ctx.arc(0, 0, 14, 0, 7);
    ctx.stroke();
    if (dockedShip) {
      ctx.fillStyle = "#00bde5";
      ctx.strokeStyle = "white";
      ctx.lineWidth = 1;
      ctx.moveTo(0, -16);
      ctx.lineTo(10, 11);
      ctx.lineTo(0, 6);
      ctx.lineTo(-10, 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (trip || legacy || (rescue && a.from !== a.to)) {
      ctx.rotate(Math.atan2(vy, vx));
      ctx.fillStyle = "#78ffe6";
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-7, -6);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-7, 6);
      ctx.fill();
    }
    ctx.restore();
    if (legacy) {
      status.textContent = tag + tr(" · 旧版航程 · 已保存进度 ", " · Legacy voyage · Saved progress ") +
        (legacy.leg + 1) + "/" + legacy.legs + "  " + title(a.from) + " → " + title(a.to) +
        "  " + Math.floor(a.ratio * 100) + "%";
      return;
    }
    if (rescue) {
      status.textContent = tag + tr(" · 救援单 #"," · Rescue #") + rescue.id + " · " +
        (a.ratio===1 ? tr("待确认 · ","Pending · ") : "") +
        title(a.from) + (a.from===a.to ? "" : " → "+title(a.to)) + " · " + Math.floor(a.ratio*100) + "%";
      return;
    }
    const state = trip
      ? a.ratio >= 1
        ? tr("待确认抵达", "Arrival pending")
        : phase(trip, Date.now()) === "stop" ? tr("到站待继续", "At stop")
        : trip.paused
          ? tr("已暂停", "Paused")
          : tr("航行中", "En route")
      : tr("停靠", "Docked");
    status.textContent =
      tag +
      " · " +
      state +
      " · " +
      (trip
        ? "#" +
          trip.id +
          "  " +
          (a.leg + 1) +
          "/" +
          (trip.stops.length + 1) +
          "  " +
          title(a.from) +
          " → " +
          title(a.to) +
          "  " +
          Math.floor(a.ratio * 100) +
          "%"
        : title(dock));
  }
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  draw();
  const timer = trip || rescue
    ? setInterval(
        draw,
        matchMedia("(prefers-reduced-motion: reduce)").matches ? 700 : 80,
      )
    : 0;
  return () => {
    clearInterval(timer);
    observer.disconnect();
  };
}
