import assert from "node:assert/strict";
import test from "node:test";

import {
  LOADING_MIN_DELAY_MS,
  LOADING_MIN_SHOW_MS,
  parseManifest,
  remainShowMs,
  shouldReveal,
} from "../src/ui/loading.ts";

test("等待不足 150ms 不显示，达到 150ms 才显示", () => {
  assert.equal(shouldReveal(0), false);
  assert.equal(shouldReveal(149), false);
  assert.equal(shouldReveal(LOADING_MIN_DELAY_MS), true);
  assert.equal(shouldReveal(900), true);
});

test("一旦显示，至少保持 400ms", () => {
  assert.equal(remainShowMs(0), 400);
  assert.equal(remainShowMs(100), 300);
  assert.equal(remainShowMs(LOADING_MIN_SHOW_MS), 0);
  assert.equal(remainShowMs(1200), 0, "超过 400ms 之后不再补时间");
});

test("manifest：正常 css 占位", () => {
  const entry = parseManifest({ kind: "css", durationMs: 1150, loop: true });
  assert.deepEqual(entry, {
    kind: "css",
    src: "",
    width: 0,
    height: 0,
    loop: true,
    durationMs: 1150,
  });
});

test("manifest：css 占位不需要 src/尺寸", () => {
  const entry = parseManifest({ kind: "css" });
  assert.ok(entry);
  assert.equal(entry?.kind, "css");
});

test("manifest：svg/image/video 必须有 src 与尺寸", () => {
  assert.equal(parseManifest({ kind: "svg" }), null);
  assert.equal(parseManifest({ kind: "image", src: "/a.png" }), null);
  assert.equal(parseManifest({ kind: "image", src: "/a.png", width: 0, height: 10 }), null);

  const ok = parseManifest({
    kind: "svg",
    src: "/loading/ring.svg",
    width: 64,
    height: 64,
    loop: true,
    durationMs: 900,
    label: "载入中",
  });
  assert.equal(ok?.kind, "svg");
  assert.equal(ok?.src, "/loading/ring.svg");
  assert.equal(ok?.label, "载入中");
});

test("manifest：循环素材必须给时长，非循环可以不给", () => {
  assert.equal(parseManifest({ kind: "image", src: "/a.webp", width: 8, height: 8, loop: true }), null);
  const once = parseManifest({ kind: "image", src: "/a.webp", width: 8, height: 8, loop: false });
  assert.equal(once?.loop, false);
});

test("manifest：未知 kind / 缺 kind / 非对象一律 null", () => {
  assert.equal(parseManifest({ kind: "lottie", src: "/a.json" }), null);
  assert.equal(parseManifest({ src: "/a.json" }), null);
  assert.equal(parseManifest(null), null);
  assert.equal(parseManifest("css"), null);
  assert.equal(parseManifest(42), null);
});

test("manifest：字段类型不对按缺失处理（不抛错）", () => {
  assert.equal(parseManifest({ kind: "image", src: 123, width: "64", height: 64 }), null);
  const entry = parseManifest({ kind: "css", durationMs: "1600", label: 7 });
  assert.equal(entry?.durationMs, 0);
  assert.equal(entry?.label, undefined);
});
