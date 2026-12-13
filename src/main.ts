/* Astra Guider 前端入口：只做装配，不放具体逻辑。
   界面在 index.html + src/styles.css，交互拆在 src/ui/，
   星表与虫洞在 src/data/（JSON），坐标换算与寻路在 src/core/。
   语音播报与航线存档尚未实现。 */

import { clearLegacyBoarding } from "./core/boarding";
import { RANK_ROWS } from "./data/sample";
import { initGreeting } from "./ui/greeting";
import { initLang } from "./ui/lang";
import { initNav } from "./ui/nav";
import { initPay } from "./ui/pay";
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

// 登舰资格不落盘：清掉老版本可能留在 account 里的 boarding 字段
clearLegacyBoarding();

renderRanks();

// 先装星舰库：星图首帧就要知道当前用的是哪艘舰
initShipPicker();

// 「我的」页：账户 / 设置 / 订阅 / 资格；钱包与支付各自成页
initMe();
initWallet();
initPay();
initIdentity();

// 远景星空要先挂上：#sky 是镜头回调的目标，星图首帧就会用到
initSky();

initRoute();

// 首页四件套里的三件：问候语、地址栏、航程订单
initGreeting();
initSearchBar();
initVoyageOrders();
initSettings({ onUnitChange: () => refreshText(), onShipSizeChange: setShipPx });
initNav({ onShowRoute: place, onOpenWallet: () => showWallet() });
initLang();
