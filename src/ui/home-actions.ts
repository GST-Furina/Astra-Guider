import { findCommands, preference } from "./settings-search.ts";
import { owner } from "../core/captain";
import { loadNavigation } from "../core/navigation";
import { peekOperations, currentOfficial } from "../core/operations-db";
import { elapsed, phase, locationName, type State } from "../core/operations";
import { subject } from "../core/locator";
import { emergency, fuelReserve, gwh, kg6 } from "../core/energy";
import { pickupLeft } from "../core/dispatch";
import { isEnglish } from "./lang";
import { readStored, writeStored } from "../core/store";

export const label = (zh: string, en: string) => (isEnglish() ? en : zh);
export const node = (id: string) => document.getElementById(id)!;
const click = (id: string) => () => node(id).click();
const page = (p: string) => () =>
  document.querySelector<HTMLButtonElement>('[data-p="' + p + '"]')!.click();
export interface Action {
  id: string;
  zh: string;
  en: string;
  icon: string;
  run: () => void;
  aliases: string;
}
let snapshot: State | undefined,
  version = 0;
export const operationSnapshot = () => (snapshot?.owner === owner() ? snapshot : undefined);
const current = operationSnapshot;
// The first read of an old profile can precede assignment of persistent asset IDs.
const vesselKey = (v:State["fleet"][number], i:number) =>
  v.asset ?? (v.serial ? "legacy:" + v.serial : "legacy-index:" + i);
export async function refreshHome() {
  const rev = ++version;
  const data = await peekOperations().catch(() => undefined);
  if (rev !== version) return;
  snapshot = data;
  document.dispatchEvent(new Event("astra:home-data"));
}
export function progress() {
  const s = current();
  const trip = s && subject(s, -1).trip;
  const now = Date.now();
  if (!trip) {
    const pickup = s?.jobs.find(j => !j.boarded && !j.waiting && j.dispatch);
    if (!pickup?.dispatch) return;
    const left = pickupLeft(pickup, now);
    return {
      percent: left ? Math.floor(100 * (1 - left / pickup.dispatch.ms)) : 100,
      text: !left ? label("可登舰", "Board now") : pickup.paused ? label("接驾暂停", "Pickup paused") : label("接驾", "Pickup"),
    };
  }
  const status = phase(trip, now);
  const percent = Math.min(
    100,
    Math.floor((100 * elapsed(trip, now)) / Math.max(1, trip.ms)),
  );
  const text =
    status === "reroute" ? label("等待改航","Reroute ready")
    : trip.request ? label("改航已排队","Reroute queued")
    : status === "arrival"
      ? label("待抵达确认", "Arrival pending")
      : status === "stop"
        ? label("经停", "At stop")
        : status === "paused"
          ? label("暂停", "Paused")
          : locationName(trip.to, isEnglish());
  return { percent, text };
}

