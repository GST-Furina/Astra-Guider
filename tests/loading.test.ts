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

/* ---------- showLoading：manifest 驱动 svg/image 渲染，失败回退 CSS 圆环 ---------- */

import { hideLoading, resetManifestCache, showLoading } from "../src/ui/loading.ts";

type FakeNode = {
  tagName: string;
  className: string;
  children: FakeNode[];
  parentNode: FakeNode | null;
  attributes: Map<string, string>;
  listeners: Map<string, Array<() => void>>;
  textContent: string;
  decoding: string;
  width: number;
  height: number;
  src: string;
  alt: string;
  setAttribute(key: string, value: string): void;
  getAttribute(key: string): string | null;
  addEventListener(type: string, fn: () => void): void;
  appendChild(child: FakeNode): FakeNode;
  replaceChild(next: FakeNode, old: FakeNode): FakeNode;
  remove(): void;
  trigger(type: string): void;
};

function makeNode(tag: string): FakeNode {
  const node: FakeNode = {
    tagName: tag.toUpperCase(),
    className: "",
    children: [],
    parentNode: null,
    attributes: new Map(),
    listeners: new Map(),
    textContent: "",
    decoding: "",
    width: 0,
    height: 0,
    src: "",
    alt: "",
    setAttribute(key, value) {
      node.attributes.set(key, String(value));
    },
    getAttribute(key) {
      return node.attributes.get(key) ?? null;
    },
    addEventListener(type, fn) {
      const list = node.listeners.get(type) ?? [];
      list.push(fn);
      node.listeners.set(type, list);
    },
    appendChild(child) {
      child.parentNode = node;
      node.children.push(child);
      return child;
    },
    replaceChild(next, old) {
      const index = node.children.indexOf(old);
      if (index >= 0) node.children[index] = next;
      next.parentNode = node;
      old.parentNode = null;
      return old;
    },
    remove() {
      if (!node.parentNode) return;
      const index = node.parentNode.children.indexOf(node);
      if (index >= 0) node.parentNode.children.splice(index, 1);
      node.parentNode = null;
    },
    trigger(type) {
      for (const fn of node.listeners.get(type) ?? []) fn();
    },
  };
  return node;
}

const realWindow = (globalThis as Record<string, unknown>).window;
const realDocument = (globalThis as Record<string, unknown>).document;
const realFetch = globalThis.fetch;

function installFakeDom() {
  const win = {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  };
  const created: FakeNode[] = [];
  const doc = {
    createElement: (tag: string) => {
      const node = makeNode(tag);
      created.push(node);
      return node;
    },
    created,
  };
  (globalThis as Record<string, unknown>).window = win;
  (globalThis as Record<string, unknown>).document = doc;
}

function uninstallFakeDom() {
  if (realWindow === undefined) delete (globalThis as Record<string, unknown>).window;
  else (globalThis as Record<string, unknown>).window = realWindow;
  if (realDocument === undefined) delete (globalThis as Record<string, unknown>).document;
  else (globalThis as Record<string, unknown>).document = realDocument;
  globalThis.fetch = realFetch;
}

