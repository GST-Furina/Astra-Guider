/* 个人身份认证（演示）：身份类型 → 资料 → 信用卡 → 电子卡 → 扫描证件 → 短信 →（舰长）生物识别。
 * 不接摄像头、不发短信、不上传任何资料；姓名/税号/卡号/电话只留在本模块的内存里，
 * 只有认证状态、账户号、姓名、国籍、身份类型进 localStorage（见 core/account.ts 的白名单）。 */

import { loadAccount, saveAccount, type Role } from "../core/account.ts";
import { grant } from "../core/credentials.ts";
import {
  digitsOnly,
  makeAccountNo,
  makeEcardNo,
  makeSmsCode,
  validCardNumber,
  validName,
  validPhone,
  validTaxId,
} from "../core/identity.ts";
import { onLangChange, t } from "./lang.ts";
import { showPage } from "./nav.ts";

const NATIONALITIES = [
  { code: "CN", zh: "中国", en: "China" },
  { code: "US", zh: "美国", en: "United States" },
  { code: "JP", zh: "日本", en: "Japan" },
  { code: "GB", zh: "英国", en: "United Kingdom" },
  { code: "DE", zh: "德国", en: "Germany" },
  { code: "FR", zh: "法国", en: "France" },
  { code: "RU", zh: "俄罗斯", en: "Russia" },
  { code: "IN", zh: "印度", en: "India" },
  { code: "BR", zh: "巴西", en: "Brazil" },
  { code: "AU", zh: "澳大利亚", en: "Australia" },
  { code: "CA", zh: "加拿大", en: "Canada" },
  { code: "SG", zh: "新加坡", en: "Singapore" },
];

const GENDERS = [
  { id: "female", zh: "女", en: "Female" },
  { id: "male", zh: "男", en: "Male" },
  { id: "other", zh: "其他", en: "Other" },
  { id: "none", zh: "不便透露", en: "Prefer not to say" },
];

interface Form {
  role: Role | null;
  name: string;
  gender: string;
  nationality: string;
  taxId: string;
  cardNo: string;
  phone: string;
  smsIssued: string;
  smsInput: string;
  ecard: boolean;
  idScan: boolean;
  passportScan: boolean;
  shipCard: boolean;
  fingerprint: boolean;
  face: boolean;
  scanning: string | null;
  error: string | null;
}

function emptyForm(): Form {
  return {
    role: null,
    name: "",
    gender: "none",
    nationality: "CN",
    taxId: "",
    cardNo: "",
    phone: "",
    smsIssued: "",
    smsInput: "",
    ecard: false,
    idScan: false,
    passportScan: false,
    shipCard: false,
    fingerprint: false,
    face: false,
    scanning: null,
    error: null,
  };
}

let form: Form = emptyForm();
let ecardNo: string | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  return node;
}

function section(title: string, hint?: string): HTMLElement {
  const box = el("section", "box id-block");
  const head = el("div", "section-head");
  const h = el("h2");
  h.textContent = title;
  head.append(h);
  if (hint) {
    const p = el("p", "mute");
    p.textContent = hint;
    head.append(p);
  }
  box.append(head);
  return box;
}

function field(label: string, input: HTMLInputElement | HTMLSelectElement): HTMLElement {
  const wrap = el("label", "pay-field");
  const span = el("span", "pay-field-label");
  span.textContent = label;
  wrap.append(span, input);
  return wrap;
}

function textInput(id: string, value: string, placeholder = ""): HTMLInputElement {
  const input = el("input", "pay-input");
  input.id = id;
  input.type = "text";
  input.value = value;
  input.placeholder = placeholder;
  input.autocomplete = "off";
  return input;
}

function select(id: string, options: { value: string; label: string }[], value: string): HTMLSelectElement {
  const node = el("select");
  node.id = id;
  for (const item of options) {
    const option = el("option");
    option.value = item.value;
    option.textContent = item.label;
    node.append(option);
  }
  node.value = value;
  return node;
}

