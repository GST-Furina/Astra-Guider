#!/usr/bin/env node
/* 冒烟脚本：用 Node 内置 WebSocket 通过 CDP 驱动本机 Edge/Chrome，跑一遍首页四件套。
 *
 * 用法：
 *   npm run smoke                 # 默认自动找 Edge/Chrome
 *   SMOKE_BROWSER="C:\\path\\to\\msedge.exe" npm run smoke
 *   npm run smoke -- --headed     # 有头模式（默认无头）
 *   npm run smoke -- --keep       # 跑完不关浏览器，方便手工看
 *
 * 退出码：全部通过 0；有断言失败 1；找不到浏览器 / 起不来开发服务器 0（打提示，不报错）。
 * 不新增任何依赖：WebSocket、fetch、child_process 都是 Node 自带的。 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const APP_PORT = Number(process.env.SMOKE_PORT ?? 5179);
const APP_URL = `http://127.0.0.1:${APP_PORT}/`;

const argv = new Set(process.argv.slice(2));
const HEADED = argv.has("--headed");
const KEEP = argv.has("--keep");

let failures = 0;
let checks = 0;
const started = Date.now();

function ok(name, extra = "") {
  checks += 1;
  console.log(`  ✔ ${name}${extra ? ` · ${extra}` : ""}`);
}

function bad(name, detail) {
  checks += 1;
  failures += 1;
  console.log(`  ✘ ${name}${detail ? ` · ${detail}` : ""}`);
}

function eq(name, actual, expected) {
  if (Object.is(actual, expected) || JSON.stringify(actual) === JSON.stringify(expected)) {
    ok(name, JSON.stringify(actual));
  } else {
    bad(name, `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
}

function truthy(name, actual, detail = "") {
  if (actual) ok(name, detail);
  else bad(name, detail || `实际 ${JSON.stringify(actual)}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ---------- 浏览器与开发服务器 ---------- */

const BROWSER_CANDIDATES = [
  process.env.SMOKE_BROWSER,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

function findBrowser() {
  return BROWSER_CANDIDATES.find((path) => existsSync(path)) ?? null;
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return true;
    } catch {
      // 还没起来
    }
    await sleep(150);
  }
  return false;
}

/** 浏览器的调试端口由它自己挑：等 profile 目录里的 DevToolsActivePort 出现。
 *  不能写死端口——Windows 会把 8934~9397 这类区间保留给别的服务，bind 直接 EACCES。 */
async function waitForDevToolsPort(profile, timeoutMs) {
  const file = join(profile, "DevToolsActivePort");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(file)) {
      const [port] = readFileSync(file, "utf8").split("\n");
      if (port && Number(port) > 0) return Number(port);
    }
    await sleep(120);
  }
  return 0;
}

function killTree(child) {
  if (!child || child.killed) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
}

async function startDevServer() {
  const child = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["vite", "--port", String(APP_PORT), "--strictPort", "--host", "127.0.0.1"],
    { stdio: "ignore", shell: process.platform === "win32", windowsHide: true },
  );
  const up = await waitForHttp(APP_URL, 30000);
  return { child, up };
}

/* ---------- 极简 CDP 客户端 ---------- */

class Cdp {
  #ws;
  #id = 0;
  #pending = new Map();
  #listeners = new Map();

  static async connect(url) {
    const cdp = new Cdp();
    await cdp.#open(url);
    return cdp;
  }

  #open(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.#ws = ws;
      ws.addEventListener("open", () => resolve());
      ws.addEventListener("error", (event) => reject(new Error(`CDP 连接失败：${event.message ?? "error"}`)));
      ws.addEventListener("message", (event) => this.#onMessage(event.data));
    });
  }

  #onMessage(raw) {
    const msg = JSON.parse(typeof raw === "string" ? raw : raw.toString());
    if (msg.id !== undefined) {
      const pending = this.#pending.get(msg.id);
      if (!pending) return;
      this.#pending.delete(msg.id);
      if (msg.error) pending.reject(new Error(`${pending.method}: ${msg.error.message}`));
      else pending.resolve(msg.result);
      return;
    }
    const key = `${msg.sessionId ?? ""}:${msg.method}`;
    for (const fn of this.#listeners.get(key) ?? []) fn(msg.params ?? {});
  }

  send(method, params = {}, sessionId) {
    const id = ++this.#id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, method });
      this.#ws.send(JSON.stringify(payload));
    });
  }

  on(method, fn, sessionId = "") {
    const key = `${sessionId}:${method}`;
    if (!this.#listeners.has(key)) this.#listeners.set(key, new Set());
    this.#listeners.get(key).add(fn);
  }

  close() {
    try {
      this.#ws.close();
    } catch {
      // 已经断了就算了
    }
  }
}

