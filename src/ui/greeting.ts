/* 首页问候语：读 core/account 决定称呼，认证/资格/语言一变就重刷，不用刷新页面。
 * 认证与资格模块本身不动，这里只读它们已经落盘的状态。 */

import { loadAccount } from "../core/account.ts";
import { greetingFor, type GreetingLang } from "../core/greeting.ts";
import { isEnglish, onLangChange } from "./lang.ts";

/** 存储变化有多快能看见：留给认证/资格页写完再回来这几十毫秒，够用了。 */
const POLL_MS = 600;

let host: HTMLElement | null = null;
let timer: number | null = null;
let lastText = "";

function lang(): GreetingLang {
  return isEnglish() ? "en" : "zh";
}

function onHome(): boolean {
  return document.querySelector<HTMLElement>("main")?.dataset.page === "home";
}

export function renderGreeting(): void {
  if (!host) return;
  const account = loadAccount();
  const text = greetingFor(
    { name: account.name, verified: account.verified },
    account.command,
    lang(),
  );
  if (text !== lastText) {
    lastText = text;
    host.textContent = text;
  }
}

export function initGreeting(): void {
  host = document.querySelector<HTMLElement>("#greeting");
  if (!host) return;

  renderGreeting();

  onLangChange(() => renderGreeting());
  document.addEventListener("astra:page", (event) => {
    const page = (event as CustomEvent<string>).detail;
    if (page === "home") renderGreeting();
  });

  // 认证、执舰资格都在别的页面写盘；这里只做一次廉价的比对，不订阅模块内部。
  timer = window.setInterval(() => {
    if (onHome()) renderGreeting();
  }, POLL_MS);
  window.addEventListener("pagehide", () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
  });
}
