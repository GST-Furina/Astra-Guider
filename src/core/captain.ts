import { loadAccount } from "./account.ts";
import { readStored, writeStored } from "./store.ts";
import { convert, currencyOf } from "./fx.ts";
import { CURRENCIES, type CurrencyCode } from "../data/currencies.ts";

export const grades = ["B", "B+", "A-", "A", "A+", "S", "SS", "SSS", "U"];
const variants = [2, 2, 4, 3, 1, 1, 1, 1, 0];
export const cards = (grade: string) =>
  Array.from({ length: variants[grades.indexOf(grade)] ?? 0 }, (_, i) => grade + (i + 1));
export const chips = (grade: string) =>
  grades.flatMap((g, i) =>
    i < 8 && g.replace(/[+-]$/, "") === grade.replace(/[+-]$/, "")
      ? [g + "1", ...([5, 6].includes(i) ? [g + "2"] : [])]
      : [],
  );
export function digits(n: number) {
  let out = "";
  while (out.length < n) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0];
    if (byte < 250) out += byte % 10;
  }
  return out;
}
export const signatureLanguages = ["en", "zh", "de", "fr", "ja", "ru"] as const;
export interface Signature {
  visible: boolean;
  language: (typeof signatureLanguages)[number];
  ink: "gold" | "rose";
  script: "running" | "cursive";
  spelling: string;
}
export function signatureOf(value?: Partial<Signature> | null): Signature {
  return {
    visible: value?.visible === true,
    language: value?.language && signatureLanguages.includes(value.language) ? value.language : "en",
    ink: value?.ink === "rose" ? "rose" : "gold",
    script: value?.script === "cursive" ? "cursive" : "running",
    spelling: typeof value?.spelling === "string" ? value.spelling.trim().slice(0, 24) : "",
  };
}

export interface Choice {
  signature?: Signature;
  grade: string;
  face: string;
  chip: string;
  nickname: string;
  number: string;
}
interface Card extends Choice {
  cvv: string;
  version: string;
}
export type Entry = {
  at: number;
  kind: "card" | "topup" | "payment" | "identity" | "command" | "boarding";
  text: string;
  id?: string;
  exchange?: { cost: number; source: CurrencyCode };
};
type Balances = Partial<Record<CurrencyCode, number>>;
interface Ledger {
  card?: Card;
  balances: Balances;
  entries: Entry[];
}
export function owner() {
  return loadAccount().accountNo || "guest";
}
const key = () => "demo-wallet:" + owner();
export function eligible() {
  const a = loadAccount();
  return a.verified && a.role === "captain" && a.command && !!a.accountNo;
}
function valid(c: Choice) {
  return (
    cards(c.grade).includes(c.face) &&
    chips(c.grade).includes(c.chip) &&
    typeof c.number === "string" &&
    /^8888\d{12}$/.test(c.number) &&
    typeof c.nickname === "string" &&
    !!c.nickname.trim() &&
    c.nickname.length <= 24
  );
}
export function ledger(): Ledger {
  const raw = readStored(key());
  if (!raw) return { balances: {}, entries: [] };
  try {
    const d: Ledger = JSON.parse(raw);
    const c = d.card;
    if (c && !(eligible() && valid(c) && /^\d{6}$/.test(c.cvv) && c.version)) delete d.card;
    if (d.card) d.card.signature = signatureOf(d.card.signature);
    if (!Array.isArray(d.entries) || !d.balances || typeof d.balances !== "object" || Array.isArray(d.balances))
      throw Error();
    for (const [code, n] of Object.entries(d.balances)) {
      if (!currencyOf(code as CurrencyCode) || !Number.isFinite(n) || n < 0) throw Error();
    }
    d.entries = d.entries.filter((e) => e && Number.isFinite(e.at) && typeof e.text === "string");
    return d;
  } catch {
    return { balances: {}, entries: [] };
  }
}
function commit(d: Ledger, e: Entry) {
  d.entries.unshift(e);
  const data = JSON.stringify(d);
  writeStored(key(), data);
  return readStored(key()) === data;
}
export function record(kind: "identity" | "command" | "boarding") {
  return commit(ledger(), { kind, at: Date.now(), text: "✓" });
}
// Only an unambiguous registration event from the account ledger can date a veteran.
export function veteranService(entries: Entry[], at:number) {
  const registrations=entries.filter(e=>e.kind==="identity");
  if(registrations.length!==1) return 0;
  const start=registrations[0].at;
  if(!Number.isSafeInteger(start) || start<=0 || start>at) return 0;
  const anniversary=new Date(start), year=new Date(at).getUTCFullYear();
  const years=year-anniversary.getUTCFullYear();
  anniversary.setUTCFullYear(year);
  return years-Number(anniversary.getTime()>at);
}
export function clearLedger() {
  writeStored(key(), "");
}
export function claimGuestLedger() {
  // Registration may inherit shortcuts, never guest money, cards or credentials.
  const account=owner();
  if (account==="guest" || readStored(key())) return;
  const dest="home-dock:"+account, raw=readStored("home-dock:guest");
  if (!raw || readStored(dest)!==null) return;
  try {
    const ids:unknown=JSON.parse(raw);
    if (Array.isArray(ids) && ids.every(v=>typeof v==="string"))
      writeStored(dest,JSON.stringify(ids));
  } catch { /* Ignore invalid optional preferences. */ }
}
/** 署名属于当前卡的展示偏好。禁止已失效卡片修改新卡。 */
export function saveSignature(version: string, settings: Signature) {
  const d = ledger();
  if (!d.card || d.card.version !== version) return false;
  d.card.signature = signatureOf(settings);
  const data = JSON.stringify(d);
  writeStored(key(), data);
  return readStored(key()) === data;
}

