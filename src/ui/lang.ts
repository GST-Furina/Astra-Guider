/* 中英文切换。
   机制沿用设计稿：带 data-en 的元素把英文存在属性里，首次切换时把当前中文存进 data-zh，
   之后在两者之间来回替换 textContent。业务侧要跟随语言刷新的文案（如路线页状态行）
   通过 onLangChange 注册回调，避免模块之间互相引用。 */

import { readStoredChoice, writeStored } from "../core/store.ts";
import type { Bilingual } from "../data/sample";

export type Lang = "zh" | "en";

const LANG_KEY = "lang";

let current: Lang = readStoredChoice(LANG_KEY, ["zh", "en"] as const, "zh");

const listeners: Array<() => void> = [];

/** 当前是否为英文。 */
export function isEnglish(): boolean {
  return current === "en";
}

/** 取双语文案里当前语言的那一条。 */
export function t(text: Bilingual): string {
  return isEnglish() ? text.en : text.zh;
}

/** 注册一个语言变化后的回调。 */
export function onLangChange(listener: () => void): void {
  listeners.push(listener);
}

/** 把页面上所有带 data-en 的节点刷成当前语言。 */
function applyToDom(): void {
  document.querySelectorAll<HTMLElement>("[data-en]").forEach((el) => {
    const zh = el.dataset.zh ?? el.textContent ?? "";
    el.dataset.zh = zh;
    el.textContent = isEnglish() ? (el.dataset.en ?? zh) : zh;
  });
}

/** 应用语言并持久化；初始化与点击共用。 */
function applyLang(next: Lang): void {
  current = next;
  applyToDom();

  // 屏幕阅读器与浏览器依赖 html[lang]，跟界面语言保持一致
  document.documentElement.lang = current === "en" ? "en" : "zh-CN";

  const label = document.querySelector<HTMLElement>("#lang span");
  if (label) label.textContent = current === "en" ? "中文" : "EN";

  const button = document.querySelector<HTMLButtonElement>("#lang");
  if (button) {
    button.title = current === "en" ? "Switch to Chinese" : "切换至英文";
    button.setAttribute("aria-label", button.title);
  }
  writeStored(LANG_KEY, current);
  listeners.forEach((listener) => listener());
}

/** 绑定语言按钮，并恢复上次选择的语言。 */
export function initLang(): void {
  const button = document.querySelector<HTMLButtonElement>("#lang");
  if (!button) return;

  button.addEventListener("click", () => {
    applyLang(current === "en" ? "zh" : "en");
  });

  // 首次进入也走同一条路径，保证 html[lang]、按钮文案与页面一致。
  applyLang(current);
}
