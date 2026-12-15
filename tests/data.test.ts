/* 静态数据校验：星表与虫洞是手写 JSON，最容易出的错是重复 id、
   虫洞写了个不存在的端点、代价写成负数。这些错不会在运行时立刻报，
   只会让寻路悄悄少一条边，所以放在测试里卡住。 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { distanceLy } from "../src/core/coords.ts";
import { findRoute, type WormholeKind } from "../src/core/router.ts";
import { STARS, WORMHOLES } from "../src/data/catalog.ts";
import { sanitizeWormholes } from "../src/data/wormholes.ts";

const STAR_IDS = new Set(STARS.map((star) => star.id));
const KINDS: readonly WormholeKind[] = ["stable", "natural", "maintenance", "restricted"];

test("星 id 唯一", () => {
  const ids = STARS.map((star) => star.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("虫洞类型合法、id 唯一、端点存在、from≠to", () => {
  const ids = new Set(WORMHOLES.map((hole) => hole.id));
  assert.equal(ids.size, WORMHOLES.length, "虫洞 id 有重复");

  for (const hole of WORMHOLES) {
    assert.ok(KINDS.includes(hole.kind), `虫洞类型不合法：${hole.id} = ${hole.kind}`);
    assert.equal(hole.fictional, true, `虫洞必须标虚构：${hole.id}`);
    assert.ok(STAR_IDS.has(hole.from), `虫洞入口不在星表里：${hole.id} ${hole.from}`);

    if (hole.kind === "natural") {
      assert.equal(hole.to, undefined, `游隙不应该有固定出口：${hole.id}`);
      assert.ok(Array.isArray(hole.exits), `游隙必须有 exits：${hole.id}`);
      assert.ok((hole.exits ?? []).length >= 3, `游隙出口少于 3 个：${hole.id}`);
      assert.equal(new Set(hole.exits).size, hole.exits?.length, `游隙出口有重复：${hole.id}`);
      assert.ok(!(hole.exits ?? []).includes(hole.from), `游隙出口不能是入口本身：${hole.id}`);
      for (const exit of hole.exits ?? []) {
        assert.ok(STAR_IDS.has(exit), `游隙出口不在星表里：${hole.id} → ${exit}`);
      }
    } else {
      assert.ok(hole.to && STAR_IDS.has(hole.to), `虫洞出口不在星表里：${hole.id} ${hole.to}`);
      assert.notEqual(hole.from, hole.to, `虫洞两端是同一颗星：${hole.id}`);
    }
  }
});

test("虫洞数量：星门 ≥5、检修门 ≥1、限制级 ≥1、游隙 ≥2", () => {
  const count = (kind: WormholeKind) => WORMHOLES.filter((hole) => hole.kind === kind).length;
  assert.ok(count("stable") >= 5, `星门只有 ${count("stable")} 条`);
  assert.ok(count("maintenance") >= 1, "至少要有一条检修门");
  assert.ok(count("restricted") >= 1, "至少要有一条限制级虫洞");
  assert.ok(count("natural") >= 2, `游隙只有 ${count("natural")} 条`);
});

test("虫洞代价不为负，condition 合法", () => {
  for (const hole of WORMHOLES) {
    assert.ok(Number.isFinite(hole.cost), `虫洞代价不是数字：${hole.id}`);
    assert.ok(hole.cost >= 0, `虫洞代价为负：${hole.id} = ${hole.cost}`);
    assert.ok(["normal", "busy", "congested"].includes(hole.condition), `condition 非法：${hole.id}`);
  }
});

test("虫洞两侧是真正遥远的两颗星，不是相邻星凑数", () => {
  const byId = new Map(STARS.map((star) => [star.id, star]));
  for (const hole of WORMHOLES) {
    if (hole.kind === "natural" || !hole.to) continue;
    const a = byId.get(hole.from);
    const b = byId.get(hole.to);
    assert.ok(a && b);
    assert.ok(distanceLy(a, b) > 1, `虫洞两端太近：${hole.from} → ${hole.to}`);
  }
});

test("天狼星那条虫洞的另一端换成 12 光年以上的星（罗斯248，实测约 15.78 光年）", () => {
  const sirius = STARS.find((star) => star.id === "sirius");
  assert.ok(sirius);

  const hole = WORMHOLES.find((item) => item.from === "sirius" || item.to === "sirius");
  assert.ok(hole, "天狼星应该有一条虫洞");

  const otherId = hole.from === "sirius" ? hole.to : hole.from;
  assert.ok(otherId);
  const other = STARS.find((star) => star.id === otherId);
  assert.ok(other);

  assert.ok(distanceLy(sirius, other) > 12, `天狼星到 ${other.id} 不到 12 光年`);
});

test("游隙的每个出口都能按默认规则（半径 9 + 巡航/折跃/星门）连到绝大多数恒星", () => {
  const gates = WORMHOLES.filter((hole) => hole.kind === "stable");
  const threshold = Math.ceil(STARS.length * 0.9);
  const bad: string[] = [];

  for (const hole of WORMHOLES) {
    if (hole.kind !== "natural") continue;
    for (const exit of hole.exits ?? []) {
      let reachable = 0;
      for (const star of STARS) {
        if (star.id === exit) {
          reachable += 1;
          continue;
        }
        if (findRoute(STARS, exit, star.id, { radiusLy: 9, wormholes: gates })) reachable += 1;
      }
      if (reachable < threshold) {
        bad.push(`${hole.id}: 出口 ${exit} 只能到达 ${reachable}/${STARS.length} 颗恒星`);
      }
    }
  }

  assert.deepEqual(bad, [], `不满足的出口：\n${bad.join("\n")}`);
});

test("sanitizeWormholes：坏条目丢弃，不抛错", () => {
  assert.deepEqual(sanitizeWormholes(null), []);
  assert.deepEqual(sanitizeWormholes({}), []);

  const clean = sanitizeWormholes([
    { id: "ok-gate", kind: "stable", from: "sun", to: "altair", cost: 0.1, fictional: true },
    { id: "ok-natural", kind: "natural", from: "sun", exits: ["a", "b", "c"], cost: 0.1, fictional: true },
    { id: "ok-gate", kind: "stable", from: "sun", to: "sirius", cost: 0.1, fictional: true }, // 重复 id
    { id: "bad-kind", kind: "weird", from: "sun", to: "sirius", cost: 0.1, fictional: true },
    { id: "bad-end", kind: "stable", from: "sun", to: "sun", cost: 0.1, fictional: true },
    { id: "bad-cost", kind: "stable", from: "sun", to: "sirius", cost: -1, fictional: true },
    { id: "bad-fiction", kind: "stable", from: "sun", to: "sirius", cost: 0.1, fictional: false },
    { id: "bad-natural-to", kind: "natural", from: "sun", to: "sirius", exits: ["a", "b", "c"], cost: 0.1, fictional: true },
    { id: "bad-natural-exits", kind: "natural", from: "sun", exits: ["sun", "b"], cost: 0.1, fictional: true },
    { id: "bad-natural-dup", kind: "natural", from: "sun", exits: ["a", "a", "b"], cost: 0.1, fictional: true },
    "not an object",
  ]);

  assert.deepEqual(
    clean.map((hole) => hole.id),
    ["ok-gate", "ok-natural"],
  );
  assert.equal(clean[0].condition, "normal");
  assert.deepEqual(clean[1].exits, ["a", "b", "c"]);
});
