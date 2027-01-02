import { durationText } from "./flight-strip";
import { navigateFromIsland, flightSource } from "./island-actions.ts";
import { openCourse } from "./course-view";
import { approveBypass, changeNextLane, journey, sampleCourse, speedTable, type Profile } from "../core/solar-course";
import { orbitalView } from "./orbital-view";
import { satellites, moonById, radiusKm } from "../data/solar";
import { enterHarbor } from "./transitions";
import { solarLeg } from "../core/voyage-link";
import { departOfficial } from "../core/operations-db";
import { headingDeg } from "../core/track";
import { stopEditor } from "./stops";
import { commander, nextLeg, requestChange, validTrip } from "../core/itinerary";
import { loadAccount } from "../core/account";
import { advance, frameOf, type FlightState } from "../core/flight";
import { HOME, loadNavigation } from "../core/navigation";
import { recoverArrival, arriveVoyage, loadBook, saveBook, startVoyage } from "../core/orders";
import { layoutSystem } from "../core/system";
import { findTarget, targetsFor } from "../data/systems";
import { isEnglish } from "./lang";
import { locateSimulation, focusSearchObject } from "./route";
import { starName as objectName } from "./voyage-labels";
import "./harbor.css";

const l = (zh: string, en: string) => isEnglish() ? en : zh;
const owner = () => loadAccount().accountNo || "guest";
type Point = { x: number; y: number };

export const joveBands = [
  [0, "#79615f"], [0.22, "#edd6bb"], [0.32, "#ae6e54"], [0.45, "#ffebd2"],
  [0.68, "#bd7855"], [0.78, "#efd9bb"], [1, "#584749"],
] as const;
export const joveRadius = 52;

// The close-up expands the Jovian moons for legibility. Positions are schematic.
export function solarChart() {
  const layout = layoutSystem("sun", targetsFor("sun"), { width: 2400, height: 2400 }, {});
  const points = new Map<string, Point>(layout.bodies.map(b => [b.id, b]));
  points.set("sun", layout.center);
  // Give additional satellites space outside their parent. Preserve the familiar
  // anchors of the four Galileans and HOME used by the port and fleet locator.
  for (const moon of satellites) {
    const host = points.get(moon.planet)!;
    const spread = moon.planet === "jupiter" ? 102 : moon.planet === "saturn" ? 80 : 34;
    const r = spread + 23 * Math.log1p(moon.axisKm / 140000);
    const angle = moon.no * 2.39996323;
    points.set(moon.id, {x:host.x + r*Math.cos(angle), y:host.y + r*Math.sin(angle)});
  }
  const j = points.get("jupiter")!;
  for (const [id, x, y] of [
    [HOME, 114, -36], ["io", -136, -68], ["europa", 94, 103],
    ["ganymede", -139, 90], ["callisto", 232, 54],
  ] as const) points.set(id, { x: j.x + x, y: j.y + y });
  return points;
}