function stubFetch(raw: string, ok = true, calls?: { count: number }) {
  globalThis.fetch = (async () => {
    if (calls) calls.count += 1;
    return {
      ok,
      text: async () => raw,
    };
  }) as unknown as typeof fetch;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function showWithManifest(raw: string, ok = true) {
  installFakeDom();
  resetManifestCache();
  stubFetch(raw, ok);
  const container = makeNode("div");
  showLoading(container as unknown as HTMLElement);
  await sleep(220);
  return container;
}

function cleanupContainer(container: FakeNode) {
  hideLoading(container as unknown as HTMLElement);
  resetManifestCache();
  uninstallFakeDom();
}

test("showLoading：svg 素材用 img 渲染（decoding/alt/尺寸）并替换 CSS 圆环", async () => {
  const container = await showWithManifest(
    JSON.stringify({ kind: "svg", src: "/loading/ring.svg", width: 64, height: 48, label: "载入中", loop: false }),
  );
  const overlay = container.children[0];
  assert.ok(overlay);
  const ring = overlay.children[0];
  assert.equal(ring.className, "loading-ring");

  const doc = (globalThis as Record<string, { created: FakeNode[] }>).document;
  const img = doc.created.filter((n) => n.tagName === "IMG").at(-1);
  assert.ok(img, "应创建 img 元素");
  assert.equal(img.tagName, "IMG");
  assert.equal(img.decoding, "async");
  assert.equal(img.getAttribute("decoding"), "async");
  assert.equal(img.width, 64);
  assert.equal(img.height, 48);
  assert.equal(img.src, "/loading/ring.svg");
  assert.equal(img.alt, "载入中");

  img.trigger("load");
  assert.equal(overlay.children.includes(img), true, "load 后 img 替换圆环");
  assert.equal(overlay.children.includes(ring), false);
  cleanupContainer(container);
  await sleep(430);
});

test("showLoading：image 素材同样用 img 渲染", async () => {
  const container = await showWithManifest(
    JSON.stringify({ kind: "image", src: "/loading/ring.webp", width: 32, height: 32 }),
  );
  const overlay = container.children[0];
  const doc = (globalThis as Record<string, { created: FakeNode[] }>).document;
  const img = doc.created.filter((n) => n.tagName === "IMG").at(-1);
  assert.equal(img?.tagName, "IMG");
  assert.equal(img?.src, "/loading/ring.webp");
  assert.equal(img?.width, 32);
  img.trigger("load");
  assert.equal(overlay.children[0].tagName, "IMG");
  cleanupContainer(container);
  await sleep(430);
});

test("showLoading：css 素材保持 CSS 圆环，不创建 img", async () => {
  const container = await showWithManifest(
    JSON.stringify({ kind: "css", durationMs: 1150, loop: true, label: "载入中" }),
  );
  const overlay = container.children[0];
  assert.equal(overlay.children[0].className, "loading-ring");
  assert.equal(overlay.children.some((n) => n.tagName === "IMG"), false);
  cleanupContainer(container);
  await sleep(430);
});

test("showLoading：损坏 JSON 回退 CSS 圆环，且 manifest 只请求一次", async () => {
  installFakeDom();
  resetManifestCache();
  const calls = { count: 0 };
  stubFetch("{ not json", true, calls);
  const container = makeNode("div");
  showLoading(container as unknown as HTMLElement);
  await sleep(220);
  const overlay = container.children[0];
  assert.equal(overlay.children[0].className, "loading-ring");
  hideLoading(container as unknown as HTMLElement);
  await sleep(430);

  showLoading(container as unknown as HTMLElement);
  await sleep(220);
  assert.equal(calls.count, 1, "缓存的失败结果不应重复请求");
  assert.equal(container.children[0].children[0].className, "loading-ring");
  cleanupContainer(container);
  await sleep(430);
});

test("showLoading：缺字段（width 缺失）回退 CSS 圆环", async () => {
  const container = await showWithManifest(JSON.stringify({ kind: "image", src: "/loading/a.webp", height: 32 }));
  const overlay = container.children[0];
  assert.equal(overlay.children.some((n) => n.tagName === "IMG"), false);
  assert.equal(overlay.children[0].className, "loading-ring");
  cleanupContainer(container);
  await sleep(430);
});

test("showLoading：未知 kind 回退 CSS 圆环", async () => {
  const container = await showWithManifest(JSON.stringify({ kind: "lottie", src: "/loading/a.json", width: 32, height: 32 }));
  const overlay = container.children[0];
  assert.equal(overlay.children.some((n) => n.tagName === "IMG"), false);
  assert.equal(overlay.children[0].className, "loading-ring");
  cleanupContainer(container);
  await sleep(430);
});

test("showLoading：HTTP 失败（404）回退 CSS 圆环", async () => {
  const container = await showWithManifest("not found", false);
  const overlay = container.children[0];
  assert.equal(overlay.children[0].className, "loading-ring");
  cleanupContainer(container);
  await sleep(430);
});

test("showLoading：img 触发 error 时保留 CSS 圆环", async () => {
  const container = await showWithManifest(
    JSON.stringify({ kind: "image", src: "/loading/missing.webp", width: 32, height: 32 }),
  );
  const overlay = container.children[0];
  const doc = (globalThis as Record<string, { created: FakeNode[] }>).document;
  const img = doc.created.filter((n) => n.tagName === "IMG").at(-1);
  assert.equal(img?.tagName, "IMG");
  img!.trigger("error");
  assert.equal(overlay.children.includes(img), false, "失败的 img 不应替换圆环");
  assert.equal(overlay.children[0].className, "loading-ring");
  cleanupContainer(container);
  await sleep(430);
});

test("manifest：css 分支保留显式 loop:false（即使 durationMs>0）", () => {
  const entry = parseManifest({ kind: "css", durationMs: 1150, loop: false });
  assert.equal(entry?.loop, false);
  assert.equal(entry?.durationMs, 1150);
  const defaultLoop = parseManifest({ kind: "css", durationMs: 1150 });
  assert.equal(defaultLoop?.loop, false);
  const looping = parseManifest({ kind: "css", durationMs: 1150, loop: true });
  assert.equal(looping?.loop, true);
});
