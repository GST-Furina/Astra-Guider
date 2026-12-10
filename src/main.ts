/* Astra Guider 前端入口：只做装配，不放具体逻辑。
   界面在 index.html + src/styles.css，交互拆在 src/ui/，
   星表与虫洞在 src/data/（JSON），坐标换算与寻路在 src/core/。
   语音播报与航线存档尚未实现。 */

import { RANK_ROWS } from "./data/sample";
import { initLang } from "./ui/lang";
import { initNav } from "./ui/nav";
import { initPay } from "./ui/pay";
import { initQualifications } from "./ui/qualification";
import { initRoute, place, refreshText } from "./ui/route";
import { initSettings } from "./ui/settings";
import { initShipPicker } from "./ui/ships";
import { initSubscribe } from "./ui/subscribe";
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

renderRanks();

// 先装星舰库：星图首帧就要知道当前用的是哪艘舰
initShipPicker();

// 「我的」页：订阅、资格只搭结构，不联网；钱包（币种/汇率/充值）单独一页
initSubscribe();
initQualifications();
initWallet();
initPay();

initRoute();
initSettings({ onUnitChange: () => refreshText() });
initNav({ onShowRoute: place, onOpenWallet: () => showWallet() });
initLang();
