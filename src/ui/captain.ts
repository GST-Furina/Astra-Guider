import { saveSignature, signatureOf } from "../core/captain.ts";
import { signatureArt, signatureControls } from "./signature.ts";
import { starName, statusName } from "./voyage-labels.ts";
import { currencyOf, formatAmount } from "../core/fx.ts";
import type { CurrencyCode } from "../data/currencies.ts";
import { type Entry, cards, chips, digits, grades, issue, ledger, owner, type Choice } from "../core/captain.ts";
import { belongsHere, loadBook } from "../core/orders.ts";
import { loadLog } from "../core/subscription-log.ts";
import { METHODS, NETWORKS } from "../data/payments.ts";
import { isEnglish, t } from "./lang.ts";

const tr = (zh: string, en: string) => (isEnglish() ? en : zh);
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const n = document.createElement(tag);
  n.className = cls;
  n.textContent = text;
  return n;
}
function action(text: string, fn: () => void, active = false) {
  const b = node("button", text, active ? "pick on" : "pick");
  b.type = "button";
  b.onclick = fn;
  return b;
}
function art(src: string) {
  const im = node("img");
  im.src = src;
  im.alt = "";
  return im;
}
// 每套原画的芯片槽位置、背面深色横条中心及 CVV 栏中心（百分比）。
type Layout = [left: number, top: number, width: number, stripe: number, cvv: number];
const layout: Record<string, Layout> = {
  "A-1": [6, 11, 17, 15.5, 87],
  "A-2": [10, 11, 23, 21, 41],
  "A-3": [6, 11, 17, 15, 87],
  "A-4": [6, 11, 17, 15, 87],
  "A+1": [8, 11, 23, 20, 40],
  A1: [6, 11, 17, 15, 87],
  A2: [8, 11, 23, 20, 40],
  A3: [6, 11, 17, 15, 87],
  "B+1": [8, 11, 23, 21, 41],
  "B+2": [6, 10, 18, 19.5, 38],
  B1: [8, 11, 23, 21, 41],
  B2: [6.5, 10, 18, 19.5, 38.5],
  S1: [6.8, 10.5, 18.2, 19, 36],
  SS1: [6.8, 10.5, 18.2, 19, 36],
  SSS1: [6.8, 10.5, 18.2, 19, 36],
};
function preview(c: Choice, back: boolean, cvv: string) {
  const [left, top, width, stripe, line] = layout[c.face];
  const frame = node("div", "", "captain-art");
  frame.append(art("/cards/" + c.face + (back ? ".2.webp" : ".1.webp")));
  if (!back) {
    const chip = art("/chips/" + c.chip + ".webp");
    chip.className = "captain-chip";
    Object.assign(chip.style, { left: left + "%", top: top + "%", width: width + "%" });
    frame.append(chip);
  } else {
    const one = line === 87;
    const no = node("span", c.number.padEnd(16, "•").match(/.{4}/g)!.join(" "), "captain-no");
    const code = node("span", cvv, "captain-code");
    const validity = node("span", "No Expiry", "captain-valid");
    validity.lang = "en";
    if (c.grade.startsWith("S")) validity.classList.add("compact");
    no.style.top = stripe + "%";
    // 蓝色恒星款的右侧高光占据了磁条末端。
    if (c.face === "A-2") no.classList.add("avoid-flare");
    code.style.top = line + "%";
    validity.style.top = (one ? 6.5 : line) + "%";
    frame.classList.toggle("single", one);
    frame.classList.toggle("gold-number", ["B+1", "B+2", "A-3", "A1", "SS1", "SSS1"].includes(c.face));
    frame.append(no, code, validity);
    const signature = c.signature;
    if (signature?.visible && (signature.spelling || c.nickname.trim())) {
      frame.append(signatureArt(signature, c.nickname.trim()));
    }
  }
  return frame;
}
function openGallery(card: Choice, back: boolean) {
  const dialog = node("dialog", "", "captain-gallery");
  dialog.setAttribute("aria-label", tr("全屏鉴赏", "Card viewer"));
  const stage = node("div", "", "gallery-stage");
  const bar = node("div", "", "captain-row");
  let chipOnly = false;
  const zoom = node("input");
  zoom.type = "range";
  zoom.min = "1";
  zoom.max = "4";
  zoom.step = "0.1";
  zoom.value = "1";
  zoom.setAttribute("aria-label", tr("缩放", "Zoom"));
  const scale = node("output");
  const flip = action("", () => { back = !back; render(); });
  const chip = action("", () => { chipOnly = !chipOnly; render(); });
  const reset = action(tr("复位", "Reset"), () => { zoom.value = "1"; resize(); });
  const close = action(tr("关闭", "Close"), () => dialog.close());
  function resize() {
    const frame = stage.firstElementChild as HTMLElement;
    const image = frame.querySelector("img");
    if (!image?.naturalHeight) return;
    const fit = Math.min(stage.clientWidth * .95, stage.clientHeight * .95 * image.naturalWidth / image.naturalHeight);
    frame.style.width = fit * zoom.valueAsNumber + "px";
    scale.textContent = Math.round(zoom.valueAsNumber * 100) + "%";
    stage.scrollTo((stage.scrollWidth - stage.clientWidth) / 2, (stage.scrollHeight - stage.clientHeight) / 2);
  }
  function render() {
    flip.disabled = chipOnly;
    flip.textContent = back ? tr("正面", "Front") : tr("背面", "Back");
    chip.textContent = chipOnly ? tr("卡片", "Card") : tr("芯片", "Chip");
    const frame = chipOnly ? node("div", "", "captain-art") : preview(card, back, "••••••");
    if (chipOnly) frame.append(art("/chips/detail/" + card.chip + ".webp"));
    stage.replaceChildren(frame);
    frame.querySelector("img")!.onload = resize;
    resize();
  }
  zoom.oninput = resize;
  bar.append(flip, chip, zoom, scale, reset, close);
  dialog.append(stage, bar);
  document.body.append(dialog);
  dialog.showModal();
  render();
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  dialog.onclose = () => { observer.disconnect(); dialog.remove(); };
  stage.onclick = (event) => { if (event.target === stage) dialog.close(); };
}

