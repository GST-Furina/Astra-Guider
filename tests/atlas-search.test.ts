import test from "node:test";
import assert from "node:assert/strict";
import { byId, canPlan, context, fact, objects, publicSummary, searchAtlas } from "../src/core/atlas-search.ts";

test("中英文精确命中优先于关联条目，定位码可回查", () => {
  assert.equal(objects.length, byId.size);
  for (const o of objects) {
    assert.equal(searchAtlas("astra:" + o.id)[0], o);
    for (const q of [o.nameZh, o.nameEn]) assert.equal(searchAtlas(q)[0], o, q);
    assert.ok(byId.has(o.starId));
  }
});
test("支持常用拼音、大小写、分隔符及无结果", () => {
  for (const q of ["Jupiter", " 木星 ", "MU XING", "ｊｕｐｉｔｅｒ"]) assert.equal(searchAtlas(q)[0].id, "jupiter");
  assert.equal(searchAtlas("太阳系")[0].id, "sun");
  assert.equal(searchAtlas("木卫二")[0].id, "europa");
  for (const q of ["", " ", "unknown-123", "astra:missing"]) assert.equal(searchAtlas(q).length, 0);
});
test("分享资料标明归属、虚构和可浏览限制，缺少半径不填零", () => {
  const europa = byId.get("europa")!;
  assert.match(context(europa, false), /太阳系.*木星/);
  assert.doesNotMatch(fact(europa, false), /0 AU/);
  for (const o of objects) {
    assert.equal(canPlan(o), !["gate", "port"].includes(o.role));
    const preview = publicSummary(o, false);
    if (o.fictional) assert.match(preview, /虚构/);
    if (!canPlan(o)) assert.match(preview, /仅浏览/);
    assert.ok(preview.endsWith("astra:" + o.id));
  }
});
