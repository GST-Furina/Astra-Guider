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
