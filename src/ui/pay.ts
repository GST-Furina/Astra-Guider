import { ledger, owner, quoteOptions, settle, type Tx } from "../core/captain.ts";
/* 支付页：订单摘要 → 支付网络与方式 → 支付密码 → 模拟结果。
 * 充值与订阅共用；不发起任何网络请求，订单标为演示订单。 */

import { formatAmount } from "../core/fx.ts";
import { changePasscode, isPasscodeSet, PASSCODE_LENGTH, setPasscode, verifyPasscode } from "../core/passcode.ts";
import { CURRENCIES, type CurrencyCode } from "../data/currencies.ts";
import { METHODS, NETWORKS, PAY_TEXT, type PaymentMethodId, type PaymentNetworkId } from "../data/payments.ts";
import type { Bilingual } from "../data/sample.ts";
import { iconSvg } from "./icons.ts";
import { isEnglish, onLangChange, t } from "./lang.ts";
import { showPage } from "./nav.ts";

export type PayResult = "success" | "fail" | "cancel";

export interface PayOrder {
  kind: "topup" | "subscription" | "purchase";
  initialMethod?: PaymentMethodId;
  initialNetwork?: PaymentNetworkId;
  title: Bilingual;
  detail?: Bilingual;
  /** null 表示价格待补充（演示订单） */
  amount: number | null;
  currency: CurrencyCode;
  planId?: string;
  /** 由支付页生成，回传给调用方写订阅记录 */
  orderNo?: string;
}

export interface PayOptions {
  backTo: () => void;
  onResult?: (result: PayResult, order: PayOrder) => void;
}

const TEXT = {
  back: { zh: "返回", en: "Back" },
  step1: { zh: "① 订单", en: "① Order" },
  step2: { zh: "② 网络与方式", en: "② Network & method" },
  step3: { zh: "③ 密码", en: "③ Password" },
  step4: { zh: "④ 结果", en: "④ Result" },
  orderNo: { zh: "订单号", en: "Order no." },
  pending: { zh: "待补充", en: "TBD" },
  pickNetwork: { zh: "选择支付网络", en: "Choose a payment network" },
  pickMethod: { zh: "选择支付方式", en: "Choose a payment method" },
  online: { zh: "线上", en: "Online" },
  offline: { zh: "线下", en: "Offline" },
  setHint: {
    zh: `设置 ${PASSCODE_LENGTH} 位数字支付密码，仅保存在本次运行的内存中`,
    en: `Set a ${PASSCODE_LENGTH}-digit password; kept in memory for this run only`,
  },
  newPass: { zh: "新密码", en: "New password" },
  confirmPass: { zh: "确认密码", en: "Confirm password" },
  currentPass: { zh: "当前密码", en: "Current password" },
  setAndContinue: { zh: "设置支付密码", en: "Set payment password" },
  saveChange: { zh: "保存修改", en: "Save change" },
  change: { zh: "修改支付密码", en: "Change password" },
  cancelChange: { zh: "取消修改", en: "Cancel" },
  errFormat: { zh: `请输入 ${PASSCODE_LENGTH} 位数字`, en: `Enter ${PASSCODE_LENGTH} digits` },
  errMismatch: { zh: "两次输入不一致", en: "The two entries do not match" },
  errWrong: { zh: "支付密码错误", en: "Wrong payment password" },
  errEmpty: { zh: "请输入当前密码", en: "Enter the current password" },
  simulate: { zh: "选择模拟结果", en: "Choose the mock result" },
  okBtn: { zh: "模拟支付成功", en: "Mock success" },
  failBtn: { zh: "模拟支付失败", en: "Mock failure" },
  cancelBtn: { zh: "取消支付", en: "Cancel payment" },
  done: { zh: "完成", en: "Done" },
  noNetwork: { zh: "请先选择支付网络与方式", en: "Choose a network and a method first" },
  demoTag: { zh: "演示订单", en: "Demo order" },
} satisfies Record<string, Bilingual>;