export function initHarbor(): () => void {
  const dialog = document.createElement("dialog");
  dialog.id = "harbor";
  dialog.innerHTML = `<header><strong></strong><button id="leave-port">×</button></header>
    <div id="home-scene" hidden>
      <img loading="lazy" src="/jupiter-home.png" alt="" draggable="false">
      <span class="home-beacon"></span><span></span><span></span>
    </div>
    <svg xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="jove" x2="0" y2="1">
        ${joveBands.map(([offset,color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join("")}</linearGradient></defs>
      <g id="bodies"></g><path id="course" stroke="#81dfff" stroke-dasharray="6 6" fill="none"/>
      <path id="vessel" d="M0 -16 L10 11 L0 6 L-10 11Z" stroke="#fff" fill="#33bce8"/>
    </svg><footer><output></output><div id="official-stops"></div><div><button id="track"></button><button id="port"></button>
      <select id="destination"></select><button id="nav-open">2.5D 导航</button><button id="depart"></button></div>
      <div id="divert"><select id="redirect"></select><button id="change-course"></button></div></footer>`;
  document.body.append(dialog);
  const get = (s: string) => dialog.querySelector<HTMLElement>(s)!;
  const starName = (id:string) => id === HOME ? l("母港", "Home port") : objectName(id);
  const scene = get("#home-scene");
  const sky = scene.querySelector("img")!;
  const [beacon, jupiter, europa] = scene.querySelectorAll("span");
  // C06 artwork has fixed pixel anchors. Keep its camera separate from flight coordinates.
  function layoutScene() {
    const w = scene.clientWidth, h = scene.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(Math.max(w / 1672, h / 941), (h - 32) / 450, w / 900);
    const left = Math.max(w - 1672 * scale, Math.min(0, w / 2 - 710 * scale));
    const x = w > 1672 * scale ? (w - 1672 * scale) / 2 : left;
    const y = Math.min(0, Math.max(h - 941 * scale, (h - 26) / 2 - 582 * scale));
    sky.style.width = 1672 * scale + "px";
    sky.style.left = x + "px";
    sky.style.top = y + "px";
    for (const [label, px, py] of [[beacon, 668, 409], [jupiter, 509, 807], [europa, 1065, 596]] as const) {
      label.style.left = x + px * scale + "px";
      label.style.top = y + py * scale + "px";
    }
  }
  new ResizeObserver(layoutScene).observe(scene);
  function showPort(visible: boolean) {
    scene.hidden = !visible;
    svg.style.display = visible ? "none" : "";
    get("strong").textContent = visible ? l("母港 · 木星近景", "Home port · Jupiter")
      : (simulation ? l("模拟星舰", "Simulation ship") : l("正式星舰", "My ship"))
        + l(" · 太阳系示意图", " · Solar schematic");
    get("#port").setAttribute("aria-pressed", String(visible));
    if (visible) {
      tracking = false;
      get("#track").setAttribute("aria-pressed", "false");
      beacon.textContent = l("母港", "Home port");
      jupiter.textContent = starName("jupiter");
      europa.textContent = starName("europa");
      layoutScene();
    }
  }
  const svg = dialog.querySelector("svg")!;
  const select = dialog.querySelector("select")!;
  const action = dialog.querySelector<HTMLButtonElement>("#depart")!;
  const status = dialog.querySelector("output")!;
  const ship = dialog.querySelector("#vessel")!;
  const course = dialog.querySelector("#course")!;
  const points = solarChart();
  let position: Point, origin: string, destination: string;
  const divert = get("#divert");
  const change = get("#change-course");
  const redirect = dialog.querySelector<HTMLSelectElement>("#redirect")!;
  const editor = get("#official-stops");
  let stops: string[] = [], leg = 0, pending = "", proposed = "";
  // Keep the unlaunched draft when closing the chart in this window.
  let draft: { account: string; origin: string; destination: string; stops: string[] } | null = null;
  const path = () => [origin, ...stops, destination];
  let approach: {x:number;y:number}|undefined;
  let tracking = false, simulation = false, planned = false;
  let flight: FlightState | null = null;
  let profile: Profile | undefined, progress: number[] | undefined;
  let navigator: ReturnType<typeof openCourse> | undefined;
  const navButton = dialog.querySelector<HTMLButtonElement>("#nav-open")!;
  const notify = (done=false) => {
    if (flight && profile) navigator?.update(leg, flight.t, !!raf, profile.rate, done);
  };
  let id = "", account = "", raf = 0, previous = 0;
  // Two windows can hold the same leg at different positions. Compare the
  // persisted order, never the live clock, and ignore history-only edits.
  let savedOrder = "";
  function saveFlight(book: ReturnType<typeof loadBook>) {
    const result = saveBook(book);
    savedOrder = JSON.stringify(result.current);
    return result;
  }
  function discardStaleFlight(current: ReturnType<typeof loadBook>["current"]) {
    if (!flight || simulation || JSON.stringify(current) === savedOrder) return false;
    cancelAnimationFrame(raf);
    raf = 0;
    flight = null; // Closing the navigation window also invokes stop().
    profile = undefined;
    invalidateStripOrder();
    navigator?.close();
    dialog.close();
    return true;
  }
  let courseIds: string[] = [];
  let lastFollow = 0;
  let labels: { text: SVGTextElement; id: string; p: Point; half: number; r: number }[] = [];
  const camera = orbitalView(svg, () => { tracking = false; draw(); }, () => {
    camera.reset(position);
    tracking = true;
    draw();
  });

  function preview() {
    const route = path().map(id => points.get(id)!);
    const xs = route.map(p => p.x), ys = route.map(p => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    const w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    const scale = Math.max(.05, Math.min(1.6, (svg.clientWidth-128)/(w||1), (svg.clientHeight-114)/(h||1)));
    tracking = false;
    camera.reset({x:x+w/2, y:y+h/2}, scale);
  }
  function draw() {
    if (!dialog.open || !position || !scene.hidden) return;
    const w = svg.clientWidth, h = svg.clientHeight;
    const route = path();
    const a = points.get(route[leg]), b = points.get(route[leg+1]);
    if (tracking) {
      let scale = camera.scale, aim = position;
      if (flight && a && b) {
        const now = performance.now(), dt = Math.min(100, now-lastFollow);
        lastFollow = now;
        const remaining = Math.hypot(position.x-b.x, position.y-b.y);
        const desired = Math.min(2.4, Math.max(.34, Math.min(w,h)*.69/(remaining+48)));
        scale += (desired-scale)*(1-Math.exp(-dt/360));
        // Lead the vessel by at most 18% of the shorter viewport dimension.
        // Taper the offset on arrival, including on short moon-to-moon legs.
        const lead = Math.min(.25, .18*Math.min(w,h)/(scale*(remaining+1)));
        aim = {x:position.x+(b.x-position.x)*lead,y:position.y+(b.y-position.y)*lead};
      }
      camera.center(aim, 0, scale);
    }
    const project = camera.projection();
    const important = new Set([...route, pending, ...courseIds]);
    const used: {x:number; y:number; half:number}[] = [];
    // Destinations and waypoints win collisions. Small satellites stay available
    // in the planner at any scale, and reappear on the chart as it zooms in.
    const magnification = Math.pow(camera.scale, camera.scale < 1 ? .84 : .53);
    const planets = labels.filter(l=>l.r>9).map(l=>({...project(l.p), radius:l.r*magnification}));
    for (const {text, id:key, p, half, r} of labels) {
      const group = text.parentElement!;
      const {x,y} = project(p);
      const moon = moonById.get(key);
      const priority = important.has(key);
      const size = Math.max(priority ? 4 : 1.8, r*magnification);
      const hidden = x < -size || x > w+size || y < -size || y > h+size ||
        (moon && !priority && (camera.scale < .44 || moon.radiusKm < 1000 && camera.scale < 1.75));
      group.style.display = hidden ? "none" : "";
      if (hidden) continue;
      group.setAttribute("transform", "translate("+x+" "+y+")");
      const disc = text.previousElementSibling!;
      disc.setAttribute("r", String(size));
      disc.setAttribute("stroke", priority ? "#71f4ec" : "none");
      const u = Math.max(half, Math.min(x,w-half));
      const candidates = [y+size+22,y-size-12,y+size+41,y-size-31];
      const free = candidates.find(v => v>10 && v<h-6 &&
        !used.some(l => Math.abs(u-l.x)<half+l.half+5 && Math.abs(v-l.y)<18) &&
        !planets.some(p => Math.hypot(Math.max(0,Math.abs(p.x-u)-half),p.y-v)<p.radius+7));
      const v = free ?? (y + size + 30 > h ? candidates[1] : candidates[0]);
      const show = priority || (free!==undefined && (!moon || moon.radiusKm>=1000 || camera.scale>=4));
      text.style.display = show ? "" : "none";
      if (!show) continue;
      text.setAttribute("x", String(u-x));
      text.setAttribute("y", String(v-y));
      used.push({ x:u, y:v, half });
    }
    const line = courseIds.map(key => project(points.get(key)!));
    course.setAttribute("d", line.length ? "M"+line.map(p=>p.x+","+p.y).join(" L") : "");
    const vessel = project(position);
    const bearing = flight && a && b ? headingDeg(project(a),project(b))
      : line.length>1 ? headingDeg(line[0],line[1])
      : approach ? headingDeg(project(approach),vessel) : 0;
    ship.setAttribute("transform", "translate("+vessel.x+" "+vessel.y+") rotate("+bearing+")");
    get("#track").setAttribute("aria-pressed", String(tracking));
  }
  new ResizeObserver(draw).observe(svg);
  get("#track").onclick = () => { showPort(false); tracking = true; draw(); };
  get("#port").onclick = () => {
    showPort(true);
    tracking = false;
    camera.reset(points.get("jupiter")!);
    if (!flight && !simulation && origin !== HOME) {
      select.value = HOME;
      select.onchange?.(new Event("change"));
    }
    draw();
  };

  function controls() {
    const active = !!flight;
    navButton.hidden = simulation || (active && !profile);
    navButton.disabled = !active && !validTrip(path());
    select.hidden = simulation || active;
    action.hidden = simulation;
    editor.hidden = simulation || active;
    if (!editor.hidden) stopEditor(editor, [...points.keys()], stops, next => {
      stops = next;
      planned = false;
      controls();
    });
    divert.hidden = simulation || !active || !!raf || !!pending;
    if (!divert.hidden) {
      redirect.ariaLabel = l("新终点", "New destination");
      redirect.replaceChildren(new Option(l("选择新终点", "New destination"), ""),
        ...[...points.keys()].filter(key => key !== destination).map(key => new Option(starName(key), key)));
      change.textContent = commander(loadAccount()) ? l("自主改航", "Change course") : l("申请改航 · 演示审批", "Request change · Demo approval");
      proposed = "";
    }
    action.disabled = !active && !validTrip(path());
    const route = path().slice(leg).map(starName).join(" → ");
    status.textContent = simulation ? l("模拟停靠 · ", "Simulation · ") + starName(origin)
      : active || planned ? route + l(" · 正式航行 · 暂不计费", " · Official · No charge")
      : l("已停靠 ", "Docked at ") + starName(origin);
    if (!simulation && action.disabled) status.textContent += l(" · 相邻站点不能相同", " · Adjacent stops must differ");
    if (active) status.textContent += pending
      ? l(" · 本段结束后改往 ", " · After this leg, divert to ") + starName(pending)
      : raf ? l(" · 暂停后可申请改航", " · Pause to change course") : "";
    action.textContent = active ? (raf ? l("暂停", "Pause") : l("继续航行", "Resume"))
      : planned ? l("确认启航", "Confirm departure")
      : destination === HOME ? l("规划返回母港", "Plan return to HOME") : l("规划航线", "Plan route");
    plot(path().slice(leg), planned || active);
  }
  function plot(route: string[], visible: boolean) {
    courseIds = visible ? route : [];
    const key = new Set([...path(), pending, ...courseIds]);
    labels.sort((a,b) => Number(key.has(b.id)) - Number(key.has(a.id)));
    draw();
  }
  redirect.onchange = () => {
    const value = redirect.value;
    controls();
    redirect.value = value;
  };
  change.onclick = () => {
    const book = loadBook();
    if (discardStaleFlight(book.current)) return;
    if (!flight || raf || !book.current || book.current.id !== id || (book.current.legIndex ?? 0) !== leg) return;
    const result = requestChange(book.current, redirect.value, loadAccount());
    if (!result) {
      status.textContent = l("改航不可用，请检查终点、站点上限和账户。原计划保留。", "Invalid change. Check destination, stop limit and account. Route kept.");
      return;
    }
    const token = result.channel + ":" + redirect.value;
    if (proposed !== token) {
      proposed = token;
      const rest = path().slice(leg, -1);
      if (leg === stops.length) rest.push(destination);
      showPort(false);
      draw();
      plot([...rest, redirect.value], true);
      status.textContent = l("本段结束后生效 · ", "Effective after this leg · ") + [...rest, redirect.value].map(starName).join(" → ");
      change.textContent = result.channel === "captain" ? l("确认自主改航", "Confirm change") : l("确认申请 · 演示审批", "Confirm request · Demo approval");
      return;
    }
    const saved = saveFlight({ ...book, current: result.order }).current;
    if (saved?.id !== id || saved.redirect !== redirect.value) {
      status.textContent = l("改航未保存", "Change not saved");
      return;
    }
    pending = redirect.value;
    controls();
    status.textContent += result.channel === "captain" ? l(" · 舰长已确认", " · Captain confirmed") : l(" · 本地演示审批通过", " · Local demo approved");
    document.dispatchEvent(new Event("astra:orders"));
  };
  select.onchange = () => {
    destination = select.value;
    planned = false;
    controls();
  };
  function restoreFlight(seed: number, elapsed = 0) {
    const route = profile ? journey(path(),profile)[leg] : undefined;
    progress = route ? speedTable(route) : undefined;
    flight = solarLeg(path()[leg], path()[leg+1], seed + leg, elapsed,route);
    place();
  }
  function place() {
    const frame = frameOf(flight!);
    if(progress) frame.pathT=sampleCourse(progress,frame.overall);
    const a = points.get(path()[leg])!, b = points.get(path()[leg+1])!;
    position = { x: a.x + (b.x-a.x)*frame.pathT, y: a.y + (b.y-a.y)*frame.pathT };
    if (!navigator?.visible) draw();
  }
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    if (!flight) return;
    const book = loadBook();
    if (discardStaleFlight(book.current)) return;
    if (book.current?.id === id && book.current.owner === account && (book.current.legIndex ?? 0) === leg) {
      book.current.elapsed = flight.t;
      if (profile) book.current.course=profile;
      saveFlight(book);
      invalidateStripOrder();
    }
    controls();
    notify();
  }
  let checkpoint = 0;
  function tick(now: number) {
    if (!flight || !dialog.open) return;
    const dt=Math.max(0,(now-previous)/1000);
    if(profile){
      flight.t=Math.min(flight.flight.duration,flight.t+dt*profile.rate);
      flight.arrived=flight.t>=flight.flight.duration;
    } else flight = advance(flight,dt);
    previous = now;
    place();
    if (!flight.arrived) {
      notify();
      if (now - checkpoint >= 2000) {
        checkpoint = now;
        const book = loadBook();
        if (discardStaleFlight(book.current)) return;
        if (account !== owner() || book.current?.owner !== account || book.current.id !== id ||
            (book.current.legIndex ?? 0) !== leg) return dialog.close();
        book.current.elapsed = flight.t;
        if (profile) book.current.course=profile;
        saveFlight(book);
      }
      raf = requestAnimationFrame(tick);
      return;
    }
    raf = 0;
    const book = loadBook();
    if (discardStaleFlight(book.current)) return;
    if (book.current?.id !== id || book.current.owner !== owner() || loadNavigation().dock !== origin) {
      dialog.close();
      return;
    }
    if ((book.current.legIndex ?? 0) !== leg) return dialog.close();
    if(profile)book.current.course=profile;
    const next = nextLeg(book.current);
    if (next) {
      if (!validTrip([next.fromId, ...(next.waypoints ?? []), next.toId])) {
        controls();
        status.textContent = l("航线数据无效，已暂停", "Invalid route. Flight paused.");
        return;
      }
      const saved = saveFlight({ ...book, current: next }).current;
      if (saved?.id !== id || saved.legIndex !== next.legIndex) {
        controls();
        status.textContent = l("航段未保存，请重试", "Leg not saved. Retry.");
        return;
      }
      stops = next.waypoints!;
      leg++;
      destination = next.toId;
      pending = "";
      restoreFlight(next.createdAt);
      document.dispatchEvent(new Event("astra:orders"));
      previous = now;
      raf = requestAnimationFrame(tick);
      notify();
      controls();
      return;
    }
    const done = arriveVoyage(book, Date.now());
    const saved = saveFlight(done);
    if (saved.current || saved.history[0]?.id !== id || loadNavigation().dock !== destination) {
      status.textContent = l("停靠保存失败，请重试", "Dock save failed. Retry.");
      action.textContent = l("重试", "Retry");
      return;
    }
    document.dispatchEvent(new Event("astra:orders"));
    notify(true);
    approach = points.get(path()[leg]);
    flight = null;
    profile = undefined;
    planned = false;
    stops = [];
    leg = 0;
    origin = destination;
    select.value = destination = origin === HOME ? "europa" : HOME;
    controls();
  }
  let starting = false;
  action.onclick = () => depart();
  async function depart() {
    if (starting) return;
    if (raf) return stop();
    const book = loadBook();
    if (discardStaleFlight(book.current)) return;
    if (flight && !book.current && book.history[0]?.id === id && book.history[0].status === "arrived") {
      if (!recoverArrival()) {
        status.textContent = l("无法同步停靠点，请检查存储空间后重试", "Check storage and retry dock sync");
        return;
      }
      dialog.close();
      open("ship");
      return;
    }
    if (owner() !== account || loadNavigation().dock !== origin) return dialog.close();
    if (!flight) {
      if (book.current) {
        status.textContent = l("请先处理当前航程订单", "Finish the existing voyage first");
        return;
      }
      if (!planned) {
        showPort(false);
        planned = true;
        preview();
        controls();
        return;
      }
      const route = JSON.stringify(path());
      starting = true;
      action.disabled = true;
      try {
        await departOfficial(account, origin, () => {
          if (!dialog.open || simulation || !planned || JSON.stringify(path()) !== route)
            throw Error(l("航线已变化，请重新规划", "Route changed. Plan again."));
          const next = startVoyage(loadBook(), { fromId: origin, toId: destination, waypoints: stops,
            owner: account, mode: "official", planKind: "solar", course:profile }, Date.now());
          saveFlight(next);
          id = next.current!.id;
          if (loadBook().current?.id !== id)
            throw Error(l("订单未保存，未启航", "Order save failed. Still docked."));
          draft = null;
          restoreFlight(next.current!.createdAt);
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        const parts = message.split(" / ");
        status.textContent = isEnglish() ? parts[1] ?? message : parts[0];
        return;
      } finally {
        starting = false;
        action.disabled = !flight && !validTrip(path());
      }
      if (!dialog.open || !flight || owner() !== account) return;
      document.dispatchEvent(new Event("astra:orders"));
    } else if (book.current?.id !== id || book.current.owner !== account) return dialog.close();
    showPort(false);
    tracking = true;
    previous = performance.now();
    raf = requestAnimationFrame(tick);
    controls();
    notify();
  }
  function showNavigation() {
    if (!dialog.open || starting || simulation || (flight && !profile) || !validTrip(path()) || navigator?.visible) return;
    const activePath=()=>pending ? [...path().slice(0,leg===stops.length?undefined:-1),pending] : path();
    navigator = openCourse(path(), {
      live:()=>flight&&profile ? {leg,elapsed:flight.t,playing:!!raf,
        path:activePath(),profile} : null,
      async launch(next, settings){
        if (!dialog.open || starting || flight || owner()!==account || next[0]!==origin ||
            !validTrip(next) || loadBook().current) return "请先处理已有航程或重新核对出发点";
        stops=next.slice(1,-1);
        select.value=destination=next[next.length-1];
        profile=settings;
        planned=true;
        showPort(false);
        controls();
        await depart();
        if(!flight) {
          profile=undefined;
          return status.textContent || "无法启航，请检查停靠点";
        }
        return undefined;
      },
      divertLane:(index,lane,upcoming)=>{
        if(!profile||!flight||index!==leg||account!==owner())return false;
        const route=activePath();
        const next=upcoming?changeNextLane(route,profile,leg,lane):approveBypass(route,profile,leg,flight.t,lane);
        const book=loadBook();
        if(discardStaleFlight(book.current))return false;
        if(!next||book.current?.id!==id||book.current.owner!==account||(book.current.legIndex??0)!==leg)return false;
        const saved=saveFlight({...book,current:{...book.current,course:next,elapsed:flight.t}});
        const course=saved.current?.course;
        if(saved.current?.id!==id||!course)return false;
        if(upcoming?journey(route,course)[leg+1]?.laneId!==lane:!course.bypasses?.includes(leg))return false;
        profile=course;
        document.dispatchEvent(new Event("astra:orders"));
        return true;
      },
      pause:stop,
      resume:()=>{if(flight&&!raf) void depart()},
      rate:rate=>{
        if(!profile||!flight)return;
        profile={...profile,rate};
        const book=loadBook();
        if(discardStaleFlight(book.current))return;
        if(book.current?.id===id && book.current.owner===account) {
          book.current.course=profile;
          book.current.elapsed=flight.t;
          saveFlight(book);
        }
        notify();
      }
    });
  }
  navButton.onclick=showNavigation;
  dialog.onclose=()=>navigator?.close();
  function closePreview() {
    if (!simulation && !flight) draft = { account, origin, destination, stops: [...stops] };
    stop();
  }
  dialog.oncancel = closePreview;
  get("#leave-port").onclick = () => { closePreview(); dialog.close(); };
  window.addEventListener("pagehide", stop);
  document.addEventListener("visibilitychange", () => { if (document.hidden && raf) stop(); });

  function open(view: "ship" | "port" | "sim", target?: string) {
    simulation = view === "sim";
    if (simulation && locateSimulation()) return;
    if (!recoverArrival()) {
      window.alert(l("存档尚未同步，请检查存储空间后重试", "Storage sync pending. Check storage and retry."));
      return;
    }
    const nav = loadNavigation();
    account = owner();
    const order = loadBook().current;
    savedOrder = JSON.stringify(order);
    const live = !simulation && order?.mode === "official" && order.owner === account ? order : null;
    const dock = simulation ? nav.simulatedDock : nav.dock;
    if (dock && !points.has(dock)) {
      focusSearchObject(findTarget(dock)?.starId ?? dock);
      document.dispatchEvent(new CustomEvent("astra:inspect", { detail: dock }));
      return;
    }
    stops = [];
    leg = 0;
    pending = "";
    origin = dock ?? HOME;
    approach = undefined;
    position = points.get(origin)!;
    tracking = view !== "port" && !!dock;
    camera.reset(points.get("jupiter")!);
    flight = null;
    profile = undefined;
    planned = false;
    showPort(false);
    get("#leave-port").ariaLabel = l("关闭并暂停航行", "Close and pause");
    get("#track").textContent = simulation ? l("模拟舰位", "Simulation") : l("返回星舰", "My ship");
    get("#track").hidden = !dock;
    get("#port").textContent = l("返回母港", "Home port");
    select.ariaLabel = l("目的地", "Destination");
    select.replaceChildren(...Array.from(points.keys(), key => new Option(starName(key), key)));
    destination = target && points.has(target) ? target : origin === HOME ? "europa" : HOME;
    if (!simulation && !order && draft?.account === account && draft.origin === origin) {
      stops = [...draft.stops];
      if (!target && view === "ship") destination = draft.destination;
    }
    if (live && live.fromId === origin && validTrip([origin, ...(live.waypoints ?? []), live.toId])) {
      stops = live.waypoints ?? [];
      leg = live.legIndex ?? 0;
      pending = live.redirect ?? "";
      id = live.id;
      destination = live.toId;
      profile=live.course;
      restoreFlight(live.createdAt, live.elapsed);
    }
    select.value = destination;
    ship.setAttribute("visibility", dock ? "visible" : "hidden");
    labels = [];
    get("#bodies").innerHTML = Array.from(points, ([key, p]) => {
      const jupiter = key === "jupiter";
      const km = radiusKm(key);
      const r = jupiter ? joveRadius : key === "sun" ? 61 : !km ? 6
        : moonById.has(key) ? Math.max(2.5, 6*Math.sqrt(km/2600)) : 15*Math.sqrt(km/6371);
      return `<g transform="translate(${p.x} ${p.y})"><circle r="${r}" fill="${jupiter ? "url(#jove)" : key === HOME ? "#57eeeb" : "#d2dbef"}"/><text y="${r+22}" text-anchor="middle" fill="white">${starName(key)}</text></g>`;
    }).join("");
    dialog.showModal();
    const bodies = [...points.entries()];
    labels = Array.from(svg.querySelectorAll<SVGTextElement>("#bodies text"), (text, i) => ({
      text, id:bodies[i][0], p: bodies[i][1], half: text.getComputedTextLength()/2 + 6,
      r: Number(text.previousElementSibling!.getAttribute("r")),
    }));
    controls();
    if (target && !flight && !simulation) preview();
    draw();
    if (view === "port") {
      showPort(true);
      enterHarbor(dialog,scene);
    }
    if (!dock) status.textContent = l("暂无模拟停靠记录", "No simulation dock yet");
    if (!simulation && order && !live) status.textContent += l(" · 另有进行中订单", " · Existing voyage");
  }

  // Read the persisted order after closing the map. A visible bridge can
  // supply a more precise position than the two-second checkpoint.
  let lastOrder:ReturnType<typeof loadBook>["current"];
  let stale=true,who="";
  let prepared:{order:NonNullable<typeof lastOrder>;settings:Profile;index:number;
    legs:ReturnType<typeof journey>;table?:number[];seconds:number}|undefined;
  function invalidateStripOrder(){stale=true}
  document.addEventListener("astra:orders",invalidateStripOrder);
  window.addEventListener("storage",event=>{
    if(event.key!==null&&event.key!=="astra:orders")return;
    invalidateStripOrder();
    if(flight&&!simulation)discardStaleFlight(loadBook().current);
  });
  window.addEventListener("focus",invalidateStripOrder);
  flightSource("public",()=>{
    const user=owner();
    if(user!==who||stale){
      who=user;lastOrder=loadBook().current;stale=false;
      prepared=undefined;
    }
    const order=lastOrder;
    if(!order||order.owner!==user||order.mode!=="official"||order.status!=="flying"||!order.course)return;
    const here=dialog.open&&!simulation&&order.id===id&&!!flight;
    const i=here?leg:order.legIndex??0;
    const settings=here&&profile?profile:order.course;
    if(!prepared||prepared.order!==order||prepared.settings!==settings||prepared.index!==i){
      const route=[order.fromId,...(order.waypoints??[]),order.toId];
      if(order.redirect)route.splice(i===route.length-2?route.length:route.length-1,1,order.redirect);
      if(!validTrip(route)||i>=route.length-1)return;
      const legs=journey(route,settings);
      prepared={order,settings,index:i,legs,
        seconds:legs.slice(i).reduce((n,v)=>n+v.seconds,0)};
    }
    const {legs,seconds}=prepared;
    const current=legs[i];
    const t=here?flight!.t:order.elapsed??0;
    const fraction=Math.min(1,t/current.seconds);
    const paused=!here||!raf;
    let km=0;
    if(!paused){
      const table=progress??(prepared.table??=speedTable(current));
      const sample=Math.min(511,Math.floor(fraction*512));
      km=(table[sample+1]-table[sample])*512*current.km/(current.days*86400);
    }
    const remaining=seconds-t;
    const act=(play:boolean,locate:boolean)=>{
      const run=()=>{
        const latest=loadBook().current;
        if(owner()!==user||latest?.id!==order.id||latest.owner!==user||
          latest.status!=="flying"||latest.mode!=="official"||(latest.legIndex??0)!==i)return;
        if(!dialog.open)open("ship");
        if(!dialog.open||!flight||id!==order.id||leg!==i)return;
        if(locate){showPort(false);tracking=true;showNavigation()}
        if(play&&paused&&!raf)void depart();
        else if(play&&!paused&&raf)stop();
      };
      if(here&&!document.querySelector("dialog[open]:not(#harbor)"))run();
      else navigateFromIsland(run);
    };
    return {key:"public:"+user+":"+order.id+":"+i,
      title:(paused?l("已暂停","Paused"):l("航行中","Sailing"))+" · "+(i+1)+"/"+legs.length+" "+starName(current.to),
      speed:(paused?"0":km.toFixed(1))+" km/s",eta:durationText(remaining/settings.rate),
      progress:fraction,paused,locate:()=>act(false,true),toggle:()=>act(true,!here)};
  });

  document.getElementById("sim-ship")!.onclick = () => open("sim");
  document.getElementById("home-port")!.onclick = () => open("port");
  document.addEventListener("astra:solar-map", e => {
    const {id:target,stops:via}=(e as CustomEvent<{id:string;stops:string[]}>).detail;
    open("ship",target);
    if(!dialog.open || simulation || loadBook().current)return;
    stops=via.filter((v,i)=>i>0 || v!==origin);
    controls();
    if(validTrip(path()))showNavigation();
  });
  document.addEventListener("astra:solar", e => open("ship", (e as CustomEvent<string>).detail));
  return () => open("ship");
}