export function issue(c: Choice, previous?: string) {
  const d = ledger();
  if (!eligible() || !valid(c) || d.card?.version !== previous || d.card?.grade === c.grade) return false;
  let cvv = digits(6);
  while (cvv === d.card?.cvv) cvv = digits(6);
  d.card = { ...c, signature: signatureOf(c.signature), cvv, version: crypto.randomUUID() };
  return commit(d, {
    at: Date.now(),
    kind: "card",
    text: c.grade + " · •••• " + c.number.slice(-4),
    id: d.card.version,
  });
}
export type Bill = { kind: "topup" | "subscription" | "purchase"; amount: number | null; currency: CurrencyCode };
export type Quote = { direct: number; source?: CurrencyCode; cost: number; rate?: number };
// 模拟账本按十进制有效位去除浮点尾差。极小扣款必须能使余额实际减少。
const tidy = (n: number) => Number(n.toPrecision(15));
// 报价与结算必须使用同一余额精度，避免预览可付、确认后才发现余额没有变化。
function adjusted(old: number, delta: number): number | null {
  const next = tidy(old + delta);
  if (!Number.isFinite(next) || next < 0 || (delta > 0 ? next <= old : next >= old)) return null;
  return next;
}

export function quoteOptions(b: Bill, balances: Balances) {
  const options: Quote[] = [];
  const amount = b.amount;
  let precision = false;
  if (!amount || !Number.isFinite(amount) || amount <= 0 || !currencyOf(b.currency)) return { options, precision };
  const available = balances[b.currency] ?? 0;
  if (!Number.isFinite(available) || available < 0) return { options, precision };
  const direct = Math.min(available, amount);
  if (direct === amount) {
    if (adjusted(available, -direct) === null) precision = true;
    else options.push({ direct, cost: 0 });
  } else {
    for (const { code } of CURRENCIES) {
      const balance = balances[code] ?? 0;
      if (code === b.currency || balance <= 0) continue;
      const rate = convert(1, b.currency, code);
      if (!rate) continue;
      const cost = tidy((amount - direct) * rate);
      if (cost > balance) continue;
      if (!cost || adjusted(balance, -cost) === null) precision = true;
      else options.push({ direct, source: code, cost, rate });
    }
  }
  return { options, precision };
}

export function quotes(b: Bill, balances: Balances): Quote[] {
  return quoteOptions(b, balances).options;
}

export interface Tx {
  id: string;
  account: string;
  method: string;
  network: string;
  version?: string;
  quote?: Quote;
}
export function settle(b: Bill, x: Tx) {
  const d = ledger(),
    amount = b.amount;
  if (!x.id || owner() !== x.account || d.entries.some((e) => e.id === x.id) || !currencyOf(b.currency))
    return false;
  if (amount === null ? b.kind !== "subscription" : !Number.isFinite(amount) || amount <= 0) return false;
  const adjust = (code: CurrencyCode, delta: number) => {
    const old = d.balances[code] ?? 0,
      next = adjusted(old, delta);
    if (next === null) return false;
    d.balances[code] = next;
    return true;
  };
  let exchange: Entry["exchange"];
  const text = (amount === null ? "—" : amount + " " + b.currency) + " · " + x.network + " / " + x.method;
  if (x.method === "captain") {
    if (
      !d.card ||
      d.card.version !== x.version ||
      !["starnet", "blackhole"].includes(x.network) ||
      b.kind === "topup"
    )
      return false;
    if (amount !== null) {
      const q = quotes(b, d.balances).find((v) => v.source === x.quote?.source);
      if (!q || q.cost !== x.quote?.cost || q.direct !== x.quote.direct) return false;
      if (q.direct && !adjust(b.currency, -q.direct)) return false;
      if (q.source && !adjust(q.source, -q.cost)) return false;
      if (q.source) exchange = { cost: q.cost, source: q.source };
    }
  } else if (b.kind === "topup" && amount && !adjust(b.currency, amount)) return false;
  return commit(d, { kind: b.kind === "topup" ? "topup" : "payment", text, exchange, id: x.id, at: Date.now() });
}
