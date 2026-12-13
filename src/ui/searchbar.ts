/* 首页左上角的搜索框（地址栏样式）。本步不接搜索：输入与回车都不触发行为，
 * 只把 onSearch(query) 这个钩子留出来给以后的步骤接线；Esc 失焦，点框不跳页面。 */

import { isEnglish, onLangChange } from "./lang.ts";

const PLACEHOLDER = { zh: "规划一条航线", en: "Plan a route" };

/** 预留接口：以后接搜索时把 handleQuery 换掉即可。 */
export type SearchHandler = (query: string) => void;

let handler: SearchHandler | null = null;
let input: HTMLInputElement | null = null;

/** 预留钩子；本步不调用，也没有默认行为。 */
export function setSearchHandler(next: SearchHandler | null): void {
  handler = next;
}

function applyPlaceholder(): void {
  if (!input) return;
  const text = isEnglish() ? PLACEHOLDER.en : PLACEHOLDER.zh;
  input.placeholder = text;
  input.setAttribute("aria-label", text);
}

export function initSearchBar(): void {
  input = document.querySelector<HTMLInputElement>("#route-search");
  if (!input) return;

  applyPlaceholder();
  onLangChange(() => applyPlaceholder());

  // 回车不提交、不跳转：留给以后的 onSearch
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      handler?.(input?.value ?? "");
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      input?.blur();
    }
  });

  // 点框只是聚焦（浏览器默认行为），不冒泡去点侧栏
  input.addEventListener("click", (event) => {
    event.stopPropagation();
  });
}
