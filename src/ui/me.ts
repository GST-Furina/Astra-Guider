import { clearLedger } from "../core/captain.ts";
/* 「我的」页的账户块与整页刷新。
 * 账户只显示白名单里的信息（账户号、姓名、国籍、身份类型），
 * 「重置演示数据」清掉账户、订阅、资格、内存凭证与支付密码。 */

import { loadAccount, resetDemo } from "../core/account.ts";
import { endBoarding } from "../core/boarding.ts";
import { resetCredentials } from "../core/credentials.ts";
import { clearPasscode } from "../core/passcode.ts";
import { appVersion, buildDiagnostics, copyText } from "./errors.ts";
import { onLangChange, t } from "./lang.ts";
import { openIdentity } from "./identity.ts";
import { refreshQualifications } from "./qualification.ts";
import { clearSubscribeLog, refreshSubscribe, watchMembership } from "./subscribe.ts";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

const ROLE_LABEL = {
  user: { zh: "普通用户", en: "Regular user" },
  captain: { zh: "舰长", en: "Captain" },
};

function renderAccount(): void {
  const host = document.querySelector<HTMLElement>("#account");
  if (!host) return;

  const account = loadAccount();

  const head = el("div", "ship-head");
  const title = el("h2", undefined, t({ zh: "账户", en: "Account" }));
  const badge = el("span", account.verified ? "qual-status ok" : "mute");
  badge.textContent = account.verified ? t({ zh: "已认证", en: "Verified" }) : t({ zh: "本地档案", en: "Local profile" });
  head.append(title, badge);

  const children: HTMLElement[] = [head];

  if (account.verified) {
    const rows = el("div", "rows");
    const add = (key: string, value: string): void => {
      const line = el("div", "plan-row");
      line.append(el("span", undefined, key), el("span", "plan-value", value));
      rows.append(line);
    };
    add(t({ zh: "Astra 账户号", en: "Astra account" }), account.accountNo ?? "—");
    add(t({ zh: "姓名", en: "Name" }), account.name || "—");
    add(t({ zh: "国籍", en: "Nationality" }), account.nationality || "—");
    add(t({ zh: "身份类型", en: "Role" }), t(account.role ? ROLE_LABEL[account.role] : { zh: "—", en: "—" }));
    children.push(rows);
  } else {
    const line = el("p", "mute", t({ zh: "尚未认证。认证后会创建 Astra 账户与电子信息卡（演示）。", en: "Not verified yet. Verification creates an Astra account and e-card (demo)." }));
    const go = el("button", "pick on");
    go.type = "button";
    go.textContent = t({ zh: "开始认证", en: "Start verification" });
    go.addEventListener("click", () => openIdentity());
    children.push(line, go);
  }

  // 窄屏下右栏（#rail）会被 CSS 隐藏，钱包入口不能只留在那里。
  // 直接点现有按钮，复用 nav 里的打开/高亮逻辑，不碰钱包模块内部。
  const wallet = el("button", "pick");
  wallet.type = "button";
  wallet.textContent = t({ zh: "钱包", en: "Wallet" });
  wallet.addEventListener("click", () => {
    document.querySelector<HTMLButtonElement>("#wallet-open")?.click();
  });
  children.push(wallet);

  const reset = el("button", "pick");
  reset.type = "button";
  reset.textContent = t({ zh: "重置演示数据", en: "Reset demo data" });
  reset.addEventListener("click", () => {
    const ok = window.confirm(t({ zh: "清空账户、舰长卡、钱包余额和记录、订阅、资格与支付密码？", en: "Clear the account, captain card, balances, activity, subscriptions, clearances and payment password?" }));
    if (!ok) return;
    clearPasscode();
    resetCredentials();
    clearLedger();
    resetDemo();
    endBoarding();
    clearSubscribeLog();
    refreshAll();
  });
  children.push(reset);

  host.replaceChildren(...children);
}

/** 「我的」页底部的「复制诊断信息」小按钮（版本、系统/WebView、最近错误）。 */
function ensureDiagnosticsButton(): void {
  const host = document.querySelector<HTMLElement>("#me");
  if (!host) return;
  let button = host.querySelector<HTMLButtonElement>("#diagnostics-copy");
  if (!button) {
    button = el("button", "pick small");
    button.id = "diagnostics-copy";
    button.type = "button";
    const target = button;
    target.addEventListener("click", async () => {
      const ok = await copyText(buildDiagnostics({ version: appVersion() }));
      target.textContent = ok
        ? t({ zh: "已复制", en: "Copied" })
        : t({ zh: "复制失败", en: "Copy failed" });
      window.setTimeout(() => {
        target.textContent = t({ zh: "复制诊断信息", en: "Copy diagnostics" });
      }, 1500);
    });
    const credits = host.querySelector(".credits");
    if (credits) credits.after(button);
    else host.append(button);
  }
  button.textContent = t({ zh: "复制诊断信息", en: "Copy diagnostics" });
}

function refreshAll(): void {
  renderAccount();
  ensureDiagnosticsButton();
  refreshSubscribe();
  refreshQualifications();
}

export function initMe(): void {
  watchMembership();
  onLangChange(() => { if (document.querySelector("#me.on")) refreshAll(); });
  document.addEventListener("astra:page", (event) => {
    if ((event as CustomEvent<string>).detail !== "me") return;
    refreshAll();
  });
}