export function captainPanel(refresh: () => void) {
  const box = node("div", "", "box captain-box");
  const current = ledger().card,
    account = owner();
  let editing = !current,
    back = false,
    show = false;
  const c: Choice = {
    grade: "B",
    face: "B1",
    chip: "B1",
    nickname: current?.nickname ?? "",
    signature: signatureOf(current?.signature),
    number: current?.number ?? "8888" + digits(12),
  };
  function paint() {
    const shown = editing ? c : current!;
    const title = node("div", "", "qual-head");
    title.append(
      node("strong", tr("舰长卡", "Captain card") + " · " + shown.grade),
      node("span", editing ? tr("签发预览", "Preview") : tr("当前有效", "Active"), "qual-status ok"),
    );
    const flip = action("", () => {
      back = !back;
      show = false;
      paint();
    });
    flip.className = "captain-flip";
    flip.setAttribute("aria-label", tr("翻转舰长卡", "Flip captain card"));
    const update = (animate = false) => {
      const frame = preview(shown, back, show && !editing ? current!.cvv : "••••••");
      if (!animate) frame.style.animation = "none";
      flip.replaceChildren(frame);
    };
    update(true);
    const visual = node("div", "", "captain-visual");
    visual.append(flip);
    box.replaceChildren(title, visual);
    box.classList.toggle("editing", editing);
    const tools = node("div", "", "captain-row");
    tools.append(action(back ? tr("查看正面", "Front") : tr("查看背面", "Back"), () => flip.click()));
    tools.prepend(action(tr("全屏鉴赏", "Full screen"), () => openGallery(shown, back)));
    const preferences = signatureControls(signatureOf(shown.signature), () => shown.nickname, (value) => {
      if (!editing && (!current || !saveSignature(current.version, value))) return false;
      shown.signature = value;
      if (!editing) c.signature = signatureOf(value);
      if (!back && value.visible) {
        const field = preferences.querySelector<HTMLInputElement>("input[type=text]");
        const caret = field && document.activeElement === field ? field.selectionStart : null;
        flip.click();
        if (caret !== null && field) {
          const next = box.querySelector<HTMLInputElement>(".signature-options input[type=text]");
          if (next) {
            next.value = field.value;
            next.focus({ preventScroll: true });
            next.setSelectionRange(caret, caret);
          }
        }
      } else update();
      return true;
    });
    if (!editing) {
      if (back)
        tools.append(
          action(show ? tr("隐藏 CVV", "Hide CVV") : tr("显示 CVV", "Show CVV"), () => {
            show = !show;
            paint();
          }),
        );
      tools.append(
        action(tr("变更等级并换卡", "Change grade & reissue"), () => {
          editing = true;
          back = show = false;
          c.grade = current!.grade === "B" ? "B+" : "B";
          c.face = cards(c.grade)[0];
          c.chip = chips(c.grade)[0];
          paint();
        }),
      );
      visual.append(
        tools,
        preferences,
        node(
          "p",
          tr("No Expiry · 星联网 / 黑洞视野 · 全币种", "No Expiry · StarNet / Blackhole Vision · All currencies"),
          "mute",
        ),
      );
      return;
    }
    visual.append(tools);
    const levels = node("div", "", "captain-row");
    for (const grade of grades) {
      const button = action(
        grade,
        () => {
          c.grade = grade;
          c.face = cards(grade)[0];
          c.chip = chips(grade)[0];
          back = false;
          paint();
        },
        grade === c.grade,
      );
      button.disabled = grade === "U" || grade === current?.grade;
      levels.append(button);
    }
    box.append(levels, node("small", tr("U 级暂未开放", "Grade U is not available yet"), "mute"));
    for (const key of ["face", "chip"] as const) {
      const face = key === "face";
      const row = node("div", "", "captain-row");
      row.append(node("span", face ? tr("卡面", "Design") : tr("芯片", "Chip")));
      for (const id of face ? cards(c.grade) : chips(c.grade)) {
        const b = action("", () => {
          c[key] = id;
          back = false;
          paint();
        });
        b.className = "captain-thumb";
        b.setAttribute("aria-pressed", String(id === c[key]));
        b.setAttribute("aria-label", row.firstChild!.textContent + " " + c.grade);
        b.append(art(face ? "/cards/thumb/" + id + ".1.webp" : "/chips/thumb/" + id + ".webp"));
        row.append(b);
      }
      box.append(row);
    }
    const name = node("input");
    name.maxLength = 24;
    name.value = c.nickname;
    name.placeholder = tr("舰长昵称", "Captain nickname");
    name.setAttribute("aria-label", name.placeholder);
    name.oninput = () => {
      c.nickname = name.value;
      const spelling = preferences.querySelector("input[type=text]");
      if (spelling instanceof HTMLInputElement) spelling.placeholder = name.value || tr("默认使用昵称", "Use nickname");
      update();
    };
    const row = node("div", "", "captain-row");
    const tail = node("input");
    tail.inputMode = "numeric";
    tail.maxLength = 12;
    tail.value = c.number.slice(4);
    tail.setAttribute("aria-label", tr("卡号后十二位", "Last 12 digits"));
    tail.oninput = () => {
      tail.value = tail.value.replace(/\D/g, "").slice(0, 12);
      c.number = "8888" + tail.value;
      update();
    };
    row.append(
      node("strong", "8888"),
      tail,
      action(tr("随机", "Random"), () => {
        tail.value = digits(12);
        c.number = "8888" + tail.value;
        update();
      }),
    );
    if (current)
      row.append(
        action(tr("保留原卡号", "Keep number"), () => {
          c.number = current.number;
          tail.value = c.number.slice(4);
          update();
        }),
      );
    const error = node("p", "", "pay-err");
    error.role = "alert";
    const submit = action(
      current ? tr("确认换发", "Reissue") : tr("确认签发", "Issue card"),
      () => {
        if (!c.nickname.trim() || c.number.length !== 16) {
          error.textContent = tr("请填写昵称和完整的十二位尾号", "Enter a nickname and all 12 digits");
          return;
        }
        if (account !== owner() || !issue({ ...c, nickname: c.nickname.trim() }, current?.version)) {
          error.textContent = tr("签发失败，请检查资格与本地存储", "Check clearance and storage");
          return;
        }
        refresh();
        document.querySelector(".captain-flip")?.classList.add("issued");
      },
      true,
    );
    box.append(
      name,
      preferences,
      row,
      node(
        "small",
        current
          ? tr(
              "原卡将失效，保留申请记录并重新生成 CVV",
              "Old card deactivated. History retained and CVV regenerated.",
            )
          : tr("模拟卡 · No Expiry · 仅保存在本机", "Demo card · No Expiry · Stored locally"),
        "mute",
      ),
      error,
      submit,
    );
    if (current)
      box.append(
        action(tr("取消", "Cancel"), () => {
          editing = false;
          back = false;
          paint();
        }),
      );
  }
  paint();
  return box;
}