/* ---------- 页面侧求值 ---------- */

class Page {
  constructor(cdp, sessionId) {
    this.cdp = cdp;
    this.sessionId = sessionId;
  }

  async eval(expression) {
    const result = await this.cdp.send(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true, userGesture: true },
      this.sessionId,
    );
    if (result.exceptionDetails) {
      const text = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text;
      throw new Error(`页面求值失败：${text}`);
    }
    return result.result?.value;
  }

  async load(url) {
    const loaded = new Promise((resolve) => this.cdp.on("Page.loadEventFired", resolve, this.sessionId));
    await this.cdp.send("Page.navigate", { url }, this.sessionId);
    await loaded;
    await this.waitFor("document.readyState === 'complete'", 10000);
  }

  async reload() {
    const loaded = new Promise((resolve) => this.cdp.on("Page.loadEventFired", resolve, this.sessionId));
    await this.cdp.send("Page.reload", {}, this.sessionId);
    await loaded;
    await this.waitFor("document.readyState === 'complete'", 10000);
  }

  /** 等一个表达式变真；超时返回 false，不抛。 */
  async waitFor(expression, timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await this.eval(`Boolean(${expression})`)) return true;
      await sleep(50);
    }
    return false;
  }

  async click(selector) {
    const done = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!done) throw new Error(`点不到 ${selector}`);
    await sleep(60);
  }

  async key(key, code = key, keyCode = 0) {
    await this.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: keyCode }, this.sessionId);
    await this.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode }, this.sessionId);
    await sleep(60);
  }

  async typeText(text) {
    await this.cdp.send("Input.insertText", { text }, this.sessionId);
    await sleep(60);
  }
}

/* ---------- 断言集合 ---------- */

const ACCOUNT_KEY = "astra:account";
const ORDERS_KEY = "astra:orders";
const LANG_KEY = "astra:lang";

async function setAccount(page, account) {
  await page.eval(`localStorage.setItem(${JSON.stringify(ACCOUNT_KEY)}, ${JSON.stringify(JSON.stringify(account))})`);
}

async function setLang(page, lang) {
  await page.eval(`localStorage.setItem(${JSON.stringify(LANG_KEY)}, ${JSON.stringify(lang)})`);
}

async function greetingText(page) {
  await page.waitFor("document.querySelector('#greeting')?.textContent?.length > 0");
  return page.eval("document.querySelector('#greeting').textContent");
}

async function smokeGreeting(page) {
  console.log("\n问候语：四种状态 × 两种语言");

  await page.eval(`localStorage.clear()`);
  await page.reload();
  eq("未认证（中文）", await greetingText(page), "旅行者，去哪颗星？");

  await setAccount(page, { verified: true, name: "Lin", command: false });
  await page.reload();
  eq("已认证普通用户（中文）", await greetingText(page), "Lin，去哪颗星？");

  await setAccount(page, { verified: true, name: "Lin", command: true });
  await page.reload();
  eq("认证 + 执舰资格（中文）", await greetingText(page), "Lin 舰长，去哪颗星？");

  await setLang(page, "en");
  await page.reload();
  eq("认证 + 执舰资格（英文）", await greetingText(page), "Captain Lin, where to?");

  await setAccount(page, { verified: true, name: "Lin", command: false });
  await page.reload();
  eq("已认证普通用户（英文）", await greetingText(page), "Lin, where to?");

  await setLang(page, "zh");
  await page.reload();
}

async function smokeSearchbar(page) {
  console.log("\n搜索框：可输入、回车不跳转、Esc 失焦");

  const focused = await page.eval(`(() => {
    const input = document.querySelector('#route-search');
    input.focus();
    return document.activeElement === input;
  })()`);
  truthy("点/聚焦后可输入", focused);

  await page.typeText("sirius");
  eq("输入进得去", await page.eval("document.querySelector('#route-search').value"), "sirius");

  const before = await page.eval("location.href");
  await page.key("Enter", "Enter", 13);
  eq("回车后页面不变", await page.eval("location.href"), before);
  eq("回车后焦点还在输入框", await page.eval("document.activeElement?.id"), "route-search");

  await page.key("Escape", "Escape", 27);
  eq(
    "Esc 失焦",
    await page.eval("document.activeElement === document.body || document.activeElement === null"),
    true,
  );

  eq(
    "占位文字（中文）",
    await page.eval("document.querySelector('#route-search').placeholder"),
    "规划一条航线",
  );
}

