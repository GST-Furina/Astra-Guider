import assert from "node:assert/strict";
import test from "node:test";

import {
  CURRENT_SCHEMA_VERSION,
  SCHEMA_KEY,
  ensureSchema,
  registerMigration,
  setDiagnosticSink,
} from "../src/core/store.ts";

function fakeStorage(initial: Record<string, string> = {}): Map<string, string> {
  const map = new Map(Object.entries(initial));
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (key: string) => (map.has(key) ? map.get(key) : null),
      setItem: (key: string, value: string) => void map.set(key, String(value)),
      removeItem: (key: string) => void map.delete(key),
    },
  };
  return map;
}

test("schema：首次运行（缺失）写入 1", () => {
  const map = fakeStorage();
  assert.equal(ensureSchema(), CURRENT_SCHEMA_VERSION);
  assert.equal(map.get("astra:" + SCHEMA_KEY), "1");
});

test("schema：版本损坏或缺失按 0 处理并升到 1", () => {
  for (const bad of ["", "abc", "-1", "1.5", " 2x", "NaN"]) {
    const map = fakeStorage({ "astra:schema": bad });
    assert.equal(ensureSchema(), 1, `坏值 ${JSON.stringify(bad)} 应升到 1`);
    assert.equal(map.get("astra:schema"), "1");
  }
});

test("schema：已是最新版本时不改数据", () => {
  const map = fakeStorage({ "astra:schema": "1", "astra:theme": "dark" });
  assert.equal(ensureSchema(), 1);
  assert.equal(map.get("astra:schema"), "1");
  assert.equal(map.get("astra:theme"), "dark");
});

test("schema：读到更高版本时不降级、不清数据，只记一条诊断", () => {
  const map = fakeStorage({ "astra:schema": "7", "astra:account": "{\"name\":\"keep\"}" });
  const notes: string[] = [];
  setDiagnosticSink((message) => notes.push(message));
  try {
    assert.equal(ensureSchema(), 7);
  } finally {
    setDiagnosticSink(null);
  }
  assert.equal(map.get("astra:schema"), "7");
  assert.equal(map.get("astra:account"), "{\"name\":\"keep\"}");
  assert.equal(notes.length, 1);
  assert.match(notes[0], /7/);
});

test("schema：迁移注册表在从 0 升级时执行", () => {
  const map = fakeStorage();
  let ran = 0;
  registerMigration(1, () => {
    ran += 1;
    map.set("astra:migrated", "yes");
  });
  assert.equal(ensureSchema(), 1);
  assert.equal(ran, 1);
  assert.equal(map.get("astra:migrated"), "yes");
  assert.equal(map.get("astra:schema"), "1");
  // 已是最新版本时不重复跑迁移
  ensureSchema();
  assert.equal(ran, 1);
});
