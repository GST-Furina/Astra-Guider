import test from "node:test";
import assert from "node:assert/strict";
import { execute, fresh, quote } from "../src/core/operations.ts";
import { checkDeparture, checkCommand, officialTrip, reconcileArrival } from "../src/core/voyage-link.ts";
import type { NavigationState } from "../src/core/navigation.ts";
import type { VoyageOrder } from "../src/core/orders.ts";

const order: VoyageOrder = {
  owner: "A", mode: "official", status: "flying", planKind: "solar", id: "v",
  fromId: "home", toId: "mars", waypoints: ["io"], legIndex: 1,
  createdAt: 1, updatedAt: 2, elapsed: 2,
};
const arrival: NavigationState = {
  home: "home", dock: "mars", simulatedDock: "io", lastView: null,
  officialArrival: { owner: "A", from: "home", id: "v" },
};

test("旧航段进度只来自属于本人且起点匹配的正式订单", () => {
  const leg = officialTrip(order, "A", "home")!;
  assert.equal(leg.from, "io");
  assert.equal(leg.to, "mars");
  assert.ok(leg.progress > 0 && leg.progress < 1);
  assert.equal(officialTrip(order, "B", "home"), null);
  assert.equal(officialTrip(order, "A", "earth"), null);
  for (const change of [{ owner: undefined }, { mode: "simulation" }, { legIndex: 2 },
    { status: "arrived" }, { waypoints: ["proxima"] }] as Partial<VoyageOrder>[])
    assert.equal(officialTrip({ ...order, ...change }, "A", "home"), null);
});
test("抵达只同步一次，不追费，不改私舰、流水或模拟位置", () => {
  const s = fresh("A", 1);
  const merged = reconcileArrival(s, arrival);
  assert.deepEqual(merged, { ...s, loc: "mars", rev: 1, legacyArrival: "v" });
  assert.equal(s.loc, "home");
  const later = { ...merged, loc: "earth" };
  assert.equal(reconcileArrival(later, arrival), later);
  assert.equal(arrival.simulatedDock, "io");
});
test("无依据或跨账户不迁移，分离存档不传送", () => {
  const s = fresh("B", 1);
  assert.equal(reconcileArrival(s, arrival), s);
  const other = fresh("A", 1, -1, "earth");
  assert.equal(reconcileArrival(other, { ...arrival, officialArrival: undefined }), other);
  const separate = reconcileArrival(other, arrival);
  assert.equal(separate.loc, "earth");
  assert.throws(() => checkDeparture(separate, "mars"));
  assert.doesNotThrow(() => checkDeparture(separate, "earth"));
});
test("已接驾、已登舰与旧航程互斥；远程调遣保留并行", () => {
  const s = fresh("A", 1);
  const pickup = quote(s, "ride", 0, "earth", false, 1);
  s.jobs.push(pickup);
  assert.throws(() => checkDeparture(s, "home"));
  assert.equal(reconcileArrival(s, arrival).loc, "home");
  pickup.boarded = true;
  assert.throws(() => checkDeparture(s, "home"));
  pickup.mode = "remote";
  assert.doesNotThrow(() => checkDeparture(s, "home"));
  assert.equal(reconcileArrival(s, arrival).loc, "mars");
  assert.doesNotThrow(() => checkCommand({ op: "book", mode: "remote" }, true));
  for (const op of ["book", "board", "issue"])
    assert.throws(() => checkCommand({ op, mode: "ride" }, true));
});

test("航务历史保留多站次序，重复结算不重复入账", () => {
  const s = fresh("A", 1);
  s.balance = 500000000000000000n;
  const booked = execute(s, { op: "book", mode: "seat", stops: ["io"], to: "earth" }, 2);
  const n = booked.jobs[0].id;
  const pending = execute(booked, { op: "skip", n }, 3);
  const done = execute(pending, { op: "finish", n }, 4);
  assert.equal(done.log[0].voyage?.id, n);
  assert.deepEqual(done.log[0].voyage?.route, ["home", "io", "earth"]);
  assert.throws(() => execute(done, { op: "finish", n }, 4));
});
