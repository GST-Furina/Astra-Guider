import assert from "node:assert/strict";
import test from "node:test";
import { initializeNavigation, loadNavigation, recordArrival, rememberView } from "../src/core/navigation.ts";
import { arriveVoyage, cancelVoyage, clearSimulationHistory, emptyBook, recoverArrival, loadBook, requestPickup, saveBook, startVoyage, type VoyageMode } from "../src/core/orders.ts";
import { ensureSchema } from "../src/core/store.ts";

function setup(version = "1") {
  const data = new Map([["astra:schema", version], ["astra:account", '{"accountNo":"a"}'], ["astra:ship", "Furina-G"]]);
  Object.assign(globalThis, { window: { localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  } } });
  ensureSchema();
  return data;
}
const route = { fromId: "sun", toId: "sirius", planKind: "recommended" };
function arrival(mode?: VoyageMode) {
  return arriveVoyage(startVoyage(emptyBook(), { ...route, mode }, 1), 2).history[0];
}

test("旧版升级从 HOME 开始，不取最近订单，不改写原键", () => {
  const data = setup();
  data.set("astra:orders", JSON.stringify({current: null, history: [arrival()]}));
  data.set("astra:demo-wallet:a", "unchanged");
  const before = [...data];
  initializeNavigation();
  assert.equal(JSON.parse(data.get("astra:navigation:a")!).dock, "home");
  for (const [k,v] of before) assert.equal(data.get(k), v);
  recordArrival(arrival());
  assert.equal(loadNavigation().dock, "home");
});

test("正式与模拟抵达分离，起航、取消与再次启动不改正式停靠点", () => {
  setup();
  initializeNavigation();
  recordArrival({...arrival("official"), toId:"sun", subId:"europa"});
  recordArrival(arrival("simulation"));
  recordArrival({...arrival("official"), status:"cancelled"});
  recordArrival({...arrival("official"), status:"flying"});
  initializeNavigation();
  assert.deepEqual(loadNavigation(), {home:"home", dock:"europa", simulatedDock:"sirius", lastView:null});
});

test("按账户隔离，保留未来版本数据", () => {
  const data = setup();
  recordArrival(arrival("official"));
  data.set("astra:account", '{"accountNo":"b"}');
  initializeNavigation();
  assert.equal(loadNavigation().dock, "home");
  data.set("astra:account", '{"accountNo":"a"}');
  assert.equal(loadNavigation().dock, "sirius");
  const future = setup("7");
  initializeNavigation();
  recordArrival(arrival("official"));
  assert.equal(future.has("astra:navigation:a"), false);
});

test("模拟订单不挤掉旧版和正式历史，清空只影响模拟", () => {
  setup();
  let book = { ...emptyBook(), history: [arrival("official"), arrival()] };
  const simulation = {...route, mode:"simulation" as const};
  for (let i=0; i<35; i++) {
    const waiting = requestPickup(book, simulation, i*3);
    assert.equal(waiting.current?.mode, "simulation");
    const flying = startVoyage(waiting, simulation, i*3+1);
    book = (i%2 ? arriveVoyage : cancelVoyage)(flying, i*3+2);
  }
  saveBook(book);
  assert.equal(loadBook().history.length, 32);
  const cleared = clearSimulationHistory(loadBook());
  assert.deepEqual(cleared.history.map(o=>o.mode), ["official", undefined]);
});

test("镜头保存不改双舰停靠点，重新初始化保留镜头，按账户隔离", () => {
  const data = setup();
  recordArrival({ ...arrival("official"), subId: "europa" });
  recordArrival(arrival("simulation"));
  const view = { x: -1.5, y: 0.4, zoom: 2.5 };
  rememberView(view);
  initializeNavigation();
  assert.deepEqual(loadNavigation(), { home: "home", dock: "europa", simulatedDock: "sirius", lastView: view });
  data.set("astra:account", '{"accountNo":"b"}');
  assert.equal(loadNavigation().lastView, null);
});

