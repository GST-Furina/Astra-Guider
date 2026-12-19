import { signatureOf, saveSignature } from "../src/core/captain.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  cards,
  chips,
  grades,
  issue,
  ledger,
  settle,
  quotes,
  quoteOptions,
  clearLedger,
} from "../src/core/captain.ts";
import { convert } from "../src/core/fx.ts";
import { CURRENCIES } from "../src/data/currencies.ts";
import { saveAccount } from "../src/core/account.ts";
const map = new Map();
globalThis.window = { localStorage: { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) } };
const choice = { grade: "B", face: "B1", chip: "B+1", number: "8888000000000000", nickname: "星河" };
const captain = { verified: true, accountNo: "test", command: true, role: "captain" };
const tx = { id: "a", account: "test", network: "starnet", method: "apple" };
const bill = { kind: "topup", currency: "USD", amount: 100 };
test("15 designs and 10 chips match all 150 combinations", () => {
  const all = [...new Set(grades.flatMap(chips))];
  assert.equal(all.length, 10);
  assert.equal(grades.flatMap(cards).length, 15);
  for (const chip of all) {
    for (const folder of ["", "thumb/", "detail/"]) {
      assert.ok(existsSync("public/chips/" + folder + chip + ".webp"));
    }
  }
  let permitted = 0;
  for (const grade of grades)
    for (const face of cards(grade)) {
      assert.ok(existsSync("public/cards/thumb/" + face + ".1.webp"));
      for (const side of [1, 2]) assert.ok(existsSync("public/cards/" + face + "." + side + ".webp"));
      for (const chip of all) {
        const ok = grade.replace(/[+-]/g, "") === chip.replace(/[^A-Z]/g, "");
        assert.equal(chips(grade).includes(chip), ok);
        if (ok) permitted++;
      }
    }
  assert.equal(permitted, 37);
  assert.deepEqual(cards("U"), []);
});
test("captain only, reissue invalidates old version and masks history", () => {
  saveAccount({ ...captain, role: "user" });
  assert.equal(issue(choice), false);
  saveAccount(captain);
  assert.equal(issue({ ...choice, chip: "A1" }), false);
  assert.equal(issue(choice), true);
  const old = ledger().card!;
  assert.match(old.cvv, /^\d{6}$/);
  assert.equal(issue(choice, old.version), false);
  assert.ok(issue({ ...choice, grade: "SS", face: "SS1", chip: "SS2" }, old.version));
  assert.notEqual(ledger().card!.cvv, old.cvv);
  assert.equal(ledger().card!.number, choice.number);
  assert.ok(!JSON.stringify(ledger().entries).includes(choice.number));
  assert.equal(ledger().entries.length, 2);
  saveAccount({ accountNo: "other" });
  assert.equal(ledger().card, undefined);
});
test("wallet settles once, rejects self funding, stale quotes, old cards, and wrong networks", () => {
  saveAccount(captain);
  clearLedger();
  issue(choice);
  const x = { ...tx, method: "captain", version: ledger().card!.version };
  assert.ok(!settle(bill, x));
  assert.ok(settle(bill, tx));
  assert.ok(!settle(bill, tx));
  const purchase = { ...bill, kind: "purchase", amount: 1, currency: "CNY" };
  const q = quotes(purchase, ledger().balances)[0];
  assert.equal(q.source, "USD");
  const pay = { ...x, id: "b", quote: q };
  assert.ok(!settle(purchase, { ...pay, version: "expired" }));
  assert.ok(!settle(purchase, { ...pay, network: "visa" }));
  assert.ok(!settle(purchase, { ...pay, quote: { ...q, cost: 0 } }));
  assert.ok(settle(purchase, pay));
  assert.ok(!settle(purchase, pay));
  assert.ok(ledger().balances.USD! < 100);
  assert.ok(!settle({ ...bill, amount: Infinity }, { ...tx, id: "c" }));
  assert.deepEqual(quotes(purchase, {}), []);
});
test("all currencies support direct debit and conversion for a shortfall", () => {
  for (const { code } of CURRENCIES) {
    const b = { ...bill, currency: code, kind: "purchase" };
    assert.equal(quotes(b, { [code]: 100 })[0].direct, 100);
    const src = code === "USD" ? "EUR" : "USD";
    // 固定巨额余额在某些币对上无法表示这笔扣款，应提前拦截。
    const large = quoteOptions(b, { [code]: 40, [src]: 1e14 });
    const debit = Number(convert(60, code, src)!.toPrecision(15));
    assert.equal(large.precision, Number((1e14 - debit).toPrecision(15)) === 1e14);
    const q = quotes(b, { [code]: 40, [src]: debit * 2 })[0];
    assert.equal(q.direct, 40);
    assert.equal(q.source, src);
  }
});

