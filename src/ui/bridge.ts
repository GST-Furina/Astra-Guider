import { type StopPlan } from "../core/stop-tasks";
import { taskName, stopEditor, stopSummary } from "./stop-tasks";
import {actionArt} from "./astral";
import { isEnglish } from "./lang";
import { readStored, writeStored } from "../core/store";
import {
  available,
  display,
  locationName,
  locations,
  quote,
  type Mode,
  type State,
  type Trip,
} from "../core/operations";
import { checkCommand } from "../core/voyage-link";
import { hostStar } from "../core/locator";
import { STARS } from "../data/catalog";
import "./bridge.css";

const t = (zh: string, en: string) => (isEnglish() ? en : zh);
const loc = (id: string) => locationName(id, isEnglish());
const esc = (v: string) =>
  v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const button = (
  op: string,
  name: string,
  value: string | number = "",
  active = false,
) =>
  '<button type="button" data-op="' +
  op +
  '" data-val="' +
  value +
  '" class="' +
  (active ? "primary" : "") +
  '">' +
  name +
  "</button>";
const art = (icon:string) => '<img alt="" src="'+actionArt(({Navigation:"route",Layers:"fleet",Wallet:"wallet",UserRound:"plans",Ticket:"orders",MapPin:"locate",PanelsTopLeft:"ops"} as Record<string,string>)[icon],icon)+'">';
const number = (n: number) =>
  n.toLocaleString(isEnglish() ? "en-US" : "zh-CN", {
    maximumFractionDigits: 2,
  });
