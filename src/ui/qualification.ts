/* 「我的」页的资格块：入舰资格、执舰资格两行，状态全是「待定义」。
   规则还没定，所以这里只渲染，不判断、不计算，也不引用订阅数据。 */

import { QUALIFICATIONS, QUALIFICATIONS_NOTE } from "../data/qualifications.ts";
import { onLangChange, t } from "./lang.ts";

function row(name: string, status: string): HTMLElement {
  const line = document.createElement("div");
  line.className = "plan-row";

  const key = document.createElement("span");
  key.textContent = name;

  // 和费用/汇率同一套「占位值」样式，视觉上是同一类东西
  const value = document.createElement("span");
  value.className = "plan-value pending";
  value.textContent = status;

  line.append(key, value);
  return line;
}

function render(): void {
  const host = document.querySelector<HTMLElement>("#qualification");
  if (!host) return;

  const head = document.createElement("div");
  head.className = "section-head";

  const title = document.createElement("h2");
  title.textContent = t({ zh: "资格", en: "Clearance" });

  // 说明句单独一行：它比标题长，挤在同一行会在窄窗口把标题压碎
  const state = document.createElement("p");
  state.className = "mute";
  state.textContent = t(QUALIFICATIONS_NOTE);

  head.append(title, state);

  const rows = document.createElement("div");
  rows.className = "rows";
  for (const item of QUALIFICATIONS) rows.append(row(t(item.name), t(item.status)));

  host.replaceChildren(head, rows);
}

export function initQualifications(): void {
  // 首帧与切语言都重渲染：data-en/data-zh 管不到 JS 生成的文字
  render();
  onLangChange(render);
}
