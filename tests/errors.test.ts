import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_ERRORS,
  MAX_MESSAGE_LEN,
  buildDiagnostics,
  clearErrors,
  getRecentErrors,
  installErrorHandlers,
  loadErrors,
  recordErrorEntry,
  resetErrorHandlersForTest,
  sanitizeMessage,
} from "../src/ui/errors.ts";

function fakeStorage(initial: Record<string, string> = {}): Map<string, string> {
  const map = new Map(Object.entries(initial));
  (globalThis as unknown as { window: { localStorage: unknown } }).window = {
    localStorage: {
      getItem: (key: string) => (map.has(key) ? map.get(key) : null),
      setItem: (key: string, value: string) => void map.set(key, String(value)),
      removeItem: (key: string) => void map.delete(key),
    },
  };
  return map;
}

test("errors：消息截断到 300 字符", () => {
  fakeStorage();
  const long = "x".repeat(1000);
  const entry = recordErrorEntry("error", long);
  assert.equal(entry.message.length, MAX_MESSAGE_LEN);
  assert.ok(entry.message.endsWith("…"));
});

test("errors：环形缓冲只保留最近 20 条并持久化", () => {
  const map = fakeStorage();
  clearErrors();
  for (let i = 0; i < 25; i += 1) recordErrorEntry("error", `m${i}`);
  const recent = getRecentErrors();
  assert.equal(recent.length, MAX_ERRORS);
  assert.equal(recent[0].message, "m5");
  assert.equal(recent[recent.length - 1].message, "m24");
  const saved = JSON.parse(map.get("astra:errors") ?? "[]") as unknown[];
  assert.equal(saved.length, MAX_ERRORS);
});

test("errors：脱敏账户名、账户号、邮箱与用户目录", () => {
  fakeStorage({
    "astra:account": JSON.stringify({ name: "张三", accountNo: "A123456" }),
  });
  const text = sanitizeMessage(
    "用户 张三 / A123456 / zhang@example.com / C:\\Users\\15K\\Desktop\\a /home/15K/x",
  );
  assert.doesNotMatch(text, /张三/);
  assert.doesNotMatch(text, /A123456/);
  assert.doesNotMatch(text, /zhang@example\.com/);
  assert.doesNotMatch(text, /15K/);
  assert.match(text, /\[redacted\]/);
  assert.match(text, /\[email\]/);
  assert.match(text, /\[user\]/);
});

test("errors：损坏的存储数据按空处理", () => {
  fakeStorage({ "astra:errors": "{broken" });
  assert.deepEqual(loadErrors(), []);
  fakeStorage({ "astra:errors": JSON.stringify([{ bad: true }, null, 5]) });
  assert.deepEqual(loadErrors(), []);
});

test("errors：存储不可用时静默", () => {
  (globalThis as unknown as { window: { localStorage: unknown } }).window = {
    localStorage: {
      getItem() {
        throw new Error("denied");
      },
      setItem() {
        throw new Error("denied");
      },
    },
  };
  assert.doesNotThrow(() => recordErrorEntry("error", "x"));
  assert.doesNotThrow(() => clearErrors());
});

test("errors：诊断信息包含版本、系统、WebView、schema 与最近错误", () => {
  fakeStorage({ "astra:schema": "1" });
  clearErrors();
  recordErrorEntry("rejection", "boom");
  const text = buildDiagnostics({ version: "9.9.9", system: "Windows", webview: "WebView2 123" });
  assert.match(text, /Astra Guider 9\.9\.9/);
  assert.match(text, /System: Windows/);
  assert.match(text, /WebView: WebView2 123/);
  assert.match(text, /Storage schema: 1/);
  assert.match(text, /rejection: boom/);
});

test("errors：window error 时移除 #boot 并弹出 role=status 提示", () => {
  fakeStorage({ "astra:schema": "1" });
  clearErrors();
  const handlers: Record<string, (event: unknown) => void> = {};
  const boot = { removed: false, remove() { this.removed = true; } };
  const toasts: Array<{ attrs: Record<string, string>; textContent: string; removed: boolean }> = [];
  const makeToast = () => ({
    attrs: {} as Record<string, string>,
    textContent: "",
    removed: false,
    className: "",
    setAttribute(key: string, value: string) { this.attrs[key] = value; },
    remove() { this.removed = true; },
  });
  const timers: Array<() => void> = [];
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const realWindow = (globalThis as unknown as { window: unknown }).window;
  const realDocument = (globalThis as unknown as { document: unknown }).document;
  globalThis.setTimeout = ((fn: () => void) => {
    timers.push(fn);
    return timers.length as unknown as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;
  globalThis.clearTimeout = (() => {}) as typeof clearTimeout;
  const win = (globalThis as unknown as { window: Record<string, unknown> }).window as {
    localStorage: unknown;
    addEventListener: (type: string, fn: (event: unknown) => void) => void;
  };
  win.addEventListener = (type, fn) => {
    handlers[type] = fn;
  };
  (globalThis as unknown as { document: unknown }).document = {
    body: {
      appendChild(node: unknown) {
        if (node === boot) boot.removed = true;
      },
    },
    documentElement: {},
    querySelector(selector: string) {
      return selector === "#boot" && !boot.removed ? boot : null;
    },
    querySelectorAll() {
      return [];
    },
    createElement() {
      const toast = makeToast();
      toasts.push(toast);
      return toast;
    },
  };
  try {
    resetErrorHandlersForTest();
    installErrorHandlers();
    assert.ok(handlers.error, "应注册 error 监听");
    assert.ok(handlers.unhandledrejection, "应注册 unhandledrejection 监听");
    handlers.error(new Error("kaboom"));
    assert.equal(boot.removed, true);
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].attrs.role, "status");
    assert.match(toasts[0].textContent, /出了点问题/);
    assert.equal(getRecentErrors()[0].message, "kaboom");
    assert.ok(timers.length >= 1);
    timers[0]();
    assert.equal(toasts[0].removed, true);
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
    (globalThis as unknown as { window: unknown }).window = realWindow;
    (globalThis as unknown as { document: unknown }).document = realDocument;
    resetErrorHandlersForTest();
  }
});