export const categories = [[0, 1, 7], [2, 3], [4, 6], [5]];
export const navGroups = [[13], [0, 7, 8], [1, 2], [4, 6], [3, 5]];
const icons = [
  "Navigation",
  "Layers",
  "Activity",
  "Star",
  "Wallet",
  "UserRound",
  "Ticket",
  "MapPin",
  "Wrench",
  "",
  "",
  "",
  "Settings",
  "PanelsTopLeft",
];
const standard = [0, 1, 2, 3];
export class Bridge {
  private key = "";
  order = standard.slice();
  wide: number[] = [];
  favorites: number[] = [];
  view = 1;
  ring = false;
  folded = false;
  auto = false;
  sort = 0;
  scope = 0;
  expanded = false;
  muted = false;
  load(owner: string) {
    this.key = "bridge-ui:" + owner;
    let config: Partial<Bridge> = {};
    try {
      config = JSON.parse(readStored(this.key) ?? "{}") ?? {};
    } catch {
      /* Invalid local preferences fall back to defaults. */
    }
    const unique = (value: unknown, allowed: number[]) =>
      Array.isArray(value)
        ? [...new Set<number>(value.filter((x) => allowed.includes(x)))]
        : [];
    const order = unique(config.order, standard);
    this.order = order.length === 4 ? order : standard.slice();
    this.wide = unique(config.wide, standard);
    this.favorites = unique(config.favorites, navGroups.flat());
    this.view = [0, 1, 2].includes(config.view ?? -1) ? config.view! : 1;
    this.ring = config.ring === true;
    this.folded = config.folded === true;
    this.auto = config.auto === true;
    this.muted = config.muted === true;
    this.sort = this.scope = 0;
    this.expanded = false;
  }
  persist() {
    const { order, wide, favorites, view, ring, folded, auto, muted } = this;
    writeStored(
      this.key,
      JSON.stringify({
        order,
        wide,
        favorites,
        view,
        ring,
        folded,
        auto,
        muted,
      }),
    );
  }
  sidebar(tab: number, tabs: string[]) {
    const groups = t(
      "工作台,出行,资产,财务,身份",
      "Workspace,Travel,Assets,Finance,Identity",
    ).split(",");
    const current = tab >= 9 && tab <= 11 ? 1 : tab;
    const row = (n: number) =>
      '<div class="bridge-link ' +
      (current === n ? "selected" : "") +
      '"><button title="' +
      tabs[n] +
      '" data-op="tab" data-val="' +
      n +
      '">' +
      art(icons[n]) +
      "<span>" +
      tabs[n] +
      "</span></button>" +
      button("pinTab", this.favorites.includes(n) ? "★" : "☆", n) +
      "</div>";
    return (
      '<nav class="opstabs">' +
      (this.favorites.length
        ? "<small>" +
          t("常用", "Pinned") +
          "</small>" +
          this.favorites.map(row).join("")
        : "") +
      navGroups
        .map(
          (ids, j) =>
            "<small>" + groups[j] + "</small>" + ids.map(row).join(""),
        )
        .join("") +
      button("autoNav", t("自动收起", "Auto-hide"), "", this.auto) +
      "</nav>"
    );
  }
  dashboard(s: State, where: string, legacy: boolean, active: string) {
    const trip = s.jobs.find((j) => j.mode !== "remote" && !j.waiting && j.boarded);
    const fleet = s.fleet;
    const service =
      (s.yardOrders?.length ?? 0) +
      (s.portOrders?.length ?? 0) +
      (s.rescues?.length ?? 0);
    const mode = legacy
      ? t("旧版航行", "Legacy flight")
      : trip
        ? trip.mode === "fold"
          ? t("折跃中", "Fold")
          : trip.mode === "gate"
            ? t("星门航行", "Gate transit")
            : t("航程跟踪", "Tracking")
        : s.rescues?.length
          ? t("救援任务", "Rescue")
          : s.yardOrders?.length
            ? t("船厂作业", "Shipyard")
            : s.loc === "home"
              ? t("木星母港", "Jovian home port")
              : t("当前位置", "Current position");
    const title = trip ? loc(trip.from) + " → " + loc(trip.to) : where;
    const amounts = [
      display(available(s)) + " CR",
      String(fleet.length),
      number(fleet.reduce((a, f) => a + f.power, 0)) + " GWh",
      String(service),
    ];
    const names = t(
      "可用资产,私人舰队,舰队电量,待办工单",
      "Available,Fleet,Fleet power,Work orders",
    ).split(",");
    const cards = this.order
      .map(
        (n) =>
          '<section draggable="true" data-card="' +
          n +
          '" class="bridge-card ' +
          (this.wide.includes(n) ? "wide" : "") +
          '">' +
          button("sizeCard", this.wide.includes(n) ? "−" : "＋", n) +
          button("moveCard", "↤", n) +
          button(
            "tab",
            art(["Wallet", "Layers", "Activity", "Wrench"][n]) +
              "<span>" +
              names[n] +
              "</span><strong>" +
              amounts[n] +
              "</strong>",
            [4, 1, 2, s.rescues?.length ? 8 : s.portOrders?.length ? 2 : 1][n],
          ) +
          "</section>",
      )
      .join("");
    return (
      '<div class="bridge-board"><div class="bridge-hero ' +
      (!legacy && !trip && s.loc === "home" ? "jovian" : "deep") +
      '"><small>ASTRA　/　' +
      mode +
      "</small><h2>" +
      esc(title) +
      "</h2><p>" +
      t("航程", "Trips") +
      "　" +
      (s.jobs.filter(j=>!j.waiting).length + Number(legacy)) +
      "　　 " +
      t("维修", "Service") +
      "　" +
      (s.yardOrders?.length ?? 0) +
      "　　 " +
      t("救援", "Rescue") +
      "　" +
      (s.rescues?.length ?? 0) +
      "</p>" +
      button("tab", t("规划出行　↗", "Plan trip　↗"), 0, true) +
      button("tab", t("查看定位", "Locate"), 7) +
      '</div><div class="bridge-cards">' +
      cards +
      "</div>" +
      active +
      "</div>"
    );
  }
  chart(route: string[]) {
    const all = [...new Set(locations)];
    const ids = all.filter((id) =>
      this.scope === 0
        ? hostStar(id) === "sun" && id !== "sun"
        : this.scope === 1
          ? STARS.some((s) => s.id === id)
          : hostStar(id) !== "sun" && !STARS.some((s) => s.id === id),
    );
    const shown = [...new Set([...ids, ...route])];
    const cols = Math.max(3, Math.ceil(Math.sqrt(shown.length * 1.5))),
      rows = Math.ceil(shown.length / cols);
    // Preserve point positions within a layer. The schematic never supplies distances.
    const point = (i: number) => ({
      x: (((i % cols) + 0.5 + 0.065 * Math.sin(i * 1.38)) * 100) / cols,
      y:
        ((Math.floor(i / cols) + 0.36 + Math.sin(i * 2.1) * 0.13) * 100) / rows,
    });
    const path = route
      .map((id) => {
        const p = point(shown.indexOf(id));
        return p.x + "," + p.y;
      })
      .join(" ");
    return (
      '<div class="bridge-chart"><div class="bridge-segments">' +
      t("太阳系,恒星,外港", "Solar,Stars,Ports")
        .split(",")
        .map((v, i) => button("scope", v, i, this.scope === i))
        .join("") +
      '</div><div class="map-scroll"><div class="chart-plane" data-width="' +
      cols * 90 +
      '" data-height="' +
      Math.max(260, rows * 60) +
      '"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="' +
      path +
      '" vector-effect="non-scaling-stroke"/></svg>' +
      shown
        .map((id, i) => {
          const p = point(i),
            v = loc(id);
          return (
            '<button title="' +
            esc(v) +
            '" class="' +
            (id === route[route.length - 1]
              ? "target"
              : route.includes(id)
                ? "via"
                : "") +
            '" data-op="point" data-val="' +
            id +
            '" data-x="' +
            p.x +
            '" data-y="' +
            p.y +
            '"><i></i><span>' +
            esc(v) +
            "</span></button>"
          );
        })
        .join("") +
      "</div></div><small>" +
      t(
        "选点示意图 · 点击设置终点，位置不代表实际距离",
        "Select a destination · schematic, not to scale",
      ) +
      "</small></div>"
    );
  }
  fares(
    s: State,
    active: boolean,
    modes: Mode[],
    names: string[],
    mode: Mode,
    i: number,
    target: string,
    stops: string[],
    offline: boolean,
    now: number,
    tasks: StopPlan[],
  ) {
    const group = categories.findIndex((list) =>
      list.includes(modes.indexOf(mode)),
    );
    const namesOfGroups = t(
      "公共,专属,私舰,调度",
      "Public,Private,Own,Dispatch",
    ).split(",");
    const choices = categories[group].map((n) => {
      try {
        checkCommand({ op: "book", mode: modes[n] }, active);
        const j = quote(s, modes[n], i, target, offline, now, stops,undefined,tasks);
        return {
          n,
          j,
          desc:
            display(j.fee) + " CR · " + j.years.toFixed(5) + t(" 年", " yr"),
        };
      } catch (e) {
        const parts = (e as Error).message.split(" / ");
        return { n, desc: isEnglish() ? (parts[1] ?? parts[0]) : parts[0] };
      }
    });
    if (this.sort)
      choices.sort((a, b) =>
        !a.j
          ? !b.j
            ? 0
            : 1
          : !b.j
            ? -1
            : this.sort === 1
              ? Number(a.j.fee - b.j.fee)
              : a.j.years - b.j.years,
      );
    return (
      '<div class="bridge-segments">' +
      namesOfGroups.map((x, n) => button("group", x, n, n === group)).join("") +
      '</div><div class="bridge-sort">' +
      t("默认,价格,耗时", "Default,Fare,Time")
        .split(",")
        .map((x, n) => button("sort", x, n, n === this.sort))
        .join("") +
      "</div>" +
      choices
        .map(({ n, j, desc }) =>
          button(
            "chooseMode",
            "<b>" +
              names[n] +
              '</b><small class="' +
              (j ? "" : "warn") +
              '">' +
              esc(desc) +
              "</small>",
            n,
            mode === modes[n],
          ),
        )
        .join("") +
      (mode === "remote"
        ? '<p class="warn">' +
          t(
            "仅调遣星舰，本人位置不变。",
            "Only the vessel moves. You stay here.",
          ) +
          "</p>"
        : "")
    );
  }
  stopList(stops: string[],plans:StopPlan[],mode:Mode,expanded:number) {
    return stops
      .map(
        (id, i) =>
          '<div draggable="true" data-stop="' +
          i +
          '"><span>⠿　' +
          (i + 1) +
          " · " +
          esc(loc(id)) +
          "</span>" +
          '<button type="button" data-op="editStop" data-val="'+i+'" aria-expanded="'+(expanded===i)+'">'+
          (taskName(plans[i])||t("任务","Tasks"))+(expanded===i?" ⌃":" ⌄")+'</button>'+
          button("upStop", "↑", i) +
          button("downStop", "↓", i) +
          button("dropStop", "×", i) +
          "</div>"+(expanded===i?stopEditor(id,mode,plans[i],i):""),
      )
      .join("");
  }
  ticket(j: Trip, title: string, details: string, split: bigint, ok: boolean) {
    return (
      '<section class="bridge-ticket"><small>ASTRA　/　' +
      t("电子船票预览", "Ticket preview") +
      "</small><h2>" +
      esc(loc(j.from)) +
      " → " +
      esc(loc(j.to)) +
      "</h2><p>" +
      title +
      "　·　" +
      (j.offline
        ? t("允许离线", "Offline enabled")
        : t("仅应用运行时", "App running only")) +
      "</p>" + stopSummary(j) +
      details +
      "<footer><strong>" +
      display(j.fee - split) +
      " CR　+　" +
      display(split, 18) +
      " IUC</strong>" +
      button("backPlan", t("返回修改", "Edit")) +
      (ok && j.ship >= 0 && !split ? button("bookPaused", t("下单并待命", "Book on standby")) : "") +
      (ok
        ? button(
            "book",
            j.fee ? t("确认预授权", "Confirm hold") : t("确认出发", "Depart"),
            "",
            true,
          )
        : '<p class="warn">' +
          t("可用资金不足", "Insufficient funds") +
          "</p>") +
      "</footer></section>"
    );
  }
}
export function movable(panel: HTMLDialogElement) {
  let origin: { x: number; y: number; px: number; py: number } | undefined;
  function place(x: number, y: number) {
    const handle = Math.min(265,panel.offsetWidth,innerWidth);
    panel.style.left =
      Math.max(handle-panel.offsetWidth, Math.min(x, innerWidth-handle)) + "px";
    panel.style.top =
      Math.max(0, Math.min(y, innerHeight - 88)) + "px";
    panel.style.margin = "0";
  }
  panel.addEventListener("dblclick",e=>{
    const node=e.target as Element;
    if(node.closest(".opsh")&&!node.closest("button")){
      panel.style.left=panel.style.top=panel.style.margin="";
    }
  });
  window.addEventListener("resize", () => {
    if (panel.open && panel.style.left && !panel.classList.contains("maxed"))
      place(parseFloat(panel.style.left), parseFloat(panel.style.top));
  });
  panel.addEventListener("pointerdown", (e) => {
    const target = e.target as HTMLElement;
    if (
      !target.closest(".opsh") ||
      target.closest("button") ||
      e.button ||
      panel.classList.contains("maxed")
    )
      return;
    const r = panel.getBoundingClientRect();
    origin = { x: r.left, y: r.top, px: e.clientX, py: e.clientY };
    panel.setPointerCapture(e.pointerId);
    panel.classList.add("is-moving");
  });
  panel.addEventListener("pointermove", (e) => {
    if (origin)
      place(origin.x + e.clientX - origin.px, origin.y + e.clientY - origin.py);
  });
  panel.addEventListener("lostpointercapture", () => {
    origin=undefined;panel.classList.remove("is-moving");
  });
  new ResizeObserver(() => {
    if (panel.open && panel.style.left && !panel.classList.contains("maxed"))
      place(parseFloat(panel.style.left), parseFloat(panel.style.top));
  }).observe(panel);
}
