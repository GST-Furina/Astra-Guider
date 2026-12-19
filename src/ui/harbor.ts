import { loadAccount } from "../core/account";
import { advance, buildSystemFlight, frameOf, initialState, type FlightState } from "../core/flight";
import { HOME, loadNavigation, recordArrival } from "../core/navigation";
import { arriveVoyage, loadBook, saveBook, startVoyage } from "../core/orders";
import { layoutSystem } from "../core/system";
import { findTarget, targetsFor } from "../data/systems";
import { isEnglish } from "./lang";
import { locateSimulation, focusSearchObject } from "./route";
import { starName } from "./voyage-labels";
import "./harbor.css";

const l = (zh: string, en: string) => isEnglish() ? en : zh;
const owner = () => loadAccount().accountNo || "guest";
type Point = { x: number; y: number };

// The close-up expands the Jovian moons for legibility. Positions are schematic.
function solarChart() {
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

export function initHarbor(): void {
  const dialog = document.createElement("dialog");
  dialog.id = "harbor";
  dialog.innerHTML = `<header><strong></strong><button id="leave-port">×</button></header>
    <svg xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="jove" x2="0" y2="1">
        <stop stop-color="#79615f"/><stop offset=".22" stop-color="#edd6bb"/>
        <stop offset=".32" stop-color="#ae6e54"/><stop offset=".45" stop-color="#ffebd2"/>
        <stop offset=".68" stop-color="#bd7855"/><stop offset=".78" stop-color="#efd9bb"/>
        <stop offset="1" stop-color="#584749"/></linearGradient></defs>
      <g id="bodies"></g><path id="course" stroke="#81dfff" stroke-dasharray="6 6" fill="none"/>
      <path id="vessel" d="M0 -16 L10 11 L0 6 L-10 11Z" stroke="#fff" fill="#33bce8"/>
    </svg><footer><output></output><div><button id="track"></button><button id="port"></button>
      <select></select><button id="depart"></button></div></footer>`;
  document.body.append(dialog);
  const get = (s: string) => dialog.querySelector<HTMLElement>(s)!;
  const svg = dialog.querySelector("svg")!;
  const select = dialog.querySelector("select")!;
  const action = dialog.querySelector<HTMLButtonElement>("#depart")!;
  const status = dialog.querySelector("output")!;
  const ship = dialog.querySelector("#vessel")!;
  const course = dialog.querySelector("#course")!;
  const points = solarChart();
  let center: Point, position: Point, origin: string, destination: string;
  let tracking = false, simulation = false, planned = false;
  let flight: FlightState | null = null;
  let id = "", account = "", raf = 0, previous = 0;
  let drag: Point | null = null;

  function draw() {
    if (!dialog.open || !center) return;
    if (tracking) center = position;
    const w = svg.clientWidth, h = svg.clientHeight;
    svg.setAttribute("viewBox", [center.x - w/2, center.y - h/2, w, h].join(" "));
    ship.setAttribute("transform", `translate(${position.x} ${position.y})`);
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
  get("#track").onclick = () => { tracking = true; draw(); };
  get("#port").onclick = () => {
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
    action.disabled = !active && destination === origin;
    const route = starName(origin) + " → " + starName(destination);
    status.textContent = simulation ? l("模拟停靠 · ", "Simulation · ") + starName(origin)
      : active || planned ? route + l(" · 正式航行 · 暂不计费", " · Official · No charge")
      : l("已停靠 ", "Docked at ") + starName(origin);
    action.textContent = active ? (raf ? l("暂停", "Pause") : l("继续航行", "Resume"))
      : planned ? l("确认启航", "Confirm departure")
      : destination === HOME ? l("规划返回母港", "Plan return to HOME") : l("规划航线", "Plan route");
    const a = points.get(origin)!, b = points.get(destination)!;
    course.setAttribute("d", planned || active ? `M${a.x},${a.y} L${b.x},${b.y}` : "");
    draw();
  }
  select.onchange = () => {
    destination = select.value;
    planned = false;
    controls();
  };
  function restoreFlight(seed: number, elapsed = 0) {
    const radius = (key: string) => findTarget(key === HOME ? "jupiter" : key)?.orbitAu ?? 0;
    flight = initialState(buildSystemFlight(Math.abs(radius(origin) - radius(destination)), seed,
      { from: origin, to: destination }));
    flight.t = Math.min(elapsed, flight.flight.duration);
    place();
  }
  function place() {
    const frame = frameOf(flight!);
    const a = points.get(origin)!, b = points.get(destination)!;
    position = { x: a.x + (b.x-a.x)*frame.pathT, y: a.y + (b.y-a.y)*frame.pathT };
    draw();
  }
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    if (!flight) return;
    const book = loadBook();
    if (book.current?.id === id && book.current.owner === account) {
      book.current.elapsed = flight.t;
      saveBook(book);
    }
    controls();
  }
  function tick(now: number) {
    if (!flight || !dialog.open) return;
    flight = advance(flight, (now - previous)/1000);
    previous = now;
    place();
    if (!flight.arrived) {
      raf = requestAnimationFrame(tick);
      return;
    }
    raf = 0;
    const book = loadBook();
    if (book.current?.id !== id || book.current.owner !== owner() || loadNavigation().dock !== origin) {
      dialog.close();
      return;
    }
    const done = arriveVoyage(book, Date.now());
    recordArrival(done.history[0]);
    if (loadNavigation().dock !== destination) {
      status.textContent = l("停靠保存失败，请重试", "Dock save failed. Retry.");
      action.textContent = l("重试", "Retry");
      return;
    }
    saveBook(done);
    document.dispatchEvent(new Event("astra:orders"));
    flight = null;
    planned = false;
    origin = destination;
    select.value = destination = origin === HOME ? "europa" : HOME;
    controls();
  }
  action.onclick = () => {
    if (raf) return stop();
    const book = loadBook();
    if (owner() !== account || loadNavigation().dock !== origin) return dialog.close();
    if (!flight) {
      if (book.current) {
        status.textContent = l("请先处理当前航程订单", "Finish the existing voyage first");
        return;
      }
      if (!planned) {
        planned = true;
        controls();
        return;
      }
      const next = startVoyage(book, { fromId: origin, toId: destination, mode: "official", planKind: "solar" }, Date.now());
      next.current!.owner = account;
      saveBook(next);
      id = next.current!.id;
      if (loadBook().current?.id !== id) {
        status.textContent = l("订单未保存，未启航", "Order save failed. Still docked.");
        return;
      }
      restoreFlight(next.current!.createdAt);
      document.dispatchEvent(new Event("astra:orders"));
    } else if (book.current?.id !== id || book.current.owner !== account) return dialog.close();
    tracking = true;
    previous = performance.now();
    raf = requestAnimationFrame(tick);
    controls();
  };
  dialog.oncancel = () => stop();
  get("#leave-port").onclick = () => { stop(); dialog.close(); };
  window.addEventListener("pagehide", stop);
  document.addEventListener("visibilitychange", () => { if (document.hidden && raf) stop(); });

  function open(view: "ship" | "port" | "sim", target?: string) {
    simulation = view === "sim";
    if (simulation && locateSimulation()) return;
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
    origin = dock ?? HOME;
    position = points.get(origin)!;
    tracking = view !== "port" && !!dock;
    center = points.get("jupiter")!;
    flight = null;
    planned = false;
    get("strong").textContent = (simulation ? l("模拟星舰", "Simulation ship") : l("正式星舰", "My ship"))
      + l(" · 太阳系示意图", " · Solar schematic");
    get("#leave-port").ariaLabel = l("关闭并暂停航行", "Close and pause");
    get("#track").textContent = simulation ? l("模拟舰位", "Simulation") : l("返回星舰", "My ship");
    get("#track").hidden = !dock;
    get("#port").textContent = l("返回母港", "Home port");
    select.ariaLabel = l("目的地", "Destination");
    select.replaceChildren(...Array.from(points.keys(), key => new Option(starName(key), key)));
    destination = target && points.has(target) ? target : origin === HOME ? "europa" : HOME;
    if (live && live.fromId === origin && points.has(live.toId)) {
      id = live.id;
      destination = live.toId;
      restoreFlight(live.createdAt, live.elapsed);
    }
    select.value = destination;
    ship.setAttribute("visibility", dock ? "visible" : "hidden");
    get("#bodies").innerHTML = Array.from(points, ([key, p]) => {
      const jupiter = key === "jupiter";
      const r = jupiter ? 52 : key === "sun" ? 32 : 6;
      return `<g transform="translate(${p.x} ${p.y})"><circle r="${r}" fill="${jupiter ? "url(#jove)" : key === HOME ? "#57eeeb" : "#d2dbef"}"/><text y="${r+22}" text-anchor="middle" fill="white">${starName(key)}</text></g>`;
    }).join("");
    dialog.showModal();
    controls();
    if (!dock) status.textContent = l("暂无模拟停靠记录", "No simulation dock yet");
    if (!simulation && order && !live) status.textContent += l(" · 另有进行中订单", " · Existing voyage");
  }
  document.getElementById("my-ship")!.onclick = () => open("ship");
  document.getElementById("sim-ship")!.onclick = () => open("sim");
  document.getElementById("home-port")!.onclick = () => open("port");
  document.addEventListener("astra:solar", e => open("ship", (e as CustomEvent<string>).detail));
}