async function smokeOrders(page) {
  console.log("\n订单浮层：开合、两个标签、叫船→开始→停止→历史");

  eq("初始隐藏", await page.eval("document.querySelector('#orders-pop').hidden"), true);
  await page.click("#orders-open");
  eq("点按钮打开", await page.eval("document.querySelector('#orders-pop').hidden"), false);
  eq("按钮 aria-expanded", await page.eval("document.querySelector('#orders-open').getAttribute('aria-expanded')"), "true");
  eq("当前页签高亮", await page.eval("document.querySelector('#orders-tab-current').getAttribute('aria-selected')"), "true");

  await page.click("#orders-tab-history");
  eq("切到历史", await page.eval("document.querySelector('#orders-tab-history').getAttribute('aria-selected')"), "true");
  eq("历史空态", await page.eval("document.querySelector('#orders-body').textContent.trim()"), "还没有航程，去规划第一条航线吧");

  await page.click("#orders-tab-current");
  eq("切回当前", await page.eval("document.querySelector('#orders-tab-current').getAttribute('aria-selected')"), "true");

  await page.key("Escape", "Escape", 27);
  eq("Esc 关闭", await page.eval("document.querySelector('#orders-pop').hidden"), true);

  // 叫船 → 等待中
  await page.click('[data-p="route"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'route'");
  await page.click("#call");
  const waiting = await page.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(ORDERS_KEY)}) ?? "{}").current?.status ?? null`);
  eq("叫船后状态 waiting", waiting, "waiting");

  // 开始 → 航行中
  await page.click("#go");
  await sleep(200);
  const flying = await page.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(ORDERS_KEY)}) ?? "{}").current?.status ?? null`);
  eq("开始后状态 flying", flying, "flying");

  // 停止 → 取消进历史
  await page.click("#stop");
  await sleep(200);
  const stopped = await page.eval(`(() => {
    const book = JSON.parse(localStorage.getItem(${JSON.stringify(ORDERS_KEY)}) ?? "{}");
    return { current: book.current ?? null, status: book.history?.[0]?.status ?? null, count: book.history?.length ?? 0 };
  })()`);
  eq("停止后没有进行中订单", stopped.current, null);
  eq("停止后历史第一条是 cancelled", stopped.status, "cancelled");
  truthy("历史里确实有记录", stopped.count >= 1, `count=${stopped.count}`);

  // 回首页看历史页签与清空按钮
  await page.click('[data-p="home"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'home'");
  await page.click("#orders-open");
  await page.click("#orders-tab-history");
  truthy("历史页有记录行", (await page.eval("document.querySelectorAll('#orders-body .order-row').length")) >= 1);
  eq("清空历史按钮出现", await page.eval("document.querySelector('#orders-foot').hidden"), false);

  await page.click("#orders-clear");
  eq("第一次点击进入确认态", await page.eval("document.querySelector('#orders-clear').classList.contains('pending')"), true);
  eq("确认态没有清空数据", (await page.eval("document.querySelectorAll('#orders-body .order-row').length")) >= 1, true);
  await page.click("#orders-clear");
  eq("第二次点击清空", await page.eval("document.querySelector('#orders-body').textContent.trim()"), "还没有航程，去规划第一条航线吧");
}