// Show the most urgent alert, then the crewed vessel, then a remote or idle one.
// Fuel paid during an intermediate service has already been removed from inventory.
export function energyStatus() {
  const s = current();
  if (!s) return;
  const trips = new Map(s.jobs.filter(j => j.ship >= 0 && !j.waiting).map(j => [j.ship, j]));
  let best;
  for (const [i,v] of s.fleet.entries()) {
    if (v.stored || v.retire || v.offer) continue;
    const trip = trips.get(i);
    const kg = kg6(v.gift + v.bought - (trip?.kg ?? 0) + (trip?.debited?.kg ?? 0));
    const power = gwh(v.power - (trip?.energy ?? 0));
    const danger = power <= emergency || kg < fuelReserve;
    const priority = (power <= emergency ? 6 : danger ? 3 : 0) +
      (trip ? (trip.mode === "remote" ? 1 : 2) : 0);
    if (best && best.priority >= priority) continue;
    const tag = power <= emergency ? label("应急供电", "Backup power")
      : danger ? label("燃料偏低", "Low fuel")
      : label("能源", "Energy");
    const title = [v.name, trip ? label("预计抵达", "On arrival") : label("当前", "Current"),
      tag, kg + " kg", power + " GWh"].join(" · ");
    const text = danger ? (trip ? label("抵达 · ","Arrival · ") : "") + tag
      : tag + " · " + power.toFixed(1) + " GWh";
    best = { priority, danger, title, text, asset:vesselKey(v,i) };
  }
  return best;
}
export function position() {
  const s = current(),
    dock = loadNavigation(owner()).dock;
  const trip = s && subject(s, -1).trip;
  const old = (!s || s.loc === dock) && currentOfficial(owner());
  if (trip?.request) return phase(trip,Date.now())==="reroute"
    ? label("等待改航","Reroute ready") : label("改航已排队","Reroute queued");
  if (trip || old) return label("航行中", "En route");
  return locationName(s?.loc ?? dock, isEnglish());
}
export function homeActions() {
  const items: Action[] = [];
  function add(
    id: string,
    zh: string,
    en: string,
    icon: string,
    run: () => void,
    aliases = "",
  ) {
    items.push({ id, zh, en, icon, run, aliases });
  }
  const ops =
    (tab: number, extra = "", asset?: string) =>
    () =>
      document.dispatchEvent(
        new CustomEvent("astra:operations-view", {
          detail: { tab, extra, asset },
        }),
      );
  add("solar", "太阳系近景", "Solar System", "Orbit", click("open-solar"), "行星 卫星 试航 solar moons planets");
  add("map", "星图", "Map", "Orbit", click("overview"), "全图 overview");
  add("home","首页","Home page","House",page("home"),"主页 返回首页 主界面 起始页 home screen");
  add(
    "route",
    "导航",
    "Route",
    "Navigation",
    click("plan-link"),
    "路线 模拟规划 simulation",
  );
  add("ships", "星舰", "Ships", "Rocket", page("fleet"), "星舰库 ship library");
  add(
    "port",
    "母港",
    "Home",
    "House",
    click("home-port"),
    "返回母港 home port",
  );
  add(
    "ops",
    "航务",
    "Ops",
    "PanelsTopLeft",
    click("ops-open"),
    "航务中心 operations",
  );
  add(
    "explore",
    "探索",
    "Explore",
    "Telescope",
    () => document.dispatchEvent(new Event("astra:explore")),
    "星际文件夹 folder",
  );
  add(
    "me",
    "我的",
    "Me",
    "UserRound",
    page("me"),
    "个人中心 账户 profile account",
  );
  add(
    "orders",
    "航程订单",
    "Orders",
    "Ticket",
    () => window.setTimeout(click("orders-open"), 0),
    "通知 任务 历史 当前 notifications tasks history",
  );
  add(
    "wallet",
    "钱包",
    "Wallet",
    "Wallet",
    click("wallet-open"),
    "舰长卡 captain",
  );
  add("lang", "切换语言", "Language", "Translate", () => document.dispatchEvent(new Event("astra:language-settings")), "English 中文");
  add("rank", "探索的时光", "Explore log", "Globe", page("rank"), "扫星榜 抵达 足迹 exploration timeline ranks");
  add(
    "settings",
    "设置",
    "Settings",
    "Settings",
    () => document.dispatchEvent(new Event("astra:settings")),
    "系统设置 齿轮 偏好设置 preferences settings",
  );
  add("projection", "切换投影", "Projection", "Orbit", click("projection"));
  if (!node("restore-view").hidden)
    add("restore", "上次视图", "Last view", "ArrowLeft", click("restore-view"));
  add("immerse", "沉浸模式", "Immersive", "Orbit", click("immerse"));
  add("myship", "返回星舰", "My ship", "MapPin", click("my-ship"));
  add("sim", "模拟星舰", "Simulation ship", "Route", click("sim-ship"));
  add("saved", "收藏", "Favorites", "Star", () =>
    document.dispatchEvent(new Event("astra:favorites")),
  );
  add("travel", "出行", "Travel", "Navigation", ops(0), "调遣 正式航行");
  add(
    "fleet",
    "私人舰队",
    "Fleet",
    "Layers",
    ops(1),
    "资产 维修 船厂 assets repair",
  );
  add("energy", "能源", "Energy", "Activity", ops(2), "补给");
  add("license", "资格", "License", "Star", ops(3));
  add("funds", "航务钱包", "Operations wallet", "Wallet", ops(4), "兑换 CR");
  add("plans", "会员", "Plans", "UserRound", ops(5), "订阅 membership");
  add("ledger", "流水", "Ledger", "Ticket", ops(6));
  add("locate", "定位", "Locate", "MapPin", ops(7), "本人 位置 location");
  add("rescue", "救援", "Rescue", "Activity", ops(8));
  add(
    "hangar",
    "机库与泊位",
    "Hangar",
    "House",
    ops(1, "hangar"),
    "租赁 berth",
  );
  add("equipment", "设备与改装", "Equipment", "Wrench", ops(1, "equipment"));
  add("market", "二手市场", "Market", "Layers", ops(1, "market"), "估值 交易");
  if (owner() === "guest")
    add(
      "lab",
      "测试控制台",
      "Test console",
      "Settings",
      ops(0, "labOpen"),
      "lab",
    );
  const data = current();
  data?.fleet.forEach((v, k) => {
    const title = v.name + " · " + (v.serial ?? k + 1);
    add(
      "vessel-" + k,
      title,
      title,
      "Rocket",
      ops(1, "", vesselKey(v,k)),
      "星舰 asset " + (v.asset ?? ""),
    );
  });
  if (data)
    for (const [list, tab, zh, en] of [
      [data.jobs, 0, "航程", "Trip"],
      [data.portOrders, 2, "补给", "Supply"],
      [data.yardOrders, 1, "维修", "Repair"],
      [data.rescues, 8, "救援", "Rescue"],
    ] as const) {
      for (const job of list ?? [])
        add(
          "job-" + tab + "-" + job.id,
          zh + " #" + job.id,
          en + " #" + job.id,
          "Activity",
          ops(tab),
          "任务 订单 task order",
        );
    }
  add("resetDock", "恢复默认 Dock", "Reset Dock", "Settings", () => {
    writeStored("home-dock:" + owner(), "[]");
    document.dispatchEvent(new Event("astra:dock"));
  });
  return items;
}
export function runAction(id: string) {
  const setting=preference(id);
  if(setting){setting.run();return}
  if (document.querySelector("dialog[open]") && !["orders","saved","lang","settings"].includes(id)) return;
  if (!node("home").classList.contains("on") && ["map","explore","projection","restore","immerse"].includes(id))
    document.querySelector<HTMLButtonElement>('[data-p="home"]')?.click();
  homeActions()
    .find((a) => a.id === id)
    ?.run();
}
export function matches(q: string) {
  const key = q.trim().toLowerCase();
  const actions=homeActions();
  return key?findCommands(q,actions):
    actions.filter(a=>["home","orders","ops","settings","fleet","wallet","lang"].includes(a.id));
}
export const defaults = [
  "map",
  "route",
  "ships",
  "port",
  "ops",
  "explore",
  "me",
];
export function layout() {
  try {
    const stored: unknown = JSON.parse(
      readStored("home-dock:" + owner()) ?? "[]",
    );
    if (
      Array.isArray(stored) &&
      stored.length &&
      stored.length <= 10 &&
      stored.every(
        (v) => typeof v === "string" && /^[a-zA-Z]+(\+[a-zA-Z]+)*$/.test(v),
      )
    )
      return stored as string[];
  } catch {
    /* Fall back to the standard layout. */
  }
  return [...defaults];
}
export function saveLayout(ids: string[]) {
  writeStored("home-dock:" + owner(), JSON.stringify(ids));
  document.dispatchEvent(new Event("astra:dock"));
}