test("captain with no command clearance cannot issue", () => {
  saveAccount({ ...captain, command: false });
  clearLedger();
  assert.equal(issue(choice), false);
  assert.deepEqual(ledger().entries, []);
});

test("930 directional rates, partial funding and exact source balances", () => {
  let pairs = 0;
  for (const { code: from } of CURRENCIES)
    for (const { code: to } of CURRENCIES) {
      if (from === to) continue;
      const rate = convert(1, to, from);
      assert.ok(rate && rate > 0 && Number.isFinite(rate));
      const request = { kind: "purchase", amount: 100, currency: to };
      const [q] = quotes(request, { [to]: 40, [from]: rate * 100 });
      assert.equal(q.source, from);
      assert.equal(q.direct, 40);
      assert.ok(Math.abs(q.cost / (60 * rate) - 1) < 1e-13);
      assert.deepEqual(quotes(request, { [to]: 40, [from]: q.cost }), [q]);
      assert.deepEqual(quotes(request, { [to]: 40, [from]: q.cost * 0.999 }), []);
      pairs++;
    }
  assert.equal(pairs, 930);
});

test("quote guard rejects ineffective debits without excluding small but representable payments", () => {
  const small = { ...bill, kind: "purchase", amount: 1e-20 };
  for (const request of [
    small,
    { ...small, currency: "CNY" },
    { ...small, currency: "CNY", amount: Number.MIN_VALUE },
  ]) {
    assert.deepEqual(quoteOptions(request, { USD: 1 }), { options: [], precision: true });
  }
  assert.deepEqual(quoteOptions(small, {}), { options: [], precision: false });
  assert.equal(quotes(small, { USD: 1e-12 }).length, 1);
  assert.equal(quotes(small, { USD: 1e-20 }).length, 1);
  for (const amount of [0, -1, NaN, Infinity]) assert.deepEqual(quotes({ ...small, amount }, { USD: 100 }), []);
});

test("settlement consumes exact source balance with or without target funds", () => {
  saveAccount(captain);
  for (const direct of [0, 40]) {
    clearLedger();
    assert.ok(issue(choice));
    if (direct) assert.ok(settle({ ...bill, amount: direct }, tx));
    const purchase = { ...bill, kind: "purchase" };
    const [quote] = quotes(purchase, { USD: direct, EUR: 1000 });
    assert.ok(settle({ ...bill, currency: "EUR", amount: quote.cost }, { ...tx, id: "fund" }));
    assert.ok(
      settle(purchase, {
        ...tx,
        id: "pay",
        network: "blackhole",
        method: "captain",
        quote,
        version: ledger().card!.version,
      }),
    );
    assert.equal(ledger().balances.USD ?? 0, 0);
    assert.equal(ledger().balances.EUR, 0);
    assert.equal(ledger().entries[0].exchange?.cost, quote.cost);
  }
});

test("signature defaults, languages and edits preserve card and history", () => {
  saveAccount(captain);
  clearLedger();
  assert.ok(issue(choice));
  const card = ledger().card!;
  assert.deepEqual(card.signature, {
    visible: false,
    language: "en",
    ink: "gold",
    script: "running",
    spelling: "",
  });
  assert.equal(signatureOf({ visible: "true", language: "xx" }).visible, false);
  for (const language of ["zh", "ja", "en", "de", "fr", "ru"]) {
    const signature = signatureOf({ visible: true, language, spelling: "Furina", ink: "rose", script: "cursive" });
    assert.ok(saveSignature(card.version, signature));
    assert.deepEqual(ledger().card, { ...card, signature });
    assert.equal(ledger().entries.length, 1);
  }
  assert.ok(!saveSignature("stale", signatureOf()));
  assert.equal(ledger().card!.signature.visible, true);
});
