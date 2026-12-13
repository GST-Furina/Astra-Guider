/* Astra Guider 前端入口：只做装配，不放具体逻辑。
   界面在 index.html + src/styles.css，交互拆在 src/ui/，
   星表与虫洞在 src/data/（JSON），坐标换算与寻路在 src/core/。
   语音播报与航线存档尚未实现。 */

import { clearLegacyBoarding } from "./core/boarding";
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
import { initSky } from "./ui/sky";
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

// 启动打点：默认关闭，只有开了 astra:perf 才记（见 ui/perf.ts）
initPerf();

// 登舰资格不落盘：清掉老版本可能留在 account 里的 boarding 字段
timed("init:boarding", () => clearLegacyBoarding());

timed("init:ranks", () => renderRanks());

// 先装星舰库：星图首帧就要知道当前用的是哪艘舰
timed("init:ships", () => initShipPicker());

timed("init:me", () => initMe());
timed("init:wallet", () => initWallet());
timed("init:pay", () => initPay());
timed("init:identity", () => initIdentity());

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
timed("init:lang", () => initLang());

// 首帧：等浏览器把第一次绘制交出来再收尾（打点 + 启动占位淡出都在这里）
requestAnimationFrame(() => {
  markFirstFrame();
  // 首帧已经画出来了：淡出启动占位
  bootReady();
  void finishPerf();
});