async function smokeBackground(page, requests) {
  console.log("\n背景：只用本地星图文件");

  const sky = await page.eval(`(() => {
    const el = document.querySelector('#sky');
    if (!el) return null;
    const bg = getComputedStyle(el).backgroundImage;
    return { bg, opacity: Number(getComputedStyle(el).opacity) };
  })()`);
  truthy("#sky 存在且有背景图", sky && sky.bg.includes("starmap"), sky?.bg ?? "missing");
  truthy("深色下不透明度 0.7", sky && Math.abs(sky.opacity - 0.7) < 0.01, `opacity=${sky?.opacity}`);

  // 图是首帧之后才挂的：等它真的挂上（data-ready=1），别只看到占位底色就算过
  const ready = await page.waitFor("document.querySelector('#sky')?.dataset.ready === '1'", 3000);
  truthy("首帧后背景图挂上了", ready === true, String(ready));

  // 浅色主题下压到 0.13，且必须仍是同一张本地图
  await page.click('[data-p="me"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'me'");
  await page.click("#theme");
  await page.click('[data-p="home"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'home'");
  const lightSky = await page.eval(`(() => {
    const el = document.querySelector('#sky');
    return { bg: getComputedStyle(el).backgroundImage, opacity: Number(getComputedStyle(el).opacity) };
  })()`);
  truthy("浅色下不透明度 0.13", lightSky && Math.abs(lightSky.opacity - 0.13) < 0.01, `opacity=${lightSky?.opacity}`);
  truthy("浅色下还是同一张本地图", Boolean(lightSky?.bg.includes("starmap")), String(lightSky?.bg));
  await page.click('[data-p="me"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'me'");
  await page.click("#theme");
  await page.click('[data-p="home"]');
  await page.waitFor("document.querySelector('main')?.dataset.page === 'home'");

  const fetched = await page.eval(`performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.includes('starmap'))`);
  truthy("背景图被真实请求过", (fetched ?? []).length >= 1, JSON.stringify(fetched));

  const external = [...requests].filter((url) => {
    if (url.startsWith("data:") || url.startsWith("blob:")) return false;
    try {
      const host = new URL(url).host;
      return host !== `127.0.0.1:${APP_PORT}` && host !== "localhost:" + APP_PORT;
    } catch {
      return false;
    }
  });
  eq("没有任何外网请求", external, []);
}

/* ---------- 主流程 ---------- */

async function main() {
  const browserPath = findBrowser();
  if (!browserPath) {
    console.log("没找到 Edge/Chrome，跳过浏览器冒烟。");
    console.log("用 SMOKE_BROWSER 指定浏览器可执行文件路径，例如：");
    console.log('  SMOKE_BROWSER="C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" npm run smoke');
    return 0;
  }

  console.log(`浏览器：${browserPath}`);
  console.log(`开发服务器：${APP_URL}`);

  const dev = await startDevServer();
  if (!dev.up) {
    console.log("开发服务器 30 秒内没起来，跳过浏览器冒烟。");
    console.log("先手动跑一次 `npm run dev` 看报错，再重试 `npm run smoke`。");
    killTree(dev.child);
    return 0;
  }

  const profile = mkdtempSync(join(tmpdir(), "astra-smoke-"));
  const args = [
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--window-size=1100,720",
    "about:blank",
  ];
  if (!HEADED) args.unshift("--headless=new", "--disable-gpu", "--hide-scrollbars");

  const browser = spawn(browserPath, args, { stdio: "ignore" });
  let cdp = null;
  let exitCode = 0;

  try {
    const debugPort = await waitForDevToolsPort(profile, 25000);
    if (!debugPort) {
      console.log("浏览器没写出调试端口（DevToolsActivePort），跳过浏览器冒烟。");
      console.log("有头模式再试一次：npm run smoke -- --headed");
      return 0;
    }
    const version = await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json();
    cdp = await Cdp.connect(version.webSocketDebuggerUrl);

    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(cdp, sessionId);

    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Network.enable", {}, sessionId);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 720, deviceScaleFactor: 1, mobile: false }, sessionId);

    const requests = new Set();
    cdp.on("Network.requestWillBeSent", ({ request }) => requests.add(request.url), sessionId);

    await page.load(APP_URL);
    await page.waitFor("document.querySelector('main')?.dataset.page === 'home'", 10000);

    await smokeGreeting(page);
    await smokeSearchbar(page);
    await smokeOrders(page);
    await smokeBackground(page, requests);

    console.log("\n清空冒烟留下的本地状态");
    await page.eval("localStorage.clear()");
  } catch (error) {
    bad("冒烟脚本自身出错", error instanceof Error ? error.message : String(error));
  } finally {
    cdp?.close();
    if (!KEEP) {
      killTree(browser);
      killTree(dev.child);
      try {
        rmSync(profile, { recursive: true, force: true });
      } catch {
        // 浏览器还没退干净就下次再说
      }
    }
  }

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`\n${checks - failures}/${checks} 通过，用时 ${seconds}s`);
  if (failures > 0) {
    console.log("有断言失败，见上面的 ✘ 行。");
    exitCode = 1;
  }
  return exitCode;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
