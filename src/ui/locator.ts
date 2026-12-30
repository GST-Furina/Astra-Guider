import { moonById } from "../data/solar";
import { rescueFor, rescuePosition } from "../core/rescue";
import type { officialTrip } from "../core/voyage-link";
import { frame, hostStar, subject } from "../core/locator";
import { phase, locationName, type State } from "../core/operations";
import { STARS } from "../data/catalog";
import { projectTopDown } from "../core/coords";
import { isEnglish } from "./lang";
import { joveBands, joveRadius, solarChart } from "./harbor";
import { motion } from "./home-motion";

const tr = (cn: string, en: string) => (isEnglish() ? en : cn);
const title = (id: string) => locationName(id, isEnglish());
type Point = { x: number; y: number };
const tau = 2 * Math.PI;
const easeOut = (t: number) => 1 - (1 - Math.min(1,t)) ** 3;

// Draw relative to the true ship position. Only attitude, exhaust and the
// arrival ring are animated here; the flight clock is the only position source.
function beacon(ctx: CanvasRenderingContext2D, heading: number, flying: boolean,
  waiting: boolean, changing: boolean, pulse: number, wave: number) {
  ctx.save();
  const ink = changing ? "#ffcd85" : waiting ? "#bce7ff" : "#7fffe8";
  if (wave < 1) {
    ctx.strokeStyle = ink;
    ctx.globalAlpha = (1-wave) * motion.shine;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0,0,15 + 22 * easeOut(wave),0,tau);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.rotate(heading);
  ctx.fillStyle = "#081f34c9";
  ctx.beginPath();
  ctx.arc(0,0,14,0,tau);
  ctx.fill();
  if (flying && motion.space && motion.shine) {
    const length = 24 + 5 * pulse;
    const jet = ctx.createLinearGradient(-length,0,-6,0);
    jet.addColorStop(0,"#73dbff00");
    jet.addColorStop(.6,"#6addff9c");
    jet.addColorStop(1,"#dcfff9");
    ctx.globalAlpha = motion.shine;
    ctx.fillStyle = jet;
    ctx.beginPath();
    ctx.moveTo(-6,-3);
    ctx.lineTo(-length,0);
    ctx.lineTo(-6,3);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  if (waiting) {
    for (let i=0;i<4;i++) {
      const start = i*tau/4+.34;
      ctx.moveTo(16*Math.cos(start),16*Math.sin(start));
      ctx.arc(0,0,16,start,(i+1)*tau/4-.34);
    }
  } else {
    ctx.arc(0,0,14,-2.84,2.84);
  }
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(10,0);
  ctx.lineTo(-7,-6);
  ctx.lineTo(-4,0);
  ctx.lineTo(-7,6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#ffffffa8";
  ctx.beginPath();
  ctx.moveTo(10,0);
  ctx.lineTo(-7,-6);
  ctx.lineTo(-4,0);
  ctx.fill();
  ctx.restore();
}

export function mountLocator(
  canvas: HTMLCanvasElement,
  s: State,
  index: number,
  legacy: ReturnType<typeof officialTrip> = null,
  clock = Date.now,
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
  const names = new Map<string,{text:string;half:number}>();
  let visible = false, disposed = false;
  let raf = 0, timer = 0, lastPaint = 0;
  let stateKey = "", entered = 0, turnFrom = 0, lastHeading = 0;
  let w = 0, h = 0, targetZoom = 1;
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
      requestDraw();
    }
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    targetZoom = Math.max(0.35, Math.min(8, targetZoom * Math.exp(-e.deltaY * 0.001)));
    requestDraw();
  };
  function stopDrawing() {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    raf = timer = 0;
  }
  function requestDraw() {
    if (disposed || !visible || document.hidden) {
      stopDrawing();
      return;
    }
    clearTimeout(timer);
    timer = 0;
    if (!raf) raf = requestAnimationFrame(draw);
  }
  function draw(t: number) {
    raf = 0;
    if (!w || !h || !visible || disposed || document.hidden || !canvas.isConnected) return;
    const dt = t-lastPaint;
    if (dt < 14) { requestDraw(); return; }
    lastPaint = t;
    const animated = !motion.reduce && !motion.quick;
    if (motion.space && animated) zoom += (targetZoom-zoom)*(1-Math.exp(-Math.min(40,dt)*motion.speed/72));
    if (!animated || !motion.space || Math.abs(targetZoom-zoom)<.001) zoom=targetZoom;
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
    const now = clock();
    const light=document.documentElement.dataset.theme==="light";
    const stage = trip ? phase(trip,now) : undefined;
    const a = legacy ?? (rescue ? rescuePosition(rescue,index,dock,now) : trip
      ? frame(trip, now)
      : { from: dock, to: dock, progress: 0, leg: 0, ratio: 0 });
    const bends=trip?.course?.bends.filter(b=>b.leg===a.leg) ?? [];
    const local = solar.has(a.from) && solar.has(a.to) && bends.every(b=>solar.has(b.aim)),
      chart = local ? solar : stars;
    const from = local ? a.from : hostStar(a.from),
      to = local ? a.to : hostStar(a.to);
    // Project the same in-flight anchors on either map, including a second turn.
    let p = chart.get(from)!;
    const anchors: Point[] = [p];
    for (const b of bends) {
      const target=chart.get(local ? b.aim : hostStar(b.aim))!;
      p={x:p.x+(target.x-p.x)*b.fraction,y:p.y+(target.y-p.y)*b.fraction};
      anchors.push(p);
    }
    const q = chart.get(to)!;
    const vx = q.x - p.x,
      vy = q.y - p.y;
    const flying = stage==="running" || (!!rescue && a.from!==a.to && a.ratio<1);
    const changing = stage==="reroute";
    const waiting = changing || stage==="stop" || stage==="arrival" || (!!rescue && a.ratio===1);
    const heading = vx || vy ? Math.atan2(vy,vx) : lastHeading;
    const key = a.leg + ":" + stage + ":" + waiting;
    if (key!==stateKey) {
      const prior = anchors[anchors.length-2];
      // A newly accepted turn remounts the canvas at its precise anchor.
      turnFrom = prior && a.progress<1e-6 ? Math.atan2(p.y-prior.y,p.x-prior.x)
        : stateKey ? lastHeading : heading;
      entered = t;
      stateKey = key;
    }
    const age = animated ? (t-entered)*motion.speed : Infinity;
    const turn = heading-turnFrom;
    // Once moving, only the current course determines the bow; a slow easing
    // would make a fast ship move sideways after a waypoint or diversion.
    lastHeading = flying || legacy ? heading : turnFrom + Math.atan2(Math.sin(turn),Math.cos(turn))*easeOut(age/320);
    const wave = waiting && motion.space && motion.shine ? Math.min(1,age/1050) : 1;
    const pulse = animated ? Math.sin(t*.004*motion.orbitSpeed) : 0;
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
    ctx.strokeStyle = light ? "#376d9229" : "#a2dcff1c";
    ctx.lineWidth = 1;
    for (let i = 1; !closeUp && i <= 4; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, i * 80, 0, 7);
      ctx.stroke();
    }
    const start = project(p), end = project(q);
    // Solid history follows the actual maneuver chain. The broken line
    // ahead ends at the pending decision; no implied visit beyond that point.
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = light ? "#08787a" : "#6eead799";
    ctx.beginPath();
    for (const anchor of anchors) {
      const v = project(anchor);
      ctx.lineTo(v.x,v.y);
    }
    ctx.lineTo(cx,cy);
    ctx.stroke();
    for (let i=1;i<anchors.length;i++) {
      const v = project(anchors[i]);
      ctx.fillStyle = light ? "#086967" : "#b0fff1";
      ctx.fillRect(v.x-2,v.y-2,4,4);
    }
    const target = trip?.request?.receipt.bend?.fraction ?? 1;
    const ahead = {x:start.x+(end.x-start.x)*target,y:start.y+(end.y-start.y)*target};
    const remaining = Math.hypot(ahead.x-cx,ahead.y-cy);
    ctx.strokeStyle = trip?.request ? (light?"#985619":"#ffd293cc") : (light?"#15648ecc":"#8ae6ffad");
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4,6]);
    if (flying && motion.space && animated) ctx.lineDashOffset = -((t*.016*motion.orbitSpeed)%10);
    ctx.beginPath();
    ctx.moveTo(cx,cy);
    ctx.lineTo(ahead.x,ahead.y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (remaining > 19 && (trip || rescue)) {
      ctx.beginPath();
      ctx.arc(ahead.x,ahead.y,9 + (flying ? 1.5*pulse*motion.shine : 0),0,tau);
      ctx.stroke();
      if (trip?.request) {
        ctx.fillStyle = light ? "#985619" : "#ffcd85";
        ctx.fillRect(ahead.x-2,ahead.y-2,4,4);
      }
    }
    ctx.restore();
    const labels: { x: number; y: number; half: number }[] = [
      { x: cx, y: cy + 4, half: 22 },
    ];
    ctx.font = "13px system-ui";
    ctx.textAlign = "center";
    for (const id of new Set([from, to, ...chart.keys()])) {
      const { x, y } = project(chart.get(id)!);
      if (x < 0 || x > w || y < 0 || y > h) continue;
      const key = id === from || id === to;
      if (!key && (moonById.get(id)?.radiusKm ?? Infinity) < 1000) continue;
      ctx.fillStyle = key
        ? light?"#00608e":"#87edff"
        : id === "jupiter"
          ? "#e9ac76"
          : light?"#547797":"#bccde5";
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
      if (!names.has(id)) {
        const text=title(id);
        names.set(id,{text,half:ctx.measureText(text).width/2+5});
      }
      const {text,half}=names.get(id)!;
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
        if (closeUp || light) {
          ctx.strokeStyle = light ? "#f3faff" : "#040917";
          ctx.lineWidth = 3;
          ctx.strokeText(text, tx, ty);
        }
        ctx.fillStyle = light ? (key?"#073758":"#274b69") : closeUp || key ? "white" : "#b9c8e2";
        ctx.fillText(text, tx, ty);
        break;
      }
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = light?"#026977":"#7af3df";
    ctx.lineWidth = 1.5;
    if (trip || legacy || (rescue && a.from !== a.to)) {
      beacon(ctx,lastHeading,flying,waiting,changing,pulse,wave);
    } else if (closeUp && !rescue && index >= 0) {
      ctx.beginPath();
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
    } else {
      ctx.beginPath();
      ctx.arc(0,0,14,0,tau);
      ctx.stroke();
    }
    ctx.restore();
    if (zoom!==targetZoom || wave<1 || (turn!==0 && age<320) || (flying && !motion.reduce)) {
      requestDraw();
    } else if (flying || (rescue && a.ratio<1)) {
      // Even with decorative motion disabled, telemetry must remain current.
      timer = window.setTimeout(requestDraw,motion.reduce ? 400 : 200);
    }
    if (legacy) {
      write(tag + tr(" · 旧版航程 · 已保存进度 ", " · Legacy voyage · Saved progress ") +
        (legacy.leg + 1) + "/" + legacy.legs + "  " + title(a.from) + " → " + title(a.to) +
        "  " + Math.floor(a.ratio * 100) + "%");
      return;
    }
    if (rescue) {
      write(tag + tr(" · 救援单 #"," · Rescue #") + rescue.id + " · " +
        (a.ratio===1 ? tr("待确认 · ","Pending · ") : "") +
        title(a.from) + (a.from===a.to ? "" : " → "+title(a.to)) + " · " + Math.floor(a.ratio*100) + "%");
      return;
    }
    const state = trip
      ? changing ? tr("等待执行改航","Change ready")
      : a.ratio >= 1
        ? tr("待确认抵达", "Arrival pending")
        : stage === "stop" ? tr("到站待继续", "At stop")
        : trip.paused
          ? tr("已暂停", "Paused")
          : trip.request ? tr("改航已排队","Reroute queued")
          : tr("航行中", "En route")
      : tr("停靠", "Docked");
    write(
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
          (bends.length ? tr("转向点","Turn point") : title(a.from)) +
          " → " +
          title(a.to) +
          "  " +
          Math.floor(a.ratio * 100) +
          "%"
        : title(dock)));
  }
  function write(text: string) {
    if (status.textContent!==text) status.textContent=text;
  }
  const observer = new ResizeObserver(([entry])=>{
    w=entry.contentRect.width;
    h=entry.contentRect.height;
    requestDraw();
  });
  observer.observe(canvas);
  const viewport = new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    requestDraw();
  });
  viewport.observe(canvas);
  const preferences = new MutationObserver(requestDraw);
  preferences.observe(document.documentElement,{attributes:true,attributeFilter:["data-motion","data-spatial","data-theme"]});
  document.addEventListener("visibilitychange",requestDraw);
  return () => {
    disposed=true;
    stopDrawing();
    document.removeEventListener("visibilitychange",requestDraw);
    preferences.disconnect();
    viewport.disconnect();
    observer.disconnect();
    canvas.onpointerdown = canvas.onpointermove = canvas.onlostpointercapture = canvas.onwheel = null;
  };
}
