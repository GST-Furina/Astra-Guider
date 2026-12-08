/* Astra Guider 前端入口：只做装配，不放具体逻辑。
   第三步是界面迁入——DOM 在 index.html，样式在 src/styles.css，
   交互按功能拆在 src/ui/，示例数据在 src/data/，单位换算在 src/core/。
   寻路算法、语音播报与航线存档尚未实现。 */

import { RANK_ROWS } from "./data/sample";
import { initLang } from "./ui/lang";
import { initNav } from "./ui/nav";
import { initRoute, place, renderInfo } from "./ui/route";
import { initSettings } from "./ui/settings";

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

initRoute();
initSettings({ onUnitChange: renderInfo });
initNav({ onShowRoute: place });
initLang();