function scanRow(label: string, key: "idScan" | "passportScan" | "shipCard" | "fingerprint" | "face", doneText: string, actionText: string): HTMLElement {
  const row = el("div", "id-scan");
  const name = el("span", "id-scan-name");
  name.textContent = label;

  const state = el("span", "id-scan-state");
  const done = form[key];
  state.textContent = done ? doneText : form.scanning === key ? t({ zh: "扫描中…", en: "Scanning…" }) : t({ zh: "未完成", en: "Pending" });
  state.classList.toggle("ok", done);

  const btn = el("button", "pick");
  btn.type = "button";
  btn.disabled = done || form.scanning !== null;
  btn.textContent = done ? t({ zh: "已完成", en: "Done" }) : actionText;
  btn.addEventListener("click", () => {
    form.scanning = key;
    render();
    window.setTimeout(() => {
      form[key] = true;
      form.scanning = null;
      render();
    }, 900);
  });

  row.append(name, state, btn);
  return row;
}

function validate(): string[] {
  const problems: string[] = [];
  if (!form.role) problems.push(t({ zh: "身份类型", en: "role" }));
  if (!validName(form.name)) problems.push(t({ zh: "姓名（仅英文字母，可含空格）", en: "name (letters and spaces only)" }));
  if (!validTaxId(form.taxId)) problems.push(t({ zh: "税号（字母数字，5–20 位）", en: "tax ID (5–20 letters or digits)" }));
  if (!validCardNumber(form.cardNo)) problems.push(t({ zh: "信用卡号", en: "card number" }));
  if (!form.ecard) problems.push(t({ zh: "电子卡申领", en: "e-card application" }));
  if (!form.idScan) problems.push(t({ zh: "身份证扫描", en: "ID scan" }));
  if (!form.passportScan) problems.push(t({ zh: "护照扫描", en: "passport scan" }));
  if (!validPhone(form.phone)) problems.push(t({ zh: "电话号码", en: "phone number" }));
  if (!form.smsIssued) problems.push(t({ zh: "短信验证码", en: "SMS code" }));
  if (form.role === "captain") {
    if (!form.shipCard) problems.push(t({ zh: "舰艇认证卡", en: "vessel certificate" }));
    if (!form.fingerprint || !form.face) problems.push(t({ zh: "指纹与面部比对", en: "fingerprint and face match" }));
  }
  return problems;
}

