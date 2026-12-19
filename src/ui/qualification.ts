import { captainPanel, historyPanel } from "./captain.ts";
import { record, eligible } from "../core/captain.ts";
/* 「我的」页的资格块：个人身份认证、登舰资格、执舰资格。
   资格需单独申领，订阅不会自动授予；缺什么就直接列出缺哪几项。 */

import { loadAccount, saveAccount } from "../core/account.ts";
import { boardingActive, endBoarding, startBoarding } from "../core/boarding.ts";
import { consumeTicket, credentials, grant } from "../core/credentials.ts";
import { boardingMissing, commandMissing, eligibilityInput, type MissingCode } from "../core/eligibility.ts";
import type { Bilingual } from "../data/sample.ts";
import { openIdentity } from "./identity.ts";
import { onLangChange, t } from "./lang.ts";

const MISSING: Record<MissingCode, Bilingual> = {
  identity: { zh: "个人身份认证", en: "identity verification" },
  ecard: { zh: "电子信息卡", en: "e-card" },
  ticket: { zh: "登舰电子票据", en: "boarding e-ticket" },
  plan: { zh: "订阅", en: "subscription" },
  driver: { zh: "本国汽车终身驾照", en: "lifetime driver's license" },
  starship: { zh: "星舰驾驶资格电子卡", en: "starship pilot card" },
};