export function historyPanel() {
  const box = node("details", "", "box captain-box");
  const labels: Record<string, string> = {
    all: tr("总览", "Overview"),
    identity: tr("身份认证", "Identity"),
    boarding: tr("登舰资格", "Boarding clearance"),
    command: tr("执舰资格", "Command clearance"),
    card: tr("舰长卡", "Captain card"),
    payment: tr("支付", "Payment"),
    topup: tr("充值", "Top-up"),
    subscription: tr("订阅", "Subscription"),
    voyage: tr("航程", "Voyage"),
  };
  const select = node("select");
  select.setAttribute("aria-label", tr("记录类型", "Record type"));
  for (const [key, name] of Object.entries(labels)) select.add(new Option(name, key));
  const list = node("div", "", "captain-history");
  function displayDetail(entry: Entry) {
    const { text, exchange } = entry;
    if (entry.kind !== "payment" && entry.kind !== "topup") return text;
    // 兼容旧账本已写入文本的 FX 金额。
    const detail = text
      .replace(/ · FX −/g, tr(" · 购汇 −", " · FX −"))
      .replace(/([0-9.eE+\-]+) ([A-Z]{3,5})\b/g, (original, amount, code: CurrencyCode) =>
        currencyOf(code) && Number.isFinite(Number(amount))
          ? formatAmount(Number(amount), code) + " " + code
          : original,
      )
      .replace(/ · (\w+) \/ (\w+)/, (original, network, method) => {
        const n = NETWORKS.find((item) => item.id === network);
        const m = METHODS.find((item) => item.id === method);
        return n && m ? " · " + t(n.name) + " / " + t(m.name) : original;
      });
    return exchange && currencyOf(exchange.source)
      ? detail + tr(" · 购汇 −", " · FX −") + formatAmount(exchange.cost, exchange.source) + " " + exchange.source
      : detail;
  }
  function render() {
    const subscriptions = loadLog();
    const linked = new Set(subscriptions.map((r) => r.orderNo).filter(Boolean));
    const d = ledger(),
      book = loadBook();
    const payments = new Map(d.entries.filter((e) => e.kind === "payment" && e.id).map((e) => [e.id, e]));
    const rows = [
      ...d.entries
        .filter((e) => !(select.value === "all" && e.kind === "payment" && e.id && linked.has(e.id)))
        .map((e) => ({
          ...e,
          text:
            displayDetail(e) +
            (e.kind === "payment" && e.id ? " · " + e.id : "") +
            (e.kind === "card"
              ? e.id === d.card?.version
                ? tr(" · 有效", " · Active")
                : tr(" · 已失效", " · Inactive")
              : ""),
        })),
      ...subscriptions.map((r) => ({
        kind: "subscription",
        at: Date.parse(r.at),
        text:
          r.planName +
          " · " +
          r.orderNo +
          (select.value === "all" && payments.has(r.orderNo)
            ? " · " + displayDetail(payments.get(r.orderNo)!).replace(/^— · /, "")
            : ""),
      })),
      ...[...book.history, ...(book.current && belongsHere(book.current) ? [book.current] : [])].map((r) => ({
        kind: "voyage",
        at: r.updatedAt,
        text: starName(r.fromId) + " → " + starName(r.landedAt ?? r.toId) + " · " + statusName(r.status),
      })),
    ]
      .filter((e) => select.value === "all" || e.kind === select.value)
      .sort((a, b) => b.at - a.at);
    list.replaceChildren();
    if (!rows.length) list.append(node("p", tr("暂无记录", "No records"), "mute"));
    for (const e of rows) {
      const row = node("div");
      row.append(
        node(
          "small",
          new Date(e.at).toLocaleString(isEnglish() ? "en-US" : "zh-CN") + " · " + labels[e.kind],
          "mute",
        ),
        node("p", e.text),
      );
      list.append(row);
    }
  }
  select.onchange = render;
  box.ontoggle = () => {
    if (box.open) render();
  };
  box.append(node("summary", tr("申请与活动记录", "Applications & activity")), select, list);
  return box;
}
