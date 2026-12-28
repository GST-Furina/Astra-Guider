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
import { starName } from "./voyage-labels";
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
      <img src="/jupiter-home.png" alt="" draggable="false">
      <span class="home-beacon">HOME</span><span></span><span></span>
    </div>
    <svg xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="jove" x2="0" y2="1">
        ${joveBands.map(([offset,color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join("")}</linearGradient></defs>
      <g id="bodies"></g><path id="course" stroke="#81dfff" stroke-dasharray="6 6" fill="none"/>
      <path id="vessel" d="M0 -16 L10 11 L0 6 L-10 11Z" stroke="#fff" fill="#33bce8"/>
    </svg><footer><output></output><div id="official-stops"></div><div><button id="track"></button><button id="port"></button>
      <select id="destination"></select><button id="depart"></button></div>
      <div id="divert"><select id="redirect"></select><button id="change-course"></button></div></footer>`;
  document.body.append(dialog);
  const get = (s: string) => dialog.querySelector<HTMLElement>(s)!;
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
  let bearing = 0;
  let center: Point, position: Point, origin: string, destination: string;
  const divert = get("#divert");
  const change = get("#change-course");
  const redirect = dialog.querySelector<HTMLSelectElement>("#redirect")!;
  const editor = get("#official-stops");
  let stops: string[] = [], leg = 0, pending = "", proposed = "";
  // Keep the unlaunched draft when closing the chart in this window.
  let draft: { account: string; origin: string; destination: string; stops: string[] } | null = null;
  const path = () => [origin, ...stops, destination];
  let tracking = false, simulation = false, planned = false;
  let flight: FlightState | null = null;
  let id = "", account = "", raf = 0, previous = 0;
  let drag: Point | null = null;

  let labels: { text: SVGTextElement; p: Point; half: number; r: number }[] = [];
  function draw() {
    if (!dialog.open || !center || !scene.hidden) return;
    if (tracking) center = position;
    const w = svg.clientWidth, h = svg.clientHeight;
    svg.setAttribute("viewBox", [center.x - w/2, center.y - h/2, w, h].join(" "));
    // Flip labels above the body near the bottom and keep text inside the viewport.
    for (const { text, p, half, r } of labels) {
      const x = p.x - center.x + w/2, y = p.y - center.y + h/2;
      const visible = x >= 0 && x <= w && y >= 0 && y <= h;
      text.style.display = visible ? "" : "none";
      if (!visible) continue;
      text.setAttribute("x", String(Math.max(half - x, Math.min(0, w - half - x))));
      text.setAttribute("y", String(y + r + 30 > h ? -r - 10 : r + 22));
    }
    ship.setAttribute("transform", `translate(${position.x} ${position.y}) rotate(${bearing})`);
    get("#track").setAttribute("aria-pressed", String(tracking));
  }
  new ResizeObserver(draw).observe(svg);
  svg.onpointerdown = e => {
    svg.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY };
  };
  svg.onlostpointercapture = () => { drag = null; };
  svg.onpointermove = e => {
    if (!drag) return;
    tracking = false;
    center = { x: center.x + drag.x - e.clientX, y: center.y + drag.y - e.clientY };
    drag = { x: e.clientX, y: e.clientY };
    draw();
  };
  get("#track").onclick = () => { showPort(false); tracking = true; draw(); };
  get("#port").onclick = () => {
    showPort(true);
    tracking = false;
    center = points.get("jupiter")!;
    if (!flight && !simulation && origin !== HOME) {
      select.value = HOME;
      select.onchange?.(new Event("change"));
    }
    draw();
  };

  function controls() {
    const active = !!flight;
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
    draw();
  }
  function plot(route: string[], visible: boolean) {
    const line = route.map(key => {
      const point = points.get(key)!;
      return point.x + "," + point.y;
    });
    course.setAttribute("d", visible ? "M" + line.join(" L") : "");
  }
  redirect.onchange = () => {
    const value = redirect.value;
    controls();
    redirect.value = value;
  };
  change.onclick = () => {
    const book = loadBook();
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
    saveBook({ ...book, current: result.order });
    const saved = loadBook().current;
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
    flight = solarLeg(path()[leg], path()[leg+1], seed + leg, elapsed);
    place();
  }
  function place() {
    const frame = frameOf(flight!);
    const a = points.get(path()[leg])!, b = points.get(path()[leg+1])!;
    bearing = headingDeg(a, b);
    position = { x: a.x + (b.x-a.x)*frame.pathT, y: a.y + (b.y-a.y)*frame.pathT };
    draw();
  }
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    if (!flight) return;
    const book = loadBook();
    if (book.current?.id === id && book.current.owner === account && (book.current.legIndex ?? 0) === leg) {
      book.current.elapsed = flight.t;
      saveBook(book);
    }
    controls();
  }
  let checkpoint = 0;
  function tick(now: number) {
    if (!flight || !dialog.open) return;
    flight = advance(flight, (now - previous)/1000);
    previous = now;
    place();
    if (!flight.arrived) {
      if (now - checkpoint >= 2000) {
        checkpoint = now;
        const book = loadBook();
        if (account !== owner() || book.current?.owner !== account || book.current.id !== id ||
            (book.current.legIndex ?? 0) !== leg) return dialog.close();
        book.current.elapsed = flight.t;
        saveBook(book);
      }
      raf = requestAnimationFrame(tick);
      return;
    }
    raf = 0;
    const book = loadBook();
    if (book.current?.id !== id || book.current.owner !== owner() || loadNavigation().dock !== origin) {
      dialog.close();
      return;
    }
    if ((book.current.legIndex ?? 0) !== leg) return dialog.close();
    const next = nextLeg(book.current);
    if (next) {
      if (!validTrip([next.fromId, ...(next.waypoints ?? []), next.toId])) {
        controls();
        status.textContent = l("航线数据无效，已暂停", "Invalid route. Flight paused.");
        return;
      }
      saveBook({ ...book, current: next });
      const saved = loadBook().current;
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
      controls();
      return;
    }
    const done = arriveVoyage(book, Date.now());
    const saved = saveBook(done);
    if (saved.current || saved.history[0]?.id !== id || loadNavigation().dock !== destination) {
      status.textContent = l("停靠保存失败，请重试", "Dock save failed. Retry.");
      action.textContent = l("重试", "Retry");
      return;
    }
    document.dispatchEvent(new Event("astra:orders"));
    flight = null;
    planned = false;
    stops = [];
    leg = 0;
    origin = destination;
    select.value = destination = origin === HOME ? "europa" : HOME;
    controls();
  }
  let starting = false;
  action.onclick = async () => {
    if (starting) return;
    if (raf) return stop();
    const book = loadBook();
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
            owner: account, mode: "official", planKind: "solar" }, Date.now());
          saveBook(next);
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
  };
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
    bearing = 0;
    position = points.get(origin)!;
    tracking = view !== "port" && !!dock;
    center = points.get("jupiter")!;
    flight = null;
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
      restoreFlight(live.createdAt, live.elapsed);
    }
    select.value = destination;
    ship.setAttribute("visibility", dock ? "visible" : "hidden");
    get("#bodies").innerHTML = Array.from(points, ([key, p]) => {
      const jupiter = key === "jupiter";
      const r = jupiter ? joveRadius : key === "sun" ? 32 : 6;
      return `<g transform="translate(${p.x} ${p.y})"><circle r="${r}" fill="${jupiter ? "url(#jove)" : key === HOME ? "#57eeeb" : "#d2dbef"}"/><text y="${r+22}" text-anchor="middle" fill="white">${starName(key)}</text></g>`;
    }).join("");
    dialog.showModal();
    controls();
    const bodies = [...points.values()];
    labels = Array.from(svg.querySelectorAll<SVGTextElement>("#bodies text"), (text, i) => ({
      text, p: bodies[i], half: text.getComputedTextLength()/2 + 6,
      r: Number(text.previousElementSibling!.getAttribute("r")),
    }));
    draw();
    if (view === "port") {
      showPort(true);
      enterHarbor(dialog,scene);
    }
    if (!dock) status.textContent = l("暂无模拟停靠记录", "No simulation dock yet");
    if (!simulation && order && !live) status.textContent += l(" · 另有进行中订单", " · Existing voyage");
  }

  document.getElementById("sim-ship")!.onclick = () => open("sim");
  document.getElementById("home-port")!.onclick = () => open("port");
  document.addEventListener("astra:solar", e => open("ship", (e as CustomEvent<string>).detail));
  return () => open("ship");
}
