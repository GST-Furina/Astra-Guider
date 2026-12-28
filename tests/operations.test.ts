import test from "node:test";
import assert from "node:assert/strict";
import {
  available,
  cr,
  day,
  display,
  execute,
  fresh,
  quote,
  subscription,
  type Command,
} from "../src/core/operations.ts";
function setup() {
  let now = 10000,
    s = fresh("a", now);
  return {
    get s() {
      return s;
    },
    run(op: string, opts: Partial<Command> = {}, dt = 1) {
      now += dt;
      s = execute(s, { op, confirm: true, ...opts }, now);
      return s;
    },
    vessel() {
      this.run("exam", { n: 2 });
      this.run("card", { n: 2 });
      this.run("issue");
    },
  };
}
test("Old credential cannot be rewarded twice; new certification before issue", () => {
  let s = fresh("a", 0, 2);
  assert.equal(s.balance, 0n);
  assert.equal(s.fleet.length, 0);
  assert.throws(() => execute(s, { op: "exam", n: 2, confirm: true }, 1));
  const x = setup();
  x.run("exam", { n: 5 });
  assert.equal(x.s.active, -1);
  assert.equal(x.s.balance, cr(5000));
  x.run("card", { n: 2 });
  x.run("card", { n: 5 });
  assert.equal(x.s.balance, cr(5000));
  assert.throws(() => x.run("card", { n: 6 }));
});
test("Platform order holds, cancels once and never moves private vessel", () => {
  const x = setup();
  x.vessel();
  const j = x.run("book", { mode: "ride", to: "earth" }).jobs[0];
  assert.equal(available(x.s), cr(500) - j.fee);
  x.run("cancel", { n: j.id });
  assert.equal(x.s.balance, cr(500) - j.pickup);
  assert.throws(() => x.run("cancel", { n: j.id }));
  assert.equal(x.s.loc, "home");
  assert.equal(x.s.fleet[0].gift, 1e6);
});
test("CR and IUC split release exactly the unused hold", () => {
  const x = setup();
  x.run("starter");
  x.run("exchange", { n: 10 });
  const j = x.run("book", { mode: "ride", to: "earth", combine: true }).jobs[0];
  assert.ok(j.split > 0n);
  x.run("cancel", { n: j.id });
  assert.equal(x.s.iuc, cr(10) - j.pickup);
  assert.equal(x.s.balance, 0n);
});
test("Private arrival consumes inventory once, no double charge", () => {
  const x = setup();
  x.vessel();
  const j = x.run("book", { mode: "pilot", to: "proxima" }).jobs[0];
  assert.ok(j.kg > 444000 && j.kg < 444200);
  x.run("skip", { n: j.id });
  x.run("finish", { n: j.id });
  assert.equal(x.s.loc, "proxima");
  assert.equal(x.s.balance, cr(500));
  assert.throws(() => x.run("finish", { n: j.id }));
  assert.throws(() => x.run("sell", { n: 1 }));
});
test("Remote fleet order never moves owner or charges time to personal travel", () => {
  const x = setup();
  x.vessel();
  const j = x.run("book", { mode: "remote", to: "proxima" }).jobs[0];
  x.run("skip", { n: j.id });
  x.run("finish", { n: j.id });
  assert.equal(x.s.loc, "home");
  assert.ok(x.s.years < 0.01);
  assert.ok(x.s.fleet[0].age > 43);
});
test("Cannot sell initial stock, cannot transfer without co-location", () => {
  const x = setup();
  x.vessel();
  x.run("issue");
  assert.throws(() => x.run("send", { n: 1, to: "1" }));
  assert.throws(() => x.run("sell", { n: 1 }));
});
test("Premium, subscription tiers and time rollback", () => {
  assert.equal(display(subscription(3, 10000)), "846.5");
  const x = setup();
  x.run("starter");
  assert.throws(() => x.run("starter"));
  x.run("subscribe", { n: 100, to: "1" });
  x.run("freeze");
  assert.throws(() => x.run("resumePlan"));
  x.run("resumePlan", {}, 7 * day);
  assert.equal(x.s.tier, 1);
  assert.throws(() => execute(x.s, { op: "lock" }, 0));
});
test("Parallel cap, pause and gate connectivity", () => {
  const x = setup();
  x.vessel();
  x.run("issue");
  x.run("book", { mode: "remote", to: "earth" });
  x.run("book", { mode: "remote", to: "europa", i: 1 });
  x.run("pauseAll");
  assert.ok(x.s.jobs.every((j) => j.paused));
  const y = setup();
  y.vessel();
  assert.throws(() => quote(y.s, "gate", 0, "proxima", false, 0));
  assert.equal(quote(y.s, "gate", 0, "altair", false, 0).kg, 100);
});
test("Edition cutover: unknown owner and historical rewards remain separate", () => {
  const a = fresh("a", 0, 2, "europa");
  const b = fresh("b", 0);
  assert.equal(a.loc, "europa");
  assert.equal(b.loc, "home");
  assert.equal(a.balance, 0n);
  assert.equal(
    execute(a, { op: "exam", n: 3, confirm: true }, 10).balance,
    cr(500),
  );
});
test("Multi-stop fuel quote uses complete legs; repeated points rejected", () => {
  const x = setup();
  x.vessel();
  const a = quote(x.s, "pilot", 0, "earth", false, 10000);
  const b = quote(x.s, "pilot", 0, "earth", false, 10000, ["europa", "mars"]);
  assert.ok(b.kg > a.kg);
  assert.throws(() => quote(x.s, "pilot", 0, "earth", false, 10000, ["earth"]));
});
test("One calendar year: no windfall on renewal, annual subscription eligibility retained", () => {
  let s = fresh("a", Date.UTC(2025, 0, 1));
  s.credit = 800;
  s.balance = cr(1000);
  s = execute(s, { op: "subscribe", n: 3650, to: "3" }, s.clock);
  const before = s.balance;
  s = execute(s, { op: "refresh" }, s.clock + 365 * day);
  assert.equal(s.balance, before + cr(60));
  assert.equal(s.tier, 0);
  assert.equal(execute(s, { op: "refresh" }, s.clock).balance, s.balance);
});
test("Fold crossing consumes power and respects emergency supply", () => {
  const x = setup();
  x.vessel();
  x.run("license");
  x.run("core");
  let j = x.run("book", { mode: "fold", to: "proxima" }).jobs[0];
  assert.equal(j.energy, 3.123);
  x.run("skip", { n: j.id });
  x.run("finish", { n: j.id });
  assert.equal(Math.round(x.s.fleet[0].power * 1e12), 8877000000000);
  const before = x.s.fleet[0].gift;
  x.run("generate");
  assert.ok(before > x.s.fleet[0].gift);
  x.run("battery", { n: 9600 });
  assert.throws(() => x.run("book", { mode: "fold", to: "home" }));
});
test("Aborting unfinished retirement preserves hull and inventory", () => {
  const x = setup();
  x.vessel();
  x.run("retire");
  assert.throws(() => x.run("remove"));
  x.run("undo");
  assert.equal(x.s.fleet[0].gift, 1000000);
});
test("No first gift from repeat, no overdraft or hidden top-up", () => {
  const x = setup();
  x.run("starter");
  assert.throws(() => x.run("starter"));
  assert.throws(() => x.run("topup", { to: "USD", n: 1001 }));
  assert.throws(() => x.run("exchange", { n: 11 }));
  assert.equal(x.s.balance, cr(10));
});

test("Ticket must match the current quote even after the preview dialog opens", () => {
  const x = setup();
  x.run("starter");
  const fare = quote(x.s, "seat", 0, "earth", false, 10001).fee;
  const before = structuredClone(x.s);
  assert.throws(() => x.run("book", {mode:"seat", to:"earth", ticketFee:fare+1n}), /Fare changed/);
  assert.deepEqual(x.s,before);
  x.run("book", {mode:"seat", to:"earth", ticketFee:fare});
  assert.equal(x.s.jobs[0].fee,fare);
});