const NOTE = {
  zh: "资格需单独申领，订阅不会自动授予",
  en: "Clearance is applied for separately; subscriptions never grant it",
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(text: Bilingual, disabled: boolean, onClick: () => void): HTMLButtonElement {
  const btn = el("button", "pick");
  btn.type = "button";
  btn.textContent = t(text);
  btn.disabled = disabled;
  btn.addEventListener("click", onClick);
  return btn;
}

function identityBlock(): HTMLElement {
  const account = loadAccount();
  const box = el("div", "qual box");
  const head = el("div", "qual-head");
  const name = el("strong", undefined, t({ zh: "个人身份认证", en: "Identity verification" }));
  const state = el("span", account.verified ? "qual-status ok" : "qual-status");
  state.textContent = account.verified
    ? t({ zh: "已认证", en: "Verified" })
    : t({ zh: "未认证", en: "Not verified" });
  head.append(name, state);

  const detail = el("p", "mute");
  detail.textContent = account.verified
    ? `${account.accountNo ?? "—"} · ${t(account.role === "captain" ? { zh: "舰长", en: "Captain" } : { zh: "普通用户", en: "Regular user" })}`
    : t({ zh: "请先完成个人身份认证", en: "Verify your identity first" });

  box.append(head, detail);
  if (!account.verified)
    box.append(action({ zh: "开始认证", en: "Start verification" }, false, () => openIdentity()));
  return box;
}

function boardingBlock(): HTMLElement {
  const account = loadAccount();
  const creds = credentials();
  const input = eligibilityInput(account, creds);
  const missing = boardingMissing(input);
  const active = boardingActive();
  const box = el("div", "qual box");
  const head = el("div", "qual-head");
  const name = el("strong", undefined, t({ zh: "登舰资格", en: "Boarding clearance" }));
  const state = el("span", active ? "qual-status ok" : "qual-status");
  state.textContent = active
    ? t({ zh: "本次有效", en: "Valid this trip" })
    : t({ zh: "未申领", en: "Not applied" });
  head.append(name, state);

  const detail = el("p", "mute");
  detail.textContent = t({
    zh: "需要：本次登舰电子票据（按次使用）、订阅信息、电子信息卡",
    en: "Requires: a per-boarding e-ticket, subscription, and the e-card",
  });
  box.append(head, detail);

  if (active) {
    const hint = el("p", "mute");
    hint.textContent = t({
      zh: "仅在本次运行内有效，重启应用后失效。",
      en: "Valid only for this run; it expires when the app restarts.",
    });
    const row = el("div", "row");
    row.append(
      action({ zh: "结束本次行程", en: "End this trip" }, false, () => {
        endBoarding();
        render();
      }),
    );
    box.append(hint, row);
  } else {
    if (missing.length > 0) {
      const miss = el("p", "mute qual-missing");
      miss.textContent = `${t({ zh: "缺少：", en: "Missing: " })}${missing.map((code) => t(MISSING[code])).join(t({ zh: "、", en: ", " }))}`;
      box.append(miss);
    }
    const row = el("div", "row");
    if (!creds.ecard) {
      row.append(
        action({ zh: "出示电子信息卡", en: "Present e-card" }, false, () => {
          grant("ecard");
          render();
        }),
      );
    }
    if (!creds.ticket) {
      row.append(
        action({ zh: "生成本次票据", en: "Generate ticket" }, false, () => {
          grant("ticket");
          render();
        }),
      );
    } else {
      const tag = el("span", "qual-tag");
      tag.textContent = t({ zh: "本次票据已生成", en: "Ticket ready" });
      row.append(tag);
    }
    row.append(
      action({ zh: "申领登舰资格", en: "Apply" }, missing.length > 0, () => {
        consumeTicket();
        startBoarding();
        record("boarding");
        render();
      }),
    );
    box.append(row);
  }
  return box;
}

function commandBlock(): HTMLElement {
  const account = loadAccount();
  const creds = credentials();
  const input = eligibilityInput(account, creds);
  const missing = commandMissing(input);
  const box = el("div", "qual box");
  const head = el("div", "qual-head");
  const name = el("strong", undefined, t({ zh: "执舰资格", en: "Command clearance" }));
  const state = el("span", account.command ? "qual-status ok" : "qual-status");
  state.textContent = account.command
    ? t({ zh: "已获得", en: "Granted" })
    : t({ zh: "未申领", en: "Not applied" });
  head.append(name, state);

  const detail = el("p", "mute");
  detail.textContent = t({
    zh: "不需要票据。需要：电子信息卡、本国汽车终身驾照、星舰驾驶资格电子卡",
    en: "No ticket needed. Requires: the e-card, a lifetime driver's license, and a starship pilot card",
  });
  box.append(head, detail);

  if (!account.command) {
    if (missing.length > 0) {
      const miss = el("p", "mute qual-missing");
      miss.textContent = `${t({ zh: "缺少：", en: "Missing: " })}${missing.map((code) => t(MISSING[code])).join(t({ zh: "、", en: ", " }))}`;
      box.append(miss);
    }
    const row = el("div", "row");
    if (!creds.ecard) {
      row.append(
        action({ zh: "出示电子信息卡", en: "Present e-card" }, false, () => {
          grant("ecard");
          render();
        }),
      );
    }
    if (!creds.driverLicense) {
      row.append(
        action({ zh: "出示终身驾照", en: "Present driver's license" }, false, () => {
          grant("driverLicense");
          render();
        }),
      );
    }
    if (!creds.starshipLicense) {
      row.append(
        action({ zh: "出示星舰驾驶资格卡", en: "Present pilot card" }, false, () => {
          grant("starshipLicense");
          render();
        }),
      );
    }
    row.append(
      action({ zh: "申领执舰资格", en: "Apply" }, missing.length > 0, () => {
        saveAccount({ command: true });
        record("command");
        render();
      }),
    );
    box.append(row);
  }
  return box;
}

function render(): void {
  const host = document.querySelector<HTMLElement>("#qualification");
  if (!host) return;

  const head = el("div", "section-head");
  const title = el("h2", undefined, t({ zh: "资格", en: "Clearance" }));
  const note = el("p", "mute", t(NOTE));
  head.append(title);

  const a = loadAccount();
  host.replaceChildren(head, identityBlock());
  if (a.verified && a.role === "captain") {
    head.append(note);
    host.append(boardingBlock(), commandBlock());
    if (eligible()) host.append(captainPanel(render));
  }
  host.append(historyPanel());
}

export function initQualifications(): void {
  render();
  onLangChange(render);
}

/** 认证完成后回到「我的」时刷新资格状态 */
export function refreshQualifications(): void {
  render();
}
