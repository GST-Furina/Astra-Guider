/* 细分目的地数据：结构完整、太阳系齐全、虚构标记与真实来源都守住。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { STARS } from "../src/data/catalog.ts";
import {
  KIND_LABELS,
  SYSTEMS,
  findTarget,
  sanitizeSystems,
  targetsFor,
  targetLabel,
  type SystemKind,
} from "../src/data/systems.ts";

const STAR_IDS = new Set(STARS.map((star) => star.id));
const KINDS = new Set<SystemKind>(["planet", "moon", "station", "supply", "mothership"]);

test("systems：字段完整、id 唯一、恒星都存在", () => {
  const ids = new Set<string>();

  for (const target of SYSTEMS) {
    assert.ok(target.id.length > 0, "id 非空");
    assert.ok(!ids.has(target.id), `id 重复：${target.id}`);
    ids.add(target.id);

    assert.ok(STAR_IDS.has(target.starId), `${target.id} 的恒星不存在：${target.starId}`);
    assert.ok(KINDS.has(target.kind), `${target.id} 的类型非法：${target.kind}`);
    assert.ok(target.nameZh.length > 0 && target.nameEn.length > 0, `${target.id} 缺名称`);
    assert.equal(typeof target.fictional, "boolean", `${target.id} 的 fictional 必须是布尔`);
    assert.ok(target.source.length > 0, `${target.id} 缺来源`);
  }
});

test("systems：太阳系八大行星与指定卫星齐全", () => {
  const sunIds = new Set(targetsFor("sun").map((target) => target.id));

  for (const id of [
    "mercury",
    "venus",
    "earth",
    "mars",
    "jupiter",
    "saturn",
    "uranus",
    "neptune",
    "moon",
    "io",
    "europa",
    "ganymede",
    "callisto",
    "titan",
  ]) {
    assert.ok(sunIds.has(id), `太阳系缺少 ${id}`);
  }

  const planets = targetsFor("sun").filter((target) => target.kind === "planet");
  assert.equal(planets.length, 8, "八大行星数量");
});

test("systems：太阳系的中转站、补给站、民用母舰各至少一个且标为虚构", () => {
  const sun = targetsFor("sun");

  for (const kind of ["station", "supply", "mothership"] as const) {
    const matches = sun.filter((target) => target.kind === kind);
    assert.ok(matches.length >= 1, `缺少 ${kind}`);
    assert.ok(matches.every((target) => target.fictional), `${kind} 应标虚构`);
  }
});

test("systems：真实天体来源是网址，虚构条目有设定说明", () => {
  for (const target of SYSTEMS) {
    if (target.fictional) {
      assert.ok(target.source.length > 0, `${target.id} 虚构条目也应有说明`);
    } else {
      assert.match(target.source, /^https?:\/\//, `${target.id} 的真实来源必须是网址`);
    }
  }
});

test("systems：查询与显示名", () => {
  assert.equal(findTarget("earth")?.nameZh, "地球");
  assert.equal(findTarget("nope"), null);

  const earth = findTarget("earth");
  assert.ok(earth);
  assert.equal(targetLabel(earth, false), "地球 · 行星");
  assert.equal(targetLabel(earth, true), "Earth · Planet");

  const station = findTarget("station-tianshu");
  assert.ok(station);
  assert.match(targetLabel(station, false), /虚构/);
  assert.match(targetLabel(station, true), /fictional/);

  assert.deepEqual(Object.keys(KIND_LABELS).sort(), [...KINDS].sort());
});

test("systems 校验：非法 kind、缺字段、重复 id 与坏根节点都被丢弃", () => {
  const clean = {
    id: "ok",
    starId: "sun",
    kind: "planet",
    nameZh: "好条目",
    nameEn: "Good",
    fictional: false,
    source: "https://example.com",
  };

  const rows = sanitizeSystems([
    clean,
    { ...clean, id: "bad-kind", kind: "asteroid" },
    { ...clean, id: "no-name", nameZh: "" },
    { ...clean, id: "no-source", source: undefined },
    { ...clean, id: "bad-fiction", fictional: "yes" },
    { ...clean, id: "ok" },
    null,
    "nope",
  ]);

  assert.deepEqual(rows.map((row) => row.id), ["ok"]);
  assert.deepEqual(sanitizeSystems(null), []);
  assert.deepEqual(sanitizeSystems({}), []);
  assert.deepEqual(sanitizeSystems("nope"), []);
});

const CLEAN = {
  id: "ok",
  starId: "sun",
  kind: "planet",
  nameZh: "好条目",
  nameEn: "Good",
  fictional: false,
  source: "https://example.com",
};

test("systems 轨道：八大行星的半长轴是真实值，按距离递增", () => {
  const expected: Record<string, number> = {
    mercury: 0.387,
    venus: 0.723,
    earth: 1.0,
    mars: 1.524,
    jupiter: 5.203,
    saturn: 9.537,
    uranus: 19.19,
    neptune: 30.07,
  };

  const order = Object.keys(expected);
  for (const id of order) {
    const target = findTarget(id);
    assert.ok(target, `缺少 ${id}`);
    assert.equal(target.orbitAu, expected[id], `${id} 的半长轴`);
  }

  for (let i = 1; i < order.length; i += 1) {
    const prev = findTarget(order[i - 1]);
    const next = findTarget(order[i]);
    assert.ok(
      (next?.orbitAu ?? 0) > (prev?.orbitAu ?? 0),
      `${order[i]} 应比 ${order[i - 1]} 更远`,
    );
  }
});

test("systems 轨道：卫星挂在所属行星上、不填轨道半径", () => {
  const expected: Record<string, string> = {
    moon: "earth",
    io: "jupiter",
    europa: "jupiter",
    ganymede: "jupiter",
    callisto: "jupiter",
    titan: "saturn",
  };

  for (const [id, parentId] of Object.entries(expected)) {
    const moon = findTarget(id);
    assert.ok(moon, `缺少 ${id}`);
    assert.equal(moon.parentId, parentId, `${id} 的母行星`);
    assert.equal(moon.orbitAu, undefined, `${id} 不填 orbitAu，画在行星旁边`);
  }

  // 全部卫星都能在本星系里找到行星母体
  for (const target of SYSTEMS) {
    if (target.kind !== "moon") continue;
    assert.ok(target.parentId, `${target.id} 是卫星，必须有 parentId`);
    const parent = findTarget(target.parentId);
    assert.ok(parent, `${target.id} 的母行星不存在：${target.parentId}`);
    assert.equal(parent.kind, "planet", `${target.id} 的母体必须是行星`);
    assert.equal(parent.starId, target.starId, `${target.id} 与母行星不在同一星系`);
  }
});

test("systems 轨道：虚构设施也给出正的轨道位置", () => {
  const fiction = SYSTEMS.filter((target) => target.fictional);
  assert.ok(fiction.length > 0, "至少有虚构设施");

  for (const target of fiction) {
    assert.equal(typeof target.orbitAu, "number", `${target.id} 应有 orbitAu`);
    assert.ok((target.orbitAu ?? 0) > 0, `${target.id} 的 orbitAu 必须为正`);
  }
});

test("systems 轨道：全部 orbitAu 都是有限正数", () => {
  for (const target of SYSTEMS) {
    if (target.orbitAu === undefined) continue;
    assert.ok(Number.isFinite(target.orbitAu), `${target.id} 的 orbitAu 不是有限数`);
    assert.ok(target.orbitAu > 0, `${target.id} 的 orbitAu 必须为正`);
  }
});

test("systems 校验：坏 orbitAu 与坏 parentId 连条目一起丢弃", () => {
  const planet = { ...CLEAN, id: "p" };
  const moon = { ...CLEAN, id: "m", kind: "moon", parentId: "p" };

  const rows = sanitizeSystems([
    planet,
    moon,
    { ...planet, id: "p-zero", orbitAu: 0 },
    { ...planet, id: "p-negative", orbitAu: -1.524 },
    { ...planet, id: "p-nan", orbitAu: Number.NaN },
    { ...planet, id: "p-inf", orbitAu: Number.POSITIVE_INFINITY },
    { ...planet, id: "p-string", orbitAu: "1.0" },
    { ...planet, id: "p-parent", parentId: "p" },
    { ...planet, id: "p-far", starId: "sirius" },
    { ...moon, id: "m-ghost", parentId: "ghost" },
    { ...moon, id: "m-orphan", parentId: "p-zero" },
    { ...moon, id: "m-moon-parent", parentId: "m" },
    { ...moon, id: "m-cross-star", parentId: "p-far", starId: "sun" },
    { ...moon, id: "m-no-parent", parentId: undefined },
    { ...moon, id: "m-empty-parent", parentId: "  " },
    { ...CLEAN, id: "station-with-parent", kind: "station", parentId: "p" },
    { ...planet, id: "p-ok-orbit", orbitAu: 2.5 },
    { ...CLEAN, id: "moon-ok", kind: "moon", parentId: "p-ok-orbit" },
  ]);

  assert.deepEqual(rows.map((row) => row.id), [
    "p",
    "m",
    "p-far",
    "p-ok-orbit",
    "moon-ok",
  ]);

  const byId = new Map(rows.map((row) => [row.id, row]));
  assert.equal(byId.get("p")?.orbitAu, undefined, "缺省时不补 orbitAu");
  assert.equal(byId.get("m")?.parentId, "p");
});