let order: PayOrder | null = null;
let options: PayOptions | null = null;
let step = 1;
let network: PaymentNetworkId | null = null;
let method: PaymentMethodId | null = null;
let error: string | null = null;
let result: PayResult | null = null;
let orderNo = "";
let tx: Tx;
let source: CurrencyCode | undefined;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  return node;
}

function money(code: CurrencyCode): string {
  return t(CURRENCIES.find((item) => item.code === code)?.name ?? { zh: code, en: code });
}

function amountText(): string {
  if (!order) return "";
  return order.amount === null
    ? t(TEXT.pending)
    : `${formatAmount(order.amount, order.currency)} ${order.currency}`;
}

export function startPayment(next: PayOrder, nextOptions: PayOptions): void {
  order = next;
  options = nextOptions;
  step = 1;
  network = next.initialNetwork ?? (next.kind === "purchase" ? "starnet" : null);
  method = next.initialMethod ?? (next.kind === "purchase" ? "captain" : null);
  error = null;
  result = null;
  source = undefined;
  orderNo = `DEMO-${Date.now().toString(36).toUpperCase().slice(-6)}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  order.orderNo = orderNo;
  tx = { id: orderNo, account: owner(), method: "", network: "", version: ledger().card?.version };
  showPage("pay");
  render();
}

function close(): void {
  order = null;
  options?.backTo();
}

function goBack(): void {
  if (result) {
    close();
    return;
  }
  if (step > 1) {
    step -= 1;
    error = null;
    result = null;
    render();
    return;
  }
  close();
}

function finish(next: PayResult): void {
  const current = order;
  if (!current || result || step !== 4) return;
  if (next === "success" && !settle(current, tx)) {
    error = t({
      zh: "余额、卡片、账户或存储状态异常，请重新下单",
      en: "Check balance, card, account and storage. Restart the order.",
    });
    next = "fail";
  }
  result = next;
  render();
  if (next === "success" && current) options?.onResult?.(next, current);
}

function stepsBar(): HTMLElement {
  const bar = el("div", "pay-steps");
  [TEXT.step1, TEXT.step2, TEXT.step3, TEXT.step4].forEach((label, index) => {
    const item = el("span", "pay-step-chip");
    item.textContent = t(label);
    if (index + 1 === step) item.classList.add("on");
    if (index + 1 < step) item.classList.add("done");
    bar.append(item);
  });
  return bar;
}

function summary(): HTMLElement {
  const box = el("div", "box pay-box");
  const head = el("div", "pay-box-head");
  const title = el("h2");
  title.textContent = t(PAY_TEXT.summary);
  const tag = el("span", "demo-tag");
  tag.textContent = t(TEXT.demoTag);
  head.append(title, tag);

  const rows = el("div", "pay-rows");
  const add = (key: Bilingual, value: string): void => {
    const row = el("div", "pay-row");
    const k = el("span", "pay-k");
    k.textContent = t(key);
    const v = el("span", "pay-v");
    v.textContent = value;
    row.append(k, v);
    rows.append(row);
  };
  if (order) {
    add({ zh: "订单", en: "Order" }, t(order.title));
    if (order.detail) add({ zh: "明细", en: "Detail" }, t(order.detail));
    add(PAY_TEXT.amount, amountText());
    add({ zh: "币种", en: "Currency" }, `${money(order.currency)} · ${order.currency}`);
    add(TEXT.orderNo, orderNo);
  }
  box.append(head, rows);
  const note = el("p", "pay-note");
  note.textContent = t(PAY_TEXT.demo);
  box.append(note);
  return box;
}

function networkStep(): HTMLElement {
  const wrap = el("div", "pay-stage");

  const netTitle = el("h2");
  netTitle.textContent = t(TEXT.pickNetwork);
  const grid = el("div", "pay-grid");
  NETWORKS.forEach((item) => {
    const btn = el("button", "pay-option");
    btn.type = "button";
    btn.classList.toggle("on", network === item.id);
    btn.setAttribute("aria-pressed", String(network === item.id));
    btn.innerHTML = `<span class="pay-option-icon">${iconSvg(item.icon, 24)}</span><span class="pay-option-name"></span>`;
    (btn.querySelector(".pay-option-name") as HTMLElement).textContent = t(item.name);
    btn.addEventListener("click", () => {
      network = item.id;
      if (method === "captain" && network !== "starnet" && network !== "blackhole") method = null;
      error = null;
      render();
    });
    grid.append(btn);
  });

  const methodTitle = el("h2");
  methodTitle.textContent = t(TEXT.pickMethod);
  const list = el("div", "pay-methods");
  const d = ledger();
  METHODS.forEach((item) => {
    if (item.id === "captain" && (!d.card || order?.kind === "topup")) return;
    const btn = el("button", "pay-method");
    btn.type = "button";
    if (item.id === "captain") btn.disabled = network !== "starnet" && network !== "blackhole";
    btn.classList.toggle("on", method === item.id);
    btn.setAttribute("aria-pressed", String(method === item.id));
    btn.innerHTML = `<span class="pay-option-icon">${iconSvg(item.icon, 22)}</span><span class="pay-option-name"></span><span class="pay-channel"></span>`;
    (btn.querySelector(".pay-option-name") as HTMLElement).textContent = t(item.name);
    (btn.querySelector(".pay-channel") as HTMLElement).textContent = `${t(item.hint)}`;
    btn.addEventListener("click", () => {
      method = item.id;
      error = null;
      render();
    });
    list.append(btn);
  });

  wrap.append(netTitle, grid, methodTitle, list);
  tx.quote = undefined;
  if (d.card && order && order.kind !== "topup") {
    const note = el("p", "pay-note");
    note.textContent =
      t({ zh: "舰长卡仅限星联网、黑洞视野", en: "Captain card · StarNet / Blackhole Vision only" }) +
      " · •••• " +
      d.card.number.slice(-4);
    wrap.append(note);
    if (method === "captain" && order.amount !== null) {
      const { options: all, precision } = quoteOptions(order, d.balances);
      const q = all.find((v) => v.source === source) ?? all[0];
      tx.quote = q;
      if (!q)
        note.textContent +=
          " · " +
          (precision
            ? t({
                zh: "扣款金额低于当前余额的计算精度，请提高金额",
                en: "Amount too small for this balance. Increase the amount.",
              })
            : t({ zh: "余额不足或汇率不可用", en: "Insufficient funds or missing rate" }));
      else {
        if (q.source) {
          const select = el("select");
          select.setAttribute("aria-label", t({ zh: "购汇来源", en: "Funding currency" }));
          for (const v of all) select.add(new Option(v.source!, v.source, false, v === q));
          select.onchange = () => {
            source = select.value as CurrencyCode;
            render();
          };
          wrap.append(select);
        }
        const info = el("strong");
        info.textContent = quoteText();
        wrap.append(info);
      }
    }
  }
  return wrap;
}

function passField(id: string, label: Bilingual, autofocus = false): HTMLElement {
  const field = el("label", "pay-field");
  const text = el("span", "pay-field-label");
  text.textContent = t(label);
  const input = el("input", "pay-input");
  input.type = "password";
  input.inputMode = "numeric";
  input.autocomplete = "off";
  input.maxLength = PASSCODE_LENGTH;
  input.id = id;
  input.name = id;
  if (autofocus) input.autofocus = true;
  input.addEventListener("input", () => {
    input.value = input.value.replace(/\D/g, "").slice(0, PASSCODE_LENGTH);
  });
  field.append(text, input);
  return field;
}

function errLine(): HTMLElement | null {
  if (!error) return null;
  const line = el("p", "pay-err");
  line.setAttribute("role", "alert");
  line.textContent = error;
  return line;
}

function quoteText() {
  const q = tx.quote,
    c = order?.currency;
  if (!q || !c) return "";
  return (
    t({ zh: "钱包扣款 ", en: "Wallet debit " }) +
    formatAmount(q.direct, c) +
    " " +
    c +
    (q.source
      ? " + " +
        formatAmount(q.cost, q.source) +
        " " +
        q.source +
        t({ zh: " · 自动购汇 ", en: " · Auto FX " }) +
        "1 " +
        c +
        " ≈ " +
        Number(q.rate!.toPrecision(7)) +
        " " +
        q.source
      : "")
  );
}

function passwordStep(): HTMLElement {
  const wrap = el("div", "pay-stage box pay-box");
  const title = el("h2");
  title.textContent = t(PAY_TEXT.passcode);

  if (!isPasscodeSet()) {
    const hint = el("p", "pay-note");
    hint.textContent = t({
      zh: "请先在钱包中设置支付密码，再重新发起支付。",
      en: "Set a payment password in Wallet, then restart checkout.",
    });
    const go = el("button", "pick on");
    go.textContent = t({ zh: "前往钱包设置", en: "Open wallet settings" });
    go.onclick = () => {
      order = null;
      document.dispatchEvent(new Event("astra:wallet-password"));
    };
    wrap.append(hint, go);
    return wrap;
  }
  const info = el("p", "pay-note");
  const route = NETWORKS.find((item) => item.id === network)!;
  const instrument = METHODS.find((item) => item.id === method)!;
  info.textContent = amountText() + " · " + t(route.name) + " / " + t(instrument.name) + " " + quoteText();
  wrap.append(info);
  const first = passField("pay-current", { zh: "支付密码", en: "Payment password" }, true);
  const verify = el("button", "pick on pay-primary");
  verify.type = "button";
  verify.textContent = t(PAY_TEXT.pay);
  verify.addEventListener("click", () => {
    const value = (document.getElementById("pay-current") as HTMLInputElement).value;
    if (!verifyPasscode(value)) {
      error = t(TEXT.errWrong);
      render();
      return;
    }
    error = null;
    step = 4;
    render();
  });

  wrap.append(first, verify);
  const line = errLine();
  if (line) wrap.append(line);
  return wrap;
}

function resultStep(): HTMLElement {
  const wrap = el("div", "pay-stage box pay-box");
  const title = el("h2");
  title.textContent = t(PAY_TEXT.result);
  wrap.append(title);

  if (!result) {
    const hint = el("p", "pay-note");
    hint.textContent = t(TEXT.simulate);
    const row = el("div", "pay-actions");
    const ok = el("button", "pick on");
    ok.type = "button";
    ok.textContent = t(TEXT.okBtn);
    ok.addEventListener("click", () => finish("success"));
    const fail = el("button", "pick");
    fail.type = "button";
    fail.textContent = t(TEXT.failBtn);
    fail.addEventListener("click", () => finish("fail"));
    const cancel = el("button", "pick");
    cancel.type = "button";
    cancel.textContent = t(TEXT.cancelBtn);
    cancel.addEventListener("click", () => finish("cancel"));
    row.append(ok, fail, cancel);
    wrap.append(hint, row);
    return wrap;
  }

  const message = el("p", `pay-result ${result}`);
  message.textContent = t(
    result === "success" ? PAY_TEXT.success : result === "fail" ? PAY_TEXT.fail : PAY_TEXT.cancel,
  );
  const no = el("p", "pay-note");
  no.textContent = `${t(TEXT.orderNo)} ${orderNo}`;
  const done = el("button", "pick on pay-primary");
  done.type = "button";
  done.textContent = t(TEXT.done);
  done.addEventListener("click", close);
  wrap.append(message, no, done);
  if (error) wrap.append(errLine()!);
  return wrap;
}

function render(): void {
  const body = document.getElementById("pay-body");
  if (!body) return;
  body.innerHTML = "";
  if (!order) return;
  body.append(stepsBar());
  if (step === 1) {
    body.append(summary());
    const next = el("button", "pick on pay-primary");
    next.type = "button";
    next.textContent = t(PAY_TEXT.next);
    next.addEventListener("click", () => {
      step = 2;
      render();
    });
    body.append(next);
    return;
  }
  if (step === 2) {
    body.append(networkStep());
    const line = errLine();
    if (line) body.append(line);
    const next = el("button", "pick on pay-primary");
    next.type = "button";
    next.textContent = t(PAY_TEXT.next);
    next.disabled = !network || !method || (method === "captain" && order.amount !== null && !tx.quote);
    next.addEventListener("click", () => {
      if (!network || !method) {
        error = t(TEXT.noNetwork);
        render();
        return;
      }
      tx.method = method;
      tx.network = network;
      step = 3;
      render();
    });
    body.append(next);
    return;
  }
  if (step === 3) {
    body.append(passwordStep());
    return;
  }
  body.append(resultStep());
}

/** 钱包首页的支付密码面板：显示状态，可设置或修改 */
export function passcodePanel(onChanged: () => void): HTMLElement {
  const box = el("div", "box pay-box");
  const head = el("div", "pay-box-head");
  const title = el("h2");
  title.textContent = t(PAY_TEXT.passcode);
  const status = el("span", "demo-tag");
  status.textContent = isPasscodeSet()
    ? isEnglish()
      ? "Set (memory only)"
      : "已设置（仅内存）"
    : isEnglish()
      ? "Not set"
      : "未设置";
  head.append(title, status);
  box.append(head);

  const hint = el("p", "pay-note");
  hint.textContent = t(TEXT.setHint);
  box.append(hint);

  if (!isPasscodeSet()) {
    const first = passField("pc-set", TEXT.newPass);
    const second = passField("pc-set2", TEXT.confirmPass);
    const save = el("button", "pick on");
    save.type = "button";
    save.textContent = t(TEXT.setAndContinue);
    save.addEventListener("click", () => {
      const a = (document.getElementById("pc-set") as HTMLInputElement).value;
      const b = (document.getElementById("pc-set2") as HTMLInputElement).value;
      const err = setPasscode(a, b);
      if (err) {
        hint.textContent = t(err === "mismatch" ? TEXT.errMismatch : TEXT.errFormat);
        hint.classList.add("pay-err");
        return;
      }
      onChanged();
    });
    box.append(first, second, save);
    return box;
  }

  const toggle = el("button", "pick");
  toggle.type = "button";
  toggle.textContent = t(TEXT.change);
  box.append(toggle);
  const holder = el("div", "pay-inline");
  box.append(holder);
  toggle.addEventListener("click", () => {
    holder.innerHTML = "";
    const cur = passField("pc-old2", TEXT.currentPass);
    const next = passField("pc-new2", TEXT.newPass);
    const again = passField("pc-confirm2", TEXT.confirmPass);
    const save = el("button", "pick on");
    save.type = "button";
    save.textContent = t(TEXT.saveChange);
    save.addEventListener("click", () => {
      const read = (id: string): string => (document.getElementById(id) as HTMLInputElement).value;
      const err = changePasscode(read("pc-old2"), read("pc-new2"), read("pc-confirm2"));
      if (err) {
        hint.textContent = t(
          err === "wrong"
            ? TEXT.errWrong
            : err === "mismatch"
              ? TEXT.errMismatch
              : err === "empty"
                ? TEXT.errEmpty
                : TEXT.errFormat,
        );
        hint.classList.add("pay-err");
        return;
      }
      onChanged();
    });
    holder.append(cur, next, again, save);
  });
  return box;
}

export function initPay(): void {
  document.addEventListener("astra:page", (e) => {
    if ((e as CustomEvent<string>).detail !== "pay" && order) {
      order = null;
      options = null;
      render();
    }
  });
  document.getElementById("pay-back")?.addEventListener("click", goBack);
  onLangChange(() => {
    if (order) render();
  });
}