function renderForm(host: HTMLElement): void {
  // ① 身份类型
  const roleBox = section(
    t({ zh: "身份", en: "Role" }),
    t({ zh: "舰长需要额外的舰艇认证卡、指纹与面部比对", en: "Captains also need a vessel certificate, fingerprint and face match" }),
  );
  const roleRow = el("div", "id-roles");
  for (const item of [
    { id: "user" as Role, zh: "普通用户", en: "Regular user" },
    { id: "captain" as Role, zh: "舰长", en: "Captain" },
  ]) {
    const btn = el("button", "pay-option id-role");
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(form.role === item.id));
    btn.classList.toggle("on", form.role === item.id);
    btn.textContent = t(item);
    btn.addEventListener("click", () => {
      form.role = item.id;
      render();
    });
    roleRow.append(btn);
  }
  roleBox.append(roleRow);

  // ② 资料
  const infoBox = section(
    t({ zh: "资料", en: "Details" }),
    t({ zh: "姓名与税号只允许英文字母和数字，姓名可含空格；资料仅用于本次演示，不会上传", en: "Name and tax ID accept letters and digits only (spaces allowed in the name); nothing is uploaded" }),
  );
  const name = textInput("id-name", form.name, "ZHANG SAN");
  name.addEventListener("input", () => {
    form.name = name.value;
  });
  const tax = textInput("id-tax", form.taxId, "A12345678");
  tax.addEventListener("input", () => {
    form.taxId = tax.value;
  });
  const card = textInput("id-card", form.cardNo, "4242 4242 4242 4242");
  card.inputMode = "numeric";
  card.addEventListener("input", () => {
    card.value = digitsOnly(card.value, 19);
    form.cardNo = card.value;
  });

  const gender = select("id-gender", GENDERS.map((g) => ({ value: g.id, label: t(g) })), form.gender);
  gender.addEventListener("change", () => {
    form.gender = gender.value;
  });

  const nat = select("id-nat", NATIONALITIES.map((n) => ({ value: n.code, label: t(n) })), form.nationality);
  nat.addEventListener("change", () => {
    form.nationality = nat.value;
  });

  infoBox.append(
    field(t({ zh: "姓名", en: "Name" }), name),
    field(t({ zh: "性别", en: "Gender" }), gender),
    field(t({ zh: "国籍", en: "Nationality" }), nat),
    field(t({ zh: "所在国家税号", en: "Tax ID" }), tax),
  );

  // ③ 信用卡
  const cardBox = section(
    t({ zh: "信用卡", en: "Credit card" }),
    t({ zh: "至少一张；卡号只留在内存，提交或退出即丢弃", en: "At least one card; the number stays in memory and is discarded on exit" }),
  );
  cardBox.append(field(t({ zh: "卡号", en: "Card number" }), card));

  // ④ 电子卡
  const ecardBox = section(t({ zh: "世界身份认证电子卡", en: "World identity e-card" }), t({ zh: "免费申领；认证通过后生成", en: "Free; issued after verification" }));
  const ecardRow = el("div", "id-scan");
  const ecardName = el("span", "id-scan-name");
  ecardName.textContent = t({ zh: "电子卡", en: "E-card" });
  const ecardValue = el("span", "id-scan-state");
  ecardValue.classList.toggle("ok", form.ecard);
  ecardValue.textContent = form.ecard ? t({ zh: "已申领", en: "Issued" }) : t({ zh: "未申领", en: "Not issued" });
  const ecardBtn = el("button", "pick");
  ecardBtn.type = "button";
  ecardBtn.textContent = form.ecard ? t({ zh: "已申领", en: "Issued" }) : t({ zh: "申领（免费）", en: "Apply (free)" });
  ecardBtn.disabled = form.ecard;
  ecardBtn.addEventListener("click", () => {
    form.ecard = true;
    render();
  });
  ecardRow.append(ecardName, ecardValue, ecardBtn);
  ecardBox.append(ecardRow);

  // ⑤ 扫描证件
  const scanBox = section(
    t({ zh: "证件扫描（模拟）", en: "Document scan (mock)" }),
    t({ zh: "不调用摄像头、不读取文件，只播放模拟进度", en: "No camera or file access; a mock progress only" }),
  );
  scanBox.append(
    scanRow(t({ zh: "本国身份证", en: "National ID" }), "idScan", t({ zh: "已识别", en: "Captured" }), t({ zh: "模拟扫描", en: "Mock scan" })),
    scanRow(t({ zh: "护照", en: "Passport" }), "passportScan", t({ zh: "已识别", en: "Captured" }), t({ zh: "模拟扫描", en: "Mock scan" })),
  );

  // ⑥ 舰长专属
  let captainBox: HTMLElement | null = null;
  if (form.role === "captain") {
    const capBox = section(
      t({ zh: "舰长认证", en: "Captain verification" }),
      t({ zh: "舰艇认证卡、指纹、面部三项都要通过（全部为模拟）", en: "Vessel certificate, fingerprint and face match (all mock)" }),
    );
    capBox.append(
      scanRow(t({ zh: "星际舰艇认证卡", en: "Vessel certificate" }), "shipCard", t({ zh: "已提交", en: "Submitted" }), t({ zh: "提交认证卡", en: "Submit certificate" })),
      scanRow(t({ zh: "指纹", en: "Fingerprint" }), "fingerprint", t({ zh: "比对通过", en: "Matched" }), t({ zh: "模拟通过", en: "Mock pass" })),
      scanRow(t({ zh: "面部", en: "Face" }), "face", t({ zh: "比对通过", en: "Matched" }), t({ zh: "模拟通过", en: "Mock pass" })),
    );
    captainBox = capBox;
  }

  // ⑦ 电话与验证码
  const phoneBox = section(
    t({ zh: "电话与短信验证", en: "Phone and SMS" }),
    t({ zh: "演示环境：验证码直接显示在页面上，不会真的发短信", en: "Demo: the code is shown on the page; no SMS is sent" }),
  );
  const phone = textInput("id-phone", form.phone, "+86 13800000000");
  phone.inputMode = "tel";
  phone.addEventListener("input", () => {
    form.phone = phone.value;
  });
  const send = el("button", "pick");
  send.type = "button";
  send.textContent = t({ zh: "发送验证码", en: "Send code" });
  send.addEventListener("click", () => {
    if (!validPhone(form.phone)) {
      form.error = t({ zh: "电话号码格式不对", en: "Invalid phone number" });
      render();
      return;
    }
    form.smsIssued = makeSmsCode();
    form.error = null;
    render();
  });
  const sendRow = el("div", "id-scan");
  const sendLabel = el("span", "id-scan-name");
  sendLabel.textContent = t({ zh: "验证码", en: "Code" });
  const code = el("span", "id-scan-state");
  code.textContent = form.smsIssued ? t({ zh: `模拟验证码：${form.smsIssued}`, en: `Mock code: ${form.smsIssued}` }) : t({ zh: "未发送", en: "Not sent" });
  sendRow.append(sendLabel, code, send);

  const sms = textInput("id-sms", form.smsInput, t({ zh: "输入 6 位验证码", en: "6-digit code" }));
  sms.inputMode = "numeric";
  sms.addEventListener("input", () => {
    sms.value = digitsOnly(sms.value, 6);
    form.smsInput = sms.value;
  });

  phoneBox.append(field(t({ zh: "电话号码", en: "Phone" }), phone), sendRow, field(t({ zh: "验证码", en: "Code" }), sms));

  // ⑧ 提交
  const submit = el("button", "pick on id-submit");
  submit.type = "button";
  submit.textContent = t({ zh: "提交认证", en: "Submit verification" });
  submit.addEventListener("click", () => {
    const problems = validate();
    if (problems.length > 0) {
      form.error = `${t({ zh: "还缺少：", en: "Missing: " })}${problems.join("、")}`;
      render();
      return;
    }
    if (form.smsInput !== form.smsIssued) {
      form.error = t({ zh: "验证码不正确", en: "Wrong verification code" });
      render();
      return;
    }
    const next = saveAccount({
      verified: true,
      accountNo: makeAccountNo(),
      name: form.name.trim().toUpperCase(),
      nationality: form.nationality,
      role: form.role,
    });
    if (next.role === "captain") grant("biometrics");
    grant("ecard");
    ecardNo = makeEcardNo();
    form = emptyForm();
    render();
  });

  host.append(roleBox, infoBox, cardBox, ecardBox, scanBox);
  if (captainBox) host.append(captainBox);
  host.append(phoneBox);
  if (form.error) {
    const error = el("p", "pay-err");
    error.setAttribute("role", "alert");
    error.textContent = form.error;
    host.append(error);
  }
  host.append(submit);
}