test("镜头保存跳过未来版本", () => {
  const data = setup("7");
  rememberView({ x: 1, y: 1, zoom: 1 });
  assert.equal(data.has("astra:navigation:a"), false);
});

test("正式航行保存账户与暂停秒数，拒绝异常进度", () => {
  setup();
  const book = startVoyage(emptyBook(), { mode: "official", fromId: "home", toId: "europa", planKind: "solar" }, 100);
  const live = book.current!;
  live.owner = "a";
  live.elapsed = 2.25;
  saveBook(book);
  assert.deepEqual(loadBook().current, live);
  for (const invalid of [-1, NaN, Infinity]) {
    live.elapsed = invalid;
    saveBook(book);
    assert.equal(loadBook().current?.elapsed, undefined);
  }
  live.mode = "simulation";
  live.elapsed = 2;
  saveBook(book);
  assert.equal(loadBook().current?.owner, "a");
  assert.equal(loadBook().current?.elapsed, undefined);
});

test("归档写入失败不移动，舰位写入失败能在换账户后按原账户恢复一次", () => {
  const data = setup();
  initializeNavigation();
  const active = startVoyage(emptyBook(), { ...route, owner:"a", mode:"official", fromId:"home", toId:"europa" }, 1);
  saveBook(active);
  const done = arriveVoyage(active, 2);
  const storage = window.localStorage;
  const put = storage.setItem;
  let blocked = "astra:orders";
  storage.setItem = (k,v) => { if (k === blocked) throw Error("quota"); put(k,v); };
  saveBook(done);
  assert.equal(loadNavigation().dock, "home");
  assert.equal(loadBook().current?.id, active.current!.id);
  blocked = "astra:navigation:a";
  saveBook(done);
  assert.equal(loadNavigation().dock, "home");
  assert.equal(recoverArrival(), false);
  data.set("astra:account", '{"accountNo":"b"}');
  blocked = "";
  assert.ok(recoverArrival());
  assert.ok(recoverArrival());
  assert.equal(loadNavigation().dock, "home");
  assert.equal(loadBook().history.length, 0);
  data.set("astra:account", '{"accountNo":"a"}');
  assert.equal(loadNavigation().dock, "europa");
  assert.deepEqual(loadBook(), done);
});

test("模拟订单与舰位按账户隔离，不能跨账户取消或清理", () => {
  const data = setup();
  const active = startVoyage(emptyBook(), { ...route, mode:"simulation", owner:"a" }, 10);
  saveBook(active);
  data.set("astra:account", '{"accountNo":"b"}');
  saveBook(cancelVoyage(loadBook(), 11));
  assert.deepEqual(loadBook(), active);
  data.set("astra:account", '{"accountNo":"a"}');
  saveBook(arriveVoyage(loadBook(), 12));
  assert.equal(loadNavigation().simulatedDock, route.toId);
  data.set("astra:account", '{"accountNo":"b"}');
  assert.equal(loadNavigation().simulatedDock, null);
  saveBook(clearSimulationHistory(loadBook()));
  assert.deepEqual(loadBook(), emptyBook());
  data.set("astra:account", '{"accountNo":"a"}');
  assert.equal(loadBook().history.length, 1);
});

test("unowned live voyages stay unclassified and cannot acquire the signed-in owner",()=>{
  const data=setup();
  const old=startVoyage(emptyBook(),route,42);
  delete old.current!.owner;
  data.set("astra:orders",JSON.stringify(old));
  assert.equal(loadBook().current,null);
  saveBook({...old,current:{...old.current!,owner:"a",mode:"simulation"}});
  assert.equal(loadBook().current,null);
  saveBook(startVoyage(emptyBook(),{...route,owner:"a",mode:"simulation"},123));
  const book=JSON.parse(data.get("astra:orders")!);
  assert.equal(book.current.owner,"a");
  assert.equal(book.history[0].id,old.current!.id);
  assert.equal(book.history[0].owner,undefined);
});
