import { initOperations } from "./ui/operations";
import { recoverArrival } from "./core/orders";
import { initHarbor } from "./ui/harbor";
import { initMapShell } from "./ui/map-shell";
/* Astra Guider 前端入口：只做装配，不放具体逻辑。
   界面在 index.html + src/styles.css，交互拆在 src/ui/，
   星表与虫洞在 src/data/（JSON），坐标换算与寻路在 src/core/。
   语音播报与航线存档尚未实现。 */

import { clearLegacyBoarding } from "./core/boarding";
import { initializeNavigation } from "./core/navigation.ts";
import { ensureSchema } from "./core/store.ts";
import { installErrorHandlers } from "./ui/errors.ts";
import { RANK_ROWS } from "./data/sample";
import { initGreeting } from "./ui/greeting";
import { initLang } from "./ui/lang";
import { bootReady } from "./ui/loading";
import { initNav } from "./ui/nav";
import { initPay } from "./ui/pay";
import { finishPerf, initPerf, markFirstFrame, timed } from "./ui/perf";
import { initIdentity } from "./ui/identity";
import { initMe } from "./ui/me";
import { initRoute, place, refreshText, setShipPx } from "./ui/route";
import { initSettings } from "./ui/settings";
import { initSearchBar } from "./ui/searchbar";
import { initShipPicker } from "./ui/ships";
import { initSky, revealSky } from "./ui/sky";
import { initVoyageOrders } from "./ui/voyage";
import { initWallet, showWallet } from "./ui/wallet";

/** 扫星榜的示例行由数据生成，避免示例数字散落在 HTML 里。 */
function renderRanks(): void {
  const host = document.querySelector<HTMLElement>("#rank-list");
  if (!host) return;

  host.replaceChildren(
    ...RANK_ROWS.map(({ rank, name, visited, total }) => {
      const row = document.createElement("div");
      row.className = "box";
      row.textContent = `${rank}　${name}　　${visited} / ${total}`;
      return row;
    }),
  );
}

/** 空闲时再跑（首帧之后的非关键初始化）。没有 requestIdleCallback 就退化成 setTimeout。 */
function idle(fn: () => void): void {
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
    .requestIdleCallback;
  if (typeof ric === "function") ric(fn, { timeout: 1200 });
  else window.setTimeout(fn, 60);
}

// 全局错误兜底与本地存储版本：越早越好（错误提示不依赖后面的初始化）
installErrorHandlers();
// One writer per origin and browser profile. A second window may retry after
// the first closes, without initializing any state from a stale snapshot.
if (navigator.locks) {
  void navigator.locks.request("astra:writer", { ifAvailable: true }, async lock => {
    if (!lock) {
      const notice = document.createElement("dialog");
      const retry = document.createElement("button");
      retry.textContent = "重试 / Retry";
      retry.onclick = () => location.reload();
      notice.append("已有窗口正在使用此存档，请关闭原窗口后重试。 Close the other Astra window and retry. ", retry);
      notice.oncancel = e => e.preventDefault();
      document.body.append(notice);
      notice.showModal();
      bootReady();
      return;
    }
    startApplication();
    await new Promise<void>(resolve => window.addEventListener("pagehide", () => resolve(), { once: true }));
  });
  window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
} else startApplication();

function startApplication() {
  ensureSchema();
  recoverArrival();
  initializeNavigation();

  // 启动打点：默认关闭，只有开了 astra:perf 才记（见 ui/perf.ts）
  initPerf();

  // 登舰资格不落盘：清掉老版本可能留在 account 里的 boarding 字段
  timed("init:boarding", () => clearLegacyBoarding());

  timed("init:ranks", () => renderRanks());

  // 先装星舰库：星图首帧就要知道当前用的是哪艘舰
  timed("init:ships", () => initShipPicker());

  // 「我的」页、钱包、支付、认证这四个只在对应页面用到，首帧后再装（见下方 idle）；
  // 但用户可能在 idle 之前就点进对应页面，所以导航切页前也走同一个幂等入口。
  let pageInitsDone = false;
  function ensurePageInits(): void {
    if (pageInitsDone) return;
    pageInitsDone = true;
    timed("init:pages", () => {
      initMe();
      initWallet();
      initPay();
      initIdentity();
    });
  }

  document.addEventListener("astra:before-page", () => ensurePageInits());

  // 远景星空要先挂上：#sky 是镜头回调的目标，星图首帧就会用到
  timed("init:sky", () => initSky());

  timed("init:route", () => initRoute());

  // 首页四件套里的三件：问候语、地址栏、航程订单
  timed("init:greeting", () => initGreeting());
  timed("init:searchbar", () => initSearchBar());
  timed("init:voyage", () => initVoyageOrders());
  timed("init:settings", () =>
    initSettings({ onUnitChange: () => refreshText(), onShipSizeChange: setShipPx }),
  );
  timed("init:nav", () => initNav({ onShowRoute: place, onOpenWallet: () => showWallet() }));
  initMapShell();
  const openLegacyShip = initHarbor();
  initOperations(openLegacyShip);
  timed("init:lang", () => initLang());

  // 首帧：等浏览器把第一次绘制交出来再收尾（打点 + 启动占位淡出都在这里）
  requestAnimationFrame(() => {
    markFirstFrame();
    // 首帧已经画出来了：淡出启动占位，并让窗口显示（窗口是 visible:false 建的）
    bootReady();
    // 背景星图：首帧之后再挂，图解码好才淡入（首屏因此不用等这张 2560 图）
    requestAnimationFrame(revealSky);
    // 「我的 / 钱包 / 支付 / 认证」只有打开对应页面才用到，放到空闲时初始化
    idle(() => ensurePageInits());
    void finishPerf();
  });
}