function render(): void {
  const host = document.getElementById("identity-body");
  if (!host) return;
  host.innerHTML = "";

  const account = loadAccount();
  if (account.verified) {
    const box = section(t({ zh: "认证完成", en: "Verified" }), t({ zh: "电子信息卡与 Astra 账户已创建（演示）", en: "E-card and Astra account created (demo)" }));
    const card = el("div", "id-ecard");
    const brand = el("span", "id-ecard-brand");
    brand.textContent = "ASTRA";
    const no = el("strong", "id-ecard-no");
    no.textContent = account.accountNo ?? "—";
    const who = el("span", "id-ecard-name");
    who.textContent = `${account.name || "—"} · ${t(account.role === "captain" ? { zh: "舰长", en: "Captain" } : { zh: "普通用户", en: "Regular user" })}`;
    const tag = el("span", "id-ecard-tag");
    tag.textContent = ecardNo
      ? `${ecardNo} · ${t({ zh: "世界身份认证电子卡 · 演示", en: "World identity e-card · demo" })}`
      : t({ zh: "世界身份认证电子卡 · 演示", en: "World identity e-card · demo" });
    card.append(brand, no, who, tag);
    const back = el("button", "pick on");
    back.type = "button";
    back.textContent = t({ zh: "返回「我的」", en: "Back to Me" });
    back.addEventListener("click", () => showPage("me"));
    box.append(card, back);
    host.append(box);
    return;
  }

  renderForm(host);
}

export function openIdentity(): void {
  form = emptyForm();
  showPage("identity");
  render();
}

export function initIdentity(): void {
  document.getElementById("identity-back")?.addEventListener("click", () => showPage("me"));
  onLangChange(() => {
    if (document.getElementById("identity")?.classList.contains("on")) render();
  });
}
