import { signatureLanguages, signatureOf, type Signature } from "../core/captain.ts";
import { isEnglish } from "./lang.ts";

const tr = (zh: string, en: string) => (isEnglish() ? en : zh);

export function signatureControls(initial: Signature, nickname: () => string, apply: (s: Signature) => boolean) {
  const panel = document.createElement("div");
  panel.className = "signature-options";
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.checked = initial.visible;
  const label = document.createElement("label");
  label.append(toggle, tr("在卡背显示署名", "Show signature on back"));
  const fields = document.createElement("div");
  const error = document.createElement("small");
  error.role = "alert";
  panel.append(label, fields, error);

  function select(title: string, values: readonly string[], labels: string[], value: string) {
    const input = document.createElement("select");
    input.setAttribute("aria-label", title);
    values.forEach((key, i) => input.add(new Option(labels[i], key, false, key === value)));
    fields.append(input);
    return input;
  }
  const language = select(
    tr("署名语言", "Signature language"),
    signatureLanguages,
    isEnglish()
      ? ["English", "Chinese", "German", "French", "Japanese", "Russian"]
      : ["英文", "中文", "德语", "法语", "日语", "俄语"],
    initial.language,
  );
  const script = select(
    tr("中文书体", "Chinese style"),
    ["running", "cursive"],
    [tr("行书", "Running script"), tr("草书", "Cursive script")],
    initial.script,
  );
  const ink = select(
    tr("墨色", "Ink"),
    ["gold", "rose"],
    [tr("黑金", "Black gold"), tr("玫瑰鎏金", "Rose gold")],
    initial.ink,
  );
  const spelling = document.createElement("input");
  spelling.type = "text";
  spelling.maxLength = 24;
  spelling.value = initial.spelling;
  spelling.placeholder = nickname() || tr("默认使用昵称", "Use nickname");
  spelling.setAttribute("aria-label", tr("署名写法", "Signature spelling"));
  const hint = document.createElement("small");
  hint.textContent = tr(
    "留空沿用昵称，也可填写所选语言的写法。",
    "Leave blank for your nickname or enter its local spelling.",
  );
  fields.append(spelling, hint);
  function sync() {
    fields.hidden = !toggle.checked;
    script.hidden = language.value !== "zh";
    spelling.lang = language.value;
  }
  sync();
  function change() {
    sync();
    const value = signatureOf({
      visible: toggle.checked,
      language: language.value as Signature["language"],
      ink: ink.value as Signature["ink"],
      script: script.value as Signature["script"],
      spelling: spelling.value,
    });
    error.textContent = apply(value) ? "" : tr("未能保存，请重新打开卡片。", "Could not save. Reopen the card.");
  }
  toggle.onchange = language.onchange = ink.onchange = script.onchange = change;
  spelling.oninput = (e) => {
    if (!(e as InputEvent).isComposing) change();
  };
  spelling.addEventListener("compositionend", change);
  return panel;
}

async function fontFor(s: Signature) {
  if (s.language === "zh") {
    if (s.script === "cursive") {
      await import("@fontsource/zhi-mang-xing/400.css");
      return '"Zhi Mang Xing", "STXingkai", KaiTi';
    }
    await import("@fontsource/long-cang/400.css");
    return '"STXingkai", "华文行楷", "Long Cang", KaiTi';
  }
  if (s.language === "ja") {
    await import("@fontsource/yuji-syuku/400.css");
    return '"Yuji Syuku", "Yu Mincho"';
  }
  if (s.language === "ru") {
    await import("@fontsource/marck-script/400.css");
    return '"Marck Script", "Segoe Script"';
  }
  await import("@fontsource/great-vibes/400.css");
  return '"Great Vibes", "Edwardian Script ITC"';
}

let serial = 0;
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

export function signatureArt(s: Signature, nickname: string) {
  const name = s.spelling || nickname;
  const id = "autograph-" + ++serial;
  const rose = s.ink === "rose";
  const root = svg("svg", {
    class: "card-signature",
    viewBox: "0 0 500 160",
    lang: s.language,
    role: "img",
    "aria-label": name,
  });
  const defs = svg("defs", {});
  const foil = svg("linearGradient", { id, x1: "0%", y1: "0%", x2: "15%", y2: "100%" });
  const colors = rose
    ? ["#dc735e", "#ffe5da", "#ffafa2", "#f59272"]
    : ["#aa6b1d", "#fff1af", "#e4ac4d", "#ffe6a0"];
  colors.forEach((color, i) => foil.append(svg("stop", { offset: String(i / 3), "stop-color": color })));
  const mask = svg("mask", {
    id: id + "-ink",
    maskUnits: "userSpaceOnUse",
    x: "0",
    y: "0",
    width: "500",
    height: "160",
  });
  const pen = svg("path", {
    class: "ink-stroke",
    pathLength: "1",
    stroke: "white",
    "stroke-width": "48",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    fill: "none",
  });
  mask.append(pen);
  defs.append(foil, mask);
  const text = svg("text", {
    x: "250",
    y: "100",
    "text-anchor": "middle",
    fill: "url(#" + id + ")",
    stroke: rose ? "#431425" : "#130d05",
    "stroke-width": "4",
    "paint-order": "stroke fill",
    "stroke-linejoin": "round",
    mask: "url(#" + id + "-ink)",
  });
  text.textContent = name;
  const tail = svg("path", {
    class: "ink-tail",
    pathLength: "1",
    stroke: rose ? "#ffc7b1" : "#efc470",
    "stroke-width": "2.4",
    "stroke-linecap": "round",
    fill: "none",
  });
  root.append(defs, text, tail);
  async function write() {
    const family = await fontFor(s).catch(() => '"Segoe Script", KaiTi');
    const size = ["zh", "ja"].includes(s.language) ? 86 : 100;
    await document.fonts.load(size + "px " + family, name).catch(() => []);
    if (!root.isConnected) return;
    text.style.fontFamily = family + ', "Segoe Script", "STXingkai", cursive';
    text.style.fontSize = size + "px";
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.font = size + "px " + text.style.fontFamily;
    const metrics = ctx.measureText(name);
    const width = Math.min(450, Math.max(1, metrics.width));
    if (metrics.width > 450) {
      text.setAttribute("textLength", "450");
      text.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }
    const left = 250 - width / 2,
      right = 250 + width / 2;
    // 斜向交错的笔迹遮罩随姓名长度变化，末尾单独收笔。
    let path = "M" + (left - 45) + " 140";
    for (let x = left - 45; x < right + 40; x += 34) path += " L" + (x + 35) + " 8 L" + (x + 34) + " 148";
    pen.setAttribute("d", path);
    tail.setAttribute(
      "d",
      "M" + left + " 135 Q250 116 " + (right + 12) + " 119 Q" + right + " 122 " + (right - 36) + " 129",
    );
    root.classList.add("writing");
  }
  void write();
  return root;
}
